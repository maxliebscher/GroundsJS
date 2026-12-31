// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated the controls and parked the render loop while the view is still.
import * as T from 'three'
import { onDemand, redrawOnRestore } from './frames.js'
import { bedFragments } from './depth-breakout.js'
import { followSun } from './depth-shadow.js'
import { stems } from './depth-stems.js'
import { surroundings, bankContact, shadeOverlap } from './depth-sky.js'
import { landscape, studyHeight, brokenSoil, trail, furrowWater, tyreBed, fieldMargin, sandOnSetts, blownSand, drift, spill, alluvium, wear, damp, rubble, edge } from './depth-landscape.js'
import {getSurface,createGrounds,createSurfaces,createGroundDepth} from '../src/index.js'

const opening=performance.now()
const params=new URLSearchParams(location.search)
const renderer=new T.WebGLRenderer({antialias:params.get('quality')!=='low'})
document.body.append(renderer.domElement)
const scene=new T.Scene(), camera=new T.PerspectiveCamera(58,1,.025,200)
scene.background=new T.Color(0xdce3ea)
scene.fog=new T.FogExp2(scene.background,.018)
const sun=new T.DirectionalLight(0xffe4be,5.75)
sun.position.set(-1,.223,-.55)
renderer.shadowMap.enabled=true
sun.castShadow=true
// The example has a fixed sun and static casters. Reuse its depth map
// until the view, displaced bed, or visible set of instances changes.
sun.shadow.autoUpdate=false
let dirtyShadow=true
const detail=document.querySelector('#quality')
if([...detail.options].some(o=>o.value===params.get('quality'))) detail.value=params.get('quality')
const quality=detail.value
const shadowSize=quality==='high' ? 2048 : 1024
sun.shadow.radius=shadowSize/1024
sun.shadow.mapSize.set(shadowSize,shadowSize)
Object.assign(sun.shadow.camera,{left:-4,right:4,bottom:-4,top:4,near:.1,far:35})
sun.shadow.camera.updateProjectionMatrix()
sun.shadow.normalBias=2.048/shadowSize
// The shadow rig translates the light after every frame. Preserve its direction
// for sheets constructed later while walking.
const sunDirection=sun.position.clone()
const aim=followSun(sun)
scene.add(sun.target)
scene.add(sun,new T.HemisphereLight(0xd3e7ff,0x92735c,1.12))
const start=performance.now()
const north=[{surface:{...getSurface('slabs'),depthFinish:blownSand},angle:Math.PI/2},edge({...getSurface('rammedEarth'),clods:rubble,verge:true,depthFinish:tyreBed},12),{...edge({...getSurface('cobbles'),depthFinish:sandOnSetts('b')},4),angle:1.04},{surface:"sand",mask:(x,z)=>Math.max(drift(x,z),spill(x,z)),angle:-1.04}]
const south=[{surface:{...getSurface('cobbles'),depthFinish:sandOnSetts('r')},angle:1.04},{...edge({...getSurface('sand'),depthFinish:trail},-4),angle:-1.04},edge({...getSurface('tilth'),depthFinish:fieldMargin,clods:{
    ...getSurface('tilth').clods,soil:true,sink:.23,height:.96,radius:[.009,.086],cell:.085,
    accept:brokenSoil,
    palette:[0x665342,0x736351,0x5c4c3a]
  }},-12)]
// Bake static layer uplift once. Keep the registered surfaces untouched.
const field=createGrounds({height:studyHeight(north,south)})
function bakedLayers(layers) {
  return layers.map(layer=>{
    if(typeof layer==='string') return layer
    const surface=typeof layer.surface==='string' ? getSurface(layer.surface) : layer.surface
    return {...layer,surface:{...surface,swell:undefined}}
  })
}
// Queue the two large surface programs separately so parallel shader
// compilers can link the first while the CPU builds the other sheet.
// Scatter must be attached before depth takes its contact snapshot.
const grounds=[],depth=[],fragments=[]
const apron=bankContact()
let enabled=true,build=0
const bounds=[0,-20].map(z=>new T.Box3(new T.Vector3(-20,-2,z),new T.Vector3(20,2,z+20)))
const frustum=new T.Frustum(),vp=new T.Matrix4()
function buildSheet(i,overlap){
  const g=createSurfaces({grounds:field,wear,quality,size:[40,20],centre:[0,i ? -10 : 10],
    layers:bakedLayers(i ? south : north),sun:sunDirection,
    ...(i ? {damp:furrowWater} : {damp,looseness:alluvium})})
  grounds[i]=g
  fragments.push(...bedFragments(g,!i))
  scene.add(g.group)
  shadeOverlap(g.mesh.material,apron)
  depth[i]=createGroundDepth(g,{quality})
  g.setWetness(+rain.value)
  depth[i].setEnabled(enabled)
  if(enabled){
    renderer.compile(g.mesh,camera,scene)
    if(overlap) depth[i].prepare(renderer)
  }
}
// Submit all visible programs before spending CPU time on stems.
// Unlike the rock batches, stems do not contribute to the contact snapshot.
function addCover(i){
  const cover=stems(grounds[i],!i)
  fragments.push(cover)
  scene.add(cover)
}
// Keep the distant half out of both the colour and shadow passes until needed.
function prepareView(p){
  const home=p.z>0 ? 0 : 1
  const newHome=!grounds[home]
  if(newHome){
    // Only overlap cache compilation when another sheet is in view.
    // Recheck the actual frustum below once ground height is available.
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    buildSheet(home,frustum.intersectsBox(bounds[1-home]))
  }
  p.y=altitude+grounds[home].at(p.x,p.z)
  const other=1-home
  const missingOther=!grounds[other]
  if(missingOther){
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    if(frustum.intersectsBox(bounds[other])) buildSheet(other,true)
  }
  const newOther=missingOther && !!grounds[other]
  if(newHome || newOther){
    if(newHome) addCover(home)
    if(newOther) addCover(other)
    for(const item of fragments) item.visible=enabled
    dirtyShadow=true
  }
  if(!first){
    surroundings(scene,landscape,grounds[home].uniforms.gNoise,apron)
    build=performance.now()-start-initialWait
    document.body.dataset.firstSheets=grounds[other] ? '2' : '1'
  }
}
const gl=renderer.getContext()
let sync=null
function firstCompletion(){
  const status=gl.clientWaitSync(sync,0,0)
  if(status===gl.TIMEOUT_EXPIRED) {
    requestAnimationFrame(firstCompletion)
    return
  }
  gl.deleteSync(sync)
  sync=null
  if(status!==gl.WAIT_FAILED) {
    const elapsed=performance.now()-opening
    ready.textContent='First GPU completion ≤ '+Math.ceil(elapsed)+' ms'
    document.body.dataset.firstCompleteMs=elapsed.toFixed(1)
  }
}
const ready=document.querySelector('#completion')
const select=document.querySelector('#ground'), view=document.querySelector('#view')
const button=document.querySelector('button'), rain=document.querySelector('input'), stats=document.querySelector('output')
let yaw=0,pitch=0,altitude=1.7
const requestDraw=onDemand(frame)
redrawOnRestore(renderer,()=>{dirtyShadow=true;requestDraw()})
function fixed(){
  dirtyShadow=true
  requestDraw()
  const eye=view.selectedIndex===0
  camera.fov=eye ? 49 : 58
  camera.updateProjectionMatrix()
  yaw=eye ? -Math.PI/2 + [.045,-.05,0,-.06,-.07][select.selectedIndex] : .12
  altitude=[1.7,.4,15][view.selectedIndex]
  pitch=[.206,.81,1.32][view.selectedIndex]
  camera.position.set(view.selectedIndex===0 ? (select.selectedIndex===0 || select.selectedIndex===4 ? 3 : -5) : 0,altitude,16-select.selectedIndex*8+[.26,.57,3][view.selectedIndex])
}
for(const menu of [select,view]){
  const i=Number(params.get(menu.id))
  if(params.has(menu.id)&&Number.isInteger(i)&&i>=0&&i<menu.length) menu.selectedIndex=i
}
detail.onchange=()=>{
  params.set('quality',detail.value)
  params.set('ground',select.selectedIndex)
  params.set('view',view.selectedIndex)
  params.set('rain',rain.value)
  if(enabled) params.delete('old')
  else params.set('old','')
  location.search=params
}
select.onchange=view.onchange=fixed
fixed()
button.onclick=()=>{
  dirtyShadow=true
  enabled=!enabled
  for(const stones of fragments) stones.visible=enabled
  for(const d of depth) if(d) d.setEnabled(enabled)
  button.setAttribute('aria-pressed',String(enabled))
  frames=0
  requestDraw()
}

rain.oninput=()=>{
  dirtyShadow=true
  for(const g of grounds) if(g) g.setWetness(+rain.value)
  requestDraw()
}
rain.value=params.get('rain')||0
rain.oninput()
onresize=()=>{
  dirtyShadow=true
  requestDraw()
  renderer.setSize(innerWidth,innerHeight)
  camera.aspect=innerWidth/innerHeight
  camera.updateProjectionMatrix()
}
onresize()
const keys=new Set()
onkeydown=e=>{
  if(e.target.matches?.('select,input') || e.altKey || e.ctrlKey || e.metaKey) return
  if(!/^(?:Key[WASD]|Arrow(?:Left|Right|Up|Down))$/.test(e.code)) return
  e.preventDefault()
  if(!keys.size){last=performance.now();frames=0}
  keys.add(e.code)
  requestDraw()
}
onkeyup=e=>keys.delete(e.code)
onblur=()=>keys.clear()
const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b))
let last=performance.now(),frames=0,since=last,first=0
if(params.has("old")) button.click()
let initialWait=0
function frame(now){
  if(!first) initialWait=performance.now()-last
  const dt=Math.max(0,Math.min(.1,(now-last)/1000))
  last=now
  yaw+=dt*axis('ArrowLeft','ArrowRight')
  pitch=T.MathUtils.clamp(pitch+dt*axis('ArrowDown','ArrowUp'),0,1.56)
  camera.rotation.set(-pitch,yaw,0,'YXZ')
  const x=axis('KeyD','KeyA')*dt*2,z=axis('KeyS','KeyW')*dt*2,p=camera.position
  p.x=T.MathUtils.clamp(p.x+x*Math.cos(yaw)+z*Math.sin(yaw),-19.8,19.8)
  p.z=T.MathUtils.clamp(p.z+z*Math.cos(yaw)-x*Math.sin(yaw),-19.8,19.8)
  prepareView(p)
  aim(p.x,p.z)
  const frameStart=first ? 0 : performance.now()
  let pixels=0
  for(let i=0;i<2;i++){
    if(!grounds[i]) continue
    grounds[i].update(camera,now*.001)
    pixels+=depth[i].update(renderer,camera)
  }
  const sceneStart=first ? 0 : performance.now()
  sun.shadow.needsUpdate=dirtyShadow || pixels>0 || keys.size>0 || !sun.shadow.map
  renderer.render(scene,camera)
  dirtyShadow=false
  if(!first) {
    first=performance.now()-opening
    document.body.dataset.firstCacheMs=(sceneStart-frameStart).toFixed(1)
    document.body.dataset.firstSceneMs=(first+opening-sceneStart).toFixed(1)
    stats.title='First update '+document.body.dataset.firstCacheMs+' ms · scene submit '+document.body.dataset.firstSceneMs+' ms'
    // Non-blocking upper bound, including setup and the polling interval.
    sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
    if(sync){
      gl.flush()
      requestAnimationFrame(firstCompletion)
    }
  }
  if(!frames) since=now
  if(!frames || now-since>600){
    stats.textContent='CPU build '+build.toFixed(0)+' ms · first submit '+first.toFixed(0)+' ms · '+(frames?((now-since)/frames).toFixed(1)+' ms/frame · ':'')+pixels+' texels'
    frames=0
    since=now
  }
  frames++
  if(params.has('still')) document.body.dataset.ready='true'
  else if(keys.size) requestDraw()
}
