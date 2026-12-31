// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Replaced the disconnected samples with a planted walk from street to court.
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createPavingMaterial } from '../src/paving.js'
import { layRoad, pathKinds } from '../src/paths/index.js'
import { loadTextures } from '../src/textures.js'
import { gardens } from './paths-garden.js'
import { isolated, kinds, pathView, stops } from './paths-plan.js'
import { onDemand, redrawOnRestore } from './frames.js'
import { lightStudy, qualityOf, resize, sceneryKit } from './study-scene.js'

const url = new URL(location.href), query = url.searchParams
const $ = id => document.getElementById(id)
const kind = pathKinds.includes(query.get('kind')) ? query.get('kind') : null
const quality = qualityOf(query.get('quality'))
const stones = query.has('stones') ? query.get('stones') !== '0' : !kind
const near = query.get('view') === 'near'
if (query.has('clean')) document.documentElement.classList.add('clean')
const renderer = new T.WebGLRenderer({ canvas: document.querySelector('canvas'), antialias: quality !== 'low' })
const textures = loadTextures(undefined, quality === 'low' ? 2 : 4)
const scene = new T.Scene(), camera = new T.PerspectiveCamera(49, 1, .035, 120)
const controls = new OrbitControls(camera, renderer.domElement)
controls.enablePan = false
controls.maxPolarAngle = Math.PI * .48
controls.minDistance = .45
controls.maxDistance = 11
const updateShadows = lightStudy(scene, renderer, 11.6, 4, 27)
const layout = isolated(kind, quality === 'low' ? 'low' : 'full')
const paving = createPavingMaterial({ bump: .41 })
const roads = ['road', 'roadJunction', 'roundabout'], layers = []
for (const path of layout.paths) {
  // Retain every part's vertex colour, including the court medallion. One
  // world-space grain material serves slabs, kerbs and cut flagstones.
  path.group.traverse(mesh => {
    if (mesh.isMesh && mesh.geometry.attributes.color && !mesh.material.metalness) mesh.material = paving
  })
  if (stones && roads.includes(path.plan.kind)) {
    layers.push(layRoad(path, {
      material: paving, near: { high: 8, medium: 5, low: 2 }[quality], chunk: 5, course: .185,
      length: [.18, .275], gap: .009,
      look(x, z) {
        const stain = Math.sin(x * 1.13 + z * .61) * Math.sin(z * 1.42)
        return { tone: .92 + .16 * stain, wear: .46, damp: .08 + .51 * Math.max(0, stain) }
      }
    }))
  }
  scene.add(path.group)
}
const setting = gardens(layout, quality, sceneryKit(await textures))
scene.add(setting.group)
function draw() {
  const p = camera.position, floor = setting.height(p.x, p.z) + .09
  if (p.y < floor) {
    p.y = floor
    camera.lookAt(controls.target)
  }
  camera.updateMatrixWorld()
  for (const layer of layers) layer.update(camera)
  renderer.render(scene, camera)
}
const request = onDemand(draw)
let current, free = false
function jump(focus) {
  current = focus
  free = false
  const { eye, target } = pathView(layout, focus, near, camera.aspect < 1)
  camera.position.fromArray(eye)
  controls.target.fromArray(target)
  controls.update()
  updateShadows(quality, target[0], target[2])
  for (const button of $('stops').children) button.setAttribute('aria-pressed', String(button.dataset.focus === focus))
}
function reload(key, value) {
  query.set(key, value)
  location.search = query
}
if (kind) {
  $('stops').hidden = true
  $('all').hidden = $('kind').hidden = false
  $('all').href = './paths.html?quality=' + quality
  for (const key of pathKinds) $('kind').add(new Option(kinds[key], key))
  $('kind').value = kind
  $('kind').onchange = e => reload('kind', e.target.value)
} else {
  for (const [key, label] of Object.entries(stops)) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.dataset.focus = key
    button.onclick = () => {
      query.set('focus', key)
      history.replaceState(null, '', url)
      jump(key)
      request()
    }
    $('stops').append(button)
  }
}
$('stones').hidden = !!kind && !roads.includes(kind)
$('stones').setAttribute('aria-pressed', String(stones))
$('stones').onclick = () => reload('stones', stones ? '0' : '1')
$('quality').value = quality
$('quality').onchange = e => reload('quality', e.target.value)
function size() {
  camera.fov = innerWidth < innerHeight ? 64 : 49
  resize(renderer, camera, quality)
}
size()
jump(kind || (Object.hasOwn(stops, query.get('focus')) ? query.get('focus') : 'street'))
controls.addEventListener('change', request)
controls.addEventListener('start', () => { free = true })
addEventListener('resize', () => {
  const portrait = camera.aspect < 1
  size()
  if (!free && (camera.aspect < 1) !== portrait) jump(current)
  request()
})
redrawOnRestore(renderer, request)
draw()
document.documentElement.dataset.ready = 'yes'
