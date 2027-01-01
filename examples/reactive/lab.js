// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Changed: preloaded track studies, with one fixed-step clock for the active shot.
import { PCFShadowMap, Scene, WebGLRenderer, WebGLRenderTarget } from 'three'
import { disposeAssets, loadPiece } from './assets.js'
import { makeLoad } from './workshop.js'
import { fieldOptions, pieces, makeTracks } from './tracks.js'
import { makeLandscape } from './landscape.js'
import { chaseCamera } from './camera.js'
import { compareHeights } from './measure.js'

const query = new URLSearchParams(location.search), $ = id => document.getElementById(id)
const canvas = document.querySelector('canvas'), buttons = document.querySelectorAll('[data-piece]')
const still = query.has('still'), rawSeed = Number(query.get('seed') ?? 815)
const seed = Number.isFinite(rawSeed) ? rawSeed : 815
const quality = ['high', 'medium', 'low'].includes(query.get('quality')) ? query.get('quality') : 'high'
document.documentElement.classList.toggle('clean', query.has('clean'))
// Fetch the first piece and the ground while the renderer starts.
const pick = name => Math.max(0, pieces.findIndex(p => p.material === name || p.id === (name === 'drive' ? 'axle' : name)))
const opening = pick(query.get('mode') ?? query.get('ground')), first = loadPiece(pieces[opening].id, pieces[opening].material)
first.catch(() => {})
const options = { canvas, antialias: true, powerPreference: 'high-performance' }
const nodes = query.get('backend') !== 'webgl' && (navigator.gpu || query.get('backend') === 'webgpu')
const code = nodes ? import('../../src/nodes/reactive.js') : import('../../src/reactive/index.js')
const renderer = nodes ? new (await import('three/webgpu')).WebGPURenderer(options) : new WebGLRenderer(options)
if (nodes) await renderer.init()
const { createReactiveGround } = await code
renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap
renderer.setPixelRatio(Math.min(1.5, devicePixelRatio))
const events = new AbortController()
const listen = (el, key, fn) => el.addEventListener(key, fn, { signal: events.signal })
const cache = new Map(), ready = new Map(), rig = chaseCamera(), camera = rig.camera
let evening = query.get('light') === 'evening', paused = false, auto = !still
let current, index, last, debt = 0, age = 0, rest = 0, fading = 0, wanted, request, lost = false, disposed = false

async function build(i) {
  const spec = pieces[i], kit = await (i === opening ? first : loadPiece(spec.id, spec.material)), scene = new Scene()
  if (disposed) return
  const ground = createReactiveGround(fieldOptions(spec, seed, quality))
  const landscape = makeLandscape(scene, ground, seed, kit, spec.grade)
  const load = makeLoad(spec.id, kit.packs, kit.materials), sim = makeTracks(ground, load)
  scene.add(ground.group, load.root)
  if (load.station) scene.add(load.station)
  sim.reset(spec.id, !query.has('fresh'))
  landscape.light(evening)
  const shot = { spec, scene, ground, landscape, load, sim, kit, evening }
  ready.set(i, shot)
  return shot
}
function prepare(i) {
  if (!cache.has(i)) cache.set(i, build(i))
  return cache.get(i)
}
function compose(shot) {
  const { sim, ground, landscape } = shot
  rig.update(sim.state, ground)
  ground.update(); landscape.update(sim.state, camera)
}
function draw() {
  if (disposed || lost || !current) return
  compose(current)
  renderer.render(current.scene, camera)
}
function resize() {
  const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight)
  renderer.setSize(w, h, false)
  rig.resize(w, h); draw()
}
function pause(value) {
  paused = value
  const label = paused ? 'Resume' : 'Pause'
  $('pause').title = label; $('pause').setAttribute('aria-label', label)
  $('pause').querySelector('path').setAttribute('d', paused ? 'M7 5l11 7-11 7z' : 'M8 5v14m8 0V5')
}
function view(name) {
  rig.select(name); $('view').setAttribute('aria-pressed', String(name === 'tracks'))
  draw()
}
function light(value) {
  evening = value
  if (current.evening !== evening) { current.landscape.light(value); current.evening = value }
  $('light').setAttribute('aria-pressed', String(value))
}
async function show(i) {
  index = wanted = (i + pieces.length) % pieces.length
  const spec = pieces[index]
  document.documentElement.dataset.ground = spec.material
  $('title').textContent = spec.title; $('hint').textContent = spec.hint
  for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.piece === spec.id))
  const shot = ready.get(index) ?? await prepare(index)
  // A later choice may have overtaken the download.
  if (wanted !== pieces.indexOf(spec) || !shot) return
  current = shot; age = debt = 0
  if (shot.sim.state.done) restart()
  pause(false); light(evening); view(query.get('view') ?? 'follow')
}
const open = name => show(pick(name))
function restart() { rest = fading = 0; canvas.style.opacity = ''; current.sim.reset(current.spec.id, !query.has('fresh')) }
function step() {
  const { sim } = current
  sim.tick()
  // The sledge has reached the end of its rope. Let it stand for a
  // moment, close the picture and start above again.
  if (sim.state.done && ++rest > 130) {
    if (still) restart()
    else if (++fading === 1) canvas.style.opacity = 0
    else if (fading > 26) restart()
  }
  if (auto && ++age >= 560) show(index + 1)
}
function frame(now) {
  if (disposed || lost) return
  if (!paused && !document.hidden && current) {
    debt += Math.min(6, (now - (last ?? now)) * 0.06)
    if (debt >= 1) {
      while (debt >= 1) { debt--; step() }
      draw()
    }
  }
  last = now; request = requestAnimationFrame(frame)
}
function advance(seconds) {
  const ticks = Math.round(seconds * 60)
  if (!(ticks >= 0 && ticks <= 3600)) throw new RangeError('Advance up to one minute at a time')
  for (let n = 0; n < ticks; n++) step()
  draw()
  return { material: current.spec.material, time: current.sim.state.time, stamps: current.ground.stats.stamps }
}
function dispose() {
  if (disposed) return
  disposed = true; events.abort(); cancelAnimationFrame(request)
  const resources = new Set()
  for (const { scene, ground, landscape, kit } of ready.values()) {
    ground.dispose()
    scene.traverse(o => {
      if (o.geometry) resources.add(o.geometry)
      if (o.material) resources.add(o.material)
    })
    for (const m of Object.values(kit.materials)) resources.add(m)
    landscape.dispose(); scene.clear()
  }
  for (const r of resources) r.dispose()
  cache.clear(); ready.clear(); disposeAssets(); renderer.dispose()
}

resize(); await show(opening)
listen(document, 'pointerdown', () => { auto = false })
listen(document, 'click', () => { auto = false })
listen($('prev'), 'click', () => show(index - 1))
listen($('next'), 'click', () => show(index + 1))
listen($('pause'), 'click', () => pause(!paused))
listen($('view'), 'click', () => view(rig.view === 'tracks' ? 'follow' : 'tracks'))
listen($('light'), 'click', () => { light(!evening); draw() })
for (const button of buttons) listen(button, 'click', () => open(button.dataset.piece))
listen(window, 'keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
  e.preventDefault(); auto = false; show(index + (e.key === 'ArrowRight' ? 1 : -1))
})
let swipe
listen(canvas, 'pointerdown', e => {
  if (!e.isPrimary) return
  canvas.setPointerCapture(e.pointerId); swipe = e
})
listen(canvas, 'pointercancel', () => { swipe = null })
listen(canvas, 'pointerup', e => {
  if (swipe?.pointerId !== e.pointerId) return
  const dx = e.clientX - swipe.clientX, dy = e.clientY - swipe.clientY
  swipe = null
  if (Math.abs(dx) > Math.max(42, Math.abs(dy) * 1.4)) show(index + (dx < 0 ? 1 : -1))
})
listen(window, 'resize', resize)
listen(window, 'pagehide', e => { if (!e.persisted) dispose() })
listen(canvas, 'webglcontextlost', e => {
  e.preventDefault(); lost = true; cancelAnimationFrame(request)
  for (const shot of ready.values()) shot.landscape.release()
})
listen(canvas, 'webglcontextrestored', () => {
  lost = false; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap
  draw(); if (!still) request = requestAnimationFrame(frame)
})
window.lab = { renderer, camera, advance, open, view, draw, dispose,
  light(value) { light(value); draw() },
  heights(width, samples) { return nodes ? { supported: false } : compareHeights(renderer, current.scene, current.ground, width, samples) },
  get scene() { return current.scene }, get ground() { return current.ground }, get state() { return current.sim.state }
}
if (!still) request = requestAnimationFrame(frame)
// Build the other shots while the first one plays. Upload everything in a
// tiny hidden picture, so a later change only has to draw.
const start = index, tiny = nodes ? new (await import('three/webgpu')).RenderTarget(8, 8) : new WebGLRenderTarget(8, 8)
const breathe = () => new Promise(resolve => setTimeout(resolve, 60))
for (let n = 1; n < pieces.length; n++) {
  await breathe()
  if (disposed || lost) break
  const shot = await prepare((start + n) % pieces.length)
  if (!shot || shot === current) continue
  compose(shot)
  const seen = camera.clone()
  if (current) compose(current)
  await renderer.compileAsync(shot.scene, seen)
  for (const m of Object.values(shot.kit.materials)) for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t && !disposed) { renderer.initTexture(t); await breathe() }
  if (disposed || lost || shot === current) continue
  renderer.setRenderTarget(tiny); renderer.render(shot.scene, seen); renderer.setRenderTarget(null)
}
tiny.dispose()
document.documentElement.dataset.loaded = 'true'
