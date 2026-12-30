// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { DirectionalLight, HemisphereLight, Matrix3, Mesh, PerspectiveCamera, PlaneGeometry, PointLight, Vector3 } from 'three'
import { createSurfaceMaterial } from '../src/material.js'
import { createSurfaces } from '../src/surfaces.js'
import { createGroundDepth } from '../src/depth/index.js'
import { mineralMap } from '../src/mineral.js'
import { revealGLSL, revealLayer } from '../src/surfaces/reveal.js'
import { readRecipe } from '../src/nodes/recipe.js'
import { clamp, smooth } from '../src/surfaces/base.js'
import * as nodes from '../src/nodes/index.js'
import { build } from './nodes/build.mjs'
import { motionViolations } from '../tools/nodes-report.mjs'
import { paths, setView, shotList, livingScene, livingShots } from '../examples/compare-nodes/living.js'
import * as standard from '../src/index.js'
import { bedProjection, reprojectionError, resolveCrop } from '../examples/compare-nodes/grain.js'

function fragment(factory) {
  const shader = {
    uniforms: {}, vertexShader: '',
    fragmentShader: '#include <common>\nvoid main() {\n#include <normal_fragment_maps>\n#include <aomap_fragment>\n}',
  }
  factory.material.onBeforeCompile(shader)
  return shader.fragmentShader
}

test('mineral mip levels retain progressively less slope energy', () => {
  const map = mineralMap(), { width, data } = map.image
  let values = Float32Array.from({ length: width * width * 2 }, (_, i) =>
    data[4 * (i >> 1) + 1 + (i & 1)] / 255 - .5)
  for (const lost of [0, .0111, .0175, .0195]) {
    const n = Math.sqrt(values.length / 2)
    let sum = 0
    for (const v of values) sum += v * v
    assert.ok(Math.abs(.01985 - sum / (n * n) - lost) < .0001)
    const next = new Float32Array(values.length / 4)
    for (let i = 0; i < next.length; i++) {
      const k = 2 * n * Math.floor(i / n) + 4 * (i >> 1) + (i & 1)
      next[i] = .25 * (values[k] + values[k + 2] + values[k + 2 * n] + values[k + 2 * n + 2])
    }
    values = next
  }
  map.dispose()
})

test('material quality never silently broadens wet highlights', () => {
  for (const layer of ['cobbles', 'treadPlate', 'aggregate']) {
    const enabled = createSurfaceMaterial({ layers: [layer] })
    const unknown = createSurfaceMaterial({ layers: [layer], living: { highlights: false } })
    try {
      for (const quality of ['high', 'medium', 'low']) {
        enabled.setQuality(quality)
        unknown.setQuality(quality)
        assert.equal(enabled.material.customProgramCacheKey(), unknown.material.customProgramCacheKey())
        assert.equal(fragment(enabled), fragment(unknown))
        assert.doesNotMatch(fragment(enabled), /DETAIL_AA|GRAIN_MOMENTS|gWashedSpread|barFinish/)
      }
    } finally { enabled.dispose(); unknown.dispose() }
  }
})

test('exposed aggregate keeps its own slope moment and the alpha height channel', () => {
  const tile = mineralMap(true)
  let energy = 0, min = 255, max = 0
  const { data } = tile.image
  for (let k = 0; k < data.length; k += 4) {
    energy += (data[k + 1] / 255 - .502) ** 2 + (data[k + 2] / 255 - .502) ** 2
    min = Math.min(min, data[k + 3])
    max = Math.max(max, data[k + 3])
  }
  assert.ok(Math.abs(4 * energy / data.length - .042) < .0001)
  assert.ok(max - min > 150)
  tile.dispose()
  const g = nodes.createSurfaces({ size: [.45, .45], living: { wetness: false },
    layers: ['sand', { surface: 'aggregate', scale: .8, mask: () => .5 }] })
  try {
    for (const backend of ['webgl', 'webgpu']) {
      const { fragment } = build(g.mesh, backend)
      assert.match(fragment, /1\.76/)
      assert.match(fragment, /0\.502/)
      assert.doesNotMatch(fragment, /undefined/)
    }
  } finally { g.dispose() }
})

for (const backend of ['webgl', 'webgpu']) test(backend + ' conserves the area of distant ice lenses on high', () => {
  const g = nodes.createSurfaceMaterial({ layers: ['puddleIce'], living: false })
  const mesh = new Mesh(new PlaneGeometry(), g.material)
  try {
    assert.match(build(mesh, backend).fragment, /0\.00005|5e-5/)
    g.setQuality('low')
    assert.doesNotMatch(build(mesh, backend).fragment, /0\.00005|5e-5/)
  } finally { g.dispose(); mesh.geometry.dispose() }
})

for (const backend of ['webgl', 'webgpu']) test(backend + ' lights cavities only under an isolated sun', () => {
  const g = nodes.createSurfaceMaterial({ layers: ['roadAsphalt'], size: [.25, .25] })
  const mesh = new Mesh(new PlaneGeometry(), g.material)
  const sky = new HemisphereLight(), sun = new DirectionalLight()
  const generate = lights => build(mesh, backend, null, false, null, { sceneLights: lights }).fragment
  for (const lights of [[sky], [sun, new PointLight()], [sun, new DirectionalLight()]]) {
    assert.doesNotMatch(generate(lights), /0\.9995/)
  }
  const shadowSun = new DirectionalLight()
  shadowSun.castShadow = true
  assert.doesNotMatch(generate([sun, shadowSun, sky]), /0\.9995/)
  assert.match(generate([shadowSun, sky]), /0\.9995/)
  const isolated = generate([sky, sun])
  assert.match(isolated, /0\.9995/)
  assert.match(isolated, /0\.56 \*/)
  g.dispose()
  mesh.geometry.dispose()
})

test('a coverage atlas has no implicit opening, and relief rays keep their own visibility', () => {
  for (const name of ['largeTerrazzo', 'ruttedIce', 'cobbles', 'planks', 'slabs']) {
    const g = nodes.createSurfaceMaterial({ layers: [name], size: [.25, .25] })
    const mesh = new Mesh(new PlaneGeometry(), g.material)
    assert.doesNotMatch(build(mesh).fragment, /0\.56 \* nodeVar\d+ \) \* \( 1\.0 - nodeVar/)
    if (!name.endsWith('Ice') && name !== 'largeTerrazzo') {
      g.setQuality('medium')
      assert.match(build(mesh).fragment, /0\.9995/)
    }
    g.dispose()
    mesh.geometry.dispose()
  }
})

test('a receding film remembers the high water mark without replacing maps or the program', () => {
  const field = createSurfaceMaterial({ layers: ['sand'], wetness: .8 })
  const key = field.material.customProgramCacheKey(), map = field.uniforms.gMap.value
  const rim = field.uniforms.gReceding
  for (const [value, expected] of [[.9, 0], [.85, .35], [.85, .35], [.7, 1], [.9, 0], [.4, 1], [0, 0], [.3, 0]]) {
    field.setWetness(value)
    assert.ok(Math.abs(rim.value - expected) < 1e-6)
    assert.equal(field.material.customProgramCacheKey(), key)
    assert.equal(field.uniforms.gMap.value, map)
  }
  field.dispose()
})

test('traced visibility replaces the cone, and standing water resolves after the cache and weather', () => {
  const ground = createSurfaces({ size: [.5, .5], layers: ['roadAsphalt'], weather: { puddles: 1 } })
  const field = { material: ground.mesh.material }
  assert.match(fragment(field), /#define LIVING_CAVITIES/)
  const depth = createGroundDepth(ground, { quality: 'low' })
  const code = fragment(field)
  assert.doesNotMatch(code, /#define LIVING_CAVITIES/)
  assert.ok(code.indexOf('gLevel=smoothstep') < code.indexOf('readDepth(p,V'))
  assert.ok(code.indexOf('readDepth(p,V') < code.indexOf('weather(p,gTex'))
  assert.ok(code.indexOf('weather(p,gTex') < code.indexOf('float startFilm='))
  depth.dispose()
  assert.match(fragment(field), /#define LIVING_CAVITIES/)
  ground.dispose()
})

test('a comparison or quality change leaves the support and step metadata in place', () => {
  const opts = { size: [1, 1], layers: ['slabs'], wetness: .64 }
  const a = createSurfaces(opts), b = createSurfaces({ ...opts, living: false })
  for (const q of ['medium', 'low', 'high']) {
    a.setQuality(q)
    const code = fragment({ material: a.mesh.material })
    assert.equal(code.includes('#define LIVING_WET'), q !== 'low')
    for (let i = 0; i < 13; i++) assert.deepEqual(a.surfaceAt(i / 16 - .4, .11), b.surfaceAt(i / 16 - .4, .11))
  }
  a.dispose()
  b.dispose()
})

test('the compiled reveal is symmetric at equal heights and preserves mask endpoints', () => {
  // Evaluate the scalar expression tree used by the node translator, so
  // a regression in the shader cannot hide behind a separate test equation.
  const tree = readRecipe(revealGLSL + 'void main(){}', { LIVING_REVEAL: 1 })
  const fn = tree.functions.get('revealGround')
  const ops = {
    '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b,
    clamp, smoothstep: smooth,
  }
  function weight(...args) {
    const scope = Object.fromEntries(fn.parameters.map((p, i) => [p.name, args[i]]))
    function value(e) {
      if (e.op === 'number') return Number(e.value)
      if (e.op === 'name') return scope[e.name]
      if (e.op === 'unary') return -value(e.a)
      if (e.op === 'call') return ops[e.name](...e.args.map(value))
      return ops[e.op](value(e.a), value(e.b))
    }
    for (const statement of fn.body) {
      if (statement.op === 'return') return value(statement.value)
      for (const v of statement.names) scope[v.name] = value(v.value)
    }
  }
  for (const softness of [.16, .215]) {
    assert.ok(Math.abs(weight(.5, -.01, -.01, .5, softness) - .5) < 1e-6)
    assert.ok(weight(.5, -.01, -.008, .5, softness) > .5)
    assert.ok(weight(.5, -.008, -.01, .5, softness) < .5)
    for (const noise of [0, .5, 1]) for (const depth of [-.04, 0, .04]) {
      let previous = 0
      for (let i = 0; i <= 100; i++) {
        const w = weight(i / 100, depth, -depth, noise, softness)
        assert.ok(w >= previous && w <= 1)
        if (i === 0 || i === 100) assert.equal(w, i / 100)
        previous = w
      }
    }
  }
})

test('visible layers and rotating pages share both the edge domain and the same call on quality changes', () => {
  const layers = [{ surface: 'pavers', angle: .37, scale: .8 }, { surface: 'aggregate', mask: () => .5, scale: 2 }]
  const ground = createSurfaces({ size: [.35, .35], layers })
  const depth = createGroundDepth(ground, { quality: 'low' })
  const call = revealLayer(...ground.layers.map(l => l.surface))
  const renderer = {
    getRenderTarget() {}, setRenderTarget() {}, getActiveCubeFace() {}, getActiveMipmapLevel() {},
    compile(quad) { this.page = quad.material.fragmentShader },
  }
  try {
    for (const quality of ['high', 'low', 'medium']) {
      ground.setQuality(quality)
      depth.prepare(renderer)
      const screen = fragment({ material: ground.mesh.material })
      const enabled = quality !== 'low'
      for (const shader of [screen, renderer.page]) {
        assert.equal(shader.includes('#define LIVING_REVEAL'), enabled)
        if (enabled) {
          assert.ok(shader.includes(call))
          assert.match(shader, /edge\s*=\s*gTex\(p\*\.9,\s*\.9\)/)
          assert.match(shader, /t\.depth \*= frame.z/)
        }
      }
      assert.equal(renderer.page.includes('p+warp'), !enabled)
    }
  } finally { depth.dispose(); ground.dispose() }
})

test('hardware paths have reproducible poses and unique filenames', () => {
  const c = new PerspectiveCamera(43, 16 / 9)
  const direction = new Vector3()
  setView(c, 'Walk', 0)
  assert.deepEqual(c.position.toArray(), [-6, 1.65, 0])
  assert.ok(Math.abs(c.getWorldDirection(direction).y + Math.sin(Math.PI / 12)) < 1e-6)
  setView(c, 'Walk', 1)
  assert.equal(c.position.x, 6)
  setView(c, 'Close', .5)
  assert.deepEqual(c.position.toArray(), [-.45, .22, 0])
  setView(c, 'Far', 0)
  const start = c.getWorldDirection(direction).clone()
  setView(c, 'Far', 1)
  assert.ok(Math.abs(start.setY(0).angleTo(c.getWorldDirection(direction).setY(0)) - Math.PI / 9) < 1e-6)
  assert.deepEqual(Object.values(paths), [480, 180, 240])
  const shots = shotList()
  assert.equal(new Set(shots.map(s => s.id + s.view)).size, shots.length)
  for(const name of ['puddleIce', 'treadPlate', 'cobbles', 'aggregate']){
    const ids=livingShots.filter(shot=>shot.name===name && shot.motion).map(s=>s.id)
    assert.deepEqual(new Set(shots.filter(s=>ids.includes(s.id)).map(s=>s.view)),new Set(Object.keys(paths)))
  }
})

test('the paired hardware fixture uses identical cameras, lighting and transforms', async () => {
  const shot = { ...livingShots.find(s => s.id === 'combined'), size: .4 }
  const a = await livingScene(standard, null, null, shot, false, 'Close')
  const b = await livingScene(nodes, null, null, shot, true, 'Close')
  try {
    for (const t of [0, .5, 1]) {
      a.pose(t)
      b.pose(t)
      assert.ok(a.camera.matrixWorld.equals(b.camera.matrixWorld))
      assert.ok(a.camera.projectionMatrix.equals(b.camera.projectionMatrix))
    }
    assert.deepEqual(a.scene.environment.image.data, b.scene.environment.image.data)
    const mesh = f => f.scene.getObjectByName('grounds-surface')
    assert.deepEqual(mesh(a).geometry.attributes.position.array, mesh(b).geometry.attributes.position.array)
    for (const backend of ['webgl', 'webgpu']) assert.match(build(mesh(b), backend).fragment, /0\.151/)
  } finally { a.dispose(); b.dispose() }
})

test('a missed motion or luminance target fails either side even when image parity is perfect', () => {
  const pair = (ratio, meanRatio) => ({
    off: { samples: 32, meanRatio: 1, rms: 1 }, on: { samples: 32, meanRatio, rms: ratio }, temporalRatio: ratio,
  })
  for (const id of ['moving-grain', 'washed-grain', 'plate', 'glazed', 'glazed-aggregate', 'ice-distance']) {
    const motion = { frames: 12, file: 'strip.png', classic: pair(.75, .95), nodes: pair(.75, 1.05) }
    const check = () => motionViolations({ id, motion })
    assert.deepEqual(check(), [])
    for (const key of ['classic', 'nodes']) {
      const good = motion[key]
      for (const ratio of [.75001, 1.07, null, NaN, -1, Infinity]) {
        motion[key] = pair(ratio, 1)
        assert.match(check().join(), new RegExp(key + ' temporalRatio'))
      }
      for (const mean of [.949, 1.051, 1.427, null, Infinity]) {
        motion[key] = pair(.74, mean)
        assert.match(check().join(), new RegExp(key + ' meanRatio'))
      }
      motion[key] = { ...pair(1.1, 1), temporalRatio: .1 }
      assert.ok(check().length)
      motion[key] = null
      assert.ok(check().length)
      motion[key] = good
    }
    assert.ok(motionViolations({ id }).length)
  }
})

test('native observations cannot count as a successful treatment', () => {
  const side = { native: { samples: 100, rms: .15, meanRatio: 1.1 } }
  const sampling = { frames: 12, file: 'native.png', classic: side, nodes: side }
  assert.deepEqual(motionViolations({ id: 'moving-grain', sampling }), [])
  assert.ok(motionViolations({ id: 'ice-distance', sampling }).length)
  assert.ok(motionViolations({ id: 'plate', sampling, motion: sampling }).length)
  side.temporalRatio = .7
  assert.ok(motionViolations({ id: 'glazed', sampling }).length)
})

test('the ice control isolates the footprint correction and keeps the original registry entry', async () => {
  const shot = { ...livingShots.find(s => s.id === 'ice-distance'), size: .6 }
  const ice = standard.getSurface('puddleIce')
  const before = ice.glsl
  for (const api of [standard, nodes]) for (const enabled of [false, true]) {
    const fixture = await livingScene(api, null, null, shot, enabled, 'Walk')
    try {
      const mesh = fixture.scene.getObjectByName('grounds-surface')
      if (api === nodes) {
        for (const backend of ['webgl', 'webgpu']) assert.doesNotMatch(build(mesh, backend).fragment, /undefined/)
      } else {
        const shader = fragment({ material: mesh.material })
        assert.equal(shader.includes('float blur=0.;'), !enabled)
        assert.equal(shader.includes('float blur=smoothstep(.004,.012,gFp);'), enabled)
      }
      assert.equal(ice.glsl, before)
    } finally { fixture.dispose() }
  }
})

test('the 4x crop resolves in linear light and records clipped RGB samples', () => {
  const pixels=new Uint8ClampedArray(16*4)
  pixels.fill(255,32)
  const luma=new Float32Array(1), display=new Uint8ClampedArray(4)
  assert.equal(resolveCrop(pixels,1,1,4,luma,display),8)
  assert.equal(luma[0],.5)
  assert.deepEqual([...display],[188,188,188,255])
  assert.throws(()=>resolveCrop(pixels,2,1,4,luma,display),/size/)
})

test('camera motion follows the same XZ point in full and 4x crop coordinates', () => {
  const camera=new PerspectiveCamera(43,16/9,.025,90)
  const world=new Vector3()
  for(const [view,cy] of [['Walk',468],['Far',628],['Close',285]]){
    const x=720,y=cy-135
    setView(camera,view,.5)
    world.set(0,0,.5).unproject(camera)
    world.sub(camera.position)
    world.multiplyScalar(-camera.position.y/world.y).add(camera.position)
    const p=new Vector3(world.x,world.z,1).applyMatrix3(bedProjection(camera,1920,1080,x,y))
    p.divideScalar(p.z)
    const reference=world.clone().project(camera)
    assert.ok(Math.abs((reference.x+1)*960-x-.5-p.x)<1e-8)
    assert.ok(Math.abs((1-reference.y)*540-y-.5-p.y)<1e-8)
    camera.setViewOffset(7680,4320,4*x,4*y,1920,1080)
    const hi=world.clone().project(camera)
    assert.ok(Math.abs((hi.x+1)*960/4-p.x-.5)<1e-8)
    assert.ok(Math.abs((1-hi.y)*540/4-p.y-.5)<1e-8)
    camera.clearViewOffset()
  }
})

test('subpixel reprojection removes a translating residual, retaining temporal error', () => {
  const first=Float32Array.from({ length: 16 },(_,i)=>i)
  const later=Float32Array.from(first,v=>v+.5)
  const move=new Matrix3().set(1,0,.5,0,1,0,0,0,1)
  assert.deepEqual(reprojectionError(first,later,4,4,move), {sum:0,count:9})
  later[5]+=2
  assert.deepEqual(reprojectionError(first,later,4,4,move), {sum:4,count:9})
  assert.throws(()=>reprojectionError(first,later,4,4,new Matrix3().makeTranslation(15,0)),/overlap/)
})

test('smooth incline projects the actual tilted reference plane', async () => {
  const shot={...livingShots.find(s=>s.id==='smooth'),size:2}
  const fixture=await livingScene(nodes,null,null,shot,true,'Walk')
  try {
    const { camera,slope }=fixture
    assert.ok(Math.abs(slope-Math.tan(4*Math.PI/180))<1e-8)
    const p=new Vector3(3.1,3.1*slope,.35)
    const q=new Vector3(p.x,p.z,1).applyMatrix3(bedProjection(camera,1920,1080,720,333,slope))
    p.project(camera)
    assert.ok(Math.abs((p.x+1)*960-720.5-q.x/q.z)<1e-6)
    assert.ok(Math.abs((1-p.y)*540-333.5-q.y/q.z)<1e-6)
    for(const backend of ['webgl','webgpu'])
      assert.match(build(fixture.scene.getObjectByName('grounds-surface'),backend).fragment,/groundRoughness/)
  } finally { fixture.dispose() }
})

test('live sun and water sweeps retain the same camera, geometry and uniforms', async () => {
  for (const id of ['fitted','drying','crossing']) {
    const shot = { ...livingShots.find(s=>s.id===id), size: 2 }
    const s = await livingScene(standard, null, null, shot, true, 'Close')
    try {
      const mesh = s.scene.getObjectByName('grounds-surface')
      const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' }
      mesh.material.onBeforeCompile(shader)
      const u = shader.uniforms, camera = s.camera.matrixWorld.clone(), support = mesh.geometry
      if (id === 'fitted') {
        for (const angle of [8,20,45,60,75]) {
          s.condition(angle)
          const light = s.scene.children.find(l=>l.isDirectionalLight)
          assert.ok(Math.abs(light.position.y-Math.sin(angle*Math.PI/180))<1e-8)
          assert.ok(light.position.distanceTo(u.gSun.value)<1e-8)
        }
      } else if (id === 'drying') {
        for (const [amount,receding] of [[0,0],[.35,0],[.55,0],[.7,0],[1,0],[.7,1],[.55,1],[.35,1],[0,0]]) {
          s.condition(amount)
          assert.equal(u.gWet.value, amount)
          assert.equal(u.gReceding.value, receding)
        }
      } else {
        assert.equal(s.camera.position.x, 4.55)
        for (const t of [0,.25,.5,.75,1]) {
          s.pose(t)
          assert.equal(u.gWet.value,t)
        }
        s.pose(.5)
      }
      assert.equal(mesh.geometry,support)
      assert.ok(camera.equals(s.camera.matrixWorld))
    } finally { s.dispose() }
  }
})

test('cold and incremental snow controls have identical light, state and crystal transforms', async () => {
  const shot = livingShots.find(s => s.id === 'snow-light')
  assert.ok(shot.control)
  assert.deepEqual(shotList().filter(s => s.id === shot.id).map(s => s.view), Object.keys(paths))
  for (const view of Object.keys(paths)) {
    const snapshots = []
    for (const [api, partial] of [[standard, false], [nodes, true]]) {
      const maps = [], renderer = {
        initTexture(t) { maps.push(t.image.data.slice()) },
        copyTextureToTexture(source, destination, { min, max }) {
          const n = destination.image.width
          for (let y = min.y; y < max.y; y++) {
            const start = 4 * (y * n + min.x), end = 4 * (y * n + max.x)
            maps[0].set(source.image.data.subarray(start, end), start)
          }
        },
      }
      const fixture = await livingScene(api, renderer, null, shot, partial, view)
      try {
        assert.equal(maps.length, 1)
        const bed = fixture.scene.children.find(c => c.isMesh)
        const crystals = fixture.scene.children.find(c => c.isGroup)
        assert.equal(crystals.visible, view === 'Close')
        snapshots.push([maps[0], bed.geometry.attributes.groundState.array, ...crystals.children.map(c => c.instanceMatrix.array)])
      } finally { fixture.dispose() }
    }
    assert.deepEqual(snapshots[0], snapshots[1])
  }
})

test('renewed wetting clears the rim and starts a fresh drying cycle', () => {
  const g=createSurfaceMaterial({layers:['slabs']})
  try {
    for(const [w,rim] of [[1,0],[.3,1],[.8,0],[.8,0],[.75,.35],[.76,0],[.7,.42]]) {
      g.setWetness(w)
      assert.ok(Math.abs(g.uniforms.gReceding.value-rim)<1e-6,String(w))
    }
  } finally { g.dispose() }
})

test('tread compression reduces the grain before the film smooths it', () => {
  const g=createSurfaceMaterial({layers:['slabs'],size:[1,1],imprints:true,soles:true})
  try {
    const code=fragment(g)
    const press=code.indexOf('grainSlope*=grainRetention')
    assert.ok(press>code.indexOf('vec2 grainSlope=') && press<code.indexOf('float smoothing='))
    assert.match(code,/s\.slope=s\.slope\*grainRetention\+closePrint\*wall/)
    for(const bed of [0,.5,1]) for(const pool of [0,.5,1]) {
      const grain=1-.67*bed, smoothing=Math.max(.73,.97*pool)
      assert.ok(grain*(1-.97*pool)-grain*(smoothing-.97*pool)>0)
    }
  } finally { g.dispose() }
})

test('close comparisons include tilted rails, seated moss and a shared root contact field', async () => {
  for (const id of ['rail-turn', 'moss-depth', 'root-contact']) {
    const shot = livingShots.find(s => s.id === id)
    assert.deepEqual(shot?.views, ['Close'])
    const views = []
    for (const api of [standard, nodes]) {
      // Attach the actual seating hooks without a GPU page upload.
      const client = { ...api, createGroundDepth(ground, options) {
        const d = api.createGroundDepth(ground, options)
        return { dispose: d.dispose, prepare() {}, update() {} }
      } }
      const fixture = await livingScene(client, null, null, shot, true, 'Close')
      try {
        const group = fixture.scene.getObjectByName('grounds')
        const bed = group.getObjectByName('grounds-surface')
        const mesh = id === 'moss-depth' ? group.getObjectByName('grounds-moss') :
          id === 'rail-turn' ? group.children.find(child => child.isMesh && child !== bed) : bed
        if (id === 'moss-depth') assert.ok(mesh.customDepthMaterial && mesh.count > 0)
        if (id === 'rail-turn') assert.ok(shot.name.angle && mesh.geometry.index.count > 0)
        if (api === nodes) {
          for (const backend of ['webgl', 'webgpu']) assert.ok(build(mesh, backend).fragment)
        } else if (id === 'root-contact') {
          const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <aomap_fragment>' }
          mesh.material.onBeforeCompile(shader)
          assert.equal(shader.fragmentShader.match(/uniform sampler2D gritContact;/g)?.length, 1)
        }
        views.push(fixture.camera.matrixWorld.clone())
      } finally { fixture.dispose() }
    }
    assert.ok(views[0].equals(views[1]))
  }
})
