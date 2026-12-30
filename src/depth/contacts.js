// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { DataTexture, LinearFilter, RedFormat } from 'three'

// Record proximity to static scatter once. A one-channel map avoids walking
// instance lists every time the camera exposes another strip of ground.
export function contactMap(ground) {
  const box = ground.uniforms.gBox.value
  const scale = Math.min(110, 4096 / Math.max(box.z, box.w))
  const width = Math.ceil(box.z * scale), height = Math.ceil(box.w * scale)
  let pixels
  ground.group.traverse(mesh => {
    if (!mesh.isInstancedMesh || (mesh.parent.name !== 'grounds-clods' && mesh.name !== 'grounds-stones')) return
    const a = mesh.instanceMatrix.array
    const count = mesh.userData.fullCount ?? mesh.count
    for (let k = 0; k < count * 16; k += 16) {
      const radius = scale * Math.hypot(a[k], a[k + 1], a[k + 2])
      if (radius < .55) continue
      pixels ??= new Uint8Array(width * height)
      const x = (a[k + 12] - box.x) * width / box.z - .5
      const y = (a[k + 14] - box.y) * height / box.w - .5
      // Project the instance ellipsoid onto the bed. The inverse of
      // the horizontal covariance gives the rotated footprint, including
      // the effect of leaning the long axis into the ground.
      const xx = a[k] ** 2 + a[k+4] ** 2 + a[k+8] ** 2
      const zz = a[k+2] ** 2 + a[k+6] ** 2 + a[k+10] ** 2
      const xz = a[k]*a[k+2] + a[k+4]*a[k+6] + a[k+8]*a[k+10]
      const extent = Math.sqrt(Math.max(xx, zz))
      const dilation = scale * 1.63 + .5 / extent
      const reach = dilation * extent
      const det = (xx * zz - xz * xz) * dilation * dilation
      if (!(det > 0)) continue
      const opacity = 255 * Math.min(1, radius * .62)
      for (let j = Math.max(0, Math.ceil(y - reach)); j <= Math.min(height - 1, y + reach); j++) {
        for (let i = Math.max(0, Math.ceil(x - reach)); i <= Math.min(width - 1, x + reach); i++) {
          const dx = i - x, dz = j - y
          const d = (zz*dx*dx + xx*dz*dz - 2*xz*dx*dz) / det
          const index = i + j * width
          pixels[index] = Math.max(pixels[index], opacity * (1 - d))
        }
      }
    }
  })
  if (!pixels) return null
  const map = new DataTexture(pixels, width, height, RedFormat)
  map.minFilter = map.magFilter = LinearFilter
  map.needsUpdate = true
  return map
}
