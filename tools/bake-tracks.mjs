// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// node --max-old-space-size=3000 tools/bake-tracks.mjs [cart] [barrel] [sledge] [axle] [forest] [lane]
// Builds the loads and scenery of examples/reactive from the development
// dependencies and packs them, so the page itself loads no generator.
// Wagon, cask and sledge come from AlltagJS, rocks from GeoloJS, spruces
// and lane plants from WeedsJS. Logs, lashings, windlass, tyres and dirt are made here.
import { mkdirSync, writeFileSync } from 'node:fs'
import { Color, ExtrudeGeometry, Float32BufferAttribute, BufferGeometry, IcosahedronGeometry, Matrix4, Path, Shape, TorusGeometry, TubeGeometry, CatmullRomCurve3, Vector3 } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { planObject, buildObject } from 'alltagjs'
import { growNeedleTree, needlePixels } from 'weedsjs/conifers'
import { getPlantData } from 'weedsjs/geometry'
import { piece } from 'geolojs'
import { beam, boxUv, clamp, grid, lump, mix, noise, pack, paint, random, rod, skyView, smooth, split, tau, turned } from './track-mesh.mjs'
import { writePng } from './preview-png.mjs'

const out = new URL('../examples/reactive/models/', import.meta.url)
mkdirSync(out, { recursive: true })
const wanted = process.argv.slice(2), want = name => !wanted.length || wanted.includes(name)
const oak = [0x6f5a45, 0x7b6650, 0x655240], iron = 0x39342f
// Mean linear colour of each factor map. Dirt divides by it, so it covers the grain.
const mean = { timber: [0.617, 0.547, 0.459], iron: [0.566, 0.466, 0.406], rubber: [0.708, 0.684, 0.64], stone: [0.627, 0.542, 0.435],
  bark: [0.141, 0.104, 0.08], endgrain: [0.312, 0.226, 0.144], paint: [0.43, 0.103, 0.055], rope: [0.378, 0.282, 0.168], mud: [0.54, 0.525, 0.5], clod: [1, 1, 1] }
const snow = [0.74, 0.8, 0.88], mud = [0.078, 0.055, 0.035], sand = [0.50, 0.335, 0.19], wet = [0.25, 0.145, 0.07]

/** Finishes of the module by slot name. */
const slots = { timber: 'timber', wood: 'timber', endgrain: 'timber', iron: 'iron', steel: 'iron', brass: 'iron', cloth: 'rope' }
function take(kind, options, { drop = () => false } = {}) {
  const object = buildObject(planObject(kind, options)), parts = []
  for (const mesh of object.group.children) {
    const { rig, slot } = mesh.userData
    if (drop(rig, slot)) continue
    const g = mesh.geometry.clone().applyMatrix4(mesh.matrix), { position, normal, uv, color, tint } = g.attributes, c = new BufferGeometry()
    for (const [k, a] of Object.entries({ position, normal, uv })) c.setAttribute(k, new Float32BufferAttribute(Float32Array.from({ length: a.count * a.itemSize }, (_, i) => a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize)), a.itemSize))
    c.setAttribute('color', new Float32BufferAttribute(Float32Array.from({ length: color.count * 3 }, (_, i) => color.getComponent(Math.floor(i / 3), i % 3)), 3))
    c.setIndex(Array.from(g.index.array))
    parts.push({ rig, mat: slots[slot] ?? slot, slot, geometry: c })
  }
  object.dispose()
  return parts
}
/** Connected solid of each vertex. */
function solids(part) {
  const g = part.geometry, p = g.attributes.position, ix = g.index.array, parent = Int32Array.from({ length: p.count }, (_, i) => i), spot = new Map()
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i }, v = new Vector3()
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map(c => Math.round(c * 1e4)).join()
    if (spot.has(key)) parent[find(i)] = find(spot.get(key)); else spot.set(key, i)
  }
  for (let i = 0; i < ix.length; i += 3) { parent[find(ix[i])] = find(ix[i + 1]); parent[find(ix[i + 1])] = find(ix[i + 2]) }
  return Int32Array.from(parent, (_, i) => find(i))
}
/** Drop the solids that contain a vertex the test rejects. */
function prune(part, reject) {
  const { attributes: { position: p }, index } = part.geometry, of = solids(part), bad = new Set(), v = new Vector3()
  for (let i = 0; i < p.count; i++) if (reject(v.fromBufferAttribute(p, i))) bad.add(of[i])
  part.geometry.setIndex(Array.from(index.array).filter((_, i) => !bad.has(of[index.array[i - i % 3]])))
}
/** Run the grain along every stave and head board of a cask lying along X. */
function grainCask(part, y) {
  const { position: p, uv } = part.geometry.attributes, of = solids(part), sets = new Map()
  for (let i = 0; i < p.count; i++) { if (!sets.has(of[i])) sets.set(of[i], []); sets.get(of[i]).push(i) }
  let serial = 0
  for (const set of sets.values()) {
    let my = 0, mz = 0, x0 = Infinity, x1 = -Infinity
    for (const i of set) { my += p.getY(i) / set.length; mz += p.getZ(i) / set.length; x0 = Math.min(x0, p.getX(i)); x1 = Math.max(x1, p.getX(i)) }
    const off = (++serial * 0.618) % 1, off2 = (serial * 0.382) % 1, mid = Math.atan2(mz, my - y), stave = x1 - x0 > 0.5
    let yy = 0, zz = 0, yz = 0
    for (const i of set) { const a = p.getY(i) - my, b = p.getZ(i) - mz; yy += a * a; zz += b * b; yz += a * b }
    const t = 0.5 * Math.atan2(2 * yz, yy - zz)
    for (const i of set) {
      const a = p.getY(i), b = p.getZ(i)
      if (stave) { const d = Math.atan2(b, a - y) - mid, r = Math.hypot(a - y, b); uv.setXY(i, p.getX(i) / 0.64 + off, (Math.atan2(Math.sin(d), Math.cos(d)) * 0.35 + 0.35 - r) / 0.5 + off2) }
      else { const u = (a - my) * Math.cos(t) + (b - mz) * Math.sin(t), v = (b - mz) * Math.cos(t) - (a - my) * Math.sin(t); uv.setXY(i, u / 0.64 + off, (v + p.getX(i) - x0) / 0.5 + off2) }
    }
  }
}
const add = (parts, rig, mat, geometry, colour = 0xffffff) => { for (const g of [geometry].flat()) { if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i)); parts.push({ rig, mat, geometry: paint(g, colour) }) } }

/** Split, shade by sky view and let the weather in. */
function finish(parts, { limit = 0.11, moving = [], weather }) {
  for (const part of parts) part.geometry = split(part.geometry, part.limit ?? limit)
  const fixed = parts.filter(p => !moving.includes(p.rig)), views = new Map()
  const shade = (set, blockers) => skyView(set, blockers).forEach((a, i) => views.set(set[i], a))
  if (fixed.length) shade(fixed, parts)
  // A turning wheel must not carry the shade of the load above it.
  for (const rig of moving) { const set = parts.filter(p => p.rig === rig); if (set.length) shade(set, set) }
  const q = new Vector3(), n = new Vector3()
  for (const part of parts) {
    const { position, normal, color } = part.geometry.attributes, view = views.get(part), m = mean[part.mat]
    for (let i = 0; i < position.count; i++) {
      q.fromBufferAttribute(position, i); n.fromBufferAttribute(normal, i)
      const ao = Math.pow(view[i], moving.includes(part.rig) ? 0.7 : 0.9), c = [color.getX(i), color.getY(i), color.getZ(i)]
      const cover = weather?.(part, q, n, view[i], c) ?? []
      for (const [tone, k] of cover) for (let j = 0; j < 3; j++) c[j] = mix(c[j], part.mat === 'paint' ? Math.min(0.9, tone[j] / m[j]) : tone[j] / m[j], clamp(k))
      color.setXYZ(i, c[0] * ao, c[1] * ao, c[2] * ao)
    }
  }
}
function save(name, parts, pivots = {}, extra = {}) {
  let triangles = 0
  for (const part of parts) {
    const at = pivots[part.rig]
    if (at) part.geometry.translate(-at[0], -at[1], -at[2])
    triangles += part.geometry.index.count / 3
  }
  const data = pack(parts, { ...extra, pivots })
  writeFileSync(new URL(name + '.bin', out), data)
  console.log(name, Math.round(triangles), 'triangles', Math.round(data.length / 1024), 'KB')
}
/** Spruce log along Z with real relief, sawn ends and a few sawn-off boughs. */
function log(parts, rig, [x, y, z], r, length, seed) {
  const rand = random(seed), bow = (rand() - 0.5) * 0.05, a0 = rand() * 6, taper = 0.06 + 0.07 * rand(), around = Math.max(1, Math.round(tau * r / 0.5))
  const centre = t => [x + bow * Math.sin(Math.PI * t), y, z + (t - 0.5) * length]
  const radius = (a, t) => {
    const c = Math.cos(a), s = Math.sin(a)
    return r * (1 + taper * (0.5 - t) + 0.035 * Math.sin(2 * a + a0) + 0.11 * noise(c * 1.6 + seed, s * 1.6, t * length * 1.7, 3) + 0.06 * noise(c * 5 + seed, s * 5, t * length * 7, 4))
  }
  const skin = grid(28, Math.round(length * 11), (u, t) => {
    const a = u * tau, c = centre(t), q = radius(a % tau, t)
    return [c[0] + q * Math.cos(a), c[1] + q * Math.sin(a), c[2], t * length / 0.5 + a0, u * around]
  }, { wrap: true })
  const tone = 0.8 + 0.5 * rand()
  add(parts, rig, 'bark', skin, new Color(tone, tone * 0.97, tone * 0.93))
  for (const e of [0, 1]) {
    const c = centre(e), s = e ? 1 : -1, turn = rand() * 6
    add(parts, rig, 'endgrain', grid(36, 3, (u, v) => {
      const a = u * tau, q = radius(a % tau, e) * v
      return [c[0] + q * Math.cos(a), c[1] + q * Math.sin(a), c[2] + s * 0.004 * (1 - v), 0.5 + 0.475 * v * Math.cos(a + turn), 0.5 + 0.475 * v * Math.sin(a + turn)]
    }, { flip: !!e, wrap: true }), new Color(1, 1, 1).multiplyScalar(0.82 + 0.3 * rand()))
  }
  for (let k = 0; k < 3; k++) {
    const t = 0.15 + 0.7 * rand(), a = rand() * tau, c = centre(t), q = radius(a, t), w = 0.013 + 0.012 * rand(), d = [Math.cos(a), Math.sin(a), 0.35]
    const at = f => [c[0] + d[0] * f, c[1] + d[1] * f, c[2] + d[2] * (f - q)]
    add(parts, rig, 'bark', rod(at(q * 0.86), at(q + 0.022 + 0.02 * rand()), w * 1.35, { r2: w, n: 10 }), 0xd8c8b8)
  }
  return { centre, radius, length }
}
/** Lashing around points in a plane. */
function rope(points, r, { closed = false, n = 9, steps = points.length * 5 } = {}) {
  const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)), closed, 'centripetal'), g = new TubeGeometry(curve, steps, r, n, closed), uv = g.attributes.uv, l = curve.getLength()
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * l / (r * 7))
  return g
}
function hull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = list => {
    const h = []
    for (const q of list) { while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (q[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (q[0] - h.at(-2)[0]) <= 0) h.pop(); h.push(q) }
    return h
  }
  return [...half(p).slice(0, -1), ...half(p.reverse()).slice(0, -1)]
}
function rock(seed, size, segments, kind = 'talus', stone = 'sandstone', rough = 1) {
  const s = piece({ seed, kind, rock: stone, size, segments, weathering: 0.45 }), g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(Float32Array.from(s.positions), 3)); g.setIndex(Array.from(s.indices))
  const welded = mergeVertices(g, 1e-4); welded.computeVertexNormals()
  const { position: p, normal: n } = welded.attributes, v = new Vector3(), m = new Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); m.fromBufferAttribute(n, i)
    const ledge = Math.abs((v.y * 7 + noise(v.x * 2, v.y, v.z * 2, seed) * 2.2) % 1)
    v.addScaledVector(m, rough * (0.06 * noise(v.x * 4.5, v.y * 6, v.z * 4.5, seed) + 0.026 * noise(v.x * 15, v.y * 21, v.z * 15, seed + 1) - 0.010 * smooth(0.86, 1, ledge)))
    p.setXYZ(i, v.x, v.y, v.z)
  }
  welded.computeVertexNormals()
  return boxUv(welded, 0.9)
}

if (want('cart')) {
  const parts = take('ladderWagon', { seed: 21, style: { wear: 0.5 }, measures: { bar: 2.25 } }, { drop: rig => rig === 'load' })
  for (const p of parts) if (p.slot === 'endgrain') p.mat = 'timber'
  // Drop the logs between the ladders, heaviest first, and let them settle.
  const rand = random(5), logs = Array.from({ length: 10 }, (_, i) => ({ r: 0.158 - i * 0.005 + 0.012 * rand(), x: (i % 4 - 1.5) * 0.24 + 0.02 * rand(), y: 0.92 + Math.floor(i / 4) * 0.27 }))
  const wall = y => mix(0.455, 0.80, clamp((y - 0.75) / 0.67))
  for (let n = 0; n < 4000; n++) {
    for (const l of logs) { l.y = Math.max(l.y - 0.0012, 0.722 + l.r); const w = wall(l.y) - l.r * 0.98; l.x = clamp(l.x * 0.9998, -w, w) }
    for (const a of logs) for (const b of logs) if (a !== b) {
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), gap = (a.r + b.r) * 1.01 - d
      if (gap > 0) { const k = gap / d / 2; a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k }
    }
  }
  const load = logs.map((l, i) => ({ ...l, ...log(parts, 'fixed', [l.x, l.y, -0.05 + 0.28 * (rand() - 0.5)], l.r, 3.35 + 0.3 * rand(), 40 + i * 7) }))
  // Two lashings run over the pile and down to the top rails.
  const lash = z => {
    const ring = load.flatMap(l => Array.from({ length: 24 }, (_, k) => { const a = k / 24 * tau, c = l.centre(clamp(z / l.length + 0.5)), q = l.radius(a, clamp(z / l.length + 0.5)) + 0.013; return [c[0] + q * Math.cos(a), c[1] + q * Math.sin(a)] }))
    const rail = [0.835, 1.372], over = hull([...ring, rail, [-rail[0], rail[1]]]).filter(p => p[1] >= rail[1] - 0.001).sort((a, b) => b[0] - a[0])
    return over.map(p => [p[0], p[1], z])
  }
  for (const z of [-0.78, 0.66]) {
    add(parts, 'fixed', 'rope', rope(lash(z), 0.012, { steps: 90 }))
    for (const s of [-1, 1]) for (const k of [-1, 0, 1]) add(parts, 'fixed', 'rope', rope(Array.from({ length: 9 }, (_, i) => { const a = i / 9 * tau; return [s * 0.858 + 0.049 * Math.cos(a), 1.42 + 0.049 * Math.sin(a), z + k * 0.024 + 0.006 * Math.sin(a)] }), 0.011, { closed: true, steps: 28, n: 7 }))
  }
  // Snow lies where nothing shelters a log, and breaks off towards the sides.
  for (const [i, l] of load.entries()) {
    const cover = (x, y) => load.some((o, j) => j !== i && o.y > y && Math.abs(o.x - x) < o.r * 1.04)
    add(parts, 'fixed', 'clod', grid(16, 60, (u, t) => {
      const a = Math.PI / 2 + (0.5 - u) * 2.5, f = 0.012 + 0.976 * t, c = l.centre(f), q = l.radius((a + tau) % tau, f), x = c[0] + q * Math.cos(a), y = c[1] + q * Math.sin(a), z = c[2]
      const edge = smooth(0, 0.16, Math.min(u, 1 - u)) * smooth(0, 0.02, Math.min(t, 1 - t)), gate = smooth(-0.17, 0.10, noise(x * 3.1 + i, y * 2, z * 2.3, 9) + 0.10 - 0.55 * (1 - Math.sin(a)) + 0.3 * noise(x * 14, y * 14, z * 14, 2))
      const depth = (cover(x, y) ? 0 : 1) * edge * gate * (0.034 + 0.03 * noise(x * 5, 2, z * 5, 6)) * Math.sin(a) - 0.008
      return [x + 0.35 * depth * Math.cos(a), y + depth, z, z * 1.6, u]
    }, { flip: true }), new Color(...snow))
  }
  const ridge = (at, r, seed, n) => grid(8, n, (u, t) => {
    const a = (0.5 - u) * 2.3, [x, y, z] = at(t), g = smooth(-0.12, 0.1, noise(z * 4 + seed, x * 4, seed, 3)) * smooth(0, 0.3, Math.min(u, 1 - u)) * smooth(0, 0.03, Math.min(t, 1 - t)), d = 0.021 * g - 0.006
    return [x + (r + d) * Math.sin(a), y + (r + d * 1.3) * Math.cos(a), z, z * 1.6, u]
  }, { flip: true })
  for (const s of [-1, 1]) add(parts, 'fixed', 'clod', ridge(t => [s * 0.86, 1.42, mix(-1.6, 1.6, t)], 0.033, s + 5, 90), new Color(...snow))
  add(parts, 'steer', 'clod', ridge(t => [0, mix(0.475, 0.512, t), mix(1.1, 2.1, t)], 0.040, 9, 40), new Color(...snow))
  // Packed snow clings to the felloes beside the tyre.
  const at = { rear: [0.52, -0.95], front: [0.42, 0.95] }
  for (const [rig, [R, z]] of Object.entries(at)) for (const s of [-1, 1]) for (let k = 0; k < 64; k++) {
    const a = rand() * tau, r = R - 0.016 - 0.07 * rand() ** 1.5, side = rand() < 0.6 ? 1 : -1, x = s * 0.7 + side * 0.035, w = 0.006 + 0.016 * rand() ** 2
    add(parts, rig, 'clod', lump([x, R + r * Math.cos(a), z + r * Math.sin(a)], [side, 0.15 * Math.cos(a), 0.15 * Math.sin(a)], [w * 1.5, w * 0.45, w], k + R * 100), new Color(...snow))
  }
  for (const p of parts) if (p.mat === 'clod') p.limit = 9
  finish(parts, { moving: ['rear', 'front'], weather(part, q, n, sky) {
    if (part.mat === 'clod') return
    const g = noise(q.x * 9, q.y * 9, q.z * 9, 8) + 0.5 * noise(q.x * 31, q.y * 31, q.z * 31, 4)
    if (at[part.rig]) {
      const [R, z] = at[part.rig], r = Math.hypot(q.y - R, q.z - z) / R
      if (part.mat === 'iron' && r > 0.95) return [[[0.05, 0.047, 0.045], 0.45]]
      return [[snow, smooth(0.70, 0.97, r + 0.22 * g) * 0.62], [[0.08, 0.055, 0.04], 0.15]]
    }
    return [[snow, smooth(0.35, 0.95, n.y) * smooth(0.4, 0.8, sky) * smooth(-0.12, 0.2, g) * 0.85]]
  } })
  save('cart', parts, { rear: [0, 0.52, -0.95], front: [0, 0.42, 0.95], steer: [0, 0.42, 0.95] })
}

if (want('barrel')) {
  const parts = take('wineBarrel', { seed: 4, style: { wear: 0.45 } })
  for (const p of parts) {
    prune(p, v => Math.hypot(v.x, v.y - 0.35) > 0.3585 && v.y < 0.6)
    // Heavy forged hoops: lift the iron 5 mm further off the staves.
    const { position, normal } = p.geometry.attributes
    if (p.mat === 'iron') for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i) - 0.35, r = Math.hypot(x, y)
      if (Math.abs(normal.getZ(i)) < 0.5 && (normal.getX(i) * x + normal.getY(i) * y) > 0) { const k = (r + 0.005) / r; position.setXY(i, x * k, 0.35 + y * k) }
    }
    p.geometry.translate(0, -0.35, 0).rotateY(Math.PI / 2).translate(0, 0.35, 0)
    if (p.mat === 'timber') grainCask(p, 0.35)
    else if (p.mat === 'iron') p.geometry = boxUv(p.geometry, 0.64)
  }
  // The linen of the bung would be crushed while rolling. Drive it flush.
  for (const p of parts) if (p.rig === 'bung') { p.rig = 'fixed'; p.geometry.translate(0, -0.029, 0) }
  // Mud clings to the belly and packs up against the iron. One sheet of
  // varying thickness covers the cask, and only its raised part remains.
  const wall = x => 0.285 + 0.065 * (1 - (x / 0.475) ** 2), hoops = [0.17, 0.35, 0.445]
  const edge = x => Math.min(...hoops.map(h => Math.abs(Math.abs(x) - h)))
  // Shake the vertices of the sheet, so its grid cannot show as a weave.
  const nu = 300, nv = 144, at = (i, j) => {
    const k = i % nu, inner = j > 0 && j < nv ? 0.7 : 0
    return [(k + inner * noise(k * 7.3, j * 5.1, 1, 51)) / nu * tau, ((j + inner * noise(k * 6.1, j * 7.7, 2, 52)) / nv - 0.5) * 0.945]
  }
  const thick = (i, j) => {
    const [a, x] = at(i, j), c = Math.cos(a), t = Math.sin(a)
    const big = noise(x * 3.1, c * 1.5, t * 1.5, 21), mid = noise(x * 9, c * 4.2, t * 4.2, 22), fine = noise(x * 23, c * 9, t * 9, 23), smear = noise(x * 34, c * 2.1, t * 2.1, 24)
    return 0.95 * big + 0.85 * mid + 0.42 * fine + 0.38 * smear + 0.34 * smooth(0.055, 0.02, edge(x)) + 0.13 * smooth(0.4, 0.1, Math.abs(x)) - 0.50
  }
  // Lumps of every size in some places, thin wiped smears in others.
  const heap = (a, x) => {
    const c = Math.cos(a), t = Math.sin(a), lumps = smooth(-0.15, 0.3, noise(x * 5, c * 2.2, t * 2.2, 25))
    const clot = Math.abs(noise(x * 17, c * 6.3, t * 6.3, 26)) + 0.5 * Math.abs(noise(x * 31, c * 11, t * 11, 27))
    return 0.0035 + lumps * (0.003 + 0.017 * clot) + 0.0022 * noise(x * 36, c * 2.4, t * 2.4, 28)
  }
  const coat = grid(nu, nv, (u, v) => {
    const i = Math.round(u * nu), j = Math.round(v * nv), [a, x] = at(i, j), k = thick(i, j)
    const r = wall(x) + 0.0125 * smooth(0.026, 0.019, edge(x)) + (k < 0 ? Math.max(-0.014, k * 0.06) : (1 - Math.exp(-k * 4)) * heap(a, x))
    return [x, 0.35 + r * Math.cos(a), r * Math.sin(a), x / 0.5, u * 4]
  }, { wrap: true })
  coat.setIndex(Array.from(coat.index.array).filter((_, n, all) => {
    const f = n - n % 3
    return [0, 1, 2].some(e => { const v = all[f + e]; return thick(v % (nu + 1), Math.floor(v / (nu + 1))) > -0.02 })
  }))
  const probe = [0, 1, 2].map(e => new Vector3().fromBufferAttribute(coat.attributes.position, coat.index.array[e]))
  const facing = probe[1].clone().sub(probe[0]).cross(probe[2].clone().sub(probe[0])).dot(probe[0].clone().setX(0).add(new Vector3(0, -0.35, 0)))
  if (facing < 0) {
    const ix = coat.index.array, n = coat.attributes.normal
    for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]
    for (let i = 0; i < n.array.length; i++) n.array[i] *= -1
  }
  add(parts, 'fixed', 'mud', coat)
  const rand = random(8)
  for (let k = 0; k < 150; k++) {
    const h = hoops[Math.floor(rand() * 3)], side = rand() < 0.5 ? -1 : 1, a = rand() * tau, x = side * (h + (rand() < 0.5 ? -1 : 1) * (0.021 + 0.012 * rand())), w = 0.005 + 0.019 * rand() ** 3, r = wall(x) + 0.001
    add(parts, 'fixed', 'mud', lump([x, 0.35 + r * Math.cos(a), r * Math.sin(a)], [0, Math.cos(a), Math.sin(a)], [w * (0.8 + 0.8 * rand()), w * (0.4 + 0.3 * rand()), w * (0.8 + 0.7 * rand())], k))
  }
  for (const p of parts) { p.rig = 'roll'; if (p.mat === 'mud') p.limit = 9 }
  finish(parts, { limit: 0.07, moving: ['roll'], weather(part, q, n, sky, c) {
    if (part.mat === 'mud') {
      // Thin smears dry light, thick ones stay dark and wet.
      const dry = smooth(0.18, 0.82, 0.5 + 1.1 * noise(q.x * 4.3, q.y * 4.3, q.z * 4.3, 31) + 0.5 * noise(q.x * 13, q.y * 13, q.z * 13, 33) + 0.22 * noise(q.x * 29, q.y * 29, q.z * 29, 32))
      for (let j = 0; j < 3; j++) c[j] = mix([0.030, 0.0195, 0.0115][j], [0.142, 0.101, 0.064][j], dry) / mean.mud[j]
      return
    }
    const a = Math.atan2(q.z, q.y - 0.35), r = Math.hypot(q.y - 0.35, q.z), g = noise(q.x * 7, q.y * 7, q.z * 7, 8) + 0.55 * noise(q.x * 24, q.y * 24, q.z * 24, 4)
    const worn = smooth(0.43, 0.30, Math.abs(q.x) + 0.12 * g), patch = 0.5 + 0.5 * Math.sin(a * 2 + 1 + 2 * g)
    if (Math.abs(n.x) > 0.7) return [[mud, smooth(0.15, 0.33, r + 0.25 * g) * 0.75]]
    return [[[0.12, 0.085, 0.055], part.mat === 'timber' ? 0.22 : 0.2], [mud, worn * smooth(-0.25, 0.28, g + 0.30 * patch) * (part.mat === 'iron' ? 0.55 : 0.86)]]
  } })
  save('barrel', parts, { roll: [0, 0.35, 0] })
}

if (want('sledge')) {
  const parts = take('stoneSledge', { seed: 9, style: { wear: 0.4 } }, { drop: (rig, slot) => slot === 'clay' || slot === 'cloth' || slot === 'steel' || slot === 'iron' })
  const top = 0.231, block = rock(31, [0.98, 0.66, 1.16], 32, 'talus', 'sandstone', 0.85)
  block.computeBoundingBox(); block.translate(0, top - block.boundingBox.min.y - 0.035, -0.12)
  { const p = block.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, Math.max(top + 0.002, p.getY(i))); block.computeVertexNormals() }
  add(parts, 'fixed', 'stone', block, new Color(0.60, 0.56, 0.50))
  // Two lashings over the crossbeams. Each is one loop of rope, drawn tight
  // over the true section of the stone to an iron ring at each end of the beam.
  const P = block.attributes.position, I = block.index.array, r = 0.0125
  const section = z => {
    const cut = []
    for (let i = 0; i < I.length; i += 3) for (let e = 0; e < 3; e++) {
      const a = I[i + e], b = I[i + (e + 1) % 3], za = P.getZ(a) - z, zb = P.getZ(b) - z
      if (za * zb > 0 || za === zb) continue
      const t = za / (za - zb)
      cut.push([mix(P.getX(a), P.getX(b), t), mix(P.getY(a), P.getY(b), t)])
    }
    return cut
  }
  for (const z of [-0.37, 0.11]) {
    const ends = [[-0.480, 0.245], [0.480, 0.245]]
    const strands = [-1, 1].map(side => {
      const points = section(z + side * (r + 0.001)).filter(p => p[1] > ends[0][1] + 0.03)
      const round = points.flatMap(([x, y]) => Array.from({ length: 14 }, (_, i) => [x + r * 0.92 * Math.cos(i / 14 * tau), y + r * 0.92 * Math.sin(i / 14 * tau)]))
      const loop = hull([...round, ...ends]), at = ends.map(([x, y]) => loop.findIndex(p => p[0] === x && p[1] === y))
      // The hull runs anticlockwise from the left end below the stone to the
      // right one, and back over the top. Keep the way over the top.
      const over = []
      for (let i = at[1]; ; i = (i + 1) % loop.length) { over.push(loop[i]); if (i === at[0]) break }
      const path = []
      for (let i = 0; i + 1 < over.length; i++) {
        const [a, b] = [over[i], over[i + 1]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.02))
        for (let k = 0; k < n; k++) path.push([mix(a[0], b[0], k / n), mix(a[1], b[1], k / n), z + side * (r + 0.001)])
      }
      return [...path, [...over.at(-1), z + side * (r + 0.001)]]
    })
    // The rings are the lowest points, so both always lie on the hull.
    const turn = ([x, y]) => [x, y - 0.014, z]
    add(parts, 'fixed', 'rope', rope([turn(ends[1]), ...strands[1], turn(ends[0]), ...strands[0].reverse()], r, { closed: true, steps: 300 }))
    for (const [e, [x, y]] of ends.entries()) {
      // Three tight turns hold both strands together above the ring.
      const way = strands[1].toSorted((p, q) => Math.abs(Math.hypot(p[0] - x, p[1] - y) - 0.08) - Math.abs(Math.hypot(q[0] - x, q[1] - y) - 0.08))[0]
      const d = new Vector3(way[0] - x, way[1] - y, 0).normalize()
      for (let k = 0; k < 3; k++) add(parts, 'fixed', 'rope', new TorusGeometry(0.0285, 0.0105, 8, 22).scale(0.72, 1, 1).rotateX(Math.PI / 2).rotateZ(Math.atan2(-d.x, d.y)).translate(x + d.x * (0.034 + 0.02 * k), y + d.y * (0.034 + 0.02 * k), z), 0xffffff)
      const tail = new Vector3((e ? 1 : -1) * 0.022, 0.05, 0.03)
      add(parts, 'fixed', 'rope', rope([[x + d.x * 0.05, y + d.y * 0.05, z + 0.02], [x + tail.x, y + 0.03, z + 0.045], [x + tail.x * 1.7, y - 0.012, z + 0.056], [x + tail.x * 1.9, y - 0.05, z + 0.05]], 0.0105, { steps: 14 }))
      add(parts, 'fixed', 'iron', new TorusGeometry(0.031, 0.007, 10, 26).translate(x, y - 0.033, z), iron)
      add(parts, 'fixed', 'iron', beam([x * 0.94, 0.181, z], [x * 1.022, 0.181, z], 0.022, 0.022, { cut: 0.004, side: [0, 1, 0] }), iron)
    }
  }
  // Rear draw bar with a shackle for the lowering rope.
  add(parts, 'fixed', 'timber', beam([-0.5, 0.245, -0.99], [0.5, 0.245, -0.99], 0.11, 0.10, { side: [0, 1, 0] }), oak[0])
  for (const s of [-1, 1]) add(parts, 'fixed', 'iron', beam([s * 0.38, 0.145, -0.99], [s * 0.38, 0.312, -0.99], 0.050, 0.122, { cut: 0.004 }), iron)
  add(parts, 'fixed', 'iron', turned([[-0.05, 0.06], [-0.05, 0.081], [0.05, 0.081], [0.05, 0.06]], { n: 24 }).map(g => g.translate(0, 0.245, -0.99)), iron)
  add(parts, 'fixed', 'iron', new TorusGeometry(0.046, 0.011, 10, 28).rotateY(Math.PI / 2).translate(0, 0.245, -1.092), iron)
  for (const k of [0, 1, 2]) add(parts, 'fixed', 'rope', new TorusGeometry(0.030, 0.0125, 8, 20).translate(0, 0.245, -1.145 - k * 0.022), 0xffffff)
  add(parts, 'fixed', 'rope', rope(Array.from({ length: 10 }, (_, i) => { const a = i / 10 * tau; return [0.02 * Math.sin(a), 0.245 + 0.019 * Math.sin(a), -1.118 + 0.032 * Math.cos(a)] }), 0.014, { closed: true, steps: 30 }))
  finish(parts, { limit: 0.1, weather(part, q, n, sky, c) {
    const g = noise(q.x * 8, q.y * 8, q.z * 8, 8) + 0.5 * noise(q.x * 27, q.y * 27, q.z * 27, 4)
    const lie = smooth(0.45, 0.95, n.y) * smooth(-0.05, 0.25, g + (part.mat === 'stone' ? -0.10 : 0.12)) * 0.75, low = smooth(0.17, 0.02, q.y + 0.10 * g) * 0.7
    if (part.mat === 'stone') { const k = 0.82 + 0.45 * noise(q.x * 2.2, q.y * 3, q.z * 2.2, 3); for (let j = 0; j < 3; j++) c[j] *= k }
    return [[sand, Math.max(lie, low)]]
  } })
  save('sledge', parts, {}, { eye: [0, 0.245, -1.2] })

  // Braked windlass on a staked frame. The drum turns as the rope runs out.
  const w = [], R = 0.155, H = 0.66
  for (const s of [-1, 1]) {
    add(w, 'frame', 'timber', beam([s * 0.72, 0.07, -0.78], [s * 0.72, 0.07, 0.95], 0.16, 0.16, { side: [1, 0, 0], cut: 0.012 }), oak[1])
    add(w, 'frame', 'timber', beam([s * 0.72, 0.14, 0], [s * 0.72, H + 0.25, 0], 0.15, 0.17, { side: [1, 0, 0], cut: 0.012 }), oak[0])
    add(w, 'frame', 'timber', beam([s * 0.72, 0.13, 0.80], [s * 0.72, H + 0.10, 0.07], 0.10, 0.12, { side: [1, 0, 0], cut: 0.01 }), oak[2])
    add(w, 'frame', 'timber', beam([s * 0.72, 0.13, -0.62], [s * 0.72, 0.52, -0.07], 0.10, 0.11, { side: [1, 0, 0], cut: 0.01 }), oak[1])
    add(w, 'frame', 'iron', beam([s * 0.72, H + 0.115, -0.1], [s * 0.72, H + 0.115, 0.1], 0.17, 0.014, { cut: 0.003, side: [1, 0, 0] }), iron)
    for (const z of [-0.5, 0.6]) add(w, 'frame', 'timber', rod([s * 0.86, 0.34, z], [s * 0.83, -0.35, z], 0.034, { n: 12 }), oak[2])
    for (const z of [-0.07, 0.07]) add(w, 'frame', 'iron', rod([s * 0.79, 0.24, z], [s * 0.812, 0.24, z], 0.018, { n: 10 }), iron)
  }
  for (const z of [-0.66, 0.84]) add(w, 'frame', 'timber', beam([-0.95, 0.19, z], [0.95, 0.19, z], 0.13, 0.11, { side: [0, 1, 0], cut: 0.01 }), oak[0])
  add(w, 'drum', 'timber', turned([[-0.80, 0], [-0.80, 0.060], [-0.645, 0.060], [-0.645, R + 0.05], [-0.60, R + 0.05], [-0.59, R], [0.44, R], [0.45, R + 0.05], [0.49, R + 0.05], [0.49, 0.125], [0.645, 0.118], [0.645, 0.060], [0.80, 0.060], [0.80, 0]], { n: 40 }).map(g => g.translate(0, H, 0)), oak[1])
  for (const x of [-0.53, 0.38]) add(w, 'drum', 'iron', turned([[x - 0.02, R - 0.01], [x - 0.02, R + 0.006], [x + 0.02, R + 0.006], [x + 0.02, R - 0.01]], { n: 40 }).map(g => g.translate(0, H, 0)), iron)
  // Ratchet beside the drum and two bars through its head.
  const teeth = new Shape()
  for (let i = 0; i < 18; i++) { const a = i / 18 * tau, b = (i + 0.96) / 18 * tau; if (!i) teeth.moveTo(0.19, 0); teeth.lineTo(0.155 * Math.cos(a), 0.155 * Math.sin(a)); teeth.lineTo(0.196 * Math.cos(b), 0.196 * Math.sin(b)) }
  const ratchet = new ExtrudeGeometry(teeth, { depth: 0.03, bevelEnabled: false }).rotateY(Math.PI / 2).translate(0.515, H, 0), ru = ratchet.attributes.uv
  for (let i = 0; i < ru.count; i++) ru.setXY(i, ru.getX(i) / 0.64, ru.getY(i) / 0.64)
  add(w, 'drum', 'iron', ratchet, iron)
  for (const [a, x] of [[0.4, 0.575], [0.4 + Math.PI / 2, 0.61]]) { const d = [0, Math.cos(a), Math.sin(a)]; add(w, 'drum', 'timber', rod([x, H - d[1] * 0.55, -d[2] * 0.55], [x, H + d[1] * 0.55, d[2] * 0.55], 0.021, { n: 12 }), oak[1]) }
  add(w, 'frame', 'iron', beam([0.53, H + 0.27, -0.17], [0.53, H + 0.135, -0.135], 0.028, 0.04, { side: [1, 0, 0] }), iron)
  add(w, 'frame', 'iron', rod([0.53, H + 0.255, -0.165], [0.70, H + 0.20, -0.07], 0.014, { n: 10 }), iron)
  // Turns left on the drum. The running end leaves below, towards the slope.
  const turns = 17, wrap = Array.from({ length: turns * 16 + 1 }, (_, i) => { const a = i / 16 * tau, x = mix(-0.56, 0, i / (turns * 16)); return [x, H - (R + 0.014) * Math.cos(a), (R + 0.014) * Math.sin(a)] })
  add(w, 'drum', 'rope', rope(wrap, 0.0155, { steps: turns * 30, n: 8 }))
  finish(w, { limit: 0.19, moving: ['drum'], weather(part, q, n) {
    const g = noise(q.x * 6, q.y * 6, q.z * 6, 8) + 0.5 * noise(q.x * 27, q.y * 27, q.z * 27, 4)
    if (part.rig === 'drum') return [[sand, 0.10]]
    return [[sand, Math.max(smooth(0.22, 0, q.y + 0.1 * g) * 0.8, smooth(0.6, 0.95, n.y) * smooth(-0.05, 0.25, g) * 0.6)]]
  } })
  save('windlass', w, { drum: [0, H, 0] }, { radius: R + 0.014 })
}

if (want('axle')) {
  // Traction tyres on steel discs. Pitch and slant repeat the field's tyre stamp.
  const parts = [], blocks = 32, R = blocks / 49.5, W = 0.30, track = 0.62, rand = random(3)
  const carcass = [[-0.095, 0.335], [-0.118, 0.345], [-0.140, 0.385], [-0.152, 0.44], [-0.150, 0.50], [-0.140, 0.555], [-0.122, 0.592], [-0.085, 0.607], [-0.04, 0.612]]
  const tyre = [...carcass, ...carcass.slice().reverse().map(([x, r]) => [-x, r])]
  const crown = x => 0.6125 - 0.0052 * (x / 0.085) ** 2
  // Radius of the carcass beyond the shoulder.
  const side3 = ax => { const i = Math.max(1, carcass.findLastIndex(([x]) => -x >= ax)), rows = carcass.slice(3).reverse(); for (let k = 1; k < rows.length; k++) if (-rows[k][0] >= ax) { const [x0, r0] = rows[k - 1], [x1, r1] = rows[k]; return mix(r0, r1, (ax + x0) / (x0 - x1)) } return carcass[i][1] }
  const wheel = side => {
    const list = [], put = (mat, g, c) => add(list, side < 0 ? 'left' : 'right', mat, g, c)
    put('rubber', turned(tyre, { n: 96, tile: 0.4, crease: 2 }), 0x24221f)
    // Raised ribs on the side wall, and the seam of the mould.
    for (const s of [-1, 1]) for (const [x, r, h] of [[0.1335, 0.372, 0.0045], [0.1515, 0.452, 0.004], [0.1455, 0.535, 0.005]]) put('rubber', new TorusGeometry(r, h, 6, 96).rotateY(Math.PI / 2).translate(s * x, 0, 0), 0x211f1c)
    for (const s of [-1, 1]) for (let k = 0; k < blocks; k++) {
      // u runs from the middle over the shoulder, v from flank to flank.
      const nu = 12, prof = [[-0.040, 0], [-0.031, 0.5], [-0.0235, 0.93], [-0.018, 1], [0.018, 1], [0.0235, 0.93], [0.031, 0.5], [0.040, 0]]
      const at = (i, j) => {
        const u = i / nu, x = s * (0.004 + u * 0.1455), ax = Math.abs(x), t = ax <= W / 2 ? 0 : (ax - W / 2) / 0.012
        const base = ax < 0.085 ? crown(ax) : side3(ax) - 0.004
        const [w, h] = prof[j], over = smooth(0.118, 0.162, ax), r = mix(base - 0.006, R - 0.046 * over ** 2 - 0.018 * clamp(t), h)
        const a = (k * 2 + 0.5) * Math.PI / blocks + (ax * 0.72 - (s > 0 ? 0.021 : 0) - w * (1 + 0.25 * u)) / R
        return [x, -r * Math.cos(a), r * Math.sin(a)]
      }
      const g = grid(nu, prof.length - 1, (u, v) => { const q = at(Math.round(u * nu), Math.round(v * (prof.length - 1))); return [...q, u * 0.4 + k * 0.37, v * 0.35] }, { flip: s > 0 })
      // Flat-shaded steps between the flank, its bevel and the crown.
      const sharp = g.toNonIndexed(); sharp.computeVertexNormals(); put('rubber', mergeVertices(sharp, 1e-4), k % 7 ? 0x292724 : 0x2e2b27)
      for (const e of [0, nu]) put('rubber', grid(prof.length - 1, 1, (u, v) => { const j = Math.round(u * (prof.length - 1)), q = at(e, j), m = at(e, 0), n = at(e, 7); return [...q.map((c, i) => mix(mix(m[i], n[i], u), c, v)), u * 0.2, v * 0.1] }, { flip: (e > 0) === (s > 0) }), 0x262421)
    }
    // Rolled rim, dished disc with five windows, hub and wheel bolts.
    put('paint', turned([[-0.118, 0.350], [-0.126, 0.344], [-0.118, 0.333], [-0.085, 0.327], [-0.060, 0.300], [0.050, 0.300], [0.085, 0.327], [0.118, 0.333], [0.126, 0.344], [0.118, 0.350]], { n: 72, crease: 0.9 }), 0xffffff)
    put('paint', turned([[0.118, 0.333], [0.085, 0.322], [0.052, 0.294], [-0.060, 0.294], [-0.085, 0.322], [-0.118, 0.333]], { n: 72, crease: 0.9 }), 0xd8d0c8)
    const disc = new Shape().absarc(0, 0, 0.297, 0, tau)
    for (let k = 0; k < 5; k++) { const h = new Path(), a = (k + 0.5) / 5 * tau; h.absellipse(0.212 * Math.cos(a), 0.212 * Math.sin(a), 0.062, 0.031, 0, tau, false, a + Math.PI / 2); disc.holes.push(h) }
    const plate = new ExtrudeGeometry(disc, { depth: 0.007, curveSegments: 28, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2 })
    let fine = split(mergeVertices(plate, 1e-5), 0.06)
    { const p = fine.attributes.position, uv = fine.attributes.uv; for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i)); uv.setXY(i, p.getX(i) / 0.64, p.getY(i) / 0.64); p.setZ(i, p.getZ(i) + 0.052 * smooth(0.125, 0.19, r) - 0.040 * smooth(0.235, 0.297, r)) }
      const bare = fine.toNonIndexed(); bare.deleteAttribute('normal'); fine = mergeVertices(bare, 1e-5); fine.computeVertexNormals() }
    put('paint', side > 0 ? fine.rotateY(Math.PI / 2) : fine.rotateY(-Math.PI / 2), 0xffffff)
    const X = x => side * x
    put('paint', turned([[0.006, 0.118], [0.022, 0.112], [0.030, 0.078], [0.085, 0.070], [0.096, 0.058], [0.098, 0]].map(([x, r]) => [X(x), r]).sort((a, b) => a[0] - b[0]), { n: 40, crease: 0.35 }), 0xc8c0b8)
    for (let k = 0; k < 6; k++) { const a = k / 6 * tau, y = 0.096 * Math.cos(a), z = 0.096 * Math.sin(a); put('iron', rod([X(0.008), y, z], [X(0.040), y, z], 0.0155, { n: 6 }), 0x6a625a); put('iron', rod([X(0.030), y, z], [X(0.056), y, z], 0.0085, { n: 10 }), 0x5a5048) }
    put('iron', turned([[-0.150, 0.06], [-0.150, 0.155], [-0.140, 0.165], [-0.010, 0.165], [-0.002, 0.150]].map(([x, r]) => [X(x), r]).sort((a, b) => a[0] - b[0]), { n: 48 }), 0x4a423a)
    for (const p of list) { p.geometry.translate(side * track, R, 0); parts.push(p) }
  }
  wheel(-1); wheel(1)
  add(parts, 'fixed', 'paint', beam([-track + 0.135, R, 0], [track - 0.135, R, 0], 0.088, 0.088, { side: [0, 1, 0], cut: 0.008 }), 0x9a928c)
  for (const s of [-1, 1]) {
    add(parts, 'fixed', 'iron', turned([[s * 0.47 - 0.010, 0.05], [s * 0.47 - 0.010, 0.115], [s * 0.47 + 0.010, 0.115], [s * 0.47 + 0.010, 0.05]], { n: 32 }).map(g => g.translate(0, R, 0)), 0x4a423a)
    // Spring seats with the sawn bolts that once held the trailer.
    add(parts, 'fixed', 'iron', beam([s * 0.29 - 0.055, R + 0.056, 0], [s * 0.29 + 0.055, R + 0.056, 0], 0.024, 0.17, { side: [0, 1, 0], cut: 0.004 }), 0x5a4a3c)
    for (const x of [-0.034, 0.034]) for (const z of [-0.064, 0.064]) { add(parts, 'fixed', 'iron', rod([s * 0.29 + x, R - 0.075, z], [s * 0.29 + x, R + 0.115, z], 0.009, { n: 9 }), 0x6a4a34); add(parts, 'fixed', 'iron', rod([s * 0.29 + x, R + 0.067, z], [s * 0.29 + x, R + 0.083, z], 0.017, { n: 6 }), 0x5a4a3c) }
    add(parts, 'fixed', 'iron', beam([s * 0.29, R - 0.060, -0.085], [s * 0.29, R - 0.060, 0.085], 0.10, 0.018, { side: [1, 0, 0], cut: 0.003 }), 0x5a4a3c)
  }
  // Wet sand stays packed between the lugs.
  for (const s of [-1, 1]) for (let k = 0; k < 210; k++) {
    const a = rand() * tau, x = (rand() - 0.5) * 0.29, ax = Math.abs(x), r = ax < 0.122 ? 0.609 - 0.012 * (ax / 0.122) ** 4 : 0.588 - 1.3 * (ax - 0.122), w = 0.010 + 0.016 * rand()
    add(parts, s < 0 ? 'left' : 'right', 'clod', lump([s * track + x, R + r * Math.cos(a), r * Math.sin(a)], [0, Math.cos(a), Math.sin(a)], [w * 1.3, w * 0.55, w * 1.2], k), new Color(...wet).multiplyScalar(0.85 + 0.4 * rand()))
  }
  for (const p of parts) p.limit = p.mat === 'clod' ? 9 : p.mat === 'rubber' ? 0.1 : 0.12
  finish(parts, { moving: ['left', 'right'], weather(part, q, n, sky) {
    if (part.mat === 'clod') return
    const r = Math.hypot(q.y - R, q.z), g = noise(q.x * 7, q.y * 7, q.z * 7, 8) + 0.5 * noise(q.x * 27, q.y * 27, q.z * 27, 4)
    if (part.rig === 'fixed') return [[wet, smooth(0, 0.3, g) * 0.35 + 0.15 * (n.y < -0.5)]]
    if (part.mat === 'rubber') return [[wet, r > 0.640 ? 0.16 + 0.2 * g : smooth(0.45, 0.60, r + 0.14 * g) * 0.62], [[0.30, 0.215, 0.135], r < 0.56 ? 0.13 + 0.35 * Math.max(0, g) : 0]]
    return [[[0.34, 0.235, 0.14], smooth(0.24, 0.34, r + 0.18 * g) * 0.45 + 0.10], [wet, smooth(0.18, 0.42, g) * 0.6]]
  } })
  save('axle', parts, { left: [-track, R, 0], right: [track, R, 0] })
}

if (want('forest')) {
  const parts = []
  const form = { foot: 0.07 }
  for (const [k, seed, height] of [[0, 3, 12.5], [1, 8, 10.5]]) for (const detail of k ? ['mid', 'low'] : ['full', 'mid', 'low']) {
    const tree = growNeedleTree('spruce', { seed, height, detail, form: { ...form } })
    for (const [mat, g] of [['needles', tree.leaves], ['bark', tree.wood]]) {
      const c = new BufferGeometry()
      for (const name of ['position', 'normal', 'uv', 'color']) { const a = g.attributes[name]; c.setAttribute(name, new Float32BufferAttribute(Float32Array.from(a.array), a.itemSize)) }
      const { color, uv, position } = c.attributes
      if (mat === 'bark') for (let i = 0; i < color.count; i++) { uv.setXY(i, position.getY(i) / 0.9, uv.getX(i) * 2); color.setXYZ(i, 0.85, 0.82, 0.78) }
      parts.push({ rig: detail + k, mat, geometry: mergeVertices(c, 1e-4) })
    }
  }
  for (const [k, seed, size, kind] of [[0, 12, [1.5, 0.85, 1.2], 'field'], [1, 27, [1.1, 0.5, 1.35], 'boulder'], [2, 44, [0.8, 0.62, 0.9], 'talus']]) {
    const g = rock(seed, size, 16, kind, 'sandstone', 1.1); paint(g, 0xffffff)
    parts.push({ rig: 'rock' + k, mat: 'stone', geometry: g })
  }
  const stones = parts.filter(p => p.mat === 'stone')
  for (const s of stones) finish([s], { limit: 9, weather(part, q, n, sky, c) { const k = 0.75 + 0.5 * noise(q.x * 1.7, q.y * 3, q.z * 1.7, 3); for (let j = 0; j < 3; j++) c[j] *= k } })
  save('forest', parts)
  // One picture of a spray, bare and under fresh snow.
  const { data, width: n } = needlePixels('spruce', { size: 512, seed: 2 }), alpha = (x, y) => x < 0 || y < 0 || x >= n || y >= n ? 0 : data[(y * n + x) * 4 + 3] / 255
  const green = new Uint8ClampedArray(n * n * 4), white = new Uint8ClampedArray(n * n * 4), dense = new Float32Array(n * n)
  const srgb = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0; for (let j = -6; j <= 6; j += 2) for (let i = -6; i <= 6; i += 2) s += alpha(x + i, y + j); dense[y * n + x] = s / 49 }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, u = x / n, v = y / n, d = dense[y * n + x], j = ((n - 1 - y) * n + x) * 4
    for (let c = 0; c < 3; c++) green[j + c] = srgb(data[i + c] / 255)
    green[j + 3] = data[i + 3]
    const g = noise(u * 9, v * 9, 1, 3) + 0.6 * noise(u * 26, v * 26, 2, 4) + 0.35 * noise(u * 80, v * 80, 3, 5), k = smooth(0.40, 0.52, d + 0.5 * g), rim = smooth(0.46, 0.8, d + 0.5 * g)
    for (let c = 0; c < 3; c++) white[j + c] = srgb(mix(data[i + c] / 255 * [0.05, 0.095, 0.045][c], mix([0.46, 0.55, 0.68][c], [0.80, 0.84, 0.90][c], rim), k))
    white[j + 3] = Math.max(data[i + 3], 255 * k)
  }
  mkdirSync('output', { recursive: true })
  writePng('output/needles.png', green, n, n); writePng('output/needles-snow.png', white, n, n)
  // Convert both to examples/reactive/maps/*.webp with tools/track-maps.py needles.
}

if (want('lane')) {
  // Verge plants, litter and loose mud of the farm track. Vertex colours
  // carry the finish. Roots and the lower blades lie in their own shade.
  const parts = [], rand = random(41)
  const plant = (rig, kind, { scale = 1, x = 0, z = 0, turn = 0, tone = [1, 1, 1], root = 0.42, ...options }) => {
    const { attributes: a, index } = getPlantData(kind, options), g = new BufferGeometry()
    for (const [name, k] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]]) g.setAttribute(name, new Float32BufferAttribute(Float32Array.from(a[name]), k))
    g.setIndex(Array.from(index))
    const { position: p, color: c } = g.attributes
    let top = 0
    for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i))
    for (let i = 0; i < p.count; i++) { const k = mix(root, 1, smooth(0, 0.6 * top, p.getY(i))); c.setXYZ(i, c.getX(i) * tone[0] * k, c.getY(i) * tone[1] * k, c.getZ(i) * tone[2] * k) }
    parts.push({ rig, mat: 'plant', geometry: g.scale(scale, scale, scale).rotateY(turn).translate(x, 0, z) })
  }
  for (const [k, count, height] of [[0, 8, 0.75], [1, 7, 1.05], [2, 6, 0.5]]) for (let i = 0; i < count; i++) {
    const a = i * 2.4 + k, r = 0.17 * Math.sqrt((i + 0.3) / count), straw = rand() < 0.28
    plant('grass' + k, 'meadow', { lod: k === 2 ? 'mid' : 'far', seed: 11 * k + i, variant: i % 3, scale: height * (0.7 + 0.5 * rand()), x: r * Math.cos(a), z: r * Math.sin(a), turn: rand() * tau, tone: straw ? [1.9, 1.15, 0.9] : [0.95, 0.85, 0.7] })
  }
  plant('sedge', 'sedge', { lod: 'mid', seed: 5, scale: 0.72, tone: [1.1, 0.95, 0.8] })
  plant('dock', 'dock', { lod: 'far', seed: 2, scale: 0.42 })
  plant('plantain', 'plantain', { lod: 'mid', seed: 4, scale: 1.25 })
  plant('dandelion', 'dandelion', { lod: 'far', seed: 9, scale: 1.1 })
  plant('nettle', 'nettle', { lod: 'mid', seed: 3, scale: 0.6 })
  // Curled beech and maple-coloured leaves, a hand of variants.
  for (const [k, colour] of [0x8a5a22, 0x6b3c1a, 0xa8832f, 0x4a3018].entries()) {
    const curl = 0.25 + 0.55 * rand(), roll = (rand() - 0.5) * 1.8, l = 0.062 + 0.014 * k % 0.03, w = 0.036 + 0.008 * (k % 3)
    const g = grid(6, 12, (u, v) => {
      const s = u * 2 - 1, outline = Math.sin(Math.PI * Math.min(1, v * 0.97 + 0.02)) ** 0.8 * (1 - 0.25 * v) * (1 + 0.11 * Math.sin(v * 33 + s * 2))
      const x = s * w / 2 * outline, z = (v - 0.5) * l
      return [x, 0.004 + 0.34 * curl * (Math.abs(s) ** 1.6 * outline * w * 0.55 + (v - 0.45) ** 2 * l * 0.9) + roll * x * (v - 0.5) * 0.6, z]
    })
    const n = g.attributes.normal
    if (n.getY(45) < 0) { g.index.array.reverse(); for (let i = 0; i < n.array.length; i++) n.array[i] *= -1 }
    const c = new Color(colour), { position: p, uv } = paint(g, 0xffffff).attributes, col = g.attributes.color
    for (let i = 0; i < p.count; i++) {
      const s = Math.abs(uv.getX(i) * 2 - 1), vein = s < 0.05 ? 1.45 : 1, spot = 0.72 + 0.9 * (0.5 + noise(p.getX(i) * 60, k * 3, p.getZ(i) * 60, 9)), rim = 1 - 0.35 * s * s
      col.setXYZ(i, c.r * vein * spot * rim, c.g * vein * spot * rim, c.b * vein * spot * rim)
    }
    parts.push({ rig: 'leaf' + k, mat: 'plant', geometry: g })
  }
  for (const [k, seed, size] of [[0, 12, [1.5, 0.85, 1.2]], [1, 27, [1.1, 0.7, 1.35]], [2, 44, [1.0, 0.72, 0.9]]]) {
    const g = rock(seed, size, 8, 'field', 'sandstone', 1.1)
    parts.push({ rig: 'pebble' + k, mat: 'stone', geometry: paint(g, 0xffffff) })
  }
  for (const k of [0, 1]) {
    const line = Array.from({ length: 5 }, (_, i) => [(i - 2) * 0.055, 0.004 + 0.004 * rand(), (rand() - 0.5) * 0.03]), g = rope(line, 0.0032 + 0.0012 * k, { n: 5, steps: 10 })
    parts.push({ rig: 'twig' + k, mat: 'plant', geometry: paint(g, 0x3c2c1e) })
  }
  for (const k of [0, 1, 2]) {
    const g = split(lump([0, 0, 0], [0, 1, 0], [1, 0.72, 0.9], 60 + k), 0.42), { position: p } = g.attributes
    for (let i = 0; i < p.count; i++) { const s = 1 + 0.34 * noise(p.getX(i) * 2.1, p.getY(i) * 2.1, p.getZ(i) * 2.1, 70 + k); p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s) }
    g.computeVertexNormals(); paint(g, 0xffffff)
    for (let i = 0; i < p.count; i++) { const d = 1.15 + 0.6 * smooth(-0.5, 0.5, p.getY(i)) + 0.3 * noise(p.getX(i) * 4, p.getY(i) * 4, p.getZ(i) * 4, 8); g.attributes.color.setXYZ(i, d, d, d) }
    parts.push({ rig: 'clod' + k, mat: 'mud', geometry: g })
  }
  for (const k of [0, 1]) {
    const g = lump([0, 0, 0], [0, 1, 0], [1, 0.7, 0.85], 80 + k)
    parts.push({ rig: 'crumb' + k, mat: 'mud', geometry: paint(g, 0xffffff) })
  }
  save('lane', parts)
}
