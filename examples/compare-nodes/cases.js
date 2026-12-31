// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to keep parity comparisons on the common moss baseline.
// Modified to add isolated controls for the throughput benchmark.
// Both the interactive comparison and the batch run use this catalogue.
import {
  BoxGeometry, Color, DirectionalLight, HemisphereLight, InstancedMesh, Matrix4, Mesh,
  MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector3,
} from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { surfaceNames, groundPresets, pavingKinds, pathKinds, growthModes } from 'groundsjs'

export const settings = Object.freeze({
  width: 640, height: 480, quality: 'high', view: 'detail', shadows: false,
  seconds: 1.75, seed: 815, sun: [-0.62, 0.88, 0.43], intensity: 2.15, sky: 1.34,
})

const groups = {
  surface: surfaceNames(),
  preset: Object.keys(groundPresets),
  terrain: ['ground', 'relief', 'weather', 'contacts', 'furrows'],
  paving: Object.keys(pavingKinds),
  path: pathKinds,
  stone: ['rows', 'walk', 'yellow', 'river', 'lanes', 'fan', 'segment', 'crazy'],
  reactive: ['snow', 'mud', 'sand', 'wetSand'],
  litter: ['drift', 'autumn', 'mulch', 'needles', 'verge', 'wall', 'roots', 'ivy', 'crossing'],
  growth: growthModes,
  flow: ['sheet', 'channel', 'fine'],
}
export const cases = Object.entries(groups).flatMap(([group, names]) =>
  names.map(name => ({ group, name, id: group + '-' + name })))

// Keep performance controls out of the image catalogue and its acceptance gate.
export const controls = ['empty', 'heavy'].map(name => ({ group: 'benchmark', name, id: 'benchmark-' + name }))

function reactive(api, material, options) {
  const bed = api.createReactiveGround({
    ...options, material, size: 6, resolution: 256, depth: 0.22, seed: settings.seed,
  })
  for (let i = -2; i <= 2; i++)
    bed.stamp({ kind: 'foot', x: -0.22 + 0.095 * (i % 2), z: i * 0.39, pressure: 0.9 })
  bed.stamp({ kind: 'tyre', x: 0.35, z: -1.6, fromZ: 1.6, width: 0.28, travel: 3.2, slip: 0.36 })
  bed.step(0.25)
  return bed
}

function field(api, renderer) {
  const Standard = renderer.isWebGPURenderer ? MeshStandardNodeMaterial : MeshStandardMaterial
  const material = api.ploughMaterial(new Standard({ color: 0x766347 }), {
    bearing: 0.39, far: 6, spacing: 0.22, width: 1.8, balk: 0.12,
    mask: (x, z) => Math.min(1, Math.max(0, 0.83 + x + 0.23 * z)),
  })
  const group = new Mesh(new PlaneGeometry(4, 4).rotateX(-Math.PI / 2), material)
  return { group, dispose() { group.geometry.dispose(); material.dispose() } }
}

async function footprints(api, renderer, ground) {
  const Standard = renderer.isWebGPURenderer ? MeshStandardNodeMaterial : MeshStandardMaterial
  const blocks = new InstancedMesh(new BoxGeometry(0.58, 0.28, 0.32), new Standard({ color: 0xcbb79c }), 2)
  blocks.setMatrixAt(0, new Matrix4().makeRotationY(0.33).setPosition(-0.49, 0.13, -0.37))
  blocks.setMatrixAt(1, new Matrix4().makeRotationY(-0.72).setPosition(0.29, 0.13, 0.26))
  blocks.castShadow = blocks.receiveShadow = true
  const release = ground.dispose
  ground.dispose = () => {
    blocks.removeFromParent()
    blocks.geometry.dispose()
    blocks.material.dispose()
    blocks.dispose()
    release()
  }
  const mask = await api.bakeContacts(renderer, [blocks], { size: [4, 4], reach: 0.24, texel: 0.03 })
  ground.setContacts([mask])
  ground.group.add(blocks)
  const [w, h] = mask.size, samples = new Float32Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++)
    samples[j * w + i] = mask.shade(4 * (i + 0.5) / w - 2, 4 * (j + 0.5) / h - 2)
  return samples
}

function liquid(api, name, renderer) {
  const f = api.createFlow({
    size: 5, resolution: 48, capacity: 48, channel: name !== 'sheet',
    bed: { at: (x, z) => 0.08 * x * x - 0.14 * z },
  })
  for (let i = 0; i < f.depth.length; i++) {
    const x = (i % f.resolution) * f.cell - 2.5, z = Math.floor(i / f.resolution) * f.cell - 2.5
    f.depth[i] = 0.36 * Math.exp(-1.6 * x * x - 0.87 * (z + 0.45) ** 2)
  }
  f.source(0, -0.9, 0.5, 0.6)
  f.add('branch', 0.28, 0.02, 0.84, 0.053, 0.39)
  f.add('stone', -0.31, 0.52, 0.32, 0.17)
  f.add('trunk', -0.58, -0.55, 0.73, 0.11, 0.67)
  for (let i = 0; i < 10; i++) f.add('twig', 0.07 * i, 0.4 - i * 0.09, 0.22, 0.016, i * 1.2)
  const view = api.createFlowView(f, renderer, name === 'fine' ? 96 : 48)
  try {
    for (let i = 0; i < 8; i++) f.step()
    return view
  } catch (error) { view.dispose(); throw error }
}

function create(api, { group, name }, renderer, textures, quality) {
  const options = { quality, textures, size: [4, 4], living: { moss: false } }
  const seed = settings.seed
  switch (group) {
    case 'benchmark':
      // Both layers run at close range. Gravel enables nine-step parallax
      // and stones, the weather layer adds shadow-casting litter and weeds.
      return api.createSurfaces({
        ...options, quality: 'high', cell: 0.025,
        layers: ['gravel', { surface: 'cobbles', mask: (x, z) => 0.48 + 0.36 * x - 0.18 * z }],
        weather: { seed, moisture: 0.55, age: 0.77, weeds: 0.52, moss: 0.65, litter: 0.85 },
      })
    case 'surface': return api.createSurfaces({ ...options, layers: [name] })
    case 'preset': return api.createSurfaces({ ...options, ...api.groundPresets[name] })
    case 'terrain':
      if (name === 'contacts') return api.createSurfaces({ ...options, layers: ['sand'] })
      if (name === 'furrows') return field(api, renderer)
      if (name === 'ground') return api.createGround({
        ...options, lawn: api.ellipse(0.76, 0, 0.84, 1.5), bed: api.ellipse(0.67, -0.18, 0.37, 0.58),
        grounds: api.createGrounds({ height: (x, z) => 0.1 * Math.sin(x * 2.3) * Math.cos(z) }),
      })
      if (name === 'relief') return api.createSurfaces({
        ...options, layers: ['cobbles', { surface: 'sand', mask: x => 0.48 + x }], cell: 0.045,
      })
      return api.createSurfaces({
        ...options, layers: ['pavers', { surface: 'aggregate', mask: (x, z) => 0.38 + x + 0.3 * z }],
        wetness: 0.72, damp: (_, z) => 0.5 + z, wear: x => Math.exp(-4 * x * x),
        drops: 0.38, weather: { age: 0.63, mud: 0.34, puddles: 0.5, algae: 0.3, moisture: 0.72 },
      })
    case 'paving': return api.createPaving({
      kind: name, seed, line: [[-3, -0.18], [3, 0.18]], band: [-2, 2],
      look: (x, z) => ({ wear: Math.exp(-3 * z * z), damp: 0.46 + 0.15 * x }),
    })
    case 'path': return api.buildPath(name, [[-7, 0], [7, 0]], {
      seed, detail: quality === 'low' ? 'low' : 'full',
    }, { heightAt: (x, z) => 0.02 * x + 0.01 * z })
    case 'stone': return api.createStoneField({ ...options, pattern: name, size: [4, 4.6], wetness: 0.42 })
    case 'reactive': return reactive(api, name, { quality })
    case 'litter': return api.createLitter({ ...options, bedType: name, seed, density: 88, size: [3, 3] })
    case 'growth': return api.createSurfaces({
      ...options, size: [2.4, 2.4], layers: ['slabs'],
      weather: { growth: name, moss: name === 'film' ? 0 : 1, algae: 1, age: 1, shade: 1, moisture: 1, seed },
    })
    case 'flow': return liquid(api, name, renderer)
    default: throw new Error('Unknown comparison case ' + group)
  }
}

// The renderers use different clip spaces. Give each its own camera with
// identical intrinsics and pose so neither can change the other's projection.
export async function makeScene(api, entry, renderer, textures, options = settings) {
  const { width, height, quality, view, shadows } = options
  const scene = new Scene()
  scene.background = new Color(0x303536)
  const camera = new PerspectiveCamera(43, width / height, 0.035, 90)
  if (entry.id === 'benchmark-empty') return { scene, camera, dispose() { scene.clear() } }
  const sun = new DirectionalLight(0xfff1de, settings.intensity)
  sun.position.fromArray(settings.sun).normalize().multiplyScalar(5)
  sun.castShadow = shadows
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.1, far: 12 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.normalBias = 0.003
  scene.add(sun, new HemisphereLight(0xe3efff, 0xb69b87, settings.sky))
  const ground = create(api, entry, renderer, textures, quality)
  let depth
  function dispose() {
    depth?.dispose()
    ground.dispose()
    sun.shadow.dispose()
    scene.clear()
  }
  try {
    const contacts = entry.id === 'terrain-contacts' ? await footprints(api, renderer, ground) : null
    const target = new Vector3(0, ground.at?.(0, 0) ?? 0, 0)
    if (entry.id === 'path-roundabout') target.x = -7.0
    if (entry.group === 'flow') target.y = 0.25
    const plan = view === 'plan'
    const scale = entry.id === 'path-roundabout' ? 7 : entry.group === 'growth' ? 0.65 : 1
    camera.position.set(...(plan ? [0, 4.55, 0.01] : [0.61, 1.05, 1.52])).multiplyScalar(scale).add(target)
    if (entry.id === 'benchmark-heavy') camera.position.set(0.26, 1.32, 0.73).add(target)
    camera.lookAt(target)
    camera.updateMatrixWorld()
    scene.add(ground.group)
    ground.setSun?.(sun.position.clone().normalize())
    ground.update?.(camera, settings.seconds)
    if (entry.id === 'terrain-relief') {
      depth = api.createGroundDepth(ground, { quality })
      await depth.prepare(renderer)
      depth.update(renderer, camera)
    }
    const fields = entry.group === 'flow' ? { surface: ground.surfaceMap.renderTarget, solver: ground.target } : null
    const fixture = { scene, camera, fields, contacts, dispose }
    if (entry.id === 'benchmark-heavy') {
      // One sun and one continuous ground mesh give us an independent
      // count of how many shadow maps the renderer really updated.
      let passes = 0
      const before = ground.mesh.onBeforeShadow
      ground.mesh.onBeforeShadow = function (...args) { passes++; before.apply(this, args) }
      fixture.shadowPasses = () => passes
    }
    return fixture
  } catch (error) { dispose(); throw error }
}
