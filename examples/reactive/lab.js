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
const options = { canvas, alpha: false, antialias: true, powerPreference: 'high-performance' }
const nodes = query.get('backend') !== 'webgl' && (navigator.gpu || query.get('backend') === 'webgpu')
const code = nodes ? import('../../src/nodes/reactive.js') : import('../../src/reactive/index.js')
const renderer = nodes ? new (await import('three/webgpu')).WebGPURenderer(options) : new WebGLRenderer(options)
if (nodes) await renderer.init()
const { createReactiveGround } = await code, tsl = nodes ? await import('three/tsl') : null
renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap
const fullDetail = Math.min(1.5, devicePixelRatio)
renderer.setPixelRatio(fullDetail)
const events = new AbortController()
const listen = (el, key, fn) => el.addEventListener(key, fn, { signal: events.signal })
const cache = new Map(), ready = new Map(), rig = chaseCamera(), camera = rig.camera
let evening = query.get('light') === 'evening', paused = false, auto = !still
let current, index, last, debt = 0, age = 0, rest = 0, fading = 0, wanted, request, lost = false, disposed = false

// Hand the thread back between two parts of a shot nobody waits for yet.
let sliced = 0
async function share(i) {
  if (i === opening || i === wanted || performance.now() - sliced < 9) return
  await new Promise(resolve => setTimeout(resolve, 12)); sliced = performance.now()
}
async function build(i) {
  const spec = pieces[i], kit = await (i === opening ? first : loadPiece(spec.id, spec.material)), scene = new Scene()
  if (disposed) return
  await share(i)
  const ground = createReactiveGround(fieldOptions(spec, seed, quality))
  await share(i)
  const landscape = makeLandscape(scene, ground, seed, { ...kit, lean: quality === 'low' }, spec.grade, tsl)
  await share(i)
  const load = makeLoad(spec.id, kit.packs, kit.materials), sim = makeTracks(ground, load)
  scene.add(ground.group, load.root)
  if (load.station) scene.add(load.station)
  landscape.light(evening)
  const shot = { spec, scene, ground, landscape, load, sim, kit, evening }
  if (i === opening && !ready.size) {
    // Draw once without a track. The graphics process compiles the shaders
    // while this thread lays the track, and only the next picture is shown.
    sim.reset(spec.id, false); compose(shot); renderer.render(scene, camera)
  }
  for (const _ of sim.lay(!query.has('fresh'))) if (i !== opening) await share(i)
  await share(i)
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
  // Do not freeze on the dark picture between two runs of the sledge.
  if (value && fading) { restart(); draw() }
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
  $('title').textContent = spec.title; caption()
  for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.piece === spec.id))
  const shot = ready.get(index) ?? await prepare(index)
  // A later choice may have overtaken the download.
  if (wanted !== pieces.indexOf(spec) || !shot) return
  current = shot; age = debt = 0; rig.home()
  if (shot.sim.state.done) restart()
  pause(false); light(evening); view(query.get('view') ?? 'follow')
}
// The first visit says once what the hand can do.
let inviting = false
function caption() { $('hint').textContent = pieces[index][inviting ? 'invite' : 'hint'] }
function settle() {
  auto = false
  if (inviting) { inviting = false; caption() }
}
/** Click on the picture: the load reacts, a finished run starts again. */
function react() {
  if (!current) return
  if (paused) pause(false)
  if (current.sim.state.done) restart()
  else current.sim.push()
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
// A weak graphics chip gets fewer pixels, step by step, until the load rolls
// smoothly. A step that does not help is taken back. Every load ends its own
// search, since a wagon in snow may be limited by something else than mud.
let detail = 1, before = Infinity, judged
const times = [], settled = new Set()
function ease(passed) {
  if (document.documentElement.dataset.loaded !== 'true' || settled.has(index)) return
  if (judged !== index) { judged = index; times.length = 0; before = Infinity }
  if (times.push(passed) < 70) return
  // The middle value ignores single hitches.
  const usual = times.sort((a, b) => a - b)[35]
  times.length = 0
  if (usual > before * 0.95) { detail /= 0.84; settled.add(index) }
  else if (usual < 24 || detail < 0.62) { if (detail < 1) settled.add(index); return }
  else { before = usual; detail *= 0.84 }
  renderer.setPixelRatio(fullDetail * detail); resize()
}
function frame(now) {
  if (disposed || lost) return
  if (!document.hidden && current) {
    const passed = Math.min(100, Math.max(0, now - (last ?? now)))
    let fresh = rig.glide(passed / 1000, hand !== null)
    if (!paused) {
      debt += passed * 0.06
      while (debt >= 1) { debt--; step(); fresh = true }
    }
    if (fresh) { draw(); ease(passed) }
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

let hand = null
resize(); await show(opening)
if (!still) {
  try { inviting = !localStorage.getItem('tracks-hint'); localStorage.setItem('tracks-hint', '1') } catch { inviting = true }
  if (inviting) { caption(); setTimeout(() => { inviting = false; if (!disposed) caption() }, 7000) }
}
listen(document, 'pointerdown', settle)
listen(document, 'click', e => {
  settle()
  // After a click with the mouse the space key belongs to the pause again.
  if (e.detail) e.target.closest('button')?.blur()
})
listen($('prev'), 'click', () => show(index - 1))
listen($('next'), 'click', () => show(index + 1))
listen($('pause'), 'click', () => pause(!paused))
listen($('view'), 'click', () => view(rig.view === 'tracks' ? 'follow' : 'tracks'))
listen($('light'), 'click', () => { light(!evening); draw() })
for (const button of buttons) listen(button, 'click', () => open(button.dataset.piece))
listen(window, 'keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
  const turn = { ArrowLeft: -1, ArrowRight: 1 }[e.key], onButton = e.target.closest?.('button')
  if (!turn && (onButton || (e.key !== ' ' && e.key !== 'Enter'))) return
  e.preventDefault(); settle()
  if (turn) show(index + turn)
  else if (e.key === ' ') pause(!paused)
  else react()
})
listen(document, 'visibilitychange', () => { last = undefined })
// The picture belongs to the load: drag to look around, click to push.
const letGo = () => { hand = null; canvas.classList.remove('held') }
listen(canvas, 'pointerdown', e => {
  if (!e.isPrimary) return letGo()
  if (e.button) return
  canvas.setPointerCapture(e.pointerId)
  hand = { id: e.pointerId, x: e.clientX, y: e.clientY, far: false, slop: e.pointerType === 'mouse' ? 4 : 10 }
})
listen(canvas, 'pointermove', e => {
  if (hand?.id !== e.pointerId) return
  const dx = e.clientX - hand.x, dy = e.clientY - hand.y
  if (!hand.far && Math.hypot(dx, dy) < hand.slop) return
  const scale = 2.4 / Math.max(480, canvas.clientWidth * 0.7)
  hand.far = true; hand.x = e.clientX; hand.y = e.clientY
  canvas.classList.add('held'); rig.look(dx * scale, dy * scale)
})
listen(canvas, 'pointercancel', letGo)
listen(canvas, 'lostpointercapture', letGo)
listen(canvas, 'pointerup', e => {
  if (hand?.id !== e.pointerId) return
  const click = !hand.far
  letGo()
  if (click) react()
})
// On touch the bar takes a swipe to the next piece.
const bar = document.querySelector('footer')
let swipe = null
listen(bar, 'pointerdown', e => { swipe = e.isPrimary && e.pointerType !== 'mouse' ? e : null })
listen(bar, 'pointercancel', () => { swipe = null })
listen(bar, 'pointerup', e => {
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
window.lab = { renderer, camera, rig, advance, open, view, draw, dispose,
  light(value) { light(value); draw() },
  heights(width, samples) { return nodes ? { supported: false } : compareHeights(renderer, current.scene, current.ground, width, samples) },
  get scene() { return current.scene }, get ground() { return current.ground }, get state() { return current.sim.state }, get paused() { return paused }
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
