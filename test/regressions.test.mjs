// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { AmbientLight, Color, PerspectiveCamera, Scene, ShaderLib, Vector3 } from 'three'
import {
  bakeContacts, buildPath, createGround, createGroundDepth, createGrounds, createStoneField, createSurfaces,
  ellipse, maskOf,
} from '../src/index.js'
import { createBlades } from '../src/blades.js'
import { contactField } from '../src/contacts.js'
import { groundLighting } from '../src/lighting.js'
import { coverMap } from '../src/material.js'
import { buildMesh } from '../src/mesh.js'
import { createStones } from '../src/scatter.js'
import { TRACK_GLSL } from '../src/tracks.js'
import { createFlow } from '../src/flow/index.js'
import { createFlowView } from '../src/flow/view.js'

test('disposing a replaced flow view leaves the newer solver connected', () => {
  const flow = createFlow({ size: 4, resolution: 32, capacity: 4 })
  const renderer = () => ({
    draws: 0, extensions: { has: () => true }, getRenderTarget: () => null, setRenderTarget() {},
    render() { this.draws++ }, autoClear: true,
    getClearColor: color => color, getClearAlpha: () => 1, setClearColor() {}, clearColor() {}, clear() {},
  })
  const first = renderer(), second = renderer()
  const a = createFlowView(flow, first, 32), b = createFlowView(flow, second, 32)
  a.dispose()
  const before = second.draws
  flow.step()
  assert.ok(second.draws > before)
  b.dispose()
  const after = second.draws
  flow.step()
  assert.equal(second.draws, after)
})

test('a reused flow sample forgets the mud it left', () => {
  const flow = createFlow({
    size: 4, resolution: 5,
    bed: { at: () => 0, surfaceAt: (x, z, out) => Object.assign(out, { kind: 'grass' }) },
  })
  flow.depth[flow.index(1, 1)] = 0.2
  const out = flow.surfaceAt(1, 1)
  assert.equal(out.grip, 0.25)
  flow.surfaceAt(-1, -1, out)
  assert.deepEqual([out.grip, out.resistance, out.wet], [0.54, 0.76, 0])
})

test('depth pages are redrawn for another renderer', () => {
  const ground = createSurfaces({ size: [1, 1], layers: ['slabs'] })
  const depth = createGroundDepth(ground, { quality: 'low' })
  const camera = new PerspectiveCamera()
  const renderer = () => ({
    getRenderTarget() {}, getActiveCubeFace() {}, getActiveMipmapLevel() {}, setRenderTarget() {}, render() {},
  })
  const a = renderer(), b = renderer()
  try {
    const drawn = depth.update(a, camera)
    assert.ok(drawn > 0)
    assert.equal(depth.update(a, camera), 0)
    assert.equal(depth.update(b, camera), drawn)
  } finally { depth.dispose(); ground.dispose() }
})

test('empty lawn fields stay recorded when a large lawn passes the cache limit', () => {
  let calls = 0
  const blades = createBlades({
    at: () => 0, normal: () => [0, 1, 0], turf: x => { calls++; return x < 0 }, centre: [0, 0], size: [60, 60],
    uniforms: { gNoise: {}, gTime: {}, gPatch: {} }, range: 45, density: 1,
  })
  const camera = new PerspectiveCamera()
  camera.position.set(0, 1.7, 0)
  camera.updateMatrixWorld()
  blades.update(camera)
  assert.ok(blades.fields > 900)
  calls = 0
  blades.update(camera)
  assert.equal(calls, 0)
  blades.dispose()
})

test('the soil of a raised bed closes against the hole and the lawn edge', () => {
  for (const [lawn, hole] of [[() => -1, ellipse(0, 0, 1, 1)], [(x) => x, undefined]]) {
    const geometry = buildMesh({
      size: [8, 8], centre: [0, 0], cell: 0.1, grounds: createGrounds(), lawn, hole,
      bed: ellipse(0, 0, 3, 3), bedHeight: 0.12, holeDepth: 0.3,
    })
    const p = geometry.attributes.position, state = geometry.attributes.groundState
    const tops = []
    // Wall tops carry kind 2 and the sod flag.
    for (let i = 0; i < p.count; i++) if (state.getX(i) === 2 && state.getZ(i) === 1) tops.push(i)
    let raised = 0
    for (let i = 0; i < p.count; i++) {
      if (state.getX(i) !== 3 || p.getY(i) < 0.05) continue
      const near = tops.filter(j => Math.hypot(p.getX(i) - p.getX(j), p.getZ(i) - p.getZ(j)) < 1e-6)
      if (!near.length) continue
      assert.ok(near.some(j => Math.abs(p.getY(i) - p.getY(j)) < 1e-6), 'open slit at ' + p.getX(i) + ', ' + p.getZ(i))
      raised++
    }
    assert.ok(raised > 20)
  }
})

test('contact and cover callbacks are called as methods', () => {
  const contact = { value: 0.5, shade() { return this.value } }
  assert.equal(contactField([contact])(0, 0), 0.5)
  const uniforms = { gCover: { value: null }, gCoverRange: { value: { set() {} } } }
  const cover = {
    near: 5, far: 20, tint: 0.3, seen: 0,
    colour(x, z, out) { this.seen++; out[1] = this.tint; out[3] = 1 },
  }
  coverMap(cover, [1, 1], [0, 0], uniforms).dispose()
  assert.ok(cover.seen > 0)
})

test('emitted path roles are declared', () => {
  const types = readFileSync(new URL('../src/paths/index.d.ts', import.meta.url), 'utf8')
  const union = name => new Set(types.split('export type ' + name + ' =')[1].split(/\n\s*\n/)[0].match(/'[^']+'/g)
    .map(s => s.slice(1, -1)))
  const parts = union('PathPartRole'), surfaces = union('PathSurfaceRole')
  for (const [kind, points] of [['drain', [[0, 0], [4, 0]]], ['roundabout', [[0, 0], [9, 0]]]]) {
    const { plan } = buildPath(kind, points)
    for (const part of plan.parts) assert.ok(parts.has(part.role), 'part ' + part.role)
    for (const s of plan.surfaces) assert.ok(surfaces.has(s.role), 'surface ' + s.role)
  }
})

test('a hard mask stays finite on the outline', () => {
  const mask = maskOf(x => x, 0)
  assert.deepEqual([mask(-1, 0), mask(0, 0), mask(1, 0)], [1, 0, 0])
})

test('loose stones stay within the ground', () => {
  const stones = createStones({ at: () => 0, path: () => true, loose: () => 1, centre: [2, 1], size: [3, 3] })
  assert.ok(stones.count > 100)
  const m = stones.group.instanceMatrix.array
  for (let i = 0; i < stones.count; i++)
    assert.ok(Math.abs(m[i * 16 + 12] - 2) <= 1.5 && Math.abs(m[i * 16 + 14] - 1) <= 1.5)
  stones.dispose()
})

test('scene lighting reuses one visitor between draws', () => {
  const lighting = groundLighting(new Scene(), {}, 'scene', new Vector3(0, 1, 0), [1, 1, 1], [1, 1, 1])
  const scene = new Scene(), visitors = []
  scene.add(new AmbientLight(new Color(1, 1, 1), 1))
  const walk = scene.traverseVisible.bind(scene)
  scene.traverseVisible = visit => { visitors.push(visit); walk(visit) }
  lighting.prepare(null, scene)
  lighting.prepare(null, scene)
  assert.equal(visitors.length, 2)
  assert.equal(visitors[0], visitors[1])
})

test('the wheel lanes never raise a negative number to a power', () => {
  assert.doesNotMatch(TRACK_GLSL, /pow\(\(abs\(gTr\.x\)/)
})

test('kerbs and flags of a stone field follow a supplied height', () => {
  for (const pattern of ['yellow', 'fan', 'walk']) {
    const size = [11, 3]
    const flat = createStoneField({ pattern, size })
    const high = createStoneField({ pattern, size, grounds: createGrounds({ height: () => 1 }) })
    try {
      for (let x = -5.4; x < 5.4; x += 0.13)
        assert.ok(Math.abs(high.at(x, 0.21) - flat.at(x, 0.21) - 1) < 1e-4, pattern + ' at ' + x)
    } finally { flat.dispose(); high.dispose() }
  }
})

test('pool relief is stored relative to each hollow', () => {
  const pools = height => {
    const ground = createStoneField({
      pattern: 'fan', size: [6, 6], wetness: 1, grounds: createGrounds({ height: () => height }),
    })
    const mesh = ground.group.children.find(m => m.geometry.attributes.poolIndex)
    const shader = { ...ShaderLib.standard, uniforms: {} }
    mesh.material.onBeforeCompile(shader)
    const data = shader.uniforms.bankHeight.value.image.data.slice()
    ground.dispose()
    return data
  }
  const flat = pools(0), high = pools(1)
  let worst = 0
  for (let i = 0; i < flat.length; i++) worst = Math.max(worst, Math.abs(flat[i] - high[i]))
  assert.ok(worst <= 1, 'difference ' + worst)
})

test('a stone field hides and restores its loose detail with quality', () => {
  const ground = createStoneField({ pattern: 'rows', size: [3, 3] })
  const fan = createStoneField({ pattern: 'fan', size: [3, 6] })
  try {
    for (const field of [ground, fan]) {
      const loose = () => field.group.children.filter(m => m.isInstancedMesh && m.visible).length
      const shown = loose()
      assert.ok(shown > 0)
      field.setQuality('low')
      assert.equal(field.quality, 'low')
      assert.equal(loose(), 0)
      field.setQuality('high')
      assert.equal(loose(), shown)
    }
  } finally { ground.dispose(); fan.dispose() }
})

test('windrow leaves are released with the bed material', () => {
  const ground = createStoneField({ pattern: 'fan', size: [4, 8] })
  const leaves = ground.group.children.find(m => m.isMesh && !m.isInstancedMesh && m.material.vertexColors &&
    m.material.side === 2)
  let released = 0
  leaves.geometry.addEventListener('dispose', () => released++)
  leaves.material.addEventListener('dispose', () => released++)
  ground.mesh.material.dispose()
  assert.equal(released, 2)
})

test('the drain grate reports a level normal', () => {
  const ground = createStoneField({ pattern: 'walk', size: [4, 4] })
  const x = -0.98 + 0.34 * Math.sin(-0.7 * 0.62)
  assert.deepEqual([...ground.surfaceAt(x, -0.7).normal], [0, 1, 0])
  ground.dispose()
})

test('baked contacts follow the posed shape of skinned and morphed models', () => {
  let vertex
  const renderer = {
    shadowMap: {}, getRenderTarget: () => null, setRenderTarget() {}, getClearColor: color => color,
    getClearAlpha: () => 1, setClearColor() {}, readRenderTargetPixels() {},
    render(object) { if (object.isScene) vertex = object.overrideMaterial.vertexShader },
  }
  bakeContacts(renderer, [], { size: [1, 1] })
  const steps = ['skinbase_vertex', 'begin_vertex', 'morphtarget_vertex', 'skinning_vertex'].map(name => vertex.indexOf('<' + name + '>'))
  assert.ok(steps.every((at, i) => at > (steps[i - 1] ?? 0)))
  assert.match(vertex, /<morphtarget_pars_vertex>[\s\S]*<skinning_pars_vertex>/)
  assert.match(vertex, /<morphinstance_vertex>/)
  assert.match(vertex, /q = vec4\(transformed, 1\.\)/)
})
