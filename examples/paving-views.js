// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated the study pickers to share the compact demo bar.
import { pavingMirror } from './paving-mirror.js'
import { garden } from './paving-garden.js'
import { frontage } from './paving-frontage.js'
import { footwayPosts } from './paving-posts.js'
import { remains } from './paving-remains.js'
import { bookmatch } from '../src/surfaces/bookmatch.js'
import { slabRoad, keyedPath, keyGrowth, bankPlants, aggregateGrowth } from './paving-bank.js'
import { court, courtFooting } from './paving-court.js'
import { daylight, openSky } from './daylight.js'
import * as T from 'three'
import { redrawOnRestore } from './frames.js'
import { createSurfaces } from '../src/surfaces.js'
import { createStoneField } from '../src/stone-field.js'
import { getSurface } from '../src/surfaces/index.js'

const query = new URLSearchParams(location.search)
const surface = query.get('surface') || 'fan',
  view = query.get('view') || 'eye'
const rainStudy=['encaustic','clinker','fan','river'].includes(surface)
const wet=rainStudy && query.get('weather')==='rain'
const renderer = new T.WebGLRenderer({ antialias: query.get('quality') !== 'low' })
document.body.append(renderer.domElement)
renderer.shadowMap.enabled = true
renderer.toneMapping = T.NeutralToneMapping
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(49, 1, 0.02, 80)
scene.background = new T.Color(0xc3ced6)
scene.fog = new T.Fog(0xc3ced6, 15, 24)
const sun = new T.DirectionalLight(0xffefd9, 3.6)
sun.position.set(-6, 2.4, -5)
sun.castShadow = true
sun.shadow.mapSize.setScalar(query.get('quality') === 'low' ? 1024 : 2048)
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.1, far: 16 })
sun.shadow.normalBias = 0.001
sun.shadow.bias = -0.00005
const near = view === 'near',
  far = view === 'far'
camera.position.set(0.13, near ? 0.4 : 1.7, near ? 0.32 : far ? 15 : 2.4)
camera.lookAt(0, 0, near ? 0 : far ? 0 : -1.6)
if (surface === 'romanMosaic' && !near && !far) {
  camera.position.z = 3.65
  camera.lookAt(0, 0, 0.5)
}
if (surface==='fan' && !near && !far) {
  // Look across the water to the opposite windows.
  camera.position.x=-2.56
  camera.lookAt(.1,0,-1.6)
}
if(surface==='tramJunction' && !near && !far) {
  camera.lookAt(0,0,-4.25)
  scene.fog=new T.Fog(0xc3ced6,14,38)
}
if (far) camera.fov = 17
if (surface === 'brokenAsphalt' && near) {
  camera.position.x += 0.21
  camera.lookAt(0.17, 0, -0.07)
}
if (surface === 'tramJunction' && near) {
  camera.position.set(1.03,0.4,-0.85)
  camera.lookAt(0.9,0,-1.17)
}
if (surface === 'lanes' && near) {
  camera.position.x = 0.82
  camera.lookAt(0.71, 0, 0)
}
if (surface === 'walk' && near) {
  camera.position.x -= 1.3
  camera.position.z -= 0.7;
  camera.lookAt(-1.12, 0, -0.7)
}
const options = { wetness: surface === 'brokenAsphalt' ? 0.38 : 0, size: near ? [4, 4] : [40, 40], sun: sun.position,
  quality: query.get('quality') || 'high' }
if (surface === 'fan' || surface === 'segment') options.wetness = 0.22
if (near && surface === 'fan') {
  options.size = [6,6]
  camera.position.set(1.33,0.4,-.78)
  camera.lookAt(1.18,0,-1.13)
}
if (wet) options.wetness=.82
const analytic = surface === 'fan' || surface === 'segment'
// The same diffuse dome and broad sky lobe as the fan study. Skip
// building and filtering an environment texture for these static views.
const dome=analytic || ['river','encaustic','clinker'].includes(surface)
if (!dome) scene.environment = daylight(surface === 'brokenAsphalt')
scene.environmentIntensity = 0.52
const courtyard = ['encaustic','clinker','terrazzo','largeTerrazzo','crazy','oldConcrete','polygonSlabs','aggregate'].includes(surface)
if ((!near || wet) && courtyard) court(scene)
if (!near && !far && courtyard) {
  scene.fog=new T.Fog(0xc3ced6,7,16)
  garden(scene,true)
}
if ((!near || wet) && ['river','lanes','rows'].includes(surface)) {
  scene.fog=new T.Fog(0xc3ced6,9,23)
  garden(scene,false,surface!=='river')
}
const fields = ['rows', 'crazy', 'fan', 'segment', 'river', 'lanes', 'yellow', 'walk']
console.time('build')
const finishes = ['zebraCrossing', 'tramJunction', 'brokenAsphalt', 'encaustic', 'romanMosaic', 'roadSlabs', 'pavers',
  'aggregate', 'oldConcrete', 'clinker', 'terrazzo', 'largeTerrazzo', 'polygonSlabs'
]
const settings = { layers: [surface] }
if (surface === 'largeTerrazzo') settings.layers = [{surface: bookmatch(getSurface(surface))}]
if (surface === 'roadSlabs') Object.assign(settings, slabRoad())
if (surface === 'aggregate') settings.damp = 0.46
if (surface === 'pavers') Object.assign(settings,keyedPath(getSurface(surface)))
if (surface === 'pavers') settings.damp = 0.36
if (surface === 'pavers') settings.weather = { moss: 0.83, moisture: 0.54, shade: 0.71, wear: 0.21 }
if (['pavers', 'clinker', 'terrazzo', 'largeTerrazzo', 'polygonSlabs', 'roadSlabs', 'oldConcrete'].includes(surface) &&
  !near) {
  options.size = far ? [15, 40] : [18, 24]
}
if (!near && !far && options.size[1] < 30) scene.fog = new T.Fog(0xc3ced6, 8, 14)
if (!near && !far && surface === 'roadSlabs') {
  options.size = [12,20]
  scene.fog = new T.Fog(0xc3ced6, 6, 12)
}
if (surface === 'brokenAsphalt') options.cell = near ? 0.009 : 0.045
const ground = fields.includes(surface)
  ? createStoneField({ ...options, pattern: surface })
  : createSurfaces({ ...options, ...settings })
if (!near && surface==='romanMosaic') remains(ground)
if (!near && courtyard) courtFooting(ground)
if (surface==='pavers' && options.quality==='high') keyGrowth(ground,options.size)
if (surface==='aggregate' && options.quality==='high') aggregateGrowth(ground,options.size)
if (surface === 'roadSlabs' || surface === 'pavers') bankPlants(ground, options.size, options.quality, surface === 'pavers', camera.position.z)
if (surface === 'brokenAsphalt' && options.wetness > 0) {
  // The mesh clips the level pool to the irregular depression.
  const level=-.044+.059*Math.min(options.wetness,.62)
  const sheet=new T.PlaneGeometry(.84,1.12,84,112).rotateX(-Math.PI/2)
  const vertices=sheet.attributes.position
  const depth=new Float32Array(vertices.count)
  for(let i=0;i<depth.length;i++)
    depth[i]=level-ground.at(vertices.getX(i),vertices.getZ(i))
  sheet.setAttribute('column',new T.BufferAttribute(depth,1))
  const pool=new T.MeshStandardMaterial({color:0xa8a79d,roughness:.052,
    metalness:.71,transparent:true,depthWrite:false})
  pool.onBeforeCompile=shader=>{
    const decl='varying float pathDepth;\n'
    shader.vertexShader=decl+'attribute float column;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\npathDepth=column;')
    shader.fragmentShader=decl+shader.fragmentShader.replace('#include <opaque_fragment>',`
      float incidence=clamp(dot(normal,normalize(vViewPosition)),.12,1.);
      float sediment=1.-exp(-39.*max(.0,pathDepth)/incidence);
      float mirror=.19+.71*pow(1.-incidence,2.);
      float alpha=mirror+(1.-mirror)*sediment;
      vec3 mud=vec3(.113,.091,.064);
      outgoingLight=mix(mud,outgoingLight,mirror/alpha);
      diffuseColor.a=alpha;
      #include <opaque_fragment>`)
  }
  const water=new T.Mesh(sheet,pool)
  water.position.y=level
  water.receiveShadow = true
  scene.add(water)
}
if (!near || (wet && analytic)) {
  const posts=analytic || surface==='yellow' || surface==='zebraCrossing'
    ? footwayPosts(ground,surface) : null
  frontage(ground,surface,posts)
}
// Include the building line in the low sun shadow frustum.
if (!near && (analytic || ['yellow','walk','zebraCrossing','brokenAsphalt','tramJunction'].includes(surface))) {
  // Cover both rows out to the fog line, preserving the low sun angle.
  sun.position.multiplyScalar(3.2)
  Object.assign(sun.shadow.camera,{left:-19,right:19,top:19,bottom:-19,far:54})
  sun.shadow.camera.updateProjectionMatrix()
}
if (!near && !far && (analytic || ['yellow','walk','brokenAsphalt','zebraCrossing'].includes(surface))) {
  scene.fog=new T.Fog(0xc3ced6,11,26)
}
console.timeEnd('build')
scene.add(ground.group, sun, new T.HemisphereLight(0xdce9ff, 0xa28774, 0.58))
if (dome) openSky(scene)

const capture=(analytic && !near) || wet ? pavingMirror(scene,ground,camera,renderer,wet) : null
function draw() {
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  ground.update(camera)
  capture?.()
  renderer.render(scene, camera)
}
addEventListener('resize', draw)
redrawOnRestore(renderer, draw)
draw()
// A second animation callback may run before the first draw has
// finished. Poll a single WebGL 2 fence without blocking the browser.
const gl = renderer.getContext()
const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
function firstDraw() {
  const state = gl.clientWaitSync(fence, 0, 0)
  if (state === gl.TIMEOUT_EXPIRED) return requestAnimationFrame(firstDraw)
  gl.deleteSync(fence)
  if (state === gl.WAIT_FAILED) return
  performance.mark('paving-drawn')
  console.info('paving first frame (ms)', Math.round(performance.now()), renderer.info.render.triangles, 'triangles')
}
if (fence) {
  gl.flush()
  requestAnimationFrame(firstDraw)
}
document.documentElement.dataset.ready = 'yes'

const nav = document.querySelector('nav')

function select(key, values, current) {
  const menu = document.createElement('select')
  menu.setAttribute('aria-label', key[0].toUpperCase()+key.slice(1))
  for (const [id, title] of values) menu.add(new Option(title, id, false, id === current))
  menu.onchange = () => {
    query.set(key, menu.value)
    location.search = query
  }
  nav.append(menu)
}
const titles = ['Rows', 'Crazy paving', 'Fan setts', 'Segment arches', 'River stone', 'Sunken lanes', 'Double yellow',
  'Granite walk'
]
select('surface', [...fields.map((id, i) => [id, titles[i]]), ...finishes.map(id => [id, getSurface(id).title])],
  surface)
select('view', [['eye', 'Eye · 1.7 m'], ['near', 'Detail · 40 cm'], ['far', 'Wide · 15 m']], view)
select('quality', [
  ['high', 'High'],
  ['medium', 'Medium'],
  ['low', 'Low']
], options.quality)
if(rainStudy) select('weather',[['dry','Standard'],['rain','After rain']],wet ? 'rain' : 'dry')
const street = document.createElement('a')
const route = new URLSearchParams(query)
route.set('street', '')
street.href = '?' + route
street.textContent = 'Curved street'
nav.append(street)
