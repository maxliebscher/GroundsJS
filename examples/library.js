// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to respect the size and mesh pitch of field ways.
// Added prebuilt thumbnail loading with live-render fallback.
import { daylight } from './daylight.js'
import { studies } from './edges.js'
import { onDemand, redrawOnRestore } from './frames.js'
import thumbnailManifest from './library-thumbnails/manifest.js'
import { applyPrebuiltThumbnails, nextPreviewCard, thumbnailSlug } from './library-thumbnails.js'
import * as T from 'three'
import { createSurfaces, getSurface, groundPresets, loadTextures, surfaceNames, transition } from '../src/index.js'

const $ = (q) => document.querySelector(q)
const params = new URLSearchParams(location.search)
const canvas = $('canvas'),
  viewer = $('#viewer'),
  catalog = $('#catalog')
const cards = []
const unfinished = new Set([
  'rainyCobbles',
  'dryLake',
  'lavaHeath',
  'vineyardTrack',
  'Moss and river stone',
  'Root pockets',
  'volcanic',
  'ruttedIce',
  'crackedClay',
  'ploughed',
])
let pending = false, preparing, textures, renderer
function add(grid, config, title, key = title, id = thumbnailSlug(key)) {
  if (unfinished.has(key)) {
    grid = $('#experiments')
    title = 'Study · ' + title
  }
  const button = document.createElement('button'),
    img = new Image(),
    label = document.createElement('span')
  button.dataset.thumbnailId = id
  label.textContent = title
  img.alt = ''
  button.append(img, label)
  button.onclick = async () => {
    await prepareViewer()
    openView(config, title)
  }
  grid.append(button)
  cards.push({ id, img, config, title, study: unfinished.has(key), previewed: false, prebuilt: false })
}
for (const [name, config] of Object.entries(groundPresets)) {
  const label = name.replace(/[A-Z]/g, (c) => ' ' + c.toLowerCase())
  add($('.grid'), config, label[0].toUpperCase() + label.slice(1), name, `ground-${thumbnailSlug(name)}`)
}
for (const [title, config] of Object.entries(studies))
  add($('#studies'), config, title, title, `study-${thumbnailSlug(title)}`)
for (const name of surfaceNames()) {
  const surface = getSurface(name)
  const config = { layers: [name] }
  if (name === 'cartTrack') {
    config.grounds = surface.profile([
      [-0.25, -4],
      [0.18, 0],
      [0.35, 4],
    ])
    config.wetness = 0.62
  }
  add($('#surfaces'), config, surface.title, name, `surface-${thumbnailSlug(name)}`)
}
cards.sort((a, b) => Number(a.study) - Number(b.study))
const studiesPanel = $('#experiments').parentElement
studiesPanel.ontoggle = queuePreview
if (!params.has('capture')) applyPrebuiltThumbnails(cards, thumbnailManifest, queuePreview)

// With a complete catalogue the overview needs no textures or WebGL context.
function prepareViewer() {
  return preparing ??= loadTextures().then(assets => {
    textures = assets
    renderer = new T.WebGLRenderer({ canvas, antialias: true })
    renderer.toneMapping = T.NeutralToneMapping
    renderer.toneMappingExposure = 0.91
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    scene.environment = daylight()
    redrawOnRestore(renderer, () => requestMove())
  })
}
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(53, 1, 0.025, 90)
// Keep the light probe independent of the visible horizon. The bottom of
// the sky meets the same display colour as the far end of the plot.
scene.fog = new T.Fog(0x91968a, 5.2, 9.4)
const horizon = new T.Mesh(
  new T.PlaneGeometry(2, 2),
  new T.ShaderMaterial({
    depthWrite: false,
    vertexShader: `
    varying vec3 ray;
    void main(){
      ray=vec3(position.xy/vec2(projectionMatrix[0][0],projectionMatrix[1][1]),-1.)*mat3(viewMatrix);
      gl_Position=vec4(position.xy,1.,1.);
    }`,
    fragmentShader: `
    varying vec3 ray;
    void main(){
      float y=normalize(ray).y;
      vec3 haze=mix(vec3(145.,150.,138.),vec3(215.,223.,225.),smoothstep(-.155,.035,y));
      gl_FragColor=vec4(mix(haze,vec3(124.,167.,207.),smoothstep(.015,.66,y))/255.,1.);
    }`,
  }),
)
horizon.frustumCulled = false
horizon.renderOrder = -1
scene.add(horizon)
scene.environmentIntensity = 0.78
const sun = new T.DirectionalLight(0xfff6e8, 1.79)
sun.castShadow = true
Object.assign(sun.shadow.camera, { left: -4, right: 4, bottom: -4, top: 4, near: 0.1, far: 28 })
sun.shadow.mapSize.set(2048, 2048)
sun.shadow.normalBias = 0.0014
sun.shadow.bias = -0.00004
sun.shadow.radius = 2
scene.add(sun, sun.target, new T.HemisphereLight(0xe4eeff, 0xa49070, 0.69))
// Snap in the light's image plane. Translation along the light direction
// does not affect the orthographic shadow texels.
const shadowRight = new T.Vector3(4, 0, -7).normalize()
const shadowUp = new T.Vector3(7, 9, 4).normalize().cross(shadowRight)
function aimLight(x, z) {
  const pitch = 8 / sun.shadow.mapSize.x
  const u = x * shadowRight.x + z * shadowRight.z
  const v = x * shadowUp.x + z * shadowUp.z
  sun.target.position
    .set(x, 0, z)
    .addScaledVector(shadowRight, Math.round(u / pitch) * pitch - u)
    .addScaledVector(shadowUp, Math.round(v / pitch) * pitch - v)
  sun.position.set(7, 9, 4).add(sun.target.position)
}
aimLight(0, 0)
const extent = [12, 12]
const closePlot = config => config.size && config.size[0] < extent[0]
const strip = {
  layers: [
    'slabs',
    { surface: 'lawn', mask: transition((x, z) => z - 3 + 0.3 * x, { lip: 0.037, spill: 0.16 }) },
    {
      surface: 'rammedEarth',
      mask: transition((x, z) => Math.max(z - 1.6, Math.abs(x + 0.18 * Math.sin(z)) - 0.4 - 0.4 * Math.max(0, -z))),
    },
    { surface: 'gravel', mask: transition((x, z) => z + 2 + 0.28 * x, { spill: 0.32 }) },
  ],
  patches: 0.88,
  weather: { moss: 0.62, moisture: 0.54, litter: 0.84, soil: 0.45, weeds: 0.75 },
  size: extent,
  cell: 0.04,
}
const conditions = {
  Rain: { moisture: 0.96, drainage: 0.18, puddles: 1, mud: 0.42, algae: 0.29 },
  Overgrown: { age: 1, shade: 0.85, wear: 0.1, moisture: 0.7, moss: 0.85, weeds: 0.95, algae: 0.51 },
  Autumn: { age: 0.88, moisture: 0.62, shade: 0.7, litter: 1, wear: 0.14, soil: 0.64, wind: [-1, 0.2] },
  Thaw: { moisture: 0.89, frost: 0.53, ice: 0.81, snow: 0.68, puddles: 0.57 },
}
const keys = new Set()
let active,
  options,
  startup,
  x,
  z,
  yaw,
  pitch,
  last
function draw() {
  const y = Number($('#height').value)
  // Keep the inspection frame inside the smaller, finely sampled plots.
  if (closePlot(options)) {
    const [w, d] = options.size
    const slope = Math.tan(camera.fov * Math.PI / 360)
    camera.zoom = y === 15 ? 2.04 * y * slope * Math.max(camera.aspect / w, 1 / d)
      : Math.max(1, slope * (2.12 * y * camera.aspect / w + .65) / .75)
    camera.updateProjectionMatrix()
  }
  // The overhead inspection must retain full contrast.
  scene.fog.near = y === 15 ? 40 : 5.2
  scene.fog.far = y === 15 ? 60 : 9.4
  camera.position.set(x, y + (active.at(x, z) ?? 0), z)
  camera.rotation.set(y === 15 ? -Math.PI / 2 : pitch, yaw, 0, 'YXZ')
  aimLight(x, z)
  active.update(camera)
  renderer.render(scene, camera)
  const { calls, triangles } = renderer.info.render
  $('output').textContent = `${startup} ms build · ${calls} draws · ${triangles.toLocaleString('en')} triangles`
}
function resize() {
  if (!active) return
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  draw()
}
function reset() {
  const y = Number($('#height').value)
  x = y === .4 && closePlot(options) ? -.72 : 0
  camera.zoom = y === 15 ? 1.65 : 1
  camera.updateProjectionMatrix()
  z = y === 15 ? 0 : options === strip ? 5.4 : y === 0.4 ? 0.54 : 1.86
  yaw = 0
  pitch = y === 0.4 ? -0.68 : -0.86
  draw()
}
function openView(config, title, preserve = false) {
  active?.dispose()
  catalog.hidden = true
  $('#grid').hidden = false
  viewer.hidden = false
  $('strong').textContent = title
  options = config
  renderer.shadowMap.enabled = true
  if (!preserve) $('#weather').value = 'Original'
  const condition = conditions[$('#weather').value]
  const weather = condition ? { ...config.weather, ...condition } : config.weather
  const then = performance.now()
  active = createSurfaces({
    textures,
    size: extent,
    quality: $('#quality').value,
    ...config,
    cell: closePlot(config) ? config.cell : config.cell && Math.max(0.052, config.cell),
    weather,
  })
  active.update(camera)
  startup = Math.round(performance.now() - then)
  scene.add(active.group)
  if (!preserve) reset()
  resize()
  canvas.focus()
}
function closeView() {
  keys.clear()
  active?.dispose()
  active = null
  viewer.hidden = true
  $('#grid').hidden = true
  catalog.hidden = false
  aimLight(0, 0)
  scene.fog.near = 5.2
  scene.fog.far = 9.4
  queuePreview()
}
$('#grid').onclick = closeView
$('#walk').onclick = async () => {
  await prepareViewer()
  openView(strip, 'Slabs / lawn / trail / gravel')
}
$('#height').onchange = reset
$('#weather').onchange = () => openView(options, $('strong').textContent, true)
$('#quality').onchange = (e) => {
  active.setQuality(e.target.value)
  draw()
}
window.onresize = resize
canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId)
canvas.onpointermove = (e) => {
  if (!canvas.hasPointerCapture(e.pointerId)) return
  yaw -= e.movementX * 0.006
  pitch = T.MathUtils.clamp(pitch - e.movementY * 0.006, -1.56, -0.1)
  requestMove()
}
const requestMove = onDemand(time => {
  if (!active) return
  if (!keys.size) return draw()
  const dt = T.MathUtils.clamp((time - last) / 1000, 0, 0.06) * 1.8
  last = time
  const f = (keys.has('w') || keys.has('ArrowUp')) - (keys.has('s') || keys.has('ArrowDown'))
  const r = (keys.has('d') || keys.has('ArrowRight')) - (keys.has('a') || keys.has('ArrowLeft'))
  const [width, depth] = options.size ?? extent
  const w = width * .5 - .02,
    d = depth * .5 - .02
  x = T.MathUtils.clamp(x + dt * (r * Math.cos(yaw) - f * Math.sin(yaw)), -w, w)
  z = T.MathUtils.clamp(z - dt * (f * Math.cos(yaw) + r * Math.sin(yaw)), -d, d)
  draw()
  return true
})
window.onkeydown = (e) => {
  if (
    !active ||
    e.target.tagName === 'SELECT' ||
    !['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
  )
    return
  e.preventDefault()
  if (!keys.size) last = performance.now()
  keys.add(e.key)
  requestMove()
}
window.onkeyup = (e) => keys.delete(e.key)
window.onblur = () => keys.clear()

function queuePreview() {
  if (active || pending || params.has('capture')) return
  if (!nextPreviewCard(cards, studiesPanel.open)) return
  pending = true
  setTimeout(async () => {
    await prepareViewer()
    pending = false
    if (active) return
    const card = nextPreviewCard(cards, studiesPanel.open)
    if (!card) return
    card.previewed = true
    card.img.src = renderThumbnail(card)
    queuePreview()
  }, 160)
}
function verifyThumbnailCanvas() {
  const copy = document.createElement('canvas')
  copy.width = canvas.width
  copy.height = canvas.height
  const context = copy.getContext('2d', { willReadFrequently: true })
  context.drawImage(canvas, 0, 0)
  const pixels = context.getImageData(0, 0, copy.width, copy.height).data
  const first = [pixels[0], pixels[1], pixels[2]]
  let opaque = 0,
    varied = false
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] > 0) opaque++
    if (pixels[i] !== first[0] || pixels[i + 1] !== first[1] || pixels[i + 2] !== first[2]) varied = true
  }
  if (opaque < copy.width * copy.height * 0.9 || !varied) throw new Error('The rendered thumbnail canvas is blank.')
}
function renderThumbnail(card, format = 'image/jpeg', quality = 0.91, verify = false) {
  const { config } = card
  const ground = createSurfaces({ textures, size: extent, quality: 'medium', ...config,
    cell: closePlot(config) ? config.cell : .052 })
  try {
    scene.add(ground.group)
    renderer.setSize(308, 220, false)
    camera.aspect = 1.4
    camera.zoom = 1
    camera.updateProjectionMatrix()
    camera.position.set(0.13, 1.05, 1.27)
    camera.lookAt(0, 0, 0.14)
    ground.update(camera)
    renderer.render(scene, camera)
    if (verify) verifyThumbnailCanvas()
    return canvas.toDataURL(format, quality)
  } finally {
    ground.dispose()
  }
}
function captureThumbnail(id) {
  const card = cards.find((item) => item.id === id)
  if (!card) throw new Error(`Unknown library thumbnail: ${id}`)
  return renderThumbnail(card, 'image/webp', 0.8, true)
}
if (params.has('capture')) {
  await prepareViewer()
  window.__groundsCaptureThumbnail = captureThumbnail
} else if (params.has('bench')) {
  await prepareViewer()
  const { benchmark } = await import('./bench.js')
  benchmark(params, groundPresets, renderer, scene, camera, textures, aimLight, createSurfaces)
} else if (Object.hasOwn(groundPresets, params.get('preset'))) {
  await prepareViewer()
  const config = groundPresets[params.get('preset')]
  openView(config, cards.find(card => card.config === config).title)
} else queuePreview()
