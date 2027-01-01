// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Read the packed meshes of tools/bake-tracks.mjs. No DOM and no renderer.
import { BufferAttribute, BufferGeometry } from 'three'

export function unpack(buffer) {
  const size = new DataView(buffer).getUint32(0, true), base = 4 + size
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)))
  function spread([offset, range], count, k) {
    const from = new Uint16Array(buffer, base + offset, count * k), out = new Float32Array(count * k)
    for (let i = 0; i < out.length; i++) out[i] = range[i % k][0] + from[i] / 65535 * range[i % k][1]
    return new BufferAttribute(out, k)
  }
  const meshes = head.meshes.map(m => {
    const g = new BufferGeometry(), n = m.count, normal = new Float32Array(3 * n), colour = new Float32Array(3 * n)
    const a = new Int8Array(buffer, base + m.normal, 3 * n), b = new Uint8Array(buffer, base + m.color[0], 3 * n), peak = m.color[1]
    for (let i = 0; i < normal.length; i++) { normal[i] = a[i] / 127; colour[i] = (b[i] / 255) ** 2 * peak }
    g.setAttribute('position', spread(m.position, n, 3)); g.setAttribute('uv', spread(m.uv, n, 2))
    g.setAttribute('normal', new BufferAttribute(normal, 3)); g.setAttribute('color', new BufferAttribute(colour, 3))
    g.setIndex(new BufferAttribute(new (n > 65535 ? Uint32Array : Uint16Array)(buffer, base + m.index, m.indices), 1))
    return { rig: m.rig, mat: m.mat, geometry: g }
  })
  return { ...head, meshes }
}
