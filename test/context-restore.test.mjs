// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// A lost WebGL context must not leave a page or a cache empty.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { Color, PerspectiveCamera } from 'three'
import * as frames from '../examples/frames.js'
import { createSurfaces } from '../src/surfaces.js'
import { createGroundDepth } from '../src/depth/index.js'
import { createFlow } from '../src/flow/index.js'
import { createFlowView } from '../src/flow/view.js'

// The canvas only needs events. Drawing calls are recorded, not performed.
function standIn() {
  const canvas = Object.assign(new EventTarget(), { width: 1280, height: 720 })
  const log = []
  let target = null, scissor = null, lost = false
  const shadowMap = { autoUpdate: true, needsUpdate: false }
  return {
    log, shadowMap, domElement: canvas,
    autoClear: true,
    info: { render: { calls: 7, triangles: 1234 } },
    extensions: { has: () => true },
    lose() { lost = true; canvas.dispatchEvent(new Event('webglcontextlost')) },
    restore() { lost = false; canvas.dispatchEvent(new Event('webglcontextrestored')) },
    getContext: () => ({ isContextLost: () => lost }),
    getPixelRatio: () => 1,
    compileAsync: async () => { log.push({ compile: true }) },
    getRenderTarget: () => target,
    setRenderTarget: next => { target = next },
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setScissorTest: on => { if (!on) scissor = null },
    setScissor: (...box) => { scissor = box },
    getClearColor: colour => colour.copy(new Color()),
    getClearAlpha: () => 1,
    setClearColor() {},
    clearColor() {},
    clear() {},
    render(object) {
      log.push({ object, target, scissor, shadows: shadowMap.autoUpdate || shadowMap.needsUpdate })
      shadowMap.needsUpdate = false
    },
  }
}

function animationFrames(t) {
  const previous = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = callback => setImmediate(callback)
  t.after(() => {
    if (previous) globalThis.requestAnimationFrame = previous
    else delete globalThis.requestAnimationFrame
  })
}

test('a restored context redraws the page and its shadow map', () => {
  const renderer = standIn()
  let draws = 0
  frames.redrawOnRestore(renderer, () => draws++)
  renderer.lose()
  assert.equal(draws, 0)
  renderer.restore()
  assert.equal(draws, 1)
  assert.equal(renderer.shadowMap.needsUpdate, true)
})

test('every example page that draws on demand redraws after a restore', () => {
  const root = new URL('../examples/', import.meta.url)
  const read = file => readFileSync(new URL(file, root), 'utf8')
  for (const file of ['earth.js', 'flow/lab.js', 'ground-depth.js', 'imprints.js', 'lab.js', 'launch/player.js',
    'library.js', 'litter.html', 'moss.html', 'paths.js', 'paving.js', 'paving-views.js', 'ways.js'])
    assert.match(read(file), /^redrawOnRestore\(|^ +redrawOnRestore\(/m, file)
  // A new page that creates its own renderer has to be added above. The
  // reactive study releases and rebuilds in its own handlers, and the
  // comparison page reports the loss instead of drawing on.
  const own = new Set(['reactive/lab.js', 'compare-nodes/compare.js', 'launch/stage.js'])
  for (const file of readdirSync(root, { recursive: true }).map(f => f.replaceAll('\\', '/'))) {
    if (!/\.(js|html)$/.test(file) || own.has(file)) continue
    const source = read(file)
    if (/new (T|THREE)\.WebGLRenderer\(/.test(source)) assert.match(source, /redrawOnRestore\(/, file)
  }
})

test('a heavy picture is compiled first and then shaded one tile per frame', async t => {
  animationFrames(t)
  const renderer = standIn()
  const counts = await frames.inTiles(renderer, {}, {})()
  assert.deepEqual(counts, { calls: 7, triangles: 1234 })
  const [compile, first, ...tiles] = renderer.log
  assert.equal(compile.compile, true)
  assert.deepEqual(first.scissor, [0, 0, 1, 1])
  assert.equal(first.shadows, true)
  assert.equal(tiles.length, 16)
  const covered = new Uint8Array(1280 * 720)
  for (const { scissor: [x, y, w, h], shadows } of tiles) {
    assert.equal(shadows, false)
    assert.ok(w * h <= 1280 * 720 / 16)
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) covered[j * 1280 + i]++
  }
  assert.ok(covered.every(n => n === 1))
  assert.equal(renderer.shadowMap.autoUpdate, true)
})

test('a newer draw or a lost context stops the tiles, and a restore draws them all again', async t => {
  animationFrames(t)
  const renderer = standIn()
  const picture = frames.inTiles(renderer, {}, {})
  const older = picture(), newer = picture()
  assert.equal(await older, null)
  assert.notEqual(await newer, null)
  assert.equal(renderer.log.filter(e => e.scissor).length, 17)
  renderer.log.length = 0
  const cut = picture()
  renderer.lose()
  assert.equal(await cut, null)
  assert.equal(renderer.log.filter(e => e.scissor).length, 0)
  renderer.restore()
  assert.notEqual(await picture(), null)
  assert.equal(renderer.log.filter(e => e.scissor).length, 17)
})

test('the depth cache draws its pages again after a restore', () => {
  const renderer = standIn(), camera = new PerspectiveCamera()
  const ground = createSurfaces({ size: [1, 1], layers: ['slabs'] })
  const depth = createGroundDepth(ground, { quality: 'low' })
  try {
    camera.position.set(0, 1.7, 0)
    const first = depth.update(renderer, camera)
    assert.ok(first > 0)
    assert.equal(depth.update(renderer, camera), 0)
    renderer.lose()
    renderer.restore()
    assert.equal(depth.update(renderer, camera), first)
  } finally {
    depth.dispose()
    ground.dispose()
  }
})

for (const channel of [false, true]) {
  test(`a ${channel ? 'channel' : 'mud'} flow view runs its last solve again after a restore`, () => {
    const renderer = standIn()
    const flow = createFlow({ resolution: 33, size: 4, channel })
    flow.source(0, 0, .4, .1)
    const view = createFlowView(flow, renderer, channel ? 65 : undefined)
    try {
      flow.step(.1)
      view.update()
      const offscreen = () => renderer.log.filter(e => e.target && e.object.material?.fragmentShader).length
      renderer.log.length = 0
      view.update()
      assert.equal(offscreen(), 1) // only the contact map follows every update
      renderer.lose()
      renderer.restore()
      renderer.log.length = 0
      view.update()
      // Solver passes, the surface skin and the contact map.
      assert.equal(offscreen(), channel ? 5 : 3)
      if (channel) {
        const step = renderer.log.find(e => e.object.material.uniforms?.host)
        const { host, first } = step.object.material.uniforms
        assert.equal(first.value, false)
        const depth = host.value.image.data
        let seeded = 0
        for (let i = 0; i < flow.depth.length; i++) seeded += depth[i * 4]
        assert.ok(seeded > 0, 'the fine grid restarts from the poured liquid')
      }
    } finally {
      view.dispose()
    }
  })
}
