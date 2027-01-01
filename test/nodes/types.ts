// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Cover static paving wear and the new local bark samples.
// Check the public soil options, reusable sample and factory-specific results.
import * as GL from 'groundsjs'
import * as G from 'groundsjs/nodes'
import { createGrounds } from 'groundsjs/height'
import { createPaving } from 'groundsjs/paving'
import { bakeGround, buildGround, loadGround, serveGround } from 'groundsjs/worker'
import { buildPath } from 'groundsjs/paths'
import { createFlow, createFlowView } from 'groundsjs/flow'
import { createReactiveGround } from 'groundsjs/reactive'
import { MeshStandardMaterial, PerspectiveCamera, RenderTarget, Scene, WebGLRenderer, WebGLRenderTarget } from 'three'
import { MeshStandardNodeMaterial, NodeMaterial, WebGPURenderer } from 'three/webgpu'

declare const gpu: WebGPURenderer
declare const gl: WebGLRenderer
declare const textures: G.GroundTextures
const camera = new PerspectiveCamera()
const site: G.SoilOptions = { seed:41, height:(x,z)=>.15*Math.sin(x+z), outcrops:[] }
const forest: G.BeechFloorOptions = { ...site, season:'summer', shade:(x,z)=>Math.sin(x+z)**2 }
const meadowOptions: G.MeadowSoilOptions = { ...site, cut:'long', size:[24,30], centre:[1,0], drought:true }
const beech = G.createBeechFloor(forest)
const meadow = G.createMeadowSoil(meadowOptions)
const beds: G.SoilGround[] = [beech, meadow]
for (const bed of beds) bed.update(camera)
const out: Partial<G.SoilSample> = {}
const litter = beech.surfaceAt(0,0,out)
const beechName: 'beechFloor' | undefined = litter?.name
const noCracks: 0 | undefined = litter?.crackExposure
const footing: 'leaves' | 'wood' | 'stone' | undefined = litter?.material
const grass: G.SoilSample<'meadowSoil'> | null = meadow.surfaceAt(0,0,out)
const soilKind: 'earth' | 'wood' | 'stone' | undefined = grass?.kind
const terrainHeight: number | null = meadow.at(4,5)
const soilMaterial: MeshStandardNodeMaterial = meadow.mesh.material
meadow.setWetness(.41)
const mean: G.LinearRgb = meadow.meanReflectance
const moisture: number | undefined = beech.surfaceAt(0,0)?.wet
// @ts-expect-error leaf season and mowing height are separate choices
G.createMeadowSoil({ cut:'summer' })
// @ts-expect-error drought applies only to meadow soil
G.createBeechFloor({ drought:true })
// @ts-expect-error soil beds use the node entry
GL.createBeechFloor()
meadow.dispose()
beech.dispose()
const options: GL.CreateSurfacesOptions = {
  layers: ['sand', { surface: 'lawn', mask: (x, z) => x + z }],
  living: { cavities: false, wetness: true, reveal: true },
  textures, wetness: 0.3, wear: (x, z) => x * z, quality: 'high',
}
const ground: G.SurfacesGround = G.createSurfaces(options)
const host = new MeshStandardNodeMaterial()
const classic = new MeshStandardMaterial()
const terrain = createGrounds({ height: (x, z) => x - z })
const slope: GL.GroundNormal = [0, 1, 0]
const written: GL.GroundNormal = terrain.normal(0, 1, .035, slope)
declare const presetKey: keyof typeof GL.groundPresets
const possible = GL.createSurfaces(GL.groundPresets[presetKey])
// @ts-expect-error a dynamic preset can have its own imprint grid
GL.createGroundDepth(possible)
if (!possible.grid) GL.createGroundDepth(possible)
const maybeNodes = G.createSurfaces(G.groundPresets[presetKey])
// @ts-expect-error both renderers require proof of a regular mesh
G.createGroundDepth(maybeNodes)
if (!maybeNodes.grid) G.createGroundDepth(maybeNodes)
GL.groundPresets.gardenPath = { layers: ['sand'] }
function prepareIfRegular(value: GL.SurfacesGround) {
  if (!value.grid) GL.createGroundDepth(value)
}
const plain = GL.createSurfaces({ layers: ['slabs'], grounds: terrain, material: classic, weather: null })
GL.createGroundDepth(plain)
const field: Float32Array = GL.readField(plain.uniforms.gMap.value)
G.readField(ground.uniforms.gMap.value, field)
const film: number = ground.uniforms.gWet.value
const drying: number = plain.uniforms.gReceding.value
const switches: G.LivingGroundOptions = { cavities: true, wetness: false }
const shade: G.GroundWeather = { growth: 'carpet', moss: .9, treeFoot: (x, z) => Math.hypot(x, z) - .2,
  barkSites: [{ at: [.2,.16,0], normal: [1,0,0], cover: .7, moisture: .9 }] }
const bed = G.createSurfaces({ layers: ['forestFloor'], weather: shade, living: { moss: true } })
bed.uniforms.gMossBed?.value.toArray()
bed.uniforms.gMossTile?.value.image
G.createLitter({ bedType: 'forest', living: { moss: false } })
G.createSurfaceMaterial({ layers: ['slabs'], size: [2, 2], weather: { growth: 'joints', moss: .9 } })
const traffic = (x: number, z: number) => Math.abs(z - .08 * Math.sin(x)) < .14 ? 1 : .06
G.createSurfaces({ layers: ['wildCobbles'], wear: traffic, weather: { growth: 'joints', moss: 1, wear: traffic } })
// @ts-expect-error a tree footprint is a signed distance field
G.createSurfaces({ layers: ['forestFloor'], weather: { treeFoot: 1 } })
// @ts-expect-error a bark sample also needs a surface normal
G.createSurfaces({ layers: ['forestFloor'], weather: { barkSites: [{ at: [0,0,0], cover: .7, moisture: 1 }] } })
// @ts-expect-error the legacy entry has no node moss switch
GL.createSurfaces({ layers: ['forestFloor'], living: { moss: true } })
GL.createSurfaceMaterial({ layers: ['sand'], living: switches })
GL.createGroundDepth(GL.createSurfaces(GL.groundPresets.fieldRoad))
GL.createStoneField({ pattern: 'fan', material: classic })
G.createStoneField({ pattern: 'fan', material: host })
G.createLitter({ material: host, weather: null })
const leaves: G.LitterOptions = { species: ['oak', 'birch', 'maple'], season: 'winter', decay: .81 }
G.createSurfaces({ layers: ['forestFloor'], litter: leaves })
GL.createLitter({ bedType: 'forest', ...leaves, wetness: .24 }).setWetness(1)
G.createLitter({ bedType: 'shingle', seed: 54, bakedOnly: true })
const relief: typeof GL.reliefGLSL = G.reliefGLSL
relief('inlay', { relief: .008, feature: .08, mean: .002 })
GL.createSurfaces({ layers: ['forestFloor'], litter: { bakedOnly: true } })
GL.createSurfaces({ layers: ['forestFloor'], litter: false })
// @ts-expect-error Only the available deciduous species can be selected.
GL.createLitter({ species: ['pine'] })
GL.createSurfaceMaterial({ layers: ['slabs'], weather: null, living: false })
// @ts-expect-error only documented material controls are accepted
G.createSurfaceMaterial({ layers: ['sand'], living: { highlights: false } })
G.createSurfaceMaterial({ layers: ['snow'], state: true, wear: 0 })
GL.createSurfaces({ layers: ['forestFloor'], outcrops: [], wear: (x, z) => Math.abs(x + z) })
const bedding: number | undefined = G.getSurface('crackedClay').settle?.(.7, .3)
// @ts-expect-error a comparison switch is a boolean
G.createSurfaces({ layers: ['sand'], living: { wetness: .8 } })
createPaving({ line: [[0, 0], [1, 0]], material: classic })
buildPath('road', [[-2, 0], [2, 0]])
const moving = createReactiveGround({ material: 'mud' })
const classicTarget: WebGLRenderTarget = createFlowView(createFlow({ bed: moving }), gl).target
const imprinted = GL.createSurfaces(GL.groundPresets.tractorTrack)
const columns: number = imprinted.grid.columns
// @ts-expect-error a baked imprint grid cannot also use the depth mesh
GL.createGroundDepth(imprinted)
// @ts-expect-error the same restriction applies to explicit imprints
GL.createGroundDepth(GL.createSurfaces({ layers: ['sand'], imprints: true }))
// @ts-expect-error campGround always builds an imprint grid
GL.createGroundDepth(GL.createSurfaces(GL.campGround()))
// @ts-expect-error the node backend uses the same regular mesh
G.createGroundDepth(G.createSurfaces(G.groundPresets.leafMud))
// @ts-expect-error an object-valued imprint setting also builds a grid
G.createGroundDepth(G.createSurfaces({ layers: ['sand'], imprints: { samples: 2 } }))
const shader: G.SurfaceMaterial = G.createSurfaceMaterial({ ...options, material: host })
const materials: MeshStandardNodeMaterial[] = [
  G.ploughMaterial(new MeshStandardMaterial()), G.ploughMaterial(shader.material),
  G.createPavingMaterial(), G.createStoneField().mesh.material,
  G.createGround({ textures }).mesh.material, ground.mesh.material,
  G.createLitter({ bedType: 'ivy', weather: { growth: 'mint' } }).mesh.material,
]
const paving: G.Paving = G.createPaving({ line: [[0, 0], [1, 0]], material: materials[2] })
const road = G.buildPath('road', [[-2, 0], [2, 0]])
materials.push(G.layRoad(road, { material: paving.material }).material)
if (ground.grid) throw new Error('Expected a regular ground')
const depth = G.createGroundDepth(ground)
const prepared: Promise<void> = depth.prepare(gpu)
const prewarmed: Promise<void> = depth.prepare(gpu, { scene: new Scene(), camera })
// @ts-expect-error a visible precompile also needs the destination scene's lights
depth.prepare(gpu, { camera })
const pixels: number = depth.update(gpu, camera)
const contacts: Promise<G.BakedContacts> = G.bakeContacts(gpu, [ground.mesh], { size: [4, 4] })
const immediate: GL.BakedContacts = GL.bakeContacts(gl, [ground.mesh], { size: [4, 4] })
const snow: G.ReactiveGround = G.createReactiveGround({ material: 'snow' })
const node: NodeMaterial = snow.mesh.material
snow.stamp({ kind: 'tyre', x: 0, z: 0, fromZ: 1 })
const flow: G.Flow = G.createFlow({ resolution: 32, channel: true })
const view = G.createFlowView(flow, gpu)
const nodeTarget: RenderTarget = view.target
createFlowView(createFlow(), gl, { side: 256, light: 'scene' })
G.createFlowView(flow, gpu, { light: 'scene' })
createReactiveGround({ light: 'scene' }).setSun()
G.createReactiveGround({ light: 'daylight' }).setSun()
// @ts-expect-error lighting is a named mode
G.createFlowView(flow, gpu, { light: true })
view.update()
view.dispose()
// @ts-expect-error a classic renderer cannot run a TSL flow view
G.createFlowView(flow, gl)
// @ts-expect-error ground depth requires a ground from the nodes entry
G.createGroundDepth(GL.createSurfaces(options))
// @ts-expect-error readback is asynchronous for both node backends
const sync: G.BakedContacts = G.bakeContacts(gpu, [], { size: [4, 4] })

const snowOptions: GL.SnowSurfaceOptions = { state: true, sunlight: [.85, .27, -.51], resolution: 136, facets: 128 }
const snowSample: G.SnowSample = (x, z, out) => {
  if (x > 10) return null
  out.height = .01 * z
  out.pressure = .15
  out.debris = .01
  out.normal[1] = 1
  return out
}
const cover: G.SnowSurface = G.createSnowSurface(snowOptions)
const iceLight: MeshStandardNodeMaterial = cover.clumpMaterial
cover.invalidate(-.1, -.2, .1, .2, .005)
const changed: boolean = cover.update(camera, snowSample, gpu)
const powder: GL.SnowSurface = GL.createSnowSurface({ footprint: (x, z, r) => Math.abs(x + z) / r })
const white: MeshStandardMaterial = powder.material
powder.setCentre(1, 0)
powder.setSun(0, 1, 0)
powder.update(camera, snowSample, gl)
// @ts-expect-error a node cover needs the common renderer
cover.update(camera, snowSample, gl)
// @ts-expect-error a classic cover needs the classic renderer
powder.update(camera, snowSample, gpu)
powder.dispose()
cover.dispose()

plain.setContacts([{ shade: (x, z) => x + z > 0 ? .5 : 1 }])
ground.setContacts([{ shade: () => .5 }])
const contactSize: number = immediate.size[0]
const mixture: G.SurfaceClodsDescription = {
  cell: .04, share: .75, radius: [.003, .03],
  sink: -.2, height: .6, soil: true, shard: false, broken: true, buried: false,
  accept: (x, z) => x + z > 0, grade: (x, z) => x < z ? mixture : null,
}
const rounded: GL.SurfaceClodsDescription = {
  cell: .05, share: .6, radius: [.006, .012], round: true, oval: .25,
  site: (i, j, infill, out) => Object.assign(out, {
    x: i + .5, z: j + .5, radius: infill ? 0 : .25, h: [0, 0, 0, .4],
  }),
}
// @ts-expect-error Loose litter requires the ground mesh and scatter pass.
GL.createSurfaceMaterial({ layers: ['forestFloor'], litter: { bedType: 'autumn' } })
const described = (input: { moss: number }): GL.CreateSurfacesOptions => ({ layers: ['cobbles'], weather: { moss: input.moss } })
serveGround(G.createSurfaces, described)
const loaded: Promise<G.SurfacesGround> = loadGround(G.createSurfaces, described, { createWorker: () => new Worker('./yard.js'), input: { moss: 1 } })
const rebuilt: G.SurfacesGround = buildGround(G.createSurfaces, options, bakeGround(G.createSurfaces, options))
