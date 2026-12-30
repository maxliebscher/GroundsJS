// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { clamp, smooth, swellNoise } from './surfaces/base.js'
import { hash4 } from './hash.js'

// Exposed pieces of dead wood. Index the source sites in metres, beyond
// the patch edge, so a fork does not restart at a neighbouring patch.
export function forestRoots(size, centre, layer) {
  const { cos, sin, scale } = layer
  const [w, h] = size, [cx, cz] = centre
  // Below two texels across a main root, leave the fine litter bed intact.
  if (Math.max(w, h) > 64 * scale) return null
  const u = (cx * cos + cz * sin) / scale, v = (cz * cos - cx * sin) / scale
  const a = .5 * (w * Math.abs(cos) + h * Math.abs(sin)) / scale + 3.8
  const b = .5 * (w * Math.abs(sin) + h * Math.abs(cos)) / scale + 3.8
  const roots = []
  for (let j = Math.floor((v - b) / 2.3); j <= (v + b) / 2.3; j++) {
    for (let i = Math.floor((u - a) / 2.7); i <= (u + a) / 2.7; i++) {
      const [x, z, turn, size] = hash4(i, j, 1568)
      const [fork, bend, run, gap] = hash4(i, j, 1567)
      if (gap < .17) continue
      const origin = [i * 2.7 + 1.94 * (x - .5), j * 2.3 + 1.64 * (z - .5)]
      const angle = 6.283 * turn, radius = .061 + .063 * size
      function limb(base, bearing, length, r, curvature, count, buried) {
        const path = [], points = []
        let [x, z] = base
        for (let k = 0; k <= count; k++) {
          path.push([x, z])
          points.push([scale * (x * cos - z * sin), scale * (z * cos + x * sin)])
          const direction = bearing + curvature * Math.sin(5.3 * k / count + fork * 4)
            + .35 * (swellNoise(x * 3, z * 3, 1571) - .5)
          x += length * Math.cos(direction) / count
          z += length * Math.sin(direction) / count
        }
        roots.push({ kind: 'root', radius: r * scale, points, buried })
        return path
      }
      const trunk = limb(origin, angle, 1.09 + 1.04 * run, radius, .19 + .51 * bend, 12, true)
      const side = fork < .5 ? 1 : -1
      limb(trunk[3], angle + side * (.48 + .45 * gap), .61 + .9 * size, .53 * radius, .61, 8)
      limb(trunk[7], angle - side * (.49 + .45 * size), .44 + .56 * fork, .34 * radius, .52, 6)
      if (run > .46) limb(trunk[2], angle + 2.64 + .86 * bend, .74 + .28 * gap, .64 * radius, .38, 6)
    }
  }
  const box = [cx - w / 2, cz - h / 2, w, h]
  return outcropField(roots, box)
}

// Continuous exposed caps keep footing, shadow caster and litter on one height field.
export function outcropField(features, grove) {
  const pieces = []
  const buckets = new Map()
  const cell = grove ? Math.max(...grove.slice(2)) / 64 : 1
  const bare = [0, 0, 0, 0]
  let across = 0,
    left = Infinity,
    right = -Infinity,
    near = Infinity,
    far = -Infinity
  for (const f of features) {
    if (!(Number.isFinite(f.radius) && f.radius > 0)) throw new RangeError('Expected positive radius')
    if (f.kind === 'stone') {
      const [x, z] = f.centre
      pieces.push((a, b) => {
        const u = (a - x) / f.radius,
          v = (b - z) / f.radius
        if (Math.abs(u) > 1.3 || Math.abs(v) > 1.3) return 0
        const d = Math.max(Math.hypot(u + 0.22 * v, 1.26 * v), 1.2 * u - 0.4 * v, -0.75 * u - v)
        const face = Math.sqrt(Math.max(0, 1 - d * d))
        return f.radius * face * (0.52 + 0.19 * swellNoise(a * 22, b * 22, 34))
      })
      pieces[pieces.length - 1].stone = true
    } else if (f.kind === 'root' && f.points.length >= 2) {
      const n = f.points.length - 1
      for (let i = 0; i < n; i++) {
        const [x, z] = f.points[i],
          dx = f.points[i + 1][0] - x,
          dz = f.points[i + 1][1] - z,
          len = dx * dx + dz * dz,
          pad = f.radius * 1.3,
          x0 = x + Math.min(0, dx) - pad,
          x1 = x + Math.max(0, dx) + pad,
          z0 = z + Math.min(0, dz) - pad,
          z1 = z + Math.max(0, dz) + pad
        if (!len) throw new RangeError('Root segments must have length')
        const segment = (a, b) => {
          if (a < x0 || a > x1 || b < z0 || b > z1) return 0
          const t = clamp(((a - x) * dx + (b - z) * dz) / len),
            u = (i + t) / n
          const r = f.radius * (1 - 0.89 * u) * (1 + 0.17 * Math.sin(17 * u) + 0.08 * Math.sin(53 * u)),
            d = Math.hypot(a - x - dx * t, b - z - dz * t) / r
          if (d >= 1) return 0
          across = ((a - x) * dz - (b - z) * dx) / Math.sqrt(len)
          const ridge = 0.077 * Math.cos(23 * d + 7 * u) + 0.075 * (swellNoise(a * 64, b * 64, 85) - 0.5)
          const exposed = f.buried ? smooth(0, .19, u) : 1
          return r * Math.sqrt(1 - d * d) * (0.74 + 0.25 * Math.sin(13 * u) + ridge) * exposed
        }
        if (!grove) pieces.push(segment)
        else {
          const lo = Math.max(0, Math.floor((x0 - grove[0]) / cell))
          const hi = Math.min(63, Math.floor((x1 - grove[0]) / cell))
          const top = Math.max(0, Math.floor((z0 - grove[1]) / cell))
          const end = Math.min(63, Math.floor((z1 - grove[1]) / cell))
          for (let j = top; j <= end; j++) for (let k = lo; k <= hi; k++) {
            const key = k + j * 64
            if (!buckets.has(key)) buckets.set(key, [])
            buckets.get(key).push(segment)
          }
        }
      }
    } else throw new TypeError('Expected stone or root with two or more points')
  }
  // Keep the bark atlas local even on a large plot. Its clamped border is bare.
  for (const f of features)
    for (const [x, z] of f.kind === 'stone' ? [f.centre] : f.points) {
      const pad = f.radius * 1.6 + 0.01
      left = Math.min(left, x - pad)
      right = Math.max(right, x + pad)
      near = Math.min(near, z - pad)
      far = Math.max(far, z + pad)
    }
  sample.box = grove ?? [left, near, right - left, far - near]
  sample.grove = !!grove
  return sample
  function sample(x, z, out) {
    if (x < left || x > right || z < near || z > far) return bare
    const candidates = grove
      ? buckets.get(clamp(Math.floor((x - grove[0]) / cell), 0, 63) + 64 * clamp(Math.floor((z - grove[1]) / cell), 0, 63))
      : pieces
    if (!candidates) return bare
    let bark = 0,
      root = 0,
      stone = 0
    for (const piece of candidates) {
      const h = piece(x, z)
      if (piece.stone) stone = Math.max(stone, h)
      else if (h > root) {
        root = h
        bark = across
      }
    }
    const lift = Math.max(root, stone)
    if (!lift) return bare
    // A millimetre-scale bark height, sampled again for local slopes.
    let relief = 0
    if (root > stone) {
      const warp = swellNoise(21 * x, 21 * z, 844)
      const phase = bark * 331 + 9 * warp + 44 * root
      const splits = smooth(0.28, 0.92, Math.sin(phase) + 0.36 * Math.sin(2.51 * phase))
      relief = 0.0027 * (0.43 - splits) * smooth(0.003, 0.023, root) * (0.45 + warp)
    }
    out ??= []
    out[0] = smooth(0, 0.009, root)
    out[1] = grove ? bark : smooth(0, 0.009, stone)
    out[2] = lift + relief
    out[3] = relief
    return out
  }
}
