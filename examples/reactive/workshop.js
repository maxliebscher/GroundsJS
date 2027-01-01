// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Assemble the packed loads. tools/bake-tracks.mjs made them, this page needs
// only three.js. All finishes are standard materials with baked shade.
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, Vector2 } from 'three'
import { makeCask } from './cask.js'

/** Files of each piece under models/. */
export const models = { cart: ['cart'], barrel: ['barrel'], sledge: ['sledge', 'windlass'], axle: ['axle'] }
const finishes = {
  timber: { metalness: 0, bump: 0.9 }, bark: { metalness: 0, bump: 1 }, endgrain: { metalness: 0, bump: 0.7 },
  iron: { metalness: 0.45, bump: 0.8 }, paint: { metalness: 0.05, bump: 0.8 }, rubber: { metalness: 0, bump: 0.7 },
  stone: { metalness: 0, bump: 1 }, rope: { metalness: 0, bump: 1 }, mud: { metalness: 0, bump: 0.5 }, clod: { metalness: 0, bump: 0 }
}
export const mapNames = Object.keys(finishes).filter(name => name !== 'clod')

/** maps holds { map, normalMap, roughnessMap } by finish. Without it the colours alone remain. */
export function makeMaterials(maps = {}) {
  return Object.fromEntries(Object.entries(finishes).map(([name, { metalness, bump }]) => {
    const set = maps[name] ?? {}
    const m = new MeshStandardMaterial({ vertexColors: true, metalness, roughness: set.roughnessMap ? 1 : 0.92, ...set })
    if (set.normalMap) m.normalScale = new Vector2(bump, bump)
    m.name = name
    return [name, m]
  }))
}

/** One rope of varying length between two points of a group. */
function makeRope(material, radius) {
  const rings = 40, sides = 8, n = (rings + 1) * (sides + 1), index = []
  const position = new Float32Array(3 * n), normal = new Float32Array(3 * n), uv = new Float32Array(2 * n)
  for (let i = 0; i < rings; i++) for (let j = 0; j < sides; j++) {
    const k = i * (sides + 1) + j
    index.push(k, k + sides + 1, k + 1, k + 1, k + sides + 1, k + sides + 2)
  }
  const g = new BufferGeometry()
  for (const [name, data, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2]]) g.setAttribute(name, new BufferAttribute(data, size))
  g.setAttribute('color', new BufferAttribute(new Float32Array(3 * n).fill(0.8), 3)); g.setIndex(index)
  const mesh = new Mesh(g, material)
  mesh.name = 'rope'; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false
  // The pattern starts at the load, so the fibres travel with it.
  mesh.stretch = (from, to) => {
    const length = Math.hypot(to.y - from.y, to.z - from.z), dy = (to.y - from.y) / length, dz = (to.z - from.z) / length
    const sag = Math.min(0.05, 0.0016 * length * length)
    for (let i = 0, k = 0; i <= rings; i++) for (let j = 0; j <= sides; j++, k++) {
      const t = i / rings, a = j / sides * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), droop = 4 * sag * t * (1 - t)
      normal[3 * k] = c; normal[3 * k + 1] = s * dz; normal[3 * k + 2] = -s * dy
      position[3 * k] = from.x + (to.x - from.x) * t + c * radius
      position[3 * k + 1] = from.y + dy * length * t - droop + s * dz * radius
      position[3 * k + 2] = from.z + dz * length * t - s * dy * radius
      uv[2 * k] = t * length / (radius * 7); uv[2 * k + 1] = j / sides
    }
    for (const a of Object.values(g.attributes)) a.needsUpdate = true
  }
  return mesh
}

/** Parts hang in named rigs at their pivots. */
function assemble(data, materials) {
  const root = new Group(), rigs = { fixed: root }
  for (const { rig, mat, geometry } of data.meshes) {
    if (!rigs[rig]) {
      const group = rigs[rig] = new Group()
      group.name = rig
      if (data.pivots?.[rig]) group.position.fromArray(data.pivots[rig])
      root.add(group)
    }
    const mesh = new Mesh(geometry, materials[mat])
    mesh.name = mat; mesh.castShadow = mesh.receiveShadow = true
    rigs[rig].add(mesh)
  }
  return { root, rigs }
}

/** packs maps model names to the result of unpack. */
export function makeLoad(piece, packs, materials = makeMaterials()) {
  const { root, rigs } = (piece === 'barrel' ? makeCask : assemble)(packs[piece], materials), load = { piece, root, rigs }
  if (piece === 'cart') {
    // The front wheels tilt with their axle about the king bolt.
    rigs.front.position.set(0, 0, 0); rigs.steer.add(rigs.front)
  }
  if (piece === 'sledge') {
    const { radius } = packs.windlass, windlass = assemble(packs.windlass, materials)
    const wrap = windlass.rigs.drum.children.find(m => m.name === 'rope')
    load.rope = makeRope(materials.rope, 0.0155)
    load.eye = packs.sledge.eye
    load.windlass = Object.assign(windlass, { radius, height: windlass.rigs.drum.position.y, wrap, turns: 17, coils: wrap.geometry.index.count })
    load.station = new Group(); load.station.add(windlass.root, load.rope)
  }
  return load
}
