// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { debrisPool } from './pool.js'
export { createFlowView } from './view.js'

const { min, max, floor, sqrt } = Math
const dt = 1 / 60
export function createFlow({
  resolution: n = 96,
  size = 24,
  bed = { at: () => 0 },
  viscosity = 0.18,
  yieldStress = 32,
  friction = 0.035,
  erosion = 0.004,
  deposition = 0.016,
  drying = 0.001,
  channel = false,
  staticBed = false,
  capacity = 4096,
  onImpact,
  onImmersion,
} = {}) {
  if (
    !Number.isInteger(capacity) ||
    capacity < 1 ||
    !Number.isInteger(n) ||
    n < 3 ||
    !(size > 0 && isFinite(size))
  )
    throw new RangeError('Invalid flow grid')
  const cell = size / (n - 1),
    half = size / 2,
    count = n * n
  const array = () => new Float32Array(count)
  const depth = array(),
    solid = array(),
    ground = array(),
    wet = array(),
    block = array()
  const u = array(),
    v = array(),
    flux = new Float32Array(count * 4),
    input = new Float32Array(count * 4)
  const offsets = new Float32Array(count * 4),
    next = new Float32Array(count * 4)
  const sources = [],
    settings = { viscosity, yieldStress, friction, erosion, deposition, drying }
  const stats = { ticks: 0, supplied: 0, discharged: 0 }
  let pending = 0,
    solve
  function index(x, z) {
    return (
      min(n - 1, max(0, Math.round((x + half) / cell))) +
      n * min(n - 1, max(0, Math.round((z + half) / cell)))
    )
  }
  // Capture substrate callbacks before installing an optional contact overlay.
  const baseAt = bed.at.bind(bed),
    baseSample = bed.surfaceAt?.bind(bed)
  function refresh() {
    for (let i = 0; i < count; i++)
      ground[i] = baseAt((i % n) * cell - half, floor(i / n) * cell - half) + solid[i]
  }
  refresh()
  function sample(a, x, z, includeDepth = false) {
    const s = min(n - 1, max(0, (x + half) / cell)),
      t = min(n - 1, max(0, (z + half) / cell))
    const j = min(n - 2, floor(s)),
      k = min(n - 2, floor(t)),
      i = j + n * k
    const f = s - j,
      g = t - k
    // Contact probes use identical weights for substrate and mobile depth.
    const value = (1 - g) * ((1 - f) * a[i] + f * a[i + 1]) + g * ((1 - f) * a[i + n] + f * a[i + n + 1])
    if (!includeDepth) return value
    const h = (1 - g) * ((1 - f) * depth[i] + f * depth[i + 1]) + g * ((1 - f) * depth[i + n] + f * depth[i + n + 1])
    return value + h
  }
  function at(x, z) {
    if (Math.abs(x) > half || Math.abs(z) > half) return baseAt(x, z)
    return sample(ground, x, z, true)
  }
  function surfaceAt(x, z, out = {}) {
    // Start afresh, since a reused result may still hold the previous mud sample.
    out.grip = 0.54
    out.resistance = 0.76
    out.wet = 0
    if (baseSample) baseSample(x, z, out)
    else out.material = out.kind = out.name = 'mud'
    const inside = Math.max(Math.abs(x), Math.abs(z)) <= half
    const h = inside ? sample(depth, x, z) : 0,
      w = inside ? sample(wet, x, z) : 0
    out.height = at(x, z)
    out.flowDepth = h
    out.wet = max(w, out.wet ?? 0)
    if (h > 0) {
      out.material = out.kind = out.name = 'mud'
      out.grip = 0.25
      out.resistance = 0.9
    }
    const normal = out.normal ?? (out.normal = [0, 1, 0]),
      d = cell * 0.25
    const a = at(x - d, z) - at(x + d, z),
      b = at(x, z - d) - at(x, z + d),
      l = Math.hypot(a, 2 * d, b)
    normal[0] = a / l
    normal[1] = (2 * d) / l
    normal[2] = b / l
    return out
  }
  function attach() {
    const prevAt = bed.at,
      prevSample = bed.surfaceAt
    bed.at = at
    bed.surfaceAt = surfaceAt
    return () => {
      if (bed.at === at) bed.at = prevAt
      if (bed.surfaceAt === surfaceAt) {
        if (prevSample) bed.surfaceAt = prevSample
        else delete bed.surfaceAt
      }
    }
  }
  function source(x, z, radius, rate) {
    if (!Number.isFinite(x + z + radius + rate) || radius < 0 || rate < 0)
      throw new RangeError('Invalid source')
    const ids = []
    for (let i = 0; i < count; i++)
      if (Math.hypot((i % n) * cell - half - x, floor(i / n) * cell - half - z) <= radius) ids.push(i)
    if (!ids.length) ids.push(index(x, z))
    const s = { ids, rate }
    sources.push(s)
    return s
  }
  // Outgoing volume per unit area. Bingham shear plus Coulomb resistance.
  function face(i, j) {
    const h = depth[i],
      drop = ground[i] + h + block[i] - ground[j] - depth[j] - block[j]
    const force = 9.81 * h * (drop / cell - settings.friction) - settings.yieldStress / 1650
    if (force <= 0) return 0
    const speed = min(cell / (4 * dt), sqrt(force * 2), (force * h) / (3 * settings.viscosity + 1e-6))
    return min(h * 0.25, drop * 0.24, (h * speed * dt) / cell)
  }
  const supply = array()
  const api = {
    channel,
    supply,
    substrate: (x, z) => sample(ground, x, z),
    attach,
    offsets,
    capacity,
    resolution: n,
    size,
    cell,
    index,
    at,
    surfaceAt,
    depth,
    ground,
    solid,
    wet,
    block,
    u,
    v,
    settings,
    stats,
    source,
    step,
    bindPass(pass) {
      solve = pass
      // A replaced view must not take the current solver with it.
      return () => {
        if (solve === pass) solve = undefined
      }
    },
  }
  const pool = debrisPool(api, capacity, onImpact, onImmersion)
  // Signed unit-width discharge on the east and south faces. Retain
  // momentum between ticks, with Coulomb/yield arrest and viscous drag.
  const faces = new Float32Array(count * 4)
  function transfer(i, j, q) {
    const dh = ground[i] + depth[i] + block[i] - ground[j] - depth[j] - block[j]
    const h = max(
      0,
      min(
        max(depth[i], depth[j]),
        max(ground[i] + depth[i], ground[j] + depth[j]) - max(ground[i], ground[j]),
      ),
    )
    if (h < 0.001) return 0
    const drive = q + (dt * 6 * h * dh) / cell
    const loss = dt * (6 * h * settings.friction + settings.yieldStress / 1650)
    const damp =
      1 +
      dt * ((3 * settings.viscosity) / (h * h) + (0.097 * Math.abs(q)) / (h * h) + 5 * (block[i] + block[j]))
    return (Math.sign(drive) * max(0, Math.abs(drive) - loss)) / damp
  }
  function transport() {
    const ratio = dt / cell
    for (let i = 0; i < count; i++) {
      const p = i * 4
      if (
        depth[i] === 0 &&
        (i + 1 === count || depth[i + 1] === 0) &&
        (i >= count - n || depth[i + n] === 0)
      ) {
        faces[p] = faces[p + 1] = 0
        continue
      }
      faces[p] = (i + 1) % n ? transfer(i, i + 1, faces[p]) : 0
      faces[p + 1] = i < count - n ? transfer(i, i + n, faces[p + 1]) : depth[i] * 2.8
    }
    // A single donor limiter for all four faces prevents negative depths.
    for (let i = 0; i < count; i++) {
      const p = i * 4
      if (!depth[i]) {
        faces[p + 2] = 0
        continue
      }
      const out =
        max(0, faces[p]) +
        max(0, faces[p + 1]) +
        (i ? max(0, -faces[p - 4]) : 0) +
        (i >= n ? max(0, -faces[p - 4 * n + 1]) : 0)
      faces[p + 2] = min(1, depth[i] / (ratio * out + 1e-12))
    }
    for (let i = 0; i < count; i++) {
      const p = i * 4
      faces[p] *= faces[p] < 0 ? faces[p + 6] : faces[p + 2]
      faces[p + 1] *= faces[p + 1] < 0 ? faces[p + 4 * n + 2] : faces[p + 2]
      if (i >= count - n) stats.discharged += faces[p + 1] * cell * dt
    }
    solve?.(input, faces)
    for (let i = 0; i < count; i++) {
      const p = i * 4
      const l = i ? faces[p - 4] : 0,
        r = faces[p],
        a = i >= n ? faces[p - 4 * n + 1] : 0,
        b = faces[p + 1]
      const h = depth[i]
      depth[i] = max(0, h + ratio * (l - r + a - b))
      const inv = 1 / max(0.08, h + depth[i])
      u[i] = (l + r) * inv
      v[i] = (a + b) * inv
      wet[i] = depth[i] > 0.002 ? 1 : max(0, wet[i] - dt * settings.drying * 10)
    }
  }
  function tick() {
    if (!(
      settings.viscosity >= 0 &&
      settings.friction >= 0 &&
      settings.yieldStress >= 0 &&
      settings.erosion >= 0 &&
      settings.deposition >= 0 &&
      settings.drying >= 0 &&
      Number.isFinite(
        settings.viscosity +
          settings.friction +
          settings.yieldStress +
          settings.erosion +
          settings.deposition +
          settings.drying,
      )
    ))
      throw new RangeError('Invalid mud settings')
    if (!staticBed) refresh()
    supply.fill(0)
    for (let k = 0; k < sources.length; k++) {
      const s = sources[k],
        volume = max(0, s.rate) * dt
      stats.supplied += volume
      for (let j = 0; j < s.ids.length; j++) {
        const gain = volume / (s.ids.length * cell * cell)
        supply[s.ids[j]] += gain
        depth[s.ids[j]] += gain
      }
    }
    block.fill(0)
    pool.advance(dt)
    for (let i = 0; i < count; i++) {
      const p = i * 4,
        h = depth[i],
        speed = sqrt(u[i] * u[i] + v[i] * v[i])
      const cut = min(max(0, 0.15 + solid[i]), settings.erosion * dt * max(0, speed - 0.2) * h)
      const settle = min(h, dt * (settings.drying + settings.deposition * h * max(0, 1 - speed * 4)))
      const change = settle - cut
      supply[i] -= change
      solid[i] += change
      ground[i] += change
      depth[i] -= change
      input[p] = depth[i]
      input[p + 1] = ground[i]
      input[p + 2] = block[i]
      input[p + 3] = wet[i]
    }
    // Backtrace material coordinates rather than accumulating velocity at
    // fixed points. Reset only the invisible phase at each half period.
    const t = stats.ticks % 72
    for (let i = 0; i < count; i++) {
      const p = 4 * i
      if (depth[i] < 0.001) {
        next[p] = next[p + 1] = next[p + 2] = next[p + 3] = 0
        continue
      }
      const dx = u[i] * dt,
        dz = v[i] * dt
      const x = max(0, min(n - 1 - 0.00001, (i % n) - dx / cell)),
        z = max(0, min(n - 1 - 0.00001, floor(i / n) - dz / cell))
      const a = floor(x),
        b = floor(z),
        s = x - a,
        w = z - b
      for (let j = 0; j < 4; j++) {
        const k = 4 * (a + b * n) + j
        const l = offsets[k] * (1 - s) + offsets[k + 4] * s
        const r = offsets[k + 4 * n] * (1 - s) + offsets[k + 4 * n + 4] * s
        next[p + j] = t === (j < 2 ? 0 : 36) ? 0 : l * (1 - w) + r * w + (j % 2 ? dz : dx)
      }
    }
    offsets.set(next)
    if (channel) {
      transport()
      stats.ticks++
      return
    }
    solve?.(input)
    for (let i = 0; i < count; i++) {
      const p = i * 4
      flux[p] = i % n ? face(i, i - 1) : 0
      flux[p + 1] = (i + 1) % n ? face(i, i + 1) : 0
      flux[p + 2] = i >= n ? face(i, i - n) : 0
      flux[p + 3] = i < count - n ? face(i, i + n) : 0
    }
    for (let i = 0; i < count; i++) {
      const p = i * 4
      const l = (i % n ? flux[p - 3] : 0) - flux[p],
        r = flux[p + 1] - ((i + 1) % n ? flux[p + 4] : 0)
      const a = (i >= n ? flux[p - 4 * n + 3] : 0) - flux[p + 2],
        b = flux[p + 3] - (i < count - n ? flux[p + 4 * n + 2] : 0)
      depth[i] = max(0, depth[i] + l - r + a - b)
      const scale = (0.5 * cell) / (dt * max(0.02, depth[i]))
      u[i] = (l + r) * scale
      v[i] = (a + b) * scale
      wet[i] = depth[i] > 0.002 ? 1 : max(0, wet[i] - dt * settings.drying * 10)
    }
    stats.ticks++
  }
  function step(seconds = dt) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid duration')
    pending += seconds
    while (pending >= dt - 1e-10) {
      tick()
      pending -= dt
    }
  }
  return Object.assign(api, { add: pool.add, bodies: pool.bodies })
}
