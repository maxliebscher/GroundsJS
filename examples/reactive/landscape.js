// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {
  BackSide, BufferGeometry, Color, DataTexture, DirectionalLight, DoubleSide, EquirectangularReflectionMapping, Float32BufferAttribute,
  FloatType, Group, InstancedMesh, LinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  Quaternion, RGBAFormat, SphereGeometry, Uint16BufferAttribute, Vector3
} from 'three'
import { grain, noise, smooth } from '../../src/reactive/terrain.js'
import { cutOut, spruceCore } from './foliage.js'
import { makeHaze, zenithShare } from './haze.js'
import { makeLane } from './lane.js'

const { abs, sin, cos, tanh, PI } = Math
const axis = new Vector3(0, 1, 0)
export function siteHeight(material) {
  const sand = material === 'sand' || material === 'wetSand'
  if (sand) return (x, z) => 4.13 * tanh((z + 4.6) / 6.14) - 2.62 +
    0.054 * sin(x * 0.83 + z * 0.3) + 0.61 * sin(x * 0.253 + z * 0.164) * sin(x * 0.41 - z * 0.073)
  const rise = material === 'snow' ? 1 : 0.46
  return (x, z) => rise * (0.062 * sin(x * 1.03 - 0.29 * z) + 0.053 * cos(z * 0.73) +
    smooth(2.4, 12, Math.abs(x)) * (0.88 + 0.59 * sin(0.35 * z + 0.36 * x) + 0.47 * cos(x * 0.78 - z * 0.21)) +
    0.39 * sin(0.22 * x) * cos(0.21 * z))
}

// Changed: vertex colours keep the sky on the standard material path for
// both renderers. The gradient moves with the camera, not the track.
function sky() {
  const g = new SphereGeometry(185, 128, 64), p = g.attributes.position
  const colours = new Float32BufferAttribute(new Float32Array(p.count * 3), 3)
  g.setAttribute('color', colours)
  const mesh = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }))
  mesh.renderOrder = -5; mesh.frustumCulled = false
  mesh.shade = (horizon, direction, evening) => {
    const zenith = new Color(evening ? 0x4c5f8c : 0x5087bb), warm = new Color(evening ? 0xffb76e : 0xfff1d8)
    const d = new Vector3(), colour = new Color()
    for (let i = 0; i < p.count; i++) {
      d.fromBufferAttribute(p, i).normalize()
      const mu = Math.max(0, d.dot(direction))
      colour.copy(horizon).lerp(zenith, zenithShare(d.y))
      colour.add(warm.setHex(evening ? 0xffb76e : 0xfff1d8).multiplyScalar(0.22 * mu ** 12 + 0.43 * mu ** 132))
      colours.setXYZ(i, colour.r, colour.g, colour.b)
    }
    colours.needsUpdate = true
  }
  return mesh
}

// Two distant folds. Break their crests with successively smaller ridges.
// Bake their light and haze into vertices each time the sun changes.
function ridge(seed, sand, layer) {
  const segments = 884, bands = 35, n = (segments + 1) * (bands + 1)
  const positions = new Float32Array(3 * n), colours = new Float32Array(3 * n)
  const faces = new Uint16Array(6 * segments * bands)
  let f = 0
  for (let b = 0; b <= bands; b++) for (let i = 0; i <= segments; i++) {
    const k = b * (segments + 1) + i, t = i / segments * 2 * PI, u = b / bands
    const radius = 37 + 47 * layer + u * (47 + layer * 19)
    const x = sin(t) * radius, z = -cos(t) * radius
    const basin = noise(x * 0.045, z * 0.045, seed)
    const vein = 1 - abs(noise(x * 0.087 + basin * 1.44, z * 0.085, seed + 2)) * 2
    const stone = noise(x * 0.28 + vein, z * 0.28, seed + 3) + 0.39 * noise(x * 0.74, z * 0.74, seed + 19)
    const crest = Math.exp(-((u - 0.69 - 0.062 * sin(7 * t)) ** 2) * 11.6)
    const cut = 0.87 + 0.39 * sin(3 * t + layer * 6.78) - 0.24 * cos(t * 7 - layer * 1.8)
    const h = (0.033 + 0.063 * layer) * cut + basin * 0.086 + vein * 0.034 + stone * 0.024
    const y = (sand ? 0.67 : 1) * radius * (h * crest + u * 0.02) - 2.4 * (1 - u)
    positions[k * 3] = x; positions[k * 3 + 1] = y; positions[k * 3 + 2] = z
    if (i < segments && b < bands) {
      faces[f++] = k; faces[f++] = k + 1; faces[f++] = k + segments + 1
      faces[f++] = k + 1; faces[f++] = k + segments + 2; faces[f++] = k + segments + 1
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setAttribute('color', new Float32BufferAttribute(colours, 3))
  g.setIndex(new Uint16BufferAttribute(faces, 1)); g.computeVertexNormals()
  const mesh = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, fog: false }))
  mesh.renderOrder = -3; mesh.frustumCulled = false
  const p = new Vector3(), normal = new Vector3(), col = new Color()
  function shade(sun, horizon, zenith, evening) {
    const air = new Color()
    const low = new Color(sand ? 0x8c4e31 : evening ? 0x443c50 : 0x2d475b)
    const cool = new Color(sand ? 0xc98d5a : evening ? 0x746e85 : 0x94b2cd)
    const bright = new Color(sand ? 0xf2c078 : evening ? 0xffc798 : 0xfafcff)
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(g.attributes.position, i)
      normal.fromBufferAttribute(g.attributes.normal, i)
      const elev = p.y / p.length(), warm = Math.max(0, normal.dot(sun))
      const frost = smooth(0.026, 0.144, elev + (normal.y - 0.45) * 0.094)
      const fog = 0.43 + 0.18 * layer + 0.52 * (1 - smooth(-0.02, 0.074, elev))
      air.copy(horizon).lerp(zenith, zenithShare(elev))
      if (!sand) { cool.copy(air).multiplyScalar(0.8); bright.copy(air) }
      col.copy(low).lerp(cool, frost).lerp(bright, warm * (0.11 + 0.87 * frost))
        .lerp(air, Math.min(1, fog))
      // A far summit never outshines the sky behind it.
      col.setRGB(Math.min(col.r, air.r), Math.min(col.g, air.g), Math.min(col.b, air.b))
      g.attributes.color.setXYZ(i, col.r, col.g, col.b)
    }
    g.attributes.color.needsUpdate = true
  }
  return { mesh, shade }
}

// The snowy picture carries its own colours. Keep only the shade of a bough.
function covered(source) {
  const g = new BufferGeometry(), c = source.attributes.color, grey = new Float32Array(c.array.length)
  for (const [name, a] of Object.entries(source.attributes)) g.setAttribute(name, a)
  g.setIndex(source.index)
  let mean = 0
  for (let i = 0; i < c.count; i++) mean += c.getY(i) / c.count
  for (let i = 0; i < grey.length; i++) grey[i] = Math.min(1.25, 0.25 + 0.7 * c.getY(Math.floor(i / 3)) / mean)
  g.setAttribute('color', new Float32BufferAttribute(grey, 3))
  return g
}

// Instanced spruces and rocks on both sides of the lane. The load runs
// straight, so the distance to the lane alone picks the detail of a tree
// and nothing ever changes shape in view.
function verge(ground, seed, { forest, leaves, materials, lean }) {
  const { material } = ground, wooded = material === 'snow' || material === 'mud', group = new Group(), sets = new Map()
  const matrix = new Matrix4(), q = new Quaternion(), coord = new Vector3(), scale = new Vector3(), tone = new Color()
  const foliage = wooded ? cutOut(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, map: leaves, roughness: 0.9 })) : null
  if (material === 'mud') foliage.color.setRGB(2.3, 2.2, 1.9)
  const stone = materials.stone.clone()
  // Needles thinner than a pixel turn into noise. A dark solid core fills the
  // trees in the middle distance. Behind them only haze and hills remain.
  const dense = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.95 })
  if (wooded) for (const [n, high] of [[0, 12.9], [1, 10.9]]) {
    const mesh = new InstancedMesh(spruceCore(high, seed + n, material === 'snow'), dense, 150)
    mesh.castShadow = false; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0
    sets.set('solid' + n, [mesh]); group.add(mesh)
  }
  for (const { rig, mat, geometry: bare } of forest.meshes) {
    if (rig.startsWith('low')) continue
    const geometry = material === 'snow' && mat === 'needles' ? covered(bare) : bare, tree = !rig.startsWith('rock')
    if (tree ? !wooded : material === 'snow') continue
    const room = { full: 40, mid: 150, rock: 90 }[rig.slice(0, -1)]
    const mesh = new InstancedMesh(geometry, mat === 'needles' ? foliage : mat === 'stone' ? stone : materials.bark, room)
    // The shadow map ends before the middle trees begin.
    mesh.castShadow = !rig.startsWith('mid'); mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0
    if (!sets.has(rig)) sets.set(rig, [])
    sets.get(rig).push(mesh); group.add(mesh)
  }
  const place = (rig, colour) => {
    for (const mesh of sets.get(rig) ?? []) if (mesh.count < mesh.instanceMatrix.count) {
      if (colour) mesh.setColorAt(mesh.count, colour)
      mesh.setMatrixAt(mesh.count++, matrix.compose(coord, q, scale))
    }
  }
  let row = Infinity, seen = Infinity
  const gaze = new Vector3()
  /** Plant the trees around the load that the camera can see or that may shade it. */
  function move(x, z, camera) {
    const v = Math.round(z / 4)
    camera.getWorldDirection(gaze)
    const heading = Math.round(Math.atan2(gaze.x, gaze.z) / 0.2) * 0.2, half = Math.atan(Math.tan(camera.fov * PI / 360) * camera.aspect) + 0.12
    const key = Math.round(heading * 50) + 1e3 * Math.ceil(half * 10)
    if (row === v && seen === key) return
    row = v; seen = key
    const eye = camera.position
    for (const set of sets.values()) for (const mesh of set) mesh.count = 0
    for (let j = v - 11; j <= v + 11; j++) for (let i = -11; i <= 11; i++) {
      const a = grain(i, j, seed), b = grain(i, j, seed + 17), c = grain(i, j, seed + 25), d = grain(i, j, seed + 75)
      const px = (i + a) * 4, pz = (j + b) * 4, side = abs(px)
      if (side < (wooded ? 7.8 : 3.6) + 1.2 * sin(pz * 0.5)) continue
      // Keep the low evening sun on the cask.
      if (material === 'mud' && px > 0 && side < 19) continue
      const away = Math.hypot(px - eye.x, pz - eye.z), turn = Math.atan2(px - eye.x, pz - eye.z) - heading
      const aside = abs(Math.atan2(sin(turn), cos(turn)))
      // Three metres of bough may reach into the picture from outside.
      if (abs(pz - z) > 13 || side >= 12) if (away > 5 && aside > half + Math.atan(3.4 / away) + 1.5 / away) continue
      const floor = ground.at(px, pz)
      q.setFromAxisAngle(axis, b * 2 * PI)
      // The wood closes up away from the lane. Young trees stand at its edge.
      const deep = material === 'mud' ? smooth(13, 21, side) : 0
      if (wooded && c < 0.34 + 0.3 * smooth(6, 20, side) + 0.3 * deep) {
        const young = material === 'mud' && side > 11 && side < 24 && grain(i, j, seed + 88) < 0.4
        const h = (0.34 + 0.5 * a * d + 0.34 * smooth(7, 22, side)) * (young ? 0.2 + 0.25 * b : 1)
        coord.set(px, floor - 0.1, pz); scale.set(h * (0.9 + 0.25 * d), h, h * (0.9 + 0.25 * d))
        const kind = d < 0.55 ? 0 : 1
        tone.setScalar(0.75 + 0.4 * b)
        if (side < 12) place('full0', tone)
        else if (side < (lean ? 20 : 27)) {
          place('mid' + kind, tone)
          scale.x *= 0.52; scale.z *= 0.52; scale.y *= 0.92
          place('solid' + kind, tone)
        }
      } else if (c > (wooded ? 0.9 : 0.86)) {
        const h = wooded ? 0.35 + 0.6 * a : 0.25 + 0.95 * a * a
        coord.set(px, floor - 0.06 * h, pz); scale.set(h, h * (0.75 + 0.4 * d), h)
        place('rock' + Math.floor(d * 3), wooded ? tone.setRGB(0.42, 0.42, 0.36) : tone.setRGB(0.85 + 0.2 * b, 0.8 + 0.16 * b, 0.72 + 0.14 * b))
      }
    }
    for (const set of sets.values()) for (const mesh of set) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true }
  }
  return { group, move, dispose() { foliage?.dispose(); dense.dispose(); stone.dispose(); for (const set of sets.values()) for (const mesh of set) mesh.dispose() } }
}

// A small picture of the sky and the bed lights the loads from all sides.
// The sun stays out of it, as the directional light already carries it.
function surroundings(horizon, zenith, glow, floor, direction) {
  const w = 64, h = 32, data = new Float32Array(4 * w * h), d = new Vector3(), c = new Color(), low = new Color()
  for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k += 4) {
    const up = (j + 0.5) / h * PI - PI / 2, around = ((i + 0.5) / w - 0.5) * 2 * PI
    d.set(cos(up) * cos(around), sin(up), cos(up) * sin(around))
    c.copy(horizon).lerp(zenith, 1 - Math.exp(-Math.max(0, d.y) * 3.4))
    const mu = Math.max(0, d.dot(direction))
    c.r += glow.r * 0.3 * mu ** 6; c.g += glow.g * 0.3 * mu ** 6; c.b += glow.b * 0.3 * mu ** 6
    c.lerp(low.copy(floor), smooth(0.04, -0.12, d.y))
    data[k] = c.r; data[k + 1] = c.g; data[k + 2] = c.b; data[k + 3] = 1
  }
  const t = new DataTexture(data, w, h, RGBAFormat, FloatType)
  t.mapping = EquirectangularReflectionMapping; t.magFilter = t.minFilter = LinearFilter; t.needsUpdate = true
  return t
}

export function makeLandscape(scene, ground, seed, kit, grade = 0, tsl = null) {
  const dome = sky(), sand = ground.material === 'sand' || ground.material === 'wetSand', rim = verge(ground, seed, kit)
  const lane = kit.lane ? makeLane(ground, seed, grade, kit) : null
  const near = ridge(seed + 47, sand, 0), distant = ridge(seed + 91, sand, 1)
  const sun = new DirectionalLight(), skies = new Map()
  const group = new Group(), direction = new Vector3(), direct = new Color(), ambient = new Color()
  sun.castShadow = true; sun.shadow.mapSize.set(1536, 1536)
  sun.shadow.normalBias = 0.012; sun.shadow.bias = -0.00021; sun.shadow.radius = 1.48
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 0.8, far: 49 })
  const across = new Vector3(), vertical = new Vector3()
  const texel = 22 / sun.shadow.mapSize.x
  const haze = makeHaze(scene, 9, 41, tsl)
  group.add(dome, near.mesh, distant.mesh, rim.group, sun, sun.target); scene.add(group)
  if (lane) group.add(lane.group)
  haze.cover(group); haze.cover(ground.group)
  function light(evening) {
    const horizon = new Color(evening ? 0xe9ad83 : sand ? 0xf0dfc3 : 0xc3d7e4), zenith = new Color(evening ? 0x4c5f8c : 0x5087bb)
    haze.set(horizon, zenith)
    // The sun stands ahead of the load and low. Snow shows its ruts best
    // when the sun comes from the far side.
    direction.fromArray((evening ? { snow: [-0.5, 0.25, -0.85], mud: [0.46, 0.28, -0.84] } : { snow: [-0.64, 0.56, -0.46], mud: [0.6, 0.62, -0.5], wetSand: [0.7, 0.44, -0.56] })[ground.material]
      ?? (evening ? [0.55, 0.25, -0.8] : [0.42, 0.5, -0.74])).normalize()
    dome.shade(horizon, direction, evening)
    across.crossVectors(axis, direction).normalize(); vertical.crossVectors(direction, across)
    direct.setRGB(evening ? 1.97 : 1.13, 1.04, evening ? 0.57 : 0.91)
    ambient.setRGB(evening ? 0.122 : 0.255, evening ? 0.191 : 0.388, evening ? 0.36 : 0.571)
    const mud = ground.material === 'mud'
    if (mud) { direct.multiplyScalar(1.7); ambient.multiplyScalar(0.92) }
    // Keep the grain of sunlit snow below white.
    if (ground.material === 'snow' && !evening) direct.multiplyScalar(0.76)
    ground.setSun(direction, direct, ambient)
    sun.color.setHex(evening ? 0xffb979 : 0xffefd7); sun.intensity = (evening ? 3.56 : 3.1) * (mud ? 1.6 : 1)
    if (!skies.has(evening)) {
      const floor = new Color().setRGB(...{ snow: [0.62, 0.68, 0.76], mud: [0.19, 0.135, 0.09], sand: [0.52, 0.35, 0.19], wetSand: [0.30, 0.20, 0.12] }[ground.material])
      if (evening) floor.multiplyScalar(0.55)
      skies.set(evening, surroundings(horizon, zenith, sun.color, floor, direction))
    }
    lane?.light(evening, horizon, zenith, sun.color, direction)
    scene.environment = skies.get(evening); scene.environmentIntensity = (evening ? 0.72 : 0.85) * (ground.material === 'mud' ? 1.35 : 1)
    near.shade(direction, horizon, zenith, evening); distant.shade(direction, horizon, zenith, evening)
  }
  function update(s, camera) {
    const y = ground.surfaceAt(s.x, s.z, support).undisturbed
    const focus = sun.target.position.set(s.x, y, s.z)
    const a = across.dot(focus), b = vertical.dot(focus)
    focus.addScaledVector(across, Math.round(a / texel) * texel - a)
      .addScaledVector(vertical, Math.round(b / texel) * texel - b)
    sun.position.copy(focus).addScaledVector(direction, 25)
    dome.position.copy(camera.position)
    near.mesh.position.set(camera.position.x, y - 0.55, camera.position.z)
    distant.mesh.position.copy(near.mesh.position)
    rim.move(s.x, s.z, camera); lane?.update(s)
  }
  const support = { normal: [0, 1, 0] }
  function release() {
    sun.shadow.dispose()
    sun.shadow.map = sun.shadow.mapPass = null
  }
  return { group, light, update, release, dispose() { release(); rim.dispose(); lane?.dispose(); for (const t of skies.values()) t.dispose(); scene.environment = null; group.removeFromParent() } }
}
