// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Check the linked renderer files and both standalone soil exports.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Plane, Raycaster, Vector3 } from 'three'
import * as standard from 'groundsjs'
import * as nodes from 'groundsjs/nodes'
import { cases, controls, makeScene, settings } from '../../examples/compare-nodes/cases.js'
import { compareHeights, compareFlow, heightProbe, readHeight } from '../../examples/compare-nodes/heights.js'
import { compareContacts, comparePixels } from '../../examples/compare-nodes/metrics.js'
import { profileCompilation } from '../../examples/compare-nodes/compilation.js'
import { gpuTimer } from '../../examples/compare-nodes/gpu-timer.js'
import { benchmark, benchmarkDefaults, doublePixels, nextBatchSize, statistics, summarize } from '../../examples/compare-nodes/benchmark.js'
import { litterList, litterPaths } from '../../examples/compare-nodes/litter.js'
import { livingShots, shotList } from '../../examples/compare-nodes/living.js'
import { audit, imageFiles, limits, plausibility, selectCases, violations } from '../../tools/nodes-report.mjs'
import { build, maps } from './build.mjs'

test('the comparison catalogue and import map cover the packaged surfaces and local renderers', async () => {
  const page = new URL('../../examples/compare-nodes/', import.meta.url)
  const html = await readFile(new URL('index.html', page), 'utf8')
  const { imports } = JSON.parse(html.match(/<script type="importmap">([^<]+)<\/script>/)[1])
  for (const [module, path] of Object.entries(imports)) {
    // Node normally follows the dependency junction. The browser uses
    // the local URL through the demo server. Both must name the same file.
    const tail = module.endsWith('/') ? 'utils/BufferGeometryUtils.js' : ''
    const installed = await realpath(new URL(import.meta.resolve(module + tail)))
    assert.ok(installed === await realpath(new URL(path + tail, page)), module)
  }
  assert.equal(cases.length, new Set(cases.map(c => c.id)).size)
  assert.deepEqual(cases.filter(c => c.group === 'surface').map(c => c.name), standard.surfaceNames())
  assert.deepEqual(cases.filter(c => c.group === 'preset').map(c => c.name), Object.keys(standard.groundPresets))
  const extra = ['createFlow', 'createFlowView', 'createBeechFloor', 'createMeadowSoil']
  const expected = new Set([...Object.keys(standard), ...extra])
  assert.ok(Object.keys(nodes).length === expected.size)
  for (const name of expected) assert.ok(Object.hasOwn(nodes,name),name)
})

test('camera pose, projection, lights and drawing groups match before rendering', async () => {
  const textures = maps()
  for (const id of ['surface-gravel', 'reactive-mud', 'terrain-weather', 'terrain-furrows', 'path-roundabout']) {
    const entry = cases.find(c => c.id === id)
    const options = { ...settings, view: id === 'terrain-weather' ? 'plan' : 'detail', quality: 'medium' }
    const a = await makeScene(standard, entry, { isWebGLRenderer: true }, textures, options)
    const b = await makeScene(nodes, entry, { isWebGPURenderer: true }, textures, options)
    try {
      assert.notEqual(a.camera, b.camera)
      assert.ok(a.camera.matrixWorld.equals(b.camera.matrixWorld))
      assert.ok(a.camera.projectionMatrix.equals(b.camera.projectionMatrix))
      const lights = fixture => fixture.scene.children.filter(c => c.isLight)
        .map(l => [l.type, l.intensity, l.color.toArray(), l.position.toArray()])
      assert.deepEqual(lights(a), lights(b))
      const list = fixture => fixture.scene.getObjectsByProperty('isMesh', true)
      assert.equal(list(a).length, list(b).length)
      assert.ok(list(b).every(m => [m.material].flat().every(mat => mat.isNodeMaterial)))
    } finally { a.dispose(); b.dispose() }
  }
})

test('the contact measurement covers asymmetric props and rejects missing readback', async () => {
  const entry = cases.find(c => c.id === 'terrain-contacts')
  const mask = Float32Array.of(0, 0.6, 0.3, 0, 0.8, 0.09)
  let mesh
  const fixture = await makeScene({
    ...nodes,
    async bakeContacts(renderer, [blocks]) {
      mesh = blocks
      return {
        size: [3, 2],
        shade: (x, z) => mask[Math.floor(3 * (x + 2) / 4) + 3 * Math.floor((z + 2) / 2)] ?? 0,
      }
    },
  }, entry, { isWebGPURenderer: true }, maps(), { ...settings, quality: 'low' })
  try {
    assert.equal(mesh.count, 2)
    assert.deepEqual(fixture.contacts, mask)
    assert.equal(compareContacts(mask, fixture.contacts).mae, 0)
    assert.throws(() => compareContacts(mask, new Float32Array(mask.length)), /Empty contact/)
  } finally { fixture.dispose() }
  assert.equal(mesh.parent, null)
})

test('sRGB metrics ignore alpha, retain small differences and reject blank frames', () => {
  const a = Uint8Array.of(0, 0, 0, 255, 0, 0, 1, 0)
  const b = Uint8Array.of(3, 4, 0, 0, 0, 0, 13, 255)
  const delta = new Uint8Array(a.length)
  assert.equal(comparePixels(a, a).mae, 0)
  const result = comparePixels(a, b, delta)
  assert.equal(result.mae, 19 / 6)
  assert.equal(result.normalizedMAE, 19 / 6 / 255)
  assert.equal(result.rmse, Math.sqrt(169 / 6))
  assert.equal(result.max, 12)
  assert.equal(result.p95, 12)
  assert.equal(result.fractionOver8, 0.5)
  assert.deepEqual(delta, Uint8Array.of(12, 16, 0, 255, 0, 0, 48, 255))
  assert.throws(() => comparePixels(a, new Uint8Array(4)), /equal RGBA/)
  assert.throws(() => comparePixels(a, new Uint8Array(8)), /uniform frame/)
})

test('standalone depth probes compile and GL fallback rows are compared at the same XZ', async () => {
  const names = []
  for (const name of standard.surfaceNames()) {
    const probe = heightProbe(name)
    if (!probe) continue
    names.push(name)
    try {
      assert.ok(probe.cpu.every(Number.isFinite))
      assert.equal(probe.source.fragmentShader.split('uniform sampler2D gMineral;').length, 2)
      for (const backend of ['webgl', 'webgpu'])
        assert.match(build(probe.mesh, backend, probe.target).fragment, /groundResult/)
    } finally { probe.dispose() }
  }
  assert.deepEqual(names, ['bed', 'slabs', 'cobbles', 'planks', 'floorboards', 'treadPlate', 'sand', 'tilth', 'puddleIce'])
  const fake = flip => ({
    backend: { isWebGLBackend: flip }, getRenderTarget: () => null, setRenderTarget() {},
    render(mesh, camera) { assert.ok(camera.isOrthographicCamera) },
    async readRenderTargetPixelsAsync(target, x, y, width, height) {
      const field = new Float32Array(width * height * 4)
      for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
        const z = flip ? height - 1 - j : j
        field[(j * width + i) * 4] = i / width + z
      }
      return field
    },
  })
  for (const flip of [true, false]) {
    const result = await compareHeights('sand', fake(false), fake(flip))
    assert.equal(result.nodesVsClassic.maxMetres, 0)
    assert.equal(result.nodesVsClassic.fractionOverTolerance, 0)
  }
})

test('flow comparison handles padded float rows and separates solver and visible elevation', async () => {
  const renderer = {
    async readRenderTargetPixelsAsync() {
      const pixels = new Float32Array(2 * 64)
      pixels[0] = 1
      pixels[4] = -1
      pixels[64] = 8
      pixels[68] = -8
      return pixels
    },
  }
  const surface = await readHeight(renderer, { width: 2, height: 2 })
  assert.deepEqual(surface, Float32Array.of(1, -1, 8, -8))
  renderer.backend = { isWebGLBackend: true }
  assert.deepEqual(await readHeight(renderer, { width: 2, height: 2 }, true), surface)
  assert.deepEqual(await readHeight(renderer, { width: 2, height: 2 }), Float32Array.of(8, -8, 1, -1))
  const solver = surface.slice(0, 2)
  const measurement = compareFlow({ surface, solver }, { surface, solver: Float32Array.of(1.25, -1) })
  assert.equal(measurement.nodesVsClassic.maxMetres, 0)
  assert.equal(measurement.solverNodesVsClassic.maxMetres, 0.25)
  assert.equal(measurement.solverNodesVsClassic.fractionOverTolerance, 0.5)
  assert.equal(measurement.solverNodesVsClassic.overTolerance, 1)
  assert.deepEqual(measurement.solverNodesVsClassic.worst, { index: 0, firstMetres: 1.25, secondMetres: 1 })
})

test('filters resolve unique case names, full IDs and groups and reject omissions', () => {
  assert.deepEqual(selectCases().map(c => c.id), cases.map(c => c.id))
  assert.deepEqual(selectCases('terrain-relief, pebbles, surface-pebbles').map(c => c.id),
    ['terrain-relief', 'surface-pebbles'])
  assert.deepEqual(selectCases('growth').map(c => c.name), standard.growthModes)
  assert.throws(() => selectCases('terrain-relief,unknown'), /Unknown/)
  assert.throws(() => selectCases(''), /Unknown/)
  assert.equal(selectCases(undefined, true).length, 7)
  assert.deepEqual(selectCases('gravel', true).map(c => c.id), ['benchmark-empty', 'surface-gravel', 'benchmark-heavy'])
  assert.throws(() => selectCases('benchmark-heavy'), /Unknown/)
  assert.deepEqual([benchmarkDefaults.width, benchmarkDefaults.height], [1920, 1080])
})

test('explicit image limits apply to all cases and invalid or missing measurements fail', () => {
  const ash = { id: 'surface-ashStripes', backend: 'webgpu', mae: 2.466 }
  assert.deepEqual(violations(ash, limits()), [])
  assert.match(violations(ash, limits('2'))[0], /RGB MAE/)
  assert.deepEqual(violations(ash, limits('2.466')), [])
  assert.match(violations({ ...ash, backend: 'webgl' }, limits())[0], /exceeds 1/)
  assert.ok(violations({ ...ash, mae: NaN }, limits()).length)
  assert.ok(violations({ ...ash, id: 'surface-sand', mae: 0 }, limits()).length)
  assert.ok(violations({ ...ash, id: 'terrain-contacts', mae: 0 }, limits()).length)
  const flow = { id: 'flow-fine', backend: 'webgl', mae: 0, heights: {
    nodesVsClassic: { maxMetres: 0.0001 }, solverNodesVsClassic: { maxMetres: 0.00011 },
  } }
  assert.match(violations(flow, limits('0'))[0], /solverNodesVsClassic/)
  flow.heights.solverNodesVsClassic.maxMetres = 0
  assert.deepEqual(violations(flow, limits('0')), [])
  for (const value of ['-1', 'Infinity', 'NaN', ' ', '256']) assert.throws(() => limits(value))
})

test('audits require both files, every requested pair exactly once and a clean run', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'grounds-pairs-'))
  const id = 'terrain-relief', backend = 'webgpu', files = imageFiles(backend, id)
  const row = { id, backend, files, mae: 0 }
  const report = { cases: [id], backends: [backend], tolerance: limits(), results: [row], failures: [] }
  await mkdir(join(folder, backend))
  t.after(async () => {
    for (const file of files) await unlink(join(folder, file))
    await rmdir(join(folder, backend))
    await rmdir(folder)
  })
  await writeFile(join(folder, files[0]), 'classic')
  assert.match((await audit(report, folder)).problems[0].reason, /Missing image/)
  await writeFile(join(folder, files[1]), 'nodes')
  assert.ok((await audit(report, folder)).passed)
  // A clean image catalogue must not hide a failed temporal measurement.
  const baseline = { rms: 1, meanRatio: 1, samples: 40 }
  const pair = { off: baseline, on: { ...baseline, rms: .75 }, temporalRatio: .75 }
  const images = []
  for (const shot of shotList()) {
    const mode = livingShots.find(s => s.id === shot.id).motion
    if (!mode) continue
    const side = mode === 'compare' ? pair : { native: baseline }
    images.push({ backend, ...shot, [mode === 'compare' ? 'motion' : 'sampling']:
      { file: files[1], frames: 12, classic: side, nodes: side } })
  }
  const review = () => audit({ ...report, living: { images } }, folder)
  assert.ok((await review()).passed)
  const ice = images.find(s => s.id === 'ice-distance')
  ice.motion.nodes = { ...pair, on: { ...pair.on, meanRatio: 1.051 } }
  assert.match((await review()).problems[0].reason, /nodes meanRatio/)
  ice.motion.nodes = pair
  const glazed = images.find(s => s.id === 'glazed' && s.view === 'Walk')
  const sampling = glazed.sampling
  delete glazed.sampling
  glazed.motion = { file: files[1], frames: 12, classic: pair,
    nodes: { off: baseline, on: { ...baseline, rms: 1.069, meanRatio: 1.427 }, temporalRatio: 1.069 } }
  const missed = await review()
  assert.equal(missed.passed, false)
  assert.match(missed.problems[0].reason, /nodes temporalRatio.*nodes meanRatio/)
  delete glazed.motion
  glazed.sampling = sampling
  images.push(ice)
  assert.match((await review()).problems[0].reason, /duplicate motion study/)
  images.pop()
  images.pop()
  assert.match((await review()).problems[0].reason, /Missing motion study/)
  row.mae = 111
  assert.equal((await audit(report, folder)).passed, false)
  row.mae = 0
  report.failures.push({ reason: 'Device lost' })
  assert.equal((await audit(report, folder)).passed, false)
  report.failures.length = 0
  report.results.push(row)
  report.backends.push('webgl')
  const result = await audit(report, folder)
  assert.equal(result.expected, 2)
  assert.deepEqual(result.problems.map(p => p.reason), ['Unexpected or duplicate result', 'Missing result'])
  assert.equal(result.passed, false)
})

test('benchmark calibration handles short and quantized timings, includes the boundary and bounds retries', () => {
  assert.equal(nextBatchSize(8, 100), 8)
  assert.equal(nextBatchSize(8, 150), 8)
  assert.equal(nextBatchSize(8, 50), 21)
  assert.equal(nextBatchSize(8, 0), 64)
  assert.equal(nextBatchSize(8, 150, 200), 14)
  assert.throws(() => nextBatchSize(131072, 1), /frame limit/)
  for (const pair of [[0, 100], [2, NaN], [1, -1], [1, 100, 99]])
    assert.throws(() => nextBatchSize(...pair))
})

test('benchmark summaries divide each batch by its own frame count and omit invalid timer samples', () => {
  assert.deepEqual(statistics([4, 1, 2, 3]), { count: 4, median: 2.5, p95: 4 })
  assert.equal(statistics(Array.from({ length: 20 }, (_, i) => 20 - i)).p95, 19)
  assert.throws(() => statistics([NaN]))
  assert.throws(() => statistics([]))
  const sample = { setupMs: 1, compileMs: 2, firstDrawMs: 3, batches: [
    { frames: 10, elapsedMs: 120, cpuSubmissionMs: 10, gpuMs: null },
    { frames: 20, elapsedMs: 140, cpuSubmissionMs: 40, gpuMs: 130 },
  ] }
  const summary = summarize([{ classic: sample, nodes: { ...sample,
    compilation: { nodeBuildMs: 1, builderYieldMs: 0.1, pipelinePendingMs: 0.9 },
    batches: sample.batches.map(b => ({ ...b, gpuMs: null })),
  } }])
  assert.deepEqual(summary.classic.throughputMsPerFrame, { count: 2, median: 9.5, p95: 12 })
  assert.deepEqual(summary.classic.cpuSubmissionMsPerFrame, { count: 2, median: 1.5, p95: 2 })
  assert.deepEqual(summary.classic.gpuMsPerFrame, { count: 1, median: 6.5, p95: 6.5 })
  assert.equal(summary.nodes.gpuMsPerFrame, null)
  assert.equal(summary.nodes.nodeBuildMs.median, 1)
  assert.equal(summary.classic.nodeBuildMs, undefined)
})

test('both sides must get slower at twice the pixels before a benchmark is valid', async () => {
  const settings = { ...benchmarkDefaults, doublePixels, rounds: 1, batches: 2 }
  assert.equal(settings.width * settings.height * 2, doublePixels.width * doublePixels.height)
  const batches = frames => [100, 120].map(elapsedMs => ({ frames, elapsedMs, cpuSubmissionMs: 10, gpuMs: null }))
  const sample = () => ({ setupMs: 2, compileMs: 4, firstDrawMs: 3, memory: { afterDispose: {} }, batches: batches(20) })
  const results = controls.map(({ id }) => ({ id, backend: 'webgl', trials: [{ classic: sample(), nodes: sample() }] }))
  const heavy = results[1].trials[0]
  heavy.classic.doublePixels = batches(10)
  heavy.nodes.doublePixels = batches(16)
  const report = { settings, cases: controls.map(c => c.id), mode: 'performance', backends: ['webgl'], results, failures: [] }
  assert.deepEqual(plausibility(results, settings), { valid: true, scale: { classic: 2, nodes: 1.25 } })
  assert.ok((await audit(report)).passed)
  for (const row of results) assert.equal(plausibility([row], settings).valid, false)
  assert.equal(plausibility(results, { ...settings, rounds: 2 }).valid, false)
  assert.equal(plausibility(results, { ...settings, doublePixels: settings }).valid, false)
  for (const side of ['classic', 'nodes']) {
    for (const frames of [20, 22]) {
      heavy[side].doublePixels = batches(frames)
      const checked = await audit(report)
      assert.equal(checked.passed, false)
      assert.equal(checked.plausibility.webgl.valid, false)
      assert.match(checked.problems[0].reason, new RegExp('INVALID.*' + side))
    }
    heavy[side].doublePixels = batches(10)
  }
  heavy.nodes.doublePixels[0].elapsedMs = 99
  assert.match(plausibility(results, settings).reason, /Incomplete/)
  heavy.nodes.doublePixels = []
  assert.equal((await audit(report)).passed, false)
})

test('performance controls isolate an empty clear and a screen-filling ground with dressing and shadows', async () => {
  const options = { ...settings, ...benchmarkDefaults, shadows: true }
  for (const api of [standard, nodes]) {
    const renderer = { isWebGPURenderer: api === nodes }
    const empty = await makeScene(api, controls[0], renderer, maps(), options)
    assert.equal(empty.scene.children.length, 0)
    empty.dispose()
    const { scene, camera, dispose } = await makeScene(api, controls[1], renderer, maps(), options)
    try {
      assert.ok(scene.children.find(o => o.isDirectionalLight)?.castShadow)
      const mesh = scene.getObjectByName('grounds-surface')
      assert.ok(mesh.castShadow && mesh.receiveShadow)
      assert.ok(scene.getObjectByName('grounds-litter').castShadow)
      assert.ok(scene.getObjectByName('grounds-stones').count > 0)
      mesh.geometry.computeBoundingBox()
      const box = mesh.geometry.boundingBox
      const floor = new Plane(new Vector3(0, 1, 0), -box.min.y)
      const ray = new Raycaster()
      for (const x of [-1, 1]) for (const y of [-1, 1]) {
        ray.setFromCamera({ x, y }, camera)
        const hit = ray.ray.intersectPlane(floor, new Vector3())
        for (const k of ['x', 'z']) assert.ok(hit[k] > box.min[k] + 0.012 && hit[k] < box.max[k] - 0.012)
      }
      if (api === nodes) for (const backend of ['webgl', 'webgpu']) {
        const { fragment } = build(mesh, backend, null, true)
        assert.match(fragment, /textureGrad|textureSampleGrad/)
        assert.match(fragment, /sampler2DShadow|texture_depth_2d/)
      }
    } finally { dispose() }
  }
})

test('completed batches alternate, move the camera, skip pilots and retain post-dispose counters', async () => {
  const events = [], positions = [], empty = { scene: {}, camera: {} }
  let time = 0, releases = 0, fail = false, drawCost = 25
  function side(name) {
    const memory = { geometries: 0, textures: 1 }
    const canvas = { width: 1920, height: 1080 }
    let frames = 0, shadowPasses = 0, lastFrame, framebuffer = null
    function complete() {
      time += 5
      if (frames) events.push([name, frames])
      frames = 0
    }
    const gl = {
      NO_ERROR: 0, getError: () => 0, getExtension: () => null, RGBA: 0x1908, UNSIGNED_BYTE: 0x1401,
      READ_FRAMEBUFFER_BINDING: 0x8caa, getParameter: () => framebuffer,
      get drawingBufferWidth() { return canvas.width }, get drawingBufferHeight() { return canvas.height },
      readPixels(x, y, w, h, format, type, buffer) {
        assert.equal(framebuffer, null)
        assert.deepEqual([x, y, w, h, format, type, buffer.length],
          [canvas.width / 2, canvas.height / 2, 1, 1, this.RGBA, this.UNSIGNED_BYTE, 4])
        complete()
      },
    }
    const renderer = {
      isWebGPURenderer: name === 'nodes',
      _nodes: { nodeFrame: { frameId: 0, update() { this.frameId++ } } },
      domElement: canvas,
      setSize(width, height) { Object.assign(canvas, { width, height }) },
      info: { memory, render: {}, reset() { this.render = { calls: 0, triangles: 0 } } },
      backend: name === 'nodes' ? { isWebGPUBackend: true, device: { queue: {
        async onSubmittedWorkDone() { await Promise.resolve(); complete() },
      } } } : undefined,
      getContext: () => gl,
      async compileAsync() {
        time += 7
        if (fail && name === 'nodes') throw new Error('test compile error')
      },
      render(scene, camera) {
        framebuffer = null
        if (scene !== empty.scene) {
          frames++
          if (name === 'classic' || this.info.frame !== lastFrame) shadowPasses++
          lastFrame = this.info.frame
          time += drawCost * (canvas.width === 1920 ? 1 : 2)
          if (name === 'classic') positions.push([camera.position.x, camera.position.z])
          const r = this.info.render
          if (name === 'nodes') r.drawCalls = (r.drawCalls ?? 0) + 2
          else r.calls++
          r.triangles += name === 'nodes' ? 401 : 400
        }
      },
    }
    return { renderer, async create() {
      framebuffer = { type: 'float' }
      memory.geometries++
      return { scene: {}, camera: { position: new Vector3() }, shadowPasses: () => shadowPasses,
        dispose() { memory.geometries--; releases++ } }
    } }
  }
  const sides = { classic: side('classic'), nodes: side('nodes') }
  const textures = { dispose() { releases++ } }
  const run = (nodesFirst, options = {}) => benchmark(sides, empty, textures,
    { batches: 4, warmup: 2, nodesFirst, ...options }, { pace: async () => {}, now: () => time })
  const a = await run(false)
  assert.deepEqual(events.slice(0, 4), [['classic', 1], ['nodes', 1], ['classic', 2], ['nodes', 2]])
  assert.deepEqual(events.slice(4), Array(2).fill([['classic', 5], ['nodes', 5], ['nodes', 5], ['classic', 5]]).flat())
  for (let i = 1; i < positions.length; i++) assert.notDeepEqual(positions[i], positions[i - 1])
  assert.equal(releases, 3)
  assert.equal(a.nodes.memory.live.geometries, 1)
  assert.equal(a.nodes.workload.triangles, 401)
  assert.equal(a.nodes.workload.shadowPasses, 1)
  assert.equal(a.classic.workload.drawCalls, 1)
  assert.equal(a.classic.memory.afterDispose.geometries, 0)
  assert.equal(a.nodes.memory.retained.textures, 0)
  events.length = 0
  const b = await run(true)
  assert.equal(events[0][0], 'nodes')
  assert.equal(events[4][0], 'nodes')
  const summary = summarize([a, b])
  for (const data of Object.values(summary)) {
    assert.equal(data.throughputMsPerFrame.count, 8)
    assert.equal(data.throughputMsPerFrame.median, 26)
    assert.equal(data.cpuSubmissionMsPerFrame.median, 25)
    assert.equal(data.compileMs.median, 7)
  }
  drawCost = 10
  const renderer = sides.nodes.renderer
  renderer.updateFrame = function () { this.info.frame++ }
  const heavy = await run(true, { id: 'benchmark-heavy', warmup: 0 })
  assert.equal(renderer.frameAutoUpdate, false)
  for (const side of ['classic', 'nodes']) {
    assert.equal(heavy[side].batches.length, 4)
    assert.equal(heavy[side].doublePixels.length, 4)
    assert.ok(heavy[side].batches.every(b => b.elapsedMs >= 100))
    assert.ok(heavy[side].doublePixels.every(b => b.elapsedMs >= 100))
    assert.equal(sides[side].renderer.domElement.width, 1920)
  }
  renderer.updateFrame = () => {}
  await assert.rejects(run(false, { id: 'benchmark-heavy' }), /shadow pass per frame/)
  fail = true
  await assert.rejects(run(false), /test compile/)
  assert.equal(releases, 15)
})

test('timer queries bracket the batch, discard disjoints and subtract 64-bit timestamps before conversion', async () => {
  const events = []
  let disjoint = false
  const gl = {
    getExtension: () => ({ GPU_DISJOINT_EXT: 1, TIME_ELAPSED_EXT: 2 }),
    getParameter: () => disjoint, QUERY_RESULT_AVAILABLE: 3, QUERY_RESULT: 4,
    createQuery: () => 10, beginQuery: (type, q) => events.push([type, q]), endQuery: type => events.push(type),
    getQueryParameter: (_, p) => p === 3 ? true : 123000000, deleteQuery: q => events.push(q),
  }
  const timer = gpuTimer({ getContext: () => gl })
  timer.begin()
  timer.end()
  assert.equal(await timer.read(), 123)
  disjoint = true
  assert.equal(await timer.read(), null)
  timer.dispose()
  assert.deepEqual(events, [[2, 10], 2, 10])
  events.length = 0
  const base = 2n ** 60n
  const destroy = () => events.push('destroy')
  const device = {
    features: new Set(['timestamp-query']), queue: { submit() { events.push('submit') } },
    createQuerySet: () => ({ destroy }),
    createBuffer: () => ({
      destroy, async mapAsync() { events.push('map') }, unmap() { events.push('unmap') },
      getMappedRange: () => new BigUint64Array([base, base + 102000001n]).buffer,
    }),
    createCommandEncoder: () => ({
      beginComputePass({ timestampWrites }) {
        events.push(timestampWrites.beginningOfPassWriteIndex ?? timestampWrites.endOfPassWriteIndex)
        return { end() {} }
      },
      resolveQuerySet() { events.push('resolve') },
      copyBufferToBuffer() { events.push('copy') },
      finish() {},
    }),
  }
  const gpu = gpuTimer({ backend: { device } }, {
    GPUBufferUsage: { QUERY_RESOLVE: 1, COPY_SRC: 2, COPY_DST: 4, MAP_READ: 8 }, GPUMapMode: { READ: 1 },
  })
  gpu.begin()
  events.push('render')
  gpu.end()
  assert.equal(await gpu.read(), 102.000001)
  gpu.dispose()
  assert.deepEqual(events, [0, 'submit', 'render', 1, 'resolve', 'copy', 'submit', 'map', 'unmap',
    'destroy', 'destroy', 'destroy'])
})

test('compilation attribution excludes builder yields, covers overlapping pipelines once and restores hooks', async () => {
  let time = 0
  const builder = {
    build() { time += 2 },
    async buildAsync(pause) { time += 5; await pause(); time += 3 },
  }
  const backend = {
    createRenderPipeline(object, promises) { promises.push(Promise.resolve()); time += 2 },
  }
  const debug = { onNodeBuilderCreated: null }
  const { build, buildAsync } = builder, { createRenderPipeline } = backend
  const { detail, value } = await profileCompilation({ backend, debug }, async () => {
    debug.onNodeBuilderCreated(builder)
    await builder.buildAsync(async () => { time += 11 })
    const pending = []
    backend.createRenderPipeline({}, pending)
    backend.createRenderPipeline({}, pending)
    await Promise.all(pending)
    return 32
  }, () => time)
  assert.equal(value, 32)
  assert.deepEqual(detail, { builders: 1, nodeBuildMs: 8, builderYieldMs: 11, pipelines: 2, pipelinePendingMs: 4 })
  assert.equal(debug.onNodeBuilderCreated, null)
  assert.equal(builder.buildAsync, buildAsync)
  assert.equal(backend.createRenderPipeline, createRenderPipeline)
  await assert.rejects(profileCompilation({ backend, debug }, () => {
    debug.onNodeBuilderCreated(builder)
    builder.build()
    throw new Error('test failure')
  }, () => time), /test failure/)
  assert.equal(builder.build, build)
  assert.equal(debug.onNodeBuilderCreated, null)
})

test('litter reports require every view, an active treatment and 20 GPU batches per side', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'grounds-litter-'))
  const images = [], timings = [], backends = ['webgpu', 'webgl']
  const report = { mode: 'litter', litter: { images, timings }, backends, tolerance: limits(), failures:[] }
  const auditRun = async () => (await audit(report, folder)).passed
  try {
    assert.equal(litterList().length,18)
    for (const backend of backends) {
      await mkdir(join(folder,backend))
      for (const { id, view } of litterList()) {
        const file = backend + '/litter-' + id + '-' + view + '.png'
        const probe = { pieces: 12, levels: [view === '10m' ? 0 : 6, 0, 0], distance: parseFloat(view) }
        const baseline = ['floor','transition'].includes(id) ? { ...probe, pieces:0, levels:[0,0,0] } : probe
        images.push({ backend, id, view, file, workload: [baseline,probe,baseline,probe],
          stats: { off:{mae:.1}, on:{mae:.2}, classicChange:{mae:3}, nodesChange:{mae:3} } })
        await writeFile(join(folder,file),'sheet')
      }
      for (const view of Object.keys(litterPaths)) for (const timer of backend === 'webgpu' ? ['classic','nodes'] : ['nodes']) {
        const side = p95 => ({ gpuMsPerFrame:{ count:20, p95 } })
        timings.push({ backend, view, timer, off:side(1), on:side(1.5), delta:.5, passed:true })
      }
    }
    assert.equal(timings.length,9)
    assert.ok(await auditRun())
    const t = timings.pop()
    assert.ok(!await auditRun())
    timings.push(t)
    t.on.gpuMsPerFrame.count=19
    assert.ok(!await auditRun())
    t.on.gpuMsPerFrame.count=20
    t.on.gpuMsPerFrame.p95=1.625
    t.delta=.625
    assert.ok(!await auditRun())
    t.on.gpuMsPerFrame.p95=1.5
    t.delta=.5
    const row=images.pop()
    assert.ok(!await auditRun())
    images.push(row)
    row.stats.nodesChange.mae=0
    assert.ok(!await auditRun())
    row.stats.nodesChange.mae=1
    row.stats.on.mae=1.2
    assert.ok(!await auditRun())
    row.stats.on.mae=.2
    assert.ok(await auditRun())
  } finally {
    for (const {file} of images) await unlink(join(folder,file)).catch(()=>{})
    for (const backend of backends) await rmdir(join(folder,backend)).catch(()=>{})
    await rmdir(folder)
  }
})

test('the dark snow control catches a shared light leak even with matching backends', async () => {
  const { darkPeak } = await import('../../examples/compare-nodes/metrics.js')
  assert.equal(darkPeak([0, 0, 0, 255, 0, 1, 0, 255]), 1)
  assert.throws(() => darkPeak([0, 0, 0, 255, 0, 0, 17, 255]), /17/)
  assert.throws(() => darkPeak([]), /RGBA/)
})
