// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// The wet farm track around the cask: two old ruts, hollows that hold
// water, sod along both sides, plants, litter and loose mud. All of it
// grows from the seed, so any stretch of the lane looks the same again.
import {
  BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, DynamicDrawUsage, EquirectangularReflectionMapping, FloatType, Group,
  InstancedMesh, LinearFilter, Matrix4, Mesh, MeshStandardMaterial, Quaternion, RGBAFormat, Vector3
} from 'three'
import { grain, noise, smooth } from '../../src/reactive/terrain.js'
import { bulge, cask } from './cask.js'
import { faceUp, makeSward } from './foliage.js'

const { PI, abs, cos, exp, floor, max, min, sin, sqrt } = Math
const pitch = 3.4, rut = 0.98, sunk = 0.065
const wander = (side, z) => side * rut + 0.09 * noise(z * 0.31, side * 7, 5)
/** Distance of the sod from the middle of the lane. */
const border = (side, z, seed) => 1.72 + 0.5 * noise(z * 0.42, side * 3, seed + 3) + 0.22 * noise(z * 1.9, side * 5, seed + 4)

/** One hollow per side in every stretch of the lane. Most lie in a rut. */
function hollow(k, side, seed, out) {
  const s = seed + (side > 0 ? 40 : 90), broad = grain(k, 1, s) < 0.34
  out.none = grain(k, 2, s) < 0.06
  out.z = (k + (side > 0 ? 0.26 : 0.72) + 0.3 * (grain(k, 3, s) - 0.5)) * pitch
  out.x = broad ? side * (1.38 + 0.14 * grain(k, 4, s)) : wander(side, out.z)
  out.a = broad ? 0.45 + 0.19 * grain(k, 5, s) : 0.49 + 0.3 * grain(k, 5, s)
  out.b = broad ? 0.31 + 0.07 * grain(k, 6, s) : 0.16 + 0.06 * grain(k, 6, s)
  return out
}
/** Squared distance from the middle of a hollow, with a torn rim. One is the waterline. */
function reach(p, x, z, seed) {
  const u = (x - p.x) / p.b, v = (z - p.z) / p.a
  return (u * u + v * v) * (1 + 0.55 * noise(x * 3.1, z * 3.1, seed + 9) + 0.3 * noise(x * 9, z * 9, seed + 10))
}
/** Every hollow along a stretch of the lane, with the level of its water. */
export function hollows(from, to, grade, seed) {
  const list = []
  for (let k = floor(from / pitch); k * pitch < to; k++) for (const side of [-1, 1]) {
    const p = hollow(k, side, seed, {})
    if (!p.none) list.push({ ...p, level: p.z * grade - sunk, reach: (x, z) => reach(p, x, z, seed) })
  }
  return list
}
const pan = {}
/** Shape of the lane on top of an even slope. Nothing touches the path of the cask. */
export function laneHeight(grade, seed) {
  return (x, z) => {
    const side = x < 0 ? -1 : 1, d = abs(x), base = z * grade
    if (d < 0.58) return base
    // The sod covers the rest.
    if (d > 2.7) return base + 0.055 * noise(x * 1.7, z * 1.5, seed + 1)
    const open = smooth(0.58, 0.86, d), off = (x - wander(side, z)) * side
    const worn = 0.72 + 0.8 * noise(z * 0.37, side * 4, seed + 8)
    let h = base + open * (0.055 * noise(x * 1.7, z * 1.5, seed + 1) + 0.03 * noise(x * 5.3, z * 4.9, seed + 2) + 0.016 * noise(x * 13, z * 12, seed + 6)
      + worn * (0.024 * exp(-(((off - 0.2) / 0.07) ** 2)) + 0.02 * exp(-(((off + 0.19) / 0.07) ** 2)) - 0.05 * exp(-(((off / 0.105) ** 2) ** 1.5))))
    const k = floor(z / pitch)
    for (let j = k - 1; j <= k + 1; j++) {
      const p = hollow(j, side, seed, pan)
      if (p.none) continue
      const r2 = reach(p, x, z, seed)
      if (r2 > 7) continue
      const level = p.z * grade - sunk
      // Level water on a slope needs a bank on its lower side. Short hollows
      // below the lane keep that bank low, and it runs out gently.
      h += (level - 0.052 + 0.052 * min(1.5, r2) + 0.008 * noise(x * 11, z * 11, seed + 12) - h) * (1 - smooth(1.7, 7, r2)) * smooth(0.58, 0.88, d)
    }
    return h
  }
}

// What a puddle sees when it lies under a wood edge: a bright sky above a
// ragged dark line of trees. Used for the water only.
function reflection(horizon, zenith, sun, direction) {
  const w = 512, h = 256, data = new Float32Array(4 * w * h), c = new Color(), wood = new Color(0x26301f), d = new Vector3()
  for (let i = 0; i < w; i++) {
    const t = i / w * 2 * PI, round = (f, s) => noise(cos(t) * f + 40, sin(t) * f + 40, s)
    const crown = 0.16 + 0.16 * round(2.4, 3) + 0.1 * abs(((i * 0.19 + 3 * round(9, 4)) % 1) - 0.5) + 0.05 * round(38, 5)
    for (let j = 0; j < h; j++) {
      const up = (j + 0.5) / h * PI - PI / 2, k = 4 * (j * w + i), around = ((i + 0.5) / w - 0.5) * 2 * PI
      d.set(cos(up) * cos(around), sin(up), cos(up) * sin(around))
      const mu = max(0, d.dot(direction))
      c.copy(horizon).lerp(zenith, 1 - exp(-max(0, d.y) * 2.6)).multiplyScalar(1.05)
      c.r += sun.r * 0.35 * mu ** 8; c.g += sun.g * 0.35 * mu ** 8; c.b += sun.b * 0.35 * mu ** 8
      c.lerp(wood, 0.84 * smooth(crown + 0.02, crown - 0.02, d.y))
      data[k] = c.r; data[k + 1] = c.g; data[k + 2] = c.b; data[k + 3] = 1
    }
  }
  const map = new DataTexture(data, w, h, RGBAFormat, FloatType)
  map.mapping = EquirectangularReflectionMapping; map.magFilter = map.minFilter = LinearFilter; map.needsUpdate = true
  return map
}

// A round dark spot that fades to its rim.
function blot() {
  const g = new BufferGeometry(), p = [0, 0, 0], c = [0.012, 0.008, 0.005, 0.72], index = [], n = 10
  for (const [r, a] of [[0.55, 0.5], [1, 0]]) for (let i = 0; i < n; i++) { const t = i / n * 2 * PI; p.push(0.022 * r * cos(t), 0, 0.036 * r * sin(t)); c.push(0.012, 0.008, 0.005, a) }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; index.push(0, 1 + j, 1 + i, 1 + i, 1 + j, 1 + n + i, 1 + j, 1 + n + j, 1 + n + i) }
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(c), 4))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(p.map((_, i) => i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(index)
  return g
}

// A sheet of quads with its own buffers, rewritten when the view moves on.
function sheet(rows, columns, count, colours, material) {
  const n = (rows + 1) * (columns + 1), g = new BufferGeometry(), index = []
  for (let c = 0; c < count; c++) for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const k = c * n + j * (columns + 1) + i
    index.push(k, k + columns + 1, k + 1, k + 1, k + columns + 1, k + columns + 2)
  }
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', colours]]) g.setAttribute(name, new BufferAttribute(new Float32Array(size * n * count), size).setUsage(DynamicDrawUsage))
  g.setIndex(index)
  const mesh = new Mesh(g, material)
  mesh.frustumCulled = false; mesh.receiveShadow = true
  return mesh
}
const touch = mesh => { for (const a of Object.values(mesh.geometry.attributes)) a.needsUpdate = true }

const rows = 128, step = 0.25, origin = 52
const spread = [-0.16, -0.07, 0, 0.07, 0.15, 0.26, 0.42, 0.65, 1, 1.5, 2.2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13.5, 15, 17, 19, 21, 24, 27, 31, 37, 46]

export function makeLane(ground, seed, grade, { lane, materials, sod, lean: sparse }) {
  const group = new Group(), sets = new Map()
  const matrix = new Matrix4(), q = new Quaternion(), tip = new Quaternion(), at = new Vector3(), size = new Vector3(), up = new Vector3(0, 1, 0), lean = new Vector3(), tone = new Color()
  const plants = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), fallen = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.62 })
  const loose = materials.mud.clone(), stone = materials.stone.clone(), pool = new MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.04, metalness: 0, depthWrite: false })
  stone.roughness = 0.8; loose.color.setRGB(1.12, 0.95, 0.74)
  pool.polygonOffset = true; pool.polygonOffsetFactor = -1; pool.polygonOffsetUnits = -1
  const turf = new MeshStandardMaterial({ vertexColors: true, ...sod })
  const limit = { grass0: 1500, grass1: 620, grass2: 420, leaf0: 360, leaf1: 360, leaf2: 360, leaf3: 360, sedge: 60, dock: 40, plantain: 90, dandelion: 60, nettle: 50, twig0: 60, twig1: 60, crumb0: sparse ? 800 : 1600, crumb1: sparse ? 800 : 1600, clod0: 420, clod1: 420, clod2: 420, pebble0: 110, pebble1: 110, pebble2: 110 }
  for (const { rig, mat, geometry } of lane.meshes) {
    const leaf = /^(leaf|twig)/.test(rig)
    const mesh = new InstancedMesh(mat === 'plant' && !leaf ? faceUp(geometry, /^(grass|sedge)/.test(rig) ? 0.8 : 0.5) : geometry, leaf ? fallen : mat === 'plant' ? plants : mat === 'stone' ? stone : loose, limit[rig] ?? 60)
    mesh.count = 0; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = !/^(leaf|crumb)/.test(rig)
    mesh.setColorAt(0, tone.setScalar(1))
    sets.set(rig, mesh); group.add(mesh)
  }
  // A soft dark spot holds every leaf to the ground.
  const spot = new MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, roughness: 1 })
  spot.polygonOffset = true; spot.polygonOffsetFactor = -2; spot.polygonOffsetUnits = -2
  const spots = new InstancedMesh(blot(), spot, 1500)
  spots.count = 0; spots.frustumCulled = false; spots.renderOrder = 1; group.add(spots); sets.set('spot', spots)
  function place(rig, colour) {
    const mesh = sets.get(rig)
    if (mesh.count === mesh.instanceMatrix.count) return -1
    mesh.setColorAt(mesh.count, colour); mesh.setMatrixAt(mesh.count, matrix.compose(at, q, size))
    return mesh.count++
  }
  const sample = { normal: [0, 1, 0] }
  /** Stand or lie on the ground and lean with it. */
  function settle(x, z, turn, lift, tilt = 1) {
    ground.surfaceAt(x, z, sample)
    at.set(x, sample.height + lift, z); q.setFromAxisAngle(up, turn)
    if (tilt) q.premultiply(tip.setFromUnitVectors(up, lean.fromArray(sample.normal).lerp(up, 1 - tilt).normalize()))
    return sample
  }
  const g = (i, j, k) => grain(i, j, seed + 200 + k)

  const banks = [-1, 1].map(side => { const m = sheet(rows, spread.length - 1, 1, 3, turf); m.userData.side = side; group.add(m); return m })
  const water = sheet(30, 14, 12, 4, pool)
  water.receiveShadow = false; water.renderOrder = 2; group.add(water)
  const heap = sheet(9, 72, 1, 3, loose)
  heap.castShadow = true; group.add(heap)

  /** Colour of the meadow as a factor on the sod, shared by the sheet and every tuft. */
  function hue(x, z, d, out) {
    const dry = smooth(-0.2, 0.4, noise(x * 0.23, z * 0.31, seed + 35)), lush = smooth(0.02, 0.4, noise(x * 0.31 + 9, z * 0.27, seed + 36))
    const wood = smooth(12, 22, d + 5 * noise(x * 0.2, z * 0.2, seed + 37))
    const k = (1.05 + 0.6 * noise(x * 0.45, z * 0.45, seed + 33) + 0.5 * noise(x * 1.9, z * 1.9, seed + 34)) * (1.06 - 0.5 * wood)
    return out.setRGB(k * (1 + 0.4 * dry - 0.22 * lush), k * (1 + 0.16 * dry), k * (1 + 0.1 * dry - 0.1 * lush + 0.25 * wood))
  }
  /** Height of the sod above the bed, with hummocks further out. */
  const swell = (x, z, s) => 0.035 + 0.03 * noise(x * 2.3, z * 2.3, seed + 31) + 0.024 * s + 0.02 * noise(x * 7, z * 7, seed + 32)
    + smooth(1.5, 6, s) * (0.16 * noise(x * 0.9, z * 0.8, seed + 38) + 0.07 * noise(x * 2.1, z * 1.9, seed + 39))
  function meadow(mesh, row) {
    const { side } = mesh.userData, { position: p, uv, color, normal } = mesh.geometry.attributes, w = spread.length
    for (let j = 0, k = 0; j <= rows; j++) {
      const z = row * 4 + (j - origin) * step * (1 + 0.055 * max(0, abs(j - origin) - 40)), edge = border(side, z, seed)
      for (let i = 0; i < w; i++, k++) {
        const d = edge + spread[i], x = side * d
        const lift = i < 3 ? [-0.075, -0.03, 0.012][i] : swell(x, z, spread[i])
        p.setXYZ(k, x, ground.surfaceAt(x, z, sample).undisturbed + lift, z); uv.setXY(k, x / 1.4, z / 1.4)
        const bare = i < 4 ? [0.5, 0.52, 0.66, 0.85][i] : 1
        hue(x, z, spread[i], tone); color.setXYZ(k, bare * tone.r, bare * tone.g, bare * tone.b)
      }
    }
    // Smooth slopes straight from the grid, without an index walk.
    for (let j = 0; j <= rows; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i, a = j * w + max(0, i - 1), b = j * w + min(w - 1, i + 1), c = max(0, j - 1) * w + i, d = min(rows, j + 1) * w + i
      const nx = -(p.getY(b) - p.getY(a)) / (p.getX(b) - p.getX(a)), nz = -(p.getY(d) - p.getY(c)) / (p.getZ(d) - p.getZ(c)), l = 1 / sqrt(1 + nx * nx + nz * nz)
      normal.setXYZ(k, nx * l, l, nz * l)
    }
    if (side < 0 === (mesh.geometry.index.array[1] === w)) {
      const ix = mesh.geometry.index.array
      for (let f = 0; f < ix.length; f += 3) { const t = ix[f + 1]; ix[f + 1] = ix[f + 2]; ix[f + 2] = t }
      mesh.geometry.index.needsUpdate = true
    }
    touch(mesh)
  }
  function puddles(z) {
    const { position: p, color, normal, uv } = water.geometry.attributes, first = floor(z / pitch) - 2, p0 = {}
    let k = 0
    for (let c = 0; c < 12; c++) {
      const side = c % 2 ? 1 : -1, s = hollow(first + (c >> 1), side, seed, p0), y = s.z * grade - sunk
      for (let j = 0; j <= 30; j++) for (let i = 0; i <= 14; i++, k++) {
        const x = s.x + (i / 7 - 1) * s.b * 1.5, w = s.z + (j / 15 - 1) * s.a * 1.5
        const deep = s.none || reach(s, x, w, seed) > 1.7 ? -1 : y - ground.surfaceAt(x, w, sample).undisturbed, silt = smooth(0.045, 0.004, deep)
        p.setXYZ(k, x, s.none ? y - 9 : y, w); normal.setXYZ(k, 0, 1, 0); uv.setXY(k, 0, 0)
        color.setXYZW(k, 0.045 + 0.05 * silt, 0.034 + 0.036 * silt, 0.023 + 0.02 * silt, 0.96 * smooth(-0.001, 0.017, deep))
      }
    }
    touch(water)
  }
  // Short undergrowth at the lane, then ever fewer and wider tufts up to
  // the wood. Each strip of four metres is laid out once and stays.
  const sward = makeSward({ seed: seed + 400, lean: sparse, material: plants, border: (side, z) => border(side, z, seed), hue,
    floor: (x, z, d) => ground.surfaceAt(x, z, sample).undisturbed + swell(x, z, d) })
  group.add(sward.group)
  const path = []
  const kinds = { plants: /^(grass|sedge|dock|plant|dand|nett)/, litter: /^(leaf|twig|spot)/, stones: /^pebble/, grit: /^crumb/ }
  const only = kind => [...sets].filter(([rig]) => kinds[kind].test(rig)).map(([, mesh]) => mesh)
  const clear = kind => { for (const mesh of only(kind)) mesh.count = 0; for (let i = path.length - 1; i >= 0; i--) if (path[i].kind === kind) path.splice(i, 1) }
  const send = kind => { for (const mesh of only(kind)) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true } }
  function grow(z0) {
    clear('plants')
    const grassy = (pace, from, to, reach, tall) => {
      const a = floor((z0 - 10) / pace), b = floor((z0 + 17) / pace), m = floor(reach / pace)
      for (let j = a; j <= b; j++) for (let i = -m; i <= m; i++) {
        const x = (i + g(i, j, 1)) * pace, z = (j + g(i, j, 2)) * pace, side = x < 0 ? -1 : 1, d = abs(x) - border(side, z, seed), c = g(i, j, 3)
        if (d < from || d > to || c < 0.12 + 0.6 * smooth(-0.15, 0.3, noise(x * 0.7, z * 0.7, seed + 41))) continue
        const v = g(i, j, 4), h = (d < 0.18 ? 0.62 : 0.85) * tall * (0.6 + 0.75 * v)
        settle(x, z, v * 40, 0.015, 0.35); size.set(h * 1.15, h, h * 1.15)
        const dry = smooth(0.05, 0.45, noise(x * 0.5, z * 0.5, seed + 42)), t = 0.5 + 0.4 * g(i, j, 5)
        place(d < 0.25 ? c < 0.7 ? 'grass2' : 'grass0' : c < 0.8 ? 'grass0' : 'grass1', tone.setRGB(t * (1.02 + 0.5 * dry), t * (0.96 + 0.1 * dry), t * (1.1 + 0.3 * dry)))
      }
    }
    grassy(0.25, -0.06, 1.5, 3.7, 0.66); grassy(0.55, 1.5, 6, 8, 1)
    for (let j = floor((z0 - 9) / 0.8); j <= (z0 + 15) / 0.8; j++) for (const side of [-1, 1]) {
      const c = g(j, side, 11), z = (j + g(j, side, 12)) * 0.8, d = border(side, z, seed), v = g(j, side, 13), t = 0.8 + 0.4 * v
      const put = (rig, x, s) => { settle(side * x, z, v * 30, 0, 0.6); size.setScalar(s * (0.75 + 0.5 * v)); place(rig, tone.setScalar(t)) }
      if (c < 0.2) put('dock', d + 0.3 * v, 1)
      else if (c < 0.42) put('plantain', d - 0.24 + 0.2 * v, 1)
      else if (c < 0.55) put('dandelion', d + 0.25 * v, 1)
      else if (c < 0.68) put('nettle', d + 0.6 + 0.5 * v, 1)
      else if (c < 0.86) put('sedge', d + 0.02 + 0.15 * v, 1)
      if (g(j, side, 14) < 0.3) { settle(side * (0.66 + 0.8 * g(j, side, 15)), z + 0.3, v * 20, 0, 0.5); size.setScalar(0.35 + 0.3 * v); place('grass2', tone.setScalar(0.7 + 0.3 * v)) }
    }
    send('plants')
  }
  function litter(z0) {
    clear('litter')
    // Wind gathers the leaves along the sod and in the ruts.
    for (let j = floor((z0 - 7) / 0.19); j <= (z0 + 12) / 0.19; j++) for (let i = -12; i <= 12; i++) {
      const x = (i + g(i, j, 21)) * 0.19, z = (j + g(i, j, 22)) * 0.19, c = g(i, j, 23), v = g(i, j, 24), side = x < 0 ? -1 : 1
      const drift = smooth(0.0, 0.42, noise(x * 1.1, z * 0.8, seed + 43)), near = exp(-(((abs(x) - border(side, z, seed) + 0.12) / 0.3) ** 2))
      if (c > 0.06 + 0.36 * drift + 0.34 * near) continue
      const kind = floor(v * 4), t = 0.55 + 0.75 * g(i, j, 25), s = 0.75 + 0.6 * g(i, j, 26)
      // Every third leaf is half trodden into the mud and takes its colour.
      const sunk = g(i, j, 29) < 0.36, curl = sunk ? 0.5 + 0.5 * g(i, j, 28) : 1.1 + 1.7 * g(i, j, 28)
      settle(x, z, v * 90, 0.0035); size.set(s * 1.5, 1, s * 1.5)
      place('spot', tone.setScalar(1))
      at.y += sunk ? -0.0065 : 0.001
      q.multiply(tip.setFromAxisAngle(lean.set(1, 0, 0.6).normalize(), (g(i, j, 27) - 0.5) * (sunk ? 0.5 : 0.6))); size.set(s, s * curl, s)
      const n = place('leaf' + kind, sunk ? tone.setRGB(0.42 * t, 0.46 * t, 0.62 * t) : tone.setRGB(0.74 * t, 0.8 * t, 1.05 * t))
      if (n >= 0 && abs(x) < 0.62) path.push({ kind: 'litter', mesh: sets.get('leaf' + kind), n, x, z, q: q.clone(), size: size.clone() })
      if (c < 0.012) { at.y += 0.002; size.set(1, 1, 1); place('twig' + (v < 0.5 ? 0 : 1), tone.setScalar(t)) }
    }
    send('litter')
  }
  function stones(z0) {
    clear('stones')
    for (let j = floor((z0 - 8) / 0.42); j <= (z0 + 14) / 0.42; j++) for (let i = -7; i <= 7; i++) {
      const x = (i + g(i, j, 31)) * 0.42, z = (j + g(i, j, 32)) * 0.42, c = g(i, j, 33), v = g(i, j, 34)
      if (abs(x) < 0.66 || c > 0.3) continue
      const s = 0.016 + 0.055 * v ** 2.5 + (c < 0.02 ? 0.05 : 0)
      settle(x, z, v * 50, -0.10 * s - 0.004, 0.7); size.set(s, s * (0.8 + 0.6 * g(i, j, 35)), s)
      const t = 0.2 + 0.26 * g(i, j, 36)
      place('pebble' + floor(c * 10 % 3), tone.setRGB(t, t * 0.95, t * 0.88))
    }
    send('stones')
  }
  function grit(z0) {
    clear('grit')
    // Grit and small crumbs close to the cask, where the eye can count them.
    for (let j = floor((z0 - 6.5) / 0.11); j <= (z0 + 7) / 0.11; j++) for (let i = -21; i <= 21; i++) {
      const x = (i + g(i, j, 41)) * 0.11, z = (j + g(i, j, 42)) * 0.11, c = g(i, j, 43), v = g(i, j, 44)
      if (c > 0.25 + 0.65 * smooth(-0.1, 0.3, noise(x * 1.9, z * 1.6, seed + 44))) continue
      const s = 0.0035 + 0.0125 * v ** 3, stone = c < 0.07, t = 0.7 + 0.8 * g(i, j, 45), kind = 'crumb' + floor(c * 97 % 2)
      settle(x, z, v * 90, 0.15 * s, 0); size.setScalar(s)
      const n = place(kind, stone ? tone.setRGB(0.2 * t, 0.19 * t, 0.21 * t) : tone.setRGB(0.1 * t, 0.07 * t, 0.045 * t))
      if (n >= 0 && abs(x) < 0.5) path.push({ kind: 'grit', mesh: sets.get(kind), n, x, z, q: q.clone(), size: size.clone() })
    }
    send('grit')
  }

  // The cask pushes a low roll of mud ahead of its belly and leaves crumbs
  // on both lips of the trough.
  const lip = 0.07
  function push(s) {
    const { position: p, color, uv } = heap.geometry.attributes, axle = cask.radius - s.sink
    for (let j = 0, k = 0; j <= 9; j++) for (let i = 0; i <= 72; i++, k++) {
      const x = (1 - i / 36) * 0.52, u = abs(x), v = j / 9, roll = s.z * 2.1
      const body = smooth(0.52, 0.3, u) * (0.6 + 0.4 * smooth(0, 0.2, u))
      const lump = 0.9 + 0.9 * noise(x * 7, roll + 3, seed + 61) + 0.9 * noise(x * 21, roll * 2.6 + v * 2.4, seed + 62) + 0.5 * noise(x * 46, roll * 5 + v * 5, seed + 66)
      const high = max(0.003, 0.042 * body * lump), r = u < cask.half ? bulge(u) : 0.3, drop = axle - high
      const touch = r > drop ? sqrt(r * r - drop * drop) : 0.03, deep = (0.085 + 0.05 * body + 0.05 * noise(x * 5, roll * 1.3, seed + 65)) * v
      const z = s.z - touch + 0.022 - deep, fall = (1 - v) ** 1.15 * (1 + 0.5 * sin(v * PI))
      const y = high * fall + 0.02 * v * (1 - v) * noise(x * 42, v * 7 + roll * 3, seed + 63) - 0.010 * v
      const px = x + s.side, pz = z + x * s.drift
      p.setXYZ(k, px, ground.surfaceAt(px, pz, sample).undisturbed + y, pz)
      const t = 0.85 + 0.9 * noise(x * 23, v * 4 + roll * 3, seed + 64) + 0.25 * (1 - v)
      // Towards its foot the roll takes the colour of the drier ground.
      const dry = 1 + 0.75 * smooth(0.45, 1, v)
      color.setXYZ(k, 0.088 * t * dry, 0.060 * t * dry, 0.037 * t * dry); uv.setXY(k, x / 0.5, z / 0.5)
    }
    heap.geometry.computeVertexNormals(); touch(heap)
    for (const k of [0, 1, 2]) sets.get('clod' + k).count = 0
    const from = floor((s.z - 0.55) / lip), to = (s.z + 9) / lip
    for (let j = from; j < to; j++) for (const side of [-1, 1]) for (let e = 0; e < 2; e++) {
      const c = g(j, side * 2 + e, 51), v = g(j, side * 2 + e, 52), z = (j + c) * lip, behind = z - s.z
      if (v < 0.28) continue
      const x = side * (0.43 + 0.13 * g(j, side * 2 + e, 53) + (e ? 0.05 * v : 0)), w = (0.006 + 0.021 * v ** 4) * smooth(-0.16, 0.06, behind)
      if (w < 0.001) continue
      settle(x, z, v * 70, 0.15 * w, 0); size.set(w * 1.15, w, w)
      const t = 0.6 + 0.7 * c
      place('clod' + floor(v * 97 % 3), tone.setRGB(0.074 * t, 0.051 * t, 0.032 * t))
    }
    // A few crumbs tumble on the roll itself.
    for (let j = floor((s.z - 0.5) / 0.03); j < (s.z - 0.17) / 0.03; j++) {
      const c = g(j, 9, 54), v = g(j, 9, 55), x = (c - 0.5) * 0.82, z = j * 0.03, lead = s.z - z, w = (0.005 + 0.014 * v ** 3) * smooth(0.44, 0.26, lead)
      if (w < 0.001) continue
      settle(x, z, v * 50, 0.3 * w + 0.034 * smooth(0.34, 0.2, lead) * smooth(0.48, 0.25, abs(x)), 0); size.setScalar(w)
      place('clod' + floor(v * 97 % 3), tone.setRGB(0.06, 0.041, 0.026))
    }
    for (const k of [0, 1, 2]) { const m = sets.get('clod' + k); m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true }
    // Leaves in the way are rolled into the trough.
    for (const l of path) {
      if (abs(l.z - s.z) > 0.9 && l.done === (l.z > s.z)) continue
      const under = l.z > s.z - 0.17
      at.set(l.x, ground.at(l.x, l.z) + 0.003, l.z); size.copy(l.size); if (under) size.y *= 0.3
      l.mesh.setMatrixAt(l.n, matrix.compose(at, l.q, size)); l.mesh.instanceMatrix.needsUpdate = true
      l.done = l.z > s.z
    }
  }
  // The next stretch is laid out over a few frames, far from the camera.
  const jobs = [row => meadow(banks[0], row), row => meadow(banks[1], row), row => puddles(row * 4), row => grow(row * 4), row => litter(row * 4), row => stones(row * 4), row => grit(row * 4)]
  let last, due = jobs.length
  const mirrors = new Map()
  return {
    group,
    light(evening, horizon, zenith, sun, direction) {
      if (!mirrors.has(evening)) mirrors.set(evening, reflection(horizon, zenith, sun, direction))
      pool.envMap = mirrors.get(evening); pool.envMapIntensity = evening ? 0.9 : 1.1
    },
    update(s) {
      const row = Math.round(s.z / 4)
      sward.update(s.z, last === undefined || abs(row - last) > 1)
      const far = last === undefined || abs(row - last) > 1
      if (row !== last) { last = row; due = 0 }
      do if (due < jobs.length) jobs[due++](row)
      while (far && due < jobs.length)
      push(s)
    },
    dispose() {
      for (const m of [plants, fallen, spot, loose, stone, pool, turf]) m.dispose()
      sward.dispose()
      for (const t of mirrors.values()) t.dispose()
      for (const m of sets.values()) m.dispose()
    }
  }
}
