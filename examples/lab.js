// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated the lab to frame each study at walking scale and draw on demand.
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createGround, createSurfaces, loadTextures } from '../src/index.js'
import { parity, tempo } from './measure.js'
import { SURFACES } from './sites.js'
import { adjacent, conditions, moveCamera, names, plots, RADIUS, sections, shot, treatment, viewName } from './lab-study.js'
import { contactModels, fieldSheet, supportBall, tennisBall, verge } from './lab-setting.js'
import { onDemand, redrawOnRestore } from './frames.js'
import { lightStudy, qualityOf, resize, sceneryKit, SUN } from './study-scene.js'

const url = new URL(location.href), query = url.searchParams
const canvas = document.querySelector('canvas'), form = document.querySelector('form')
const { site, quality, wet, wear } = form.elements
const buttons = form.querySelectorAll('[data-view]')
const fixed = query.get('time'), reduced = matchMedia('(prefers-reduced-motion: reduce)')
if (query.has('clean')) document.documentElement.classList.add('clean')
for (const [label, entries] of Object.entries(sections)) {
  const group = document.createElement('optgroup')
  group.label = label
  group.append(...Object.keys(entries).map(name => new Option(name, name)))
  site.append(group)
}
quality.value = qualityOf(query.get('quality'))
site.value = Object.hasOwn(plots, query.get('site')) ? query.get('site') : 'Park path'
form.querySelector('h1').textContent = site.value
let view = viewName(query.get('view'))
const antialias = quality.value !== 'low'
const renderer = new T.WebGLRenderer({ canvas, antialias })
const scene = new T.Scene(), camera = new T.PerspectiveCamera(48, 1, .014, 120)
const controls = new OrbitControls(camera, canvas)
controls.enablePan = false
controls.minDistance = .18
controls.maxDistance = 8.5
controls.maxPolarAngle = Math.PI * .48
const target = controls.target
const updateShadows = lightStudy(scene, renderer, 5.4, 2.85, 15.6)
const ball = tennisBall()
scene.add(ball)
const textures = await loadTextures(undefined, Math.min(8, renderer.capabilities.getMaxAnisotropy()))
const plant = sceneryKit(textures)
let ground, options, setting, field, removeModels, applyWeather, move

function size() {
  resize(renderer, camera, quality.value)
  camera.fov = camera.aspect < .85 ? 54 : 48
  camera.updateProjectionMatrix()
}
function draw(seconds = Number(fixed) || 0) {
  const p = camera.position
  const floor = Math.max(ground.at(p.x, p.z) ?? -.58, setting.height(p.x, p.z))
  if (p.y < floor + .065) {
    p.y = floor + .065
    camera.lookAt(target)
  }
  ground.update(camera, seconds)
  renderer.render(scene, camera)
}
const refresh = onDemand(now => {
  if (move && !move(now)) move = null
  draw()
  return !!move
})
function look(position, focus, redraw = true) {
  move = null
  target.fromArray(focus)
  camera.position.fromArray(position)
  camera.lookAt(target)
  if (redraw) refresh()
}
function frame(next, animate) {
  view = next
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.view === view))
  const end = shot(site.value, view, ground, options.camera)
  if (animate && !reduced.matches && fixed === null) {
    move = moveCamera(camera, target, end, performance.now())
    refresh()
  } else look(end.position.toArray(), end.target.toArray(), animate)
}
function weather() {
  applyWeather(+wet.value, +wear.value)
  for (const input of [wet, wear]) {
    const value = Math.round(input.value * 100) + '%'
    form.querySelector('#' + input.name + 'Value').textContent = value
    input.setAttribute('aria-valuetext', value)
  }
}
function open(name, { keep = false, initial = false } = {}) {
  if (!Object.hasOwn(plots, name)) name = 'Park path'
  site.value = name
  move = null
  removeModels?.()
  setting?.dispose()
  ground?.dispose()
  if (field) field.sheet.visible = false
  options = treatment(plots[name](), quality.value)
  const { models, field: plough } = options
  const config = { ...options }
  for (const key of ['models', 'camera', 'posts', 'field']) delete config[key]
  const build = config.layers ? createSurfaces : createGround
  ground = build({ ...config, textures, sun: SUN, quality: quality.value })
  ground.group.visible = !plough
  scene.add(ground.group)
  if (plough) {
    field ??= fieldSheet(plough)
    field.sheet.visible = true
    scene.add(field.sheet)
  }
  removeModels = models ? contactModels(renderer, ground, options, query.get('contacts') !== '0') : null
  setting = verge(name, ground, options, quality.value, plant)
  scene.add(setting.group)
  applyWeather = conditions(ground, plough && field.set)
  if (!keep) {
    wet.value = initial && query.has('wet') ? query.get('wet') : options.wetness ?? (config.layers ? 0 : .2)
    wear.value = initial && query.has('wear') ? query.get('wear') : typeof options.wear === 'number' ? options.wear : .5
    frame(view, false)
  }
  weather()
  const { ball: point } = shot(name, 'Eye', ground)
  supportBall(ball, point, ground, plough)
  updateShadows(quality.value, point.x, point.z)
  const { x, z } = ball.position, sample = ground.surfaceAt?.(x, z)
  const kind = plough ? 'soil' : sample?.kind ?? (options.lawn?.(x, z) < 0 ? 'grass' : 'gravel')
  const count = (names.indexOf(name) + 1) + ' / ' + names.length
  form.querySelector('h1').textContent = name
  const height = plough ? 0 : ground.at(x, z)
  const footing = form.querySelector('#footing')
  footing.value = count + ' · ' + kind + ' · ' + Math.round(2000 * RADIUS) + ' mm ball'
  const heightLabel = 'Surface height under the ball ' + Number((height * 100).toFixed(1)) + ' cm'
  footing.setAttribute('aria-description', heightLabel)
  site.title = 'Choose a surface · ' + heightLabel
  document.title = name + ' · GroundsJS'
  size()
  draw()
}
function remember() {
  for (const menu of [site, wet, wear, quality]) query.set(menu.name, menu.value)
  query.set('view', view)
  history.replaceState(null, '', url)
}
function change(name) {
  open(name)
  remember()
}
form.onsubmit = e => e.preventDefault()
site.onchange = () => change(site.value)
quality.onchange = () => {
  remember()
  // Multisampling belongs to the WebGL context. Only crossing the low
  // tier needs a fresh context. Keep the chosen surface, weather and view.
  if (antialias !== (quality.value !== 'low')) location.reload()
  else open(site.value, { keep: true })
}
wet.oninput = wear.oninput = () => {
  weather()
  refresh()
}
wet.onchange = wear.onchange = remember
for (const button of buttons) button.onclick = () => {
  frame(button.dataset.view, true)
  remember()
}
form.querySelector('#previous').onclick = () => change(adjacent(site.value, -1))
form.querySelector('#next').onclick = () => change(adjacent(site.value, 1))
addEventListener('keydown', e => {
  if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.target.matches?.('input,select,textarea,[contenteditable]')) return
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
  e.preventDefault()
  change(adjacent(site.value, e.key === 'ArrowLeft' ? -1 : 1))
})
controls.addEventListener('start', () => {
  if (move) {
    const distance = target.distanceTo(camera.position)
    camera.getWorldDirection(target).multiplyScalar(distance).add(camera.position)
    move = null
  }
  for (const button of buttons) button.setAttribute('aria-pressed', 'false')
})
controls.addEventListener('change', refresh)
addEventListener('resize', () => { size(); refresh() })
redrawOnRestore(renderer, refresh)
open(site.value, { initial: true })
window.lab = {
  parity: name => parity(renderer, name),
  tempo: frames => tempo(renderer, () => draw(1), ground.group, frames),
  names: Object.keys(SURFACES), open, draw, renderer, scene, camera, get ground() { return ground }, look
}
document.documentElement.dataset.ready = 'yes'
