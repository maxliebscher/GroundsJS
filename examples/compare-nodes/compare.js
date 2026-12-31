// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to use one node renderer for both versions of the moss scene.
import * as THREE from 'three'
import { WebGPURenderer } from 'three/webgpu'
import * as grounds from 'groundsjs'
import * as flow from 'groundsjs/flow'
import * as nodes from 'groundsjs/nodes'
import { cases, controls, settings, makeScene } from './cases.js'
import { compareContacts, comparePixels } from './metrics.js'
import { compareFlow, compareHeights, readHeight } from './heights.js'
import { benchmark, benchmarkDefaults } from './benchmark.js'

const gl = { ...grounds, ...flow }
const el = id => document.getElementById(id)
const query = new URLSearchParams(location.search)
const backend = query.get('backend') === 'webgl' ? 'webgl' : 'webgpu'
const batch = query.has('capture')
const timing = batch && query.has('performance')
const living = batch && query.has('living')
const moss = batch && query.has('moss')
const form = document.querySelector('form')
const errors = [], warnings = []
const frames = ['classic', 'nodes', 'delta'].map(id => {
  const canvas = el(id)
  canvas.width = settings.width
  canvas.height = settings.height
  return canvas.getContext('2d', { willReadFrequently: true })
})
let boot, busy = false, lost

function status(message, error = false) {
  el('status').textContent = message
  el('status').toggleAttribute('data-error', error)
}

function diagnostic(context, program, vertex, fragment) {
  errors.push([context.getProgramInfoLog(program), context.getShaderInfoLog(vertex),
    context.getShaderInfoLog(fragment)].filter(Boolean).join('\n') || 'GLSL link failed')
}

function rendererName(renderer) {
  if (renderer.backend?.isWebGPUBackend) {
    const info = renderer.backend.device.adapterInfo
    if (!info) return 'WebGPU adapter, details unavailable'
    return [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ') || 'WebGPU adapter'
  }
  const context = renderer.getContext()
  const ext = context.getExtension('WEBGL_debug_renderer_info')
  return context.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER)
}

async function start() {
  THREE.setConsoleFunction((level, message, ...args) => {
    if (level === 'error') errors.push(String(message))
    if (level === 'warn') warnings.push(String(message))
    console[level](message, ...args)
  })
  const common = { powerPreference: 'high-performance', alpha: false, antialias: false }
  const a = moss ? null : new THREE.WebGLRenderer({ ...common, preserveDrawingBuffer: !timing })
  const b = new WebGPURenderer({ ...common, forceWebGL: backend === 'webgl' })
  const renderers = a ? [a, b] : [b]
  for (const renderer of renderers) {
    renderer.setPixelRatio(1)
    const { width, height } = timing || living || moss ? benchmarkDefaults : settings
    renderer.setSize(width, height, false)
    if (renderer.domElement.width !== width || renderer.domElement.height !== height)
      throw new Error('Unexpected drawing buffer dimensions')
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.NoToneMapping
    renderer.debug.checkShaderErrors = true
    renderer.debug.onShaderError = diagnostic
    renderer.domElement.addEventListener('webglcontextlost', () => { lost = 'WebGL context lost' })
  }
  await b.init()
  if (backend === 'webgpu' ? !b.backend.isWebGPUBackend : !b.backend.isWebGLBackend)
    throw new Error('Requested ' + backend + ' was unavailable. Select another backend explicitly.')
  for (const renderer of renderers) {
    if (renderer.backend?.isWebGPUBackend) continue
    const gl = renderer.getContext()
    if (gl.drawingBufferWidth !== renderer.domElement.width || gl.drawingBufferHeight !== renderer.domElement.height)
      throw new Error('WebGL drawing buffer was resized by the driver')
  }
  const device = b.backend.device
  if (device) {
    device.lost.then(info => { lost = 'WebGPU device lost. ' + info.message })
    device.addEventListener('uncapturederror', event => errors.push(event.error.message))
  }
  const hardware = { classic: a ? rendererName(a) : '', nodes: rendererName(b), backend, three: THREE.REVISION }
  const textures = moss ? null : await grounds.loadTextures()
  return { a, b, device, hardware, textures }
}

async function timeCase(config) {
  const { id } = config
  const entry = [...cases, ...controls].find(c => c.id === id)
  if (!timing || !entry || busy) throw new Error('Invalid benchmark session')
  busy = true
  const options = { ...settings, ...benchmarkDefaults, quality: el('quality').value,
    view: el('view').value, shadows: el('shadows').checked }
  if (id === 'benchmark-heavy') Object.assign(options, { quality: 'high', view: 'detail', shadows: true })
  status('Timing ' + id + ' · ' + options.width + ' × ' + options.height + ' · ' + backend)
  const { a, b, device, textures } = await (boot ??= start())
  function side(api, renderer) {
    renderer.shadowMap.enabled = options.shadows
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.info.autoReset = false
    return { renderer, create: () => makeScene(api, entry, renderer, textures, options) }
  }
  const sides = { classic: side(gl, a), nodes: side(nodes, b) }
  const empty = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() }
  try {
    let trial
    device?.pushErrorScope('validation')
    try { trial = await benchmark(sides, empty, textures, config) }
    finally {
      const failure = await device?.popErrorScope()
      if (failure) errors.push(failure.message)
    }
    if (lost || errors.length) throw new Error(lost ?? errors.join('\n'))
    return { ...trial, warnings: [...new Set(warnings)] }
  } finally {
    a.dispose()
    await b.dispose()
  }
}

async function draw(api, entry, renderer, textures, options, frame) {
  renderer.shadowMap.enabled = options.shadows
  renderer.shadowMap.type = THREE.PCFShadowMap
  const fixture = await makeScene(api, entry, renderer, textures, options)
  try {
    await renderer.compileAsync(fixture.scene, fixture.camera)
    renderer.render(fixture.scene, fixture.camera)
    // Copy before yielding to the compositor. Never compare screenshots of
    // CSS-scaled canvases or swap GL and GPU rows by hand.
    frame.drawImage(renderer.domElement, 0, 0)
    const image = frame.getImageData(0, 0, options.width, options.height)
    if (!renderer.backend?.isWebGPUBackend) {
      const context = renderer.getContext()
      const code = context.getError()
      if (code !== context.NO_ERROR) throw new Error('WebGL error 0x' + code.toString(16))
    }
    const fields = fixture.fields && {
      surface: await readHeight(renderer, fixture.fields.surface),
      solver: await readHeight(renderer, fixture.fields.solver, true),
    }
    return { pixels: image.data, fields, contacts: fixture.contacts }
  } finally { fixture.dispose() }
}

function showDifference() {
  document.querySelector('.pair').classList.toggle('diff', el('diff').checked)
  el('heading').textContent = el('diff').checked ? 'Absolute difference ×4' : 'WebGPURenderer'
}

async function compare(id, capture = false) {
  if (busy) throw new Error('A comparison is already in progress')
  const entry = cases.find(c => c.id === id)
  if (!entry) throw new Error('Unknown case ' + id)
  const options = { ...settings, quality: el('quality').value, view: el('view').value, shadows: el('shadows').checked }
  el('ground').value = id
  for (const item of ['mae', 'rmse', 'max', 'changed']) el(item).textContent = '—'
  for (const input of form.elements) input.disabled = true
  el('diff').disabled = true
  frames.forEach(frame => frame.clearRect(0, 0, options.width, options.height))
  errors.length = warnings.length = 0
  busy = true
  status('Building ' + id + '…')
  try {
    const { a, b, device, textures, hardware } = await (boot ??= start())
    if (lost) throw new Error(lost)
    const reference = await draw(gl, entry, a, textures, options, frames[0])
    let candidate, heights = null
    device?.pushErrorScope('validation')
    try {
      candidate = await draw(nodes, entry, b, textures, options, frames[1])
      if (entry.group === 'surface') heights = await compareHeights(entry.name, a, b)
      if (entry.group === 'flow') heights = compareFlow(reference.fields, candidate.fields)
      if (device) await device.queue.onSubmittedWorkDone()
    } finally {
      const failure = await device?.popErrorScope()
      if (failure) errors.push(failure.message)
    }
    if (lost || errors.length) throw new Error(lost ?? errors.join('\n'))
    const delta = frames[2].createImageData(options.width, options.height)
    const metrics = comparePixels(reference.pixels, candidate.pixels, delta.data)
    if (reference.contacts) metrics.contacts = compareContacts(reference.contacts, candidate.contacts)
    frames[2].putImageData(delta, 0, 0)
    for (const key of ['mae', 'rmse', 'max']) el(key).textContent = metrics[key].toFixed(key === 'max' ? 0 : 3)
    el('changed').textContent = (100 * metrics.fractionOver8).toFixed(2) + '%'
    el('diff').disabled = false
    status(id + ' · ' + options.width + ' × ' + options.height + ' · ' + hardware.nodes +
      (heights ? '\nLargest height difference between renderers ' +
        (heights.nodesVsClassic.maxMetres * 1000).toFixed(4) + ' mm' : '') +
      (metrics.contacts ? '\nMean contact shade difference ' + metrics.contacts.mae.toFixed(5) : '') +
      (warnings.length ? '\n' + [...new Set(warnings)].join('\n') : ''))
    const result = { id, metrics, heights, hardware, warnings: [...new Set(warnings)] }
    if (capture) result.images = frames.slice(0, 2).map(frame => frame.canvas.toDataURL('image/png'))
    return result
  } catch (error) {
    status(error.message, true)
    throw error
  } finally {
    busy = false
    for (const input of form.elements) input.disabled = false
  }
}

const groups = new Map()
for (const { id, group, name } of cases) {
  if (!groups.has(group)) {
    const section = document.createElement('optgroup')
    section.label = group[0].toUpperCase() + group.slice(1)
    groups.set(group, section)
    el('ground').append(section)
  }
  groups.get(group).append(new Option(name, id))
}
el('backend').value = backend
el('revision').textContent = 'Three.js r' + THREE.REVISION
el('driver').textContent = backend === 'webgpu' ? 'TSL · WebGPU' : 'TSL · WebGL2'
for (const key of ['ground', 'quality', 'view']) {
  const select = el(key)
  if ([...select.options].some(o => o.value === query.get(key))) select.value = query.get(key)
}
el('shadows').checked = query.get('shadows') === '1'
el('diff').addEventListener('change', showDifference)

function run() {
  for (const key of ['ground', 'quality', 'view', 'backend']) query.set(key, el(key).value)
  query.set('shadows', el('shadows').checked ? '1' : '0')
  if (backend !== el('backend').value) {
    location.search = query
    return
  }
  history.replaceState(null, '', '?' + query)
  compare(el('ground').value).catch(error => status(error.message, true))
}
form.addEventListener('submit', event => { event.preventDefault(); run() })
form.addEventListener('change', run)
async function livingCheck(config) {
  if (!(config.moss ? moss : living) || busy) throw new Error('Invalid material comparison session')
  const { a, b, device, textures } = await (boot ??= start())
  const sides = [{ api: gl, renderer: a }, { api: nodes, renderer: b }]
  errors.length = warnings.length = 0
  busy = true
  try {
    let result
    device?.pushErrorScope('validation')
    try {
      if (config.moss) {
        const { mossCapture } = await import('./moss.js')
        await mossCapture(sides[1], config.moss, window.saveMoss)
      } else {
        const { captureLiving, timeLiving } = await import('./living.js')
        result = config.timer ? await timeLiving(sides[config.timer === 'classic' ? 0 : 1], textures, config.view, config.litter)
          : await captureLiving(sides, textures, config)
      }
      if (device) await device.queue.onSubmittedWorkDone()
    } finally {
      const error = await device?.popErrorScope()
      if (error) errors.push(error.message)
    }
    if (lost || errors.length) throw new Error(lost ?? errors.join('\n'))
    return { ...result, warnings: [...new Set(warnings)] }
  } finally { busy = false }
}

if (batch) {
  status(moss && backend === 'webgl' ? 'WebGL 2 fallback · reduced moss relief' : 'Ready for capture')
  window.groundsComparison = {
    init: async () => (await (boot ??= start())).hardware,
    measure: id => compare(id, true),
    benchmark: timeCase,
    living: livingCheck,
    moss: selection => livingCheck({ moss: selection }),
  }
} else run()
