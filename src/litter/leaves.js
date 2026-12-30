// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Coordinates are blade lengths, measured from the petiole. The same
// margin locates the tips of the lateral veins in the pigment field.
export const species = ['beech', 'oak', 'maple', 'birch', 'hornbeam', 'poplar']

const pairs = { beech: 8, oak: 5, birch: 7, hornbeam: 12, poplar: 9 }
const stalk = { beech: .14, oak: .097, birch: .31, hornbeam: .135, poplar: .53 }
const { sin, cos, PI, abs } = Math

export function widthAt(kind, t, side) {
  const s = Math.max(0, sin(PI * t))
  const wave = cos(2 * PI * ((t - .12) * pairs[kind] / .82 + side * .11))
  switch (kind) {
    case 'oak':
      return (.178 + .158 * t) * s ** .38 * (.99 - (.4 + .12 * sin(11 * t + side)) * (.5 - .5 * wave) ** 2)
    case 'birch': // Broad, almost straight shoulders and a long acuminate tip.
      return .54 * (1 - t) ** 1.15 * (1 - (1 - t) ** 6) ** .64 * (1 + .021 * wave)
    case 'poplar':
      return .536 * (1 - t) ** .81 * (1 - (1 - t) ** 8) ** .54
    case 'hornbeam':
      return (.316 - .132 * t) * s ** .65 * (1 + .061 * wave)
    default:
      return (.316 - .083 * t) * s ** .72 * (1 + .027 * wave)
  }
}

export function ribPairs(kind, add) {
  const n = pairs[kind]
  for (const side of [-1, 1]) for (let i = 0; i < n; i++) {
    const tip = .12 + (i - side * .11) * .82 / n
    const width = widthAt(kind, tip, side)
    const start = .026 + .82 * (i / n) ** 1.55 + side * (.008 + .013 * sin(i * 3.2))
    add(start, tip, width * side)
  }
}

// Offset a second rim along the actual, curled sheet normal. Duplicated
// vertices keep the dark cut edge from pulling the blade normals sideways.
export function cutEdge(pos, rgb, uv, index, rim, centre, depth) {
  const start = pos.length / 3
  for (let i = 0; i < rim.length; i++) {
    const p = 3 * rim[i], q = 3 * rim[(i + 1) % rim.length], c = 3 * centre[i]
    const x = pos[q] - pos[p], y = pos[q + 1] - pos[p + 1], z = pos[q + 2] - pos[p + 2]
    const a = pos[c] - pos[p], b = pos[c + 1] - pos[p + 1], d = pos[c + 2] - pos[p + 2]
    const nx = y * d - z * b, ny = z * a - x * d, nz = x * b - y * a
    const k = (ny < 0 ? depth : -depth) / Math.max(1e-8, Math.hypot(nx, ny, nz))
    pos.push(pos[p], pos[p + 1], pos[p + 2], pos[p] + k * nx, pos[p + 1] + k * ny, pos[p + 2] + k * nz)
    const u = 2 * rim[i]
    uv.push(uv[u], uv[u + 1], uv[u], uv[u + 1])
    rgb.push(.85, .72, .54, .39, .28, .18)
    const j = start + i * 2, l = start + (i + 1) % rim.length * 2
    index.push(j, l, l + 1, j, l + 1, j + 1)
  }
}

// A strip either side of the main vein. Extra stations are concentrated
// at the two margins so small teeth need no rows through the whole blade.
export function broadleaf(kind, level, variant, pos, rgb, uv, index) {
  const near = level === 0, oak = kind === 'oak', pleated = kind === 'hornbeam'
  const teeth = kind === 'birch' || pleated, n = pairs[kind]
  const steps = near ? (teeth ? 48 : 36) : level === 1 ? (oak ? 24 : 16) : (oak ? 12 : 8)
  const half = near ? 4 : level === 1 ? 2 : 1, stride = half * 2 + 1
  const curl = variant % 3, torn = variant >= 3, phase = variant * 2.43 + n
  const edge = [[], []], inside = [[], []]
  function point(t, u, tooth = 0) {
    const side = Math.sign(u), f = abs(u)
    const r = sin(PI * t), band = .5 + .5 * cos(t * 11 + phase + side)
    const asymmetry = 1 + .074 * side * sin(phase + 2.8 * t) + .032 * sin(17 * t + phase - side)
    let w = widthAt(kind, t, side) * asymmetry + tooth * r
    // Several contiguous missing arcs and a short tear across the grain.
    if (torn && side) {
      const centre = .32 + .2 * cos(phase + side)
      const bite = (t - centre) / (.038 + .025 * band)
      w *= 1 - (.15 + .21 * band) * Math.sqrt(Math.max(0, 1 - bite * bite))
      w *= 1 - .43 * Math.max(0, 1 - abs(t - .68 - .068 * side) * 55)
    }
    const width = Math.max(.002, w)
    const start = t + (pleated ? .038 * side : .011 * cos(phase) * side) * f * f * (1 - t) ** 2
    const bent = .022 * r * sin(6 * t + phase)
    const turn = ((curl === 2 ? (side === (variant === 2 ? -1 : 1) ? 2.26 : .48) : .24 + curl * .58)
      * (.64 + .48 * band) + .18 * sin(5 * t + side * phase)) * f
    // Integrate an arc across the lamina, preserving length as the rim rolls.
    const z = abs(turn) < .001 ? u * width : u * width * sin(turn) / turn
    const cup = abs(turn) < .001 ? 0 : width * f * (1 - cos(turn)) / turn
    const vein = cos((t - .12 + .15 * (1 - f)) * n * 2 * PI / .82 + side * .69)
    const fold = (pleated ? .012 : .0046) * vein * r * f
    const twist = u * r * (.015 + .011 * curl) * sin(phase + 6 * t)
    const spine = .008 + .011 * cos(6 * t + phase) + .0036 * (1 - f) ** 6
    const lift = .017 * r + .053 * curl * t ** 5 + .024 * (1 - t) ** 6 * band
    const x = start - .5 - (.012 + .024 * curl) * t ** 5
    pos.push(x, spine + lift + fold + cup + twist, bent + z)
    uv.push(t, width * u + .5)
    const c = 1.04 + .073 * sin(17 * t + phase + 4 * u) - .18 * f ** 5
    rgb.push(c, c * (1 - .086 * f), c * (.89 + .12 * r))
    return pos.length / 3 - 1
  }
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    for (let j = -half; j <= half; j++) {
      const p = point(t, j / half)
      if (i && j > -half) {
        const a = p - stride - 1
        index.push(a, a + 1, p, a, p, p - 1)
      }
    }
  }
  if (near) {
    for (let s = 0; s <= 1; s++) {
      const side = s * 2 - 1
      for (let i = 0; i < steps; i++) {
        const a = i * stride + s * 2 * half, b = a + stride
        edge[s].push(a)
        inside[s].push(a - side)
        if (!teeth && kind !== 'poplar') continue
        // Split only the outside triangle. The secondary teeth of birch
        // and hornbeam are much smaller than the primary tips.
        const h = (teeth ? .017 : .009) * (.54 + .46 * sin(i * 43 + phase + side) ** 2)
        const p = point((i + (teeth ? .73 : .55)) / steps, side, h)
        edge[s].push(p)
        inside[s].push(b - side)
        if (s) index.push(a, p, b)
        else index.push(a, b, p)
      }
      edge[s].push(steps * stride + s * 2 * half)
      inside[s].push(edge[s].at(-1) - side)
    }
    cutEdge(pos, rgb, uv, index, edge[0].concat(edge[1].reverse()), inside[0].concat(inside[1].reverse()), .0019)
  }
  if (level === 2) return
  const count = near ? 6 : 2, sides = near ? 5 : 3
  for (let i = 0; i <= count; i++) for (let j = 0; j < sides; j++) {
    const p = pos.length / 3, q = j + 1 === sides ? p - j : p + 1
    const t = i / count, a = j * 2 * PI / sides, w = .007 + .006 * t ** 6
    pos.push(-.5 - t * stalk[kind], pos[3 * half + 1] + .018 * sin(t * PI) + w * cos(a),
      .018 * sin(PI * t) * cos(phase) + w * sin(a))
    uv.push(0, .5)
    rgb.push(.67 + .24 * t, .54, .38)
    if (i) index.push(p - sides, q - sides, p, p, q - sides, q)
  }
}
