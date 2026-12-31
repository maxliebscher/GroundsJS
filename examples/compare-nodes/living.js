// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to compare the common finishes independently of node moss.
// Local hardware protocol. One coordinate system for pictures and timed draws.
import {
  BufferAttribute, Color, DataTexture, DataUtils, DirectionalLight, EquirectangularReflectionMapping,
  HalfFloatType, HemisphereLight, Mesh, PerspectiveCamera, PointLight, RGBAFormat, Scene,
} from 'three'
import { benchmark, benchmarkDefaults, summarize } from './benchmark.js'
import { comparePixels, darkPeak } from './metrics.js'
import { litterPaths, litterScene, litterShots } from './litter.js'
import { grainCheck } from './grain.js'

const { width, height } = benchmarkDefaults
export const paths = { Walk: 480, Close: 180, Far: 240 }
const rad = Math.PI / 180
const views = Object.keys(paths)
const isolation = { cavities: false, wetness: false, reveal: false }
// A smooth plane with 20% roughness checks the reprojection at grazing incidence.
const smoothBed = {
  name: 'flatControl', family: 'paved', depth: () => 0,
  step: { kind: 'stone', material: 'stone', hard: true },
  glsl: 'void flatControlSurface(vec2 p,inout Surface s){ s.rough=.2; s.colour=vec3(.21); }',
}
const sweep = { series: true, views: ['Walk', 'Close'] }
const finishes = ['forestFloor', 'cobbles', 'romanMosaic', 'crackedClay', 'snow']
export const catalogueChecks = [
  'bed', 'planks', 'rammedEarth', 'pebbles', 'asphalt', 'sand', 'floorboards', 'terrazzo', 'gravel', 'parquet',
]
export const livingShots = [
  { id: 'moving-grain', name: 'cobbles', motion: 'reference', wet: 1, damp: .33 },
  { id: 'washed-grain', name: 'aggregate', motion: 'reference', wet: 1, damp: .33 },
  { id: 'plate', name: 'treadPlate', motion: 'reference', wear: .98 },
  { id: 'ice-distance', name: 'puddleIce', motion: 'compare', baseline: iceControl, views: ['Walk', 'Far'] },
  { id: 'ice-slide', name: 'puddleIce', motion: 'reference', views: ['Close'], size: 4 },
  { id: 'wax-slide', name: 'floorboards', motion: 'reference', views: ['Close'], size: 4 },
  { id: 'dry-grain', name: 'sand', motion: 'reference', views: ['Walk', 'Close'] },
  { id: 'smooth', name: { surface: smoothBed }, motion: 'reference', views: ['Walk'], tilt: 4 },
  { id: 'glazed', name: 'cobbles', motion: 'reference', integrated: true, wet: 1, damp: .33 },
  { id: 'glazed-aggregate', name: 'aggregate', motion: 'reference', integrated: true, wet: 1, damp: .34 },
  { id: 'open-joints', name: 'wildCobbles', feature: 'cavities', sun: 8, weather: null, series: true },
  { id: 'noon', name: 'wildCobbles', feature: 'cavities', sun: 75, weather: null, local: true },
  { ...sweep, id: 'road', name: 'roadAsphalt', feature: 'cavities', sun: 8, x: -.74 },
  { ...sweep, id: 'fitted', name: 'polygonSlabs', feature: 'cavities', sun: 8 },
  { ...sweep, id: 'moss', name: 'wildCobbles', feature: 'cavities', sun: 8 },
  { ...sweep, id: 'fissure', name: 'crackedClay', feature: 'cavities', sun: 8, x: -1.18 },
  { id: 'second-lamp', name: 'roadAsphalt', feature: 'cavities', lamp: true, size: 4, views: ['Close'], x: -.74, control: true },
  { id: 'no-sun', name: 'polygonSlabs', feature: 'cavities', sun: 0, size: 4, views: ['Close'], control: true },
  { id: 'traced', name: 'cobbles', feature: 'cavities', size: 4, views: ['Close'], control: true },
  { id: 'traced-page', name: 'cobbles', depth: true, feature: 'cavities', size: 4, views: ['Close'], control: true },
  { id: 'pores', name: 'sand', feature: 'wetness', wet: .35, series: true },
  { id: 'film', name: 'sand', feature: 'wetness', wet: 1, local: true },
  { id: 'drying', name: 'rammedEarth', feature: 'wetness', wet: .55, peak: 1, series: true },
  ...['slabs', 'asphalt', 'cartTrack', 'ironMud', 'treadPlate'].map(name =>
    ({ ...sweep, id: 'wet-' + name, name, feature: 'wetness', wet: .7, hdr: true })),
  { id: 'slope', name: 'slabs', feature: 'wetness', size: 4, tilt: 15, wet: .7, weather: { puddles: 1 }, views: ['Close'] },
  { ...sweep, id: 'gravel-pores', name: 'gravel', feature: 'wetness', wet: .35 },
  { id: 'gravel-page', name: 'gravel', feature: 'wetness', wet: .8, depth: true, series: true, views: ['Close'], size: 4 },
  { id: 'boundary', feature: 'reveal' },
  { id: 'boundary-depth', feature: 'reveal', depth: true },
  { id: 'combined', wet: .8, hdr: true },
  { id: 'crossing', name: 'cobbles', sand: true, hdr: true, ramp: true, x: 4.55 },
  { id: 'medium', quality: 'medium', wet: .7 },
  { id: 'medium-depth', quality: 'medium', wet: .7, depth: true },
  { id: 'low', quality: 'low', wet: .7, control: true },
  ...finishes.map(name => ({ id: 'finish-' + name, name, finish: true, wet: .78, sun: 32 })),
  ...catalogueChecks.map(name => ({ id: 'catalogue-' + name, name, finish: true, catalogue: true, wet: .78, sun: 32 })),
  { id: 'profile', name: 'cartTrack', finish: true, catalogue: true, wet: .78, sun: 32 },
  { id: 'clay-rim', name: 'crackedClay', finish: true, wet: .44, sun: 22, x: -1.18, z: -.34, views: ['Close'] },
  { id: 'fresh', name: 'snow', finish: true, wet: .78, wear: 0, sun: 22, views: ['Close'] },
  { id: 'snow-light', name: 'snow', finish: true, cover: true, quality: 'medium', control: true, wear: packed, sun: 16 },
  { id: 'moss-depth', name: 'slabs', depth: true, shadow: true, sun: 25, size: 2, views: ['Close'],
    finish: true, wet: .68, weather: { moss: 1, moisture: 1, shade: 1, age: 1, litter: .4 } },
  { id: 'rail-turn', name: { surface: 'tramJunction', angle: Math.PI / 4, scale: .8 }, x: .53,
    finish: true, sun: 25, size: 3, wet: .63, views: ['Close'] },
  { id: 'root-contact', roots: true, finish: true, wet: .76, sun: 32, views: ['Close'] },
]

export function setView(camera, view, t, x = -.45, tilt = 0) {
  const close = view === 'Close', walk = view === 'Walk'
  const eye = close ? .22 : 1.65
  const forward = close ? .45 : walk ? eye / Math.tan(15 * rad) : 16
  const pan = close || walk ? 0 : (20 * t - 10) * rad
  const start = close ? x : walk ? 12 * t - 6 : -10
  camera.position.set(start, eye + start * tilt, close ? .6 * (t - .5) : 0)
  const target = start + forward * Math.cos(pan)
  camera.lookAt(target, target * tilt, camera.position.z + forward * Math.sin(pan))
  camera.updateMatrixWorld()
}

// A fixed, procedurally lit strip. Use the same linear map for both renderers.
function strip() {
  const w = 256, h = 128, data = new Uint16Array(w * h * 4)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = 4 * (j * w + i)
    const v = j < 64 ? .04 : .27 + (j < 93 && Math.abs(i - 135) < 3 ? 5 : 0)
    for (let c = 0; c < 4; c++) data[k + c] = DataUtils.toHalfFloat(c === 3 ? 1 : v * (.86 + .07 * c))
  }
  const map = new DataTexture(data, w, h, RGBAFormat, HalfFloatType)
  map.mapping = EquirectangularReflectionMapping
  map.needsUpdate = true
  return map
}

// The control uses the same tessellation, relief, lens centres and weather.
// Suppress only the projected area correction on the old ice lenses.
function iceControl(api) {
  const ice = api.getSurface('puddleIce')
  const glsl = ice.glsl.replace('float blur=smoothstep(.004,.012,gFp);', 'float blur=0.;')
  if (glsl === ice.glsl) throw new Error('Missing ice coverage control')
  return { ...ice, glsl }
}

// The same host mesh and compression data for a cold bake and a local
// relight. Only the initial light map differs. Both final images must match.
function packed(x, z) {
  const edge = z - .32 * Math.sin(1.63 * x) - .08
  return .82 * Math.exp(-14 * edge * edge)
}

function snowCheck(snow, ground, renderer, camera, cx, incremental) {
  const geometry = ground.mesh.geometry, p = geometry.attributes.position
  const state = new BufferAttribute(new Float32Array(p.count * 4), 4)
  for (let i = 0; i < p.count; i++) state.setY(i, packed(p.getX(i), p.getZ(i)))
  geometry.setAttribute('groundState', state)
  let cold = incremental
  function sample(x, z, out) {
    const height = ground.at(x, z)
    if (height == null) return null
    const initial = cold && Math.abs(x - cx) < .22 && Math.abs(z) < .19
    const pressure = packed(x, z)
    out.height = height + (initial ? .048 * pressure : 0)
    out.pressure = initial ? 0 : pressure
    return out
  }
  snow.update(camera, sample, renderer)
  if (incremental) {
    cold = false
    snow.invalidate(cx - .22, -.19, cx + .22, .19)
    snow.update(camera, sample, renderer)
    if (!snow.stats.shaded || snow.stats.shaded >= snow.map.image.width ** 2)
      throw new Error('Expected a local snow relight')
  }
  return new Mesh(geometry, snow.material)
}

export async function livingScene(api, renderer, textures, shot, enabled, view) {
  if (shot.mode) return litterScene(api, textures, shot, enabled, view)
  const { size = 32, name, quality = 'high', feature, sun = 12, finish } = shot
  const wet = finish && !enabled ? 0 : shot.wet ?? 0
  const extended = shot.catalogue && view === 'Far' && shot.size == null
  const local = (finish || ((shot.series || shot.local) && view !== 'Far')) && shot.size == null
  const area = extended ? [22, 8] : local ? (view === 'Close' ? [4, 4] : [14, 6]) : [size, size]
  const centre = extended ? [6, 0] : local && view !== 'Close' ? [2, 0] : [0, 0]
  const scene = new Scene(), camera = new PerspectiveCamera(43, width / height, .025, 90)
  const slope = Math.tan((shot.tilt ?? 0) * rad)
  const light = new DirectionalLight(0xfff1de, 2.15)
  const azimuth = finish ? -.88 : 0
  light.position.set(Math.cos(sun * rad) * Math.cos(azimuth), Math.sin(sun * rad), Math.cos(sun * rad) * Math.sin(azimuth))
  if (sun) scene.add(light)
  if (shot.lamp) {
    const lamp = new PointLight(0xdce9ff, .5)
    lamp.position.set(-.3, .45, .2)
    scene.add(lamp)
  }
  scene.add(new HemisphereLight(0xe3efff, 0xb69b87, 1.34))
  scene.background = new Color(0x303536)
  if (shot.hdr) scene.environment = strip()
  const layers = shot.sand ? ['cobbles', { surface: 'sand', mask: (x, z) => .5 + .21 * (x - 5) + .16 * z }] :
    shot.baseline && !enabled ? [{ surface: shot.baseline(api) }] :
    name ? [name] : [{ surface: 'pavers', angle: .23, scale: 1.04 },
      { surface: 'aggregate', angle: -.27, scale: .87, mask: (x, z) => .5 + z + .08 * Math.sin(x * 3) }]
  const living = shot.motion ? !!shot.integrated : finish || (enabled && (feature ? { ...isolation, [feature]:true } : true))
  const ground = shot.roots ? api.createLitter({
    ...api.groundPresets.leafMud, textures, quality, size: area, bedType: 'roots', density: 0,
  }) : api.createSurfaces({
    layers, textures, quality, size: area, centre,
    wetness: shot.peak ?? wet, damp: shot.damp, wear: shot.wear,
    grounds: name === 'cartTrack'
      ? api.getSurface('cartTrack').profile([[-8, -.72], [9, -.72], [19, .81]])
      : api.createGrounds({ seed: 815, height: x => slope * x }),
    weather: shot.weather,
    living: living && { ...living, moss:false },
  })
  let depth, snow
  const shadows = renderer?.shadowMap?.enabled
  function pose(t) {
    setView(camera, view, finish && view === 'Walk' ? 1.7 / 12 : t, shot.x ?? (finish ? -.445 : -.45), slope)
    if (finish) {
      camera.position.z += shot.z ?? (view === 'Close' ? .037 : view === 'Walk' ? .067 : .071)
      camera.updateMatrixWorld()
    }
    if (shot.ramp) ground.setWetness(t)
    ground.update(camera, 0)
    depth?.update(renderer, camera)
  }
  function condition(value) {
    if (feature === 'cavities') {
      light.position.set(Math.cos(value * rad), Math.sin(value * rad), 0)
      ground.setSun(light.position)
    } else ground.setWetness(value)
    pose(.5)
  }
  function dispose() {
    if (shot.shadow && renderer?.shadowMap) renderer.shadowMap.enabled = shadows
    depth?.dispose()
    snow?.dispose()
    ground.dispose()
    scene.environment?.dispose()
    light.shadow.dispose()
    scene.clear()
  }
  try {
    if (shot.shadow && renderer?.shadowMap) {
      light.castShadow = renderer.shadowMap.enabled = true
      light.position.multiplyScalar(4)
      Object.assign(light.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: .1, far: 8 })
      light.shadow.camera.updateProjectionMatrix()
      light.shadow.normalBias = .002
    }
    if (!shot.cover) scene.add(ground.group)
    ground.setSun(light.position)
    ground.setWetness(wet)
    if (shot.depth) {
      depth = api.createGroundDepth(ground, { quality })
      await depth.prepare(renderer)
    }
    pose(.5)
    if (shot.cover) {
      snow = api.createSnowSurface({ state: true, resolution: 192, pitch: view === 'Close' ? .006 : .022,
        centre, sunlight: light.position.toArray() })
      scene.add(snowCheck(snow, ground, renderer, camera, centre[0], enabled), snow.group)
    }
    return { scene, camera, pose, slope, condition, dispose }
  } catch (error) { dispose(); throw error }
}

export function shotList() {
  return livingShots.flatMap(shot => (shot.views ?? views).map(view => ({ id: shot.id, view })))
}

// Conditions change on one live ground in each row. This checks that the
// moving sun, wet film and drying rim survive cached and compiled materials.
function sequenceSheet(shot, view) {
  const walk = shot.ramp
  if (view === 'Far' || (walk ? view !== 'Walk' : !shot.series)) return null
  const sun = shot.feature === 'cavities'
  const values = walk ? [0, .25, .5, .75, 1] : sun ? [8, 20, 45, 60, 75] :
    [0, .35, .55, .7, 1, .7, .55, .35, 0]
  const film = document.createElement('canvas')
  const w = walk ? 480 : 384, h = walk ? 270 : 192
  film.width = values.length * w
  film.height = 4 * (h + 26)
  const ctx = film.getContext('2d')
  ctx.fillStyle = '#17191b'
  ctx.fillRect(0, 0, film.width, film.height)
  ctx.font = '15px monospace'
  ctx.fillStyle = '#ece4cd'
  return {
    record(side, enabled, renderer, fixture) {
      const row = (2 * side + enabled) * (h + 26)
      for (let k = 0; k < values.length; k++) {
        const value = values[k]
        if (walk) fixture.pose(value)
        else fixture.condition(value)
        renderer.render(fixture.scene, fixture.camera)
        const state = walk ? (2 * k) + ' s / wet ' + value : sun ? 'sun ' + value + '°' : 'wet ' + value
        const label = [side ? 'nodes' : 'classic', enabled ? 'on' : 'off', state]
        ctx.fillText(label.join('   '), w * k + 10, row + 18)
        if (walk) ctx.drawImage(renderer.domElement, w * k, row + 26, w, h)
        else ctx.drawImage(renderer.domElement, (width - w) / 2, (view === 'Close' ? 540 : 675) - h / 2,
          w, h, w * k, row + 26, w, h)
      }
    },
    image: () => film.toDataURL('image/png'),
  }
}

export async function captureLiving(sides, textures, { id, view, litter }) {
  const shot = (litter ? litterShots : livingShots).find(s => s.id === id)
  const sheet = document.createElement('canvas'), frame = document.createElement('canvas')
  sheet.width = width
  sheet.height = 2 * (540 + 300 + 26)
  frame.width = width
  frame.height = height
  const context = sheet.getContext('2d'), pixels = frame.getContext('2d', { willReadFrequently: true })
  context.fillStyle = '#17191b'
  context.fillRect(0, 0, sheet.width, sheet.height)
  context.font = '15px monospace'
  context.fillStyle = '#ece4cd'
  const stats = {}
  const workload = litter ? [] : undefined
  const native = shot.motion === 'reference'
  const motion = shot.motion ? grainCheck(pixels, view, paths[view], !native) : null
  const sequence = sequenceSheet(shot, view)
  const classic = []
  for (let i = 0; i < 2; i++) {
    const { api, renderer } = sides[i]
    let reference
    for (let j = 0; j < 2; j++) {
      const fixture = await livingScene(api, renderer, textures, shot, !!j, view)
      try {
        const { scene, camera } = fixture
        if (litter) workload.push(fixture.probe)
        // A native sampling study has no second material. Its second
        // still checks the exact 4x subfrustum on both renderers.
        if (native && j) {
          const { x, y } = motion.stats.crop
          camera.setViewOffset(width * 4, height * 4, x * 4, y * 4, width, height)
        }
        await renderer.compileAsync(scene, camera)
        renderer.render(scene, camera)
        const x = 960 * j, y = 866 * i
        pixels.drawImage(renderer.domElement, 0, 0)
        const rgba = pixels.getImageData(0, 0, width, height).data
        if (!j) reference = rgba
        else if (!native) stats[i ? 'nodesChange' : 'classicChange'] = comparePixels(reference, rgba)
        if (i) stats[j ? 'on' : 'off'] = comparePixels(classic[j], rgba)
        else classic.push(rgba)
        const label = litter ? (shot.mode === 'wet' ? (j ? 'wet' : 'dry') :
          shot.mode === 'age' ? (j ? 'skeleton' : 'fresh') : (j ? 'on' : 'off')) :
          native ? (j ? '4x reference' : 'native') : shot.cover ? (j ? 'local relight' : 'cold bake') :
          shot.finish ? (j ? 'wet ' + shot.wet : 'dry') : (j ? 'on' : 'off')
        context.fillText([id, view, i ? 'nodes' : 'classic', label, 'overview + 1:1'].join('   '), x + 12, y + 18)
        context.drawImage(frame, x, y + 26, 960, 540)
        const crop = litter ? 390 : view === 'Walk' ? 525 : view === 'Far' ? (shot.catalogue ? 423 : 503) : 390
        context.drawImage(frame, 480, crop, 960, 300, x, y + 566, 960, 300)
        if (!native || !j) motion?.record(i, j, renderer, fixture)
        sequence?.record(i, j, renderer, fixture)
        if (shot.cover && view === 'Close') {
          // Check both a missing light and a live lamp dimmed to zero.
          for (const light of scene.children) if (light.isLight) {
            if (j) light.intensity = 0
            else light.visible = false
          }
          scene.background.set(0)
          await renderer.compileAsync(scene, camera)
          renderer.render(scene, camera)
          pixels.drawImage(renderer.domElement, 0, 0)
          const key = (i ? 'nodes' : 'classic') + (j ? 'ZeroIntensity' : 'NoLights')
          stats[key] = darkPeak(pixels.getImageData(0, 0, width, height).data)
        }
      } finally { fixture.dispose() }
    }
  }
  return { id, view, stats, workload, control: !!shot.control, image: sheet.toDataURL('image/png'),
    motion: native ? undefined : motion?.stats, sampling: native ? motion.stats : undefined,
    strip: motion?.image(), sequence: sequence?.image() }
}

// Both sides of a timed comparison run on the SAME renderer. The existing
// benchmark calibrates completed batches and alternates the order.
export async function timeLiving({ api, renderer }, textures, view, litter = false) {
  renderer.info.autoReset = false
  const shot = litter ? litterShots[0] : livingShots.find(s => s.id === 'combined')
  const side = enabled => ({ renderer, create: () => livingScene(api, renderer, textures, shot, enabled, view) })
  const empty = { scene: new Scene(), camera: new PerspectiveCamera() }
  const trial = await benchmark({ classic: side(false), nodes: side(true) }, empty, textures,
    { id: litter ? 'litter' : 'living', frames: (litter ? litterPaths : paths)[view], batches: 20 })
  const { classic: off, nodes: on } = summarize([trial])
  const valid = [off, on].every(s => s.gpuMsPerFrame?.count === 20)
  const delta = valid ? on.gpuMsPerFrame.p95 - off.gpuMsPerFrame.p95 : null
  return { view, off, on, delta, passed: valid && delta <= .6, samples: { off: trial.classic, on: trial.nodes } }
}
