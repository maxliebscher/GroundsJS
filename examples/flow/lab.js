// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Limit interactive frames and leave the GPU idle when stopped.
import { onDemand, redrawOnRestore } from '../frames.js'
import { compareDepth } from './compare.js'
import { banks } from './banks.js'
import { axis, populate, bank, gully } from './gully.js'
import * as T from 'three'
import { createFlow, createFlowView } from '../../src/flow/index.js'
const query = new URLSearchParams(location.search),
  $ = (id) => document.getElementById(id)
document.querySelector('aside a:last-of-type').href =
  '?' + new URLSearchParams({ ...Object.fromEntries(query), bench: '1' })
const level = Math.max(0, ['low', 'medium', 'high'].indexOf(query.get('quality') || 'low'))
const preset = query.get('scene') || 'gully',
  bench = query.has('bench')
for (const id of ['preset', 'quality']) {
  const key = id === 'preset' ? 'scene' : id
  $(id).value = query.get(key) || $(id).value
  $(id).onchange = () => {
    query.set(key, $(id).value)
    location.search = query
  }
}
const renderer = new T.WebGLRenderer({ canvas: document.querySelector('canvas'), antialias: true })
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(54, 1, 0.05, 100)
const sky = new T.Mesh(
  new T.SphereGeometry(76, 36, 22),
  new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    vertexShader: `
    varying vec3 ray;
    void main(){
      ray=position;
      gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
    }`,
    fragmentShader: `
    varying vec3 ray;
    float hashSky(vec2 p){return fract(sin(dot(p,vec2(23.4,74.9)))*4731.71);}
    float skyNoise(vec2 p){
      vec2 i=floor(p),u=fract(p);u*=u*(3.-2.*u);
      return mix(mix(hashSky(i),hashSky(i+vec2(1,0)),u.x),mix(hashSky(i+vec2(0,1)),hashSky(i+1.),u.x),u.y);
    }
    void main(){
      vec3 d=normalize(ray);
      vec3 c=mix(vec3(.86,.91,.96),vec3(.11,.34,.69),smoothstep(.06,.68,d.y));
      vec2 p=d.xz*vec2(1.7,3.8)/max(.055,d.y);
      float vapour=.58*skyNoise(p)+.29*skyNoise(p*2.35)+.13*skyNoise(p*6.8);
      c=mix(c,vec3(1.,.98,.93),smoothstep(.46,.79,vapour)*.62);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
  }),
)
sky.frustumCulled = false
sky.renderOrder = -10
scene.add(sky)

scene.fog = new T.Fog(0xc0d4e4, 12, 65)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.09
const sun = new T.DirectionalLight(0xffecd3, 3.14)
sun.position.set(14, 10.8, -7.2)
sun.castShadow = true
sun.shadow.mapSize.setScalar([1024, 1536, 2048][level])
Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 0.1, far: 44 })
sun.shadow.normalBias = 0.027
sun.shadow.bias = -0.00023
sun.shadow.radius = 2
scene.add(sun, new T.HemisphereLight(0xc1dbff, 0xad9983, 1.94))
let eye = query.get('camera') === 'eye'
function resize() {
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  if (eye) camera.position.set(2.45, 0.73, 6.95)
  else camera.position.set(-4, 6.6, 7.7)
  camera.lookAt(0, eye ? 1.06 : 0.49, eye ? -0.4 : 0.38)
  camera.updateProjectionMatrix()
  $('cam').textContent = eye ? 'Above' : 'Eye level'
}
resize()
onresize = () => { resize(); request() }
let seed = 17
function rand() {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
const { sin, cos, abs, max, min } = Math
function at(x, z) {
  if (preset === 'gully') return bank(x, z)
  const r = abs(x - 0.64 * sin(z * 0.56))
  if (preset === 'track') return -0.04 * z - 0.18 * Math.exp(-32 * (abs(x) - 0.85) ** 2) + 0.04 * x * x
  if (preset === 'path' && abs(z) < 1.6) {
    const blend = max(0, min(1, (abs(z) - 1.12) / 0.48))
    return (
      -0.08 * z +
      blend * (-0.15 * z + min(3, max(0, r - 1.6) ** 1.5 * 0.53) + 0.07 * sin(x * 3 + z) * cos(z * 2))
    )
  }
  return -0.23 * z + min(3, max(0, r - 1.6) ** 1.5 * 0.53) + 0.07 * sin(x * 3 + z) * cos(z * 2)
}
const river = preset === 'gully' ? gully([64, 96, 128][level]) : null
const f =
  river?.f ??
  createFlow({
    resolution: [64, 96, 144][level],
    bed: { at },
    viscosity: preset === 'clay' ? 1.4 : preset === 'track' ? 0.018 : 0.064,
    yieldStress: preset === 'track' ? 1 : 22,
  })
const rain = preset === 'track'
const source = river?.source ?? f.source(0, -10, 1.65, rain ? 0 : 5)
if (rain) {
  for (let z = -10; z < 10; z += 0.4) for (const x of [-0.85, 0.85]) f.depth[f.index(x, z)] = 0.095
  for (let i = 0; i < 20; i++) f.source(i % 2 ? 0.85 : -0.85, i - 10, 0.27, 0.005)
}
$('amount').value = source.rate
$('visc').value = f.settings.viscosity
$('amount').oninput = (e) => (source.rate = +e.target.value)
$('visc').oninput = (e) => (f.settings.viscosity = +e.target.value)
function log(z = -6) {
  return f.add('trunk', 0, z, 3.8, 0.22, 0.18)
}
if (!rain) log(-3)
$('log').onclick = () => { log(); request() }
if (!river) {
  for (let i = 0; i < (rain ? 15 : 80); i++)
    f.add(
      i % 3 ? 'branch' : 'stone',
      rand() * 9 - 4.5,
      rand() * 19 - 10,
      0.15 + rand() * 0.45,
      0.055,
      rand() * 6,
    )
} else {
  populate(f, level, rand)
}
if (river && query.has('dam')) {
  const dam = log(0)
  dam.held = true
  dam.angle = 0.04
}
const timed = !bench && query.has('time')
const tail = timed && river && level === 2 ? min(0.2, +query.get('time')) : 0
if (timed) {
  f.step(+query.get('time') - tail)
  document.querySelector('aside').hidden = true
  document.querySelector('aside').style.display = 'none'
}
if (bench || !query.has('time')) f.step(river ? 5.8 : 2)
const view = createFlowView(f, renderer, river && level === 2 ? 256 : f.resolution)
if (tail) f.step(tail)
const skin = view.group.children[0]
// Keep the original lattice spacing but skip triangles above the spill line.
if (river) {
  const g = skin.geometry,
    ix = g.index.array,
    p = g.attributes.position
  let count = 0
  for (let i = 0; i < ix.length; i += 6) {
    const j = ix[i],
      z = -p.getY(j)
    if (Math.abs(p.getX(j) - axis(z)) < 5.7) {
      for (let k = 0; k < 6; k++) ix[count++] = ix[i + k]
    }
  }
  g.setDrawRange(0, count)
}
const terrain = skin.material
if (rain || preset === 'path') {
  terrain.fragmentShader = terrain.fragmentShader.replace(
    'base*=',
    rain
      ? 'base=mix(vec3(.16,.19,.05),base,1.-smoothstep(.19,.42,abs(abs(p.x)-.85)+g*.15)); base*='
      : 'base=mix(base,vec3(.62,.44,.25),1.-smoothstep(.96,1.25,abs(p.y)+grain*.1)); base*=',
  )
}
scene.add(view.group)
const vegetation = banks(scene, at, level, sun, terrain.uniforms.skin, rand, preset, terrain.uniforms.contact)
vegetation(camera)
$('cam').onclick = () => {
  eye = !eye
  resize()
  vegetation(camera)
  request()
}
terrain.defines = { BANKS: 1 }
const ray = new T.Raycaster(),
  plane = new T.Plane(new T.Vector3(0, 1, 0)),
  point = new T.Vector3(),
  mouse = new T.Vector2()
let held
function aim(e) {
  mouse.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)
  ray.setFromCamera(mouse, camera)
}
renderer.domElement.onpointerdown = (e) => {
  aim(e)
  view.group.children[2].computeBoundingSphere()
  const hit = ray.intersectObject(view.group.children[2])[0]
  if (!hit) return
  let j = 0
  for (const b of f.bodies)
    if (b.kind === 'trunk' && j++ === hit.instanceId) {
      held = b
      held.held = true
      plane.constant = -b.y
      break
    }
}
onpointermove = (e) => {
  if (held) {
    aim(e)
    if (ray.ray.intersectPlane(plane, point)) {
      held.x = min(12, max(-12, point.x))
      held.z = min(12, max(-12, point.z))
      held.y = f.at(held.x, held.z) + held.radius * 0.5
      request()
    }
  }
}
onpointerup = onpointercancel = () => {
  if (held) held.held = false
  held = null
}
let running = bench || !query.has('time'),
  last = performance.now(),
  frames = 0,
  start
$('run').onclick = () => {
  running = !running
  $('run').textContent = running ? 'Stop' : 'Start'
  if (running) {
    last = performance.now()
    request()
  }
}
const warm = query.has('short') ? 2 : 6,
  samples = query.has('short') ? 4 : 30
function frame(now) {
  if (running) f.step(bench ? 1 / 60 : max(0, min(0.066, (now - last) / 1000)))
  last = now
  view.update()
  renderer.render(scene, camera)
  if (bench) {
    const gl = renderer.getContext()
    gl.finish()
    if (++frames === warm) start = performance.now()
    if (frames === warm + samples) {
      const end = performance.now()
      const side = view.target.width,
        data = new Float32Array(side * side * 4)
      renderer.readRenderTargetPixels(view.target, 0, 0, side, side, data)
      const d = compareDepth(f, data, side)
      const ms = (end - start) / samples,
        ext = gl.getExtension('WEBGL_debug_renderer_info'),
        out = document.querySelector('pre')
      out.hidden = false
      out.textContent =
        (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) +
        '\n' +
        ms.toFixed(2) +
        ' ms/frame' +
        `\nMean ${d.mean.toFixed(5)} m · peak ${d.peak.toFixed(3)} m
XZ (${d.x.toFixed(2)}, ${d.z.toFixed(2)}) m
CPU ${d.host.toFixed(3)} m · GPU ${d.fine.toFixed(3)} m
Local depth range ${d.gradient.toFixed(3)} m
Obstacle head ${d.block.toFixed(3)} m
Nearest peak ${d.nearest.toFixed(3)} m
XZ (${d.nearestX.toFixed(2)}, ${d.nearestZ.toFixed(2)}) m`
      return
    }
  }
  // Keep the benchmark independent of the interactive frame cap.
  if (bench) requestAnimationFrame(frame)
  else if (running) request()
}
const request = bench ? () => {} : onDemand(frame)
redrawOnRestore(renderer, request)
frame(last)
