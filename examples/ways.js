// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated keyboard handling so the menu keeps its native navigation.
import { bootTrail, bootDepth, winterStand } from "./ways-thaw.js"
import { peatCover } from './ways-heath.js'
import { survey, surveyQueries } from './ways-line.js'
import { cultivated, furrow, cutGrass } from './ways-rows.js'
import { horizon, shafts, valleyMist } from './ways-sky.js'
import { meshHeight } from './ways-footing.js'
import * as T from 'three'
import { redrawOnRestore } from './frames.js'
import { createWays } from '../src/ways.js'
import { createGrounds } from '../src/height.js'
import { createSurfaces } from '../src/surfaces.js'
import { getSurface } from '../src/surfaces/index.js'
import { loadTextures } from '../src/textures.js'
import { swellNoise as noise, smooth } from '../src/surfaces/base.js'
import { dress } from './ways-dress.js'

const loading=loadTextures()
const params = new URLSearchParams(location.search)
// Keep published winter links stable. The retired river slot is not selectable.
const sites=[0,1,2,3,5]
for (const el of document.querySelectorAll('select')) {
  const key=Number(params.get(el.id))
  const index=el.id==="place"?sites.indexOf(key):key
  el.selectedIndex=Number.isInteger(index) && index>=0 && index<el.length?index:0
  el.onchange = () => {
    params.set(el.id,el.id==="place"?sites[el.selectedIndex]:el.selectedIndex)
    location.search = params
  }
}
const id = sites[document.querySelector('#place').selectedIndex], view = document.querySelector('#view').selectedIndex
const low = document.querySelector('#detail').selectedIndex === 1
const cell = low ? .18 : .095
const scene = new T.Scene(), camera = new T.PerspectiveCamera(60,innerWidth/innerHeight,.025,110)
const renderer = new T.WebGLRenderer({antialias:!low || id===5})
document.body.append(renderer.domElement)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
renderer.shadowMap.autoUpdate = false
renderer.shadowMap.needsUpdate = true
const winter = id===5, wood = winter || id===3, heath = !id, park = id===2, vines = id===1
scene.background = new T.Color([0xbcc4cc,0xc0c7ca,0xdedacc,0xc7cbc0,0xcbd1d7,0xbec9d9][id])
scene.fog = new T.FogExp2(scene.background,wood?.041:.024)
horizon(scene,id)
const sun = new T.DirectionalLight(winter?0xfff1de:0xffe3b6,heath?1.7:3.3)
sun.position.set(-15,heath?12:8,-9)
if(id===3) shafts(T,scene,sun)
sun.castShadow = true
Object.assign(sun.shadow.camera,{left:-24,right:24,top:24,bottom:-24,near:.1,far:65})
sun.shadow.mapSize.setScalar(low?1024:4096)
sun.shadow.normalBias = .018
scene.add(sun,new T.HemisphereLight(0xdce9ff,id===3?0xb5a180:0x89745a,id===3?3.14:heath?2:1.55))
const {points,centre} = survey(id)
const lines = [{points,width:[1.4,2.4,3.8,1.7,.58,2][id],gauge:vines?1.09:winter?1.32:0,
  ditch:vines?.065:id===4?.23:0,hollow:winter?.24:wood?1.15:0}]
if (park || id===4) lines.push({points:[[-30,-12],[0,3],[30,-5]],width:park?2:.72})
// A worn diagonal on the open side bypasses the formal crossing.
if(park) lines.push({width:.93,use:.61,points:[[-1.2,7.6],[-1.96,5.9],[-2.85,4.35],[-4.7,2.4],[-6.9,-.44]]})
const shade = (x,z)=> (wood?.65:park?.34:.04)+.29*noise(x*.32,z*.32,7)
function peat(x,z) {
  const axis=centre(z)
  const shoulder=smooth(.74,2.4,Math.abs(x-axis))
  const lump=noise(x*1.35,z*1.35,97)
  const ridge=noise(x*.45,z*.45,39)
  return smooth(.95,7,Math.abs(x-axis))*(.45+noise(x*.11,z*.1,57)*3.3)
    +shoulder*(.6*ridge**2+.32*lump**2+.092*noise(x*5,z*5,99))
}
const terrain = (x,z)=> (id===3?Math.max(0,Math.min(1,(8.8-z)/4.2))*.93:0) + (noise(x*.12,z*.12,5)-.5)*(park?.14:heath?.86:.48)
  + (noise(x*.65,z*.65,8)-.5)*(park?.035:.14) - (vines?.034:wood?.044:0)*z
  + (vines?furrow(x,z):0)
  + (heath?peat(x,z):0)
  - (id===4?smooth(2,7,x+1.6*noise(0,z*.2,36))*1.3-smooth(15,21,x+3*noise(0,z*.19,74))*1.98:0)
const profile = createWays({lines,terrain,shade,season:winter?'winter':wood?'autumn':'summer'})
const ways=surveyQueries(profile,lines,terrain,createWays({lines}))
const stand=winter?winterStand(ways,centre):null
const layer = (name,tint,mask)=>({surface:{...getSurface(name),blades:false,stones:false,clods:null},tint,mask})
const layers = [layer(winter?'snow':wood?'rammedEarth':'lawn',[0xab864c,[2.15,1.31,.86],0xc0c684,0xb3a38a,0xc8bc75,0xd4d8dc][id]),
  layer(park||vines?'gravel':'rammedEarth',park?[1.32,.93,.82]:vines?[1.75,1.48,1.24]:wood?0xe6d6c6:0xe9d9c2,ways.mask)]
if (id===4) {
  // Small transverse tongues of duff survive between successive footsteps.
  layers[1].tint=[1.54,1.16,.83]
  layers[1].mask=(x,z)=>{
    const wear=ways.mask(x,z)
    const sweep=noise(x*1.9,z*6.7,431)+.34*(noise(x*12,z*11,432)-.5)
    return wear*smooth(.27,.69,sweep+.16*wear)
  }
  layers.push(layer("gravel",0x897353,(x,z)=>1-smooth(-.59,-.34,terrain(x,z)+.068*(noise(x*5,z*5,73)-.5))))
  // The downwind side catches a wider mat of flattened straw.
  const duff=cutGrass(layers[0].surface,true)
  layers.splice(1,0,{surface:duff,tint:[1.24,.86,.54],mask(x,z){
    const shift=.54*(noise(x*.76,z*.62,78)-.5)
    const d=x-centre(z)-shift
    const edge=Math.abs(d)+.44*(noise(x*2,z*3,76)-.5)
    return (1-smooth(.34,d>0?1.62:.83,edge))*(.62+.38*noise(x,z,41))
  }})
}
if (vines) layers[0]={surface:cutGrass(layers[0].surface)}
if (vines) layers.push(layer("rammedEarth",0xbf9a76,cultivated))
if (heath) {
  layers[0]={surface:peatCover}
  layers.push(layer('gravel',0x584638,(x,z)=>smooth(.53,.73,
    noise(x*.45,z*.45,39)+.26*(noise(x*3,z*3,45)-.5))))
}
if (winter) {
  const snow=layers[0].surface
  const swell=snow.swell
  snow.swell=(x,z)=>swell(x,z)*smooth(.88,1.8,Math.abs(x-centre(z)))
  snow.glsl=snow.glsl.replace("void snowSurface","void cleanSnow")+`
    void snowSurface(vec2 p,inout Surface s){
      cleanSnow(p,s);
      // Wind-packed snow loses crystal contrast outside close focus.
      vec3 drift=gTex(p*vec2(.12,.29),.22);
      float focus=1.-smoothstep(.48,1.58,gDist);
      s.slope=mix((drift.rg-.5)*.11,s.slope,.07+.67*focus);
      s.colour=mix(vec3(.79,.88,.98)*(.899+.14*drift.b),s.colour,focus);
      s.pores=.035+.11*focus;
      // Millimetre facets reflect only when their half vector lines up.
      vec2 crystal=p*62.;
      vec4 seed=hash4(ivec2(floor(crystal)),774u);
      float radius=length(fract(crystal)-.23-.54*seed.rg);
      vec3 halfRay=normalize(gV+normalize(vec3(-15.,8.,-9.)));
      float aligned=1.-smoothstep(.06,.19,length(seed.ba-.5-halfRay.xz*.43));
      float visible=1.-smoothstep(.004,.016,gFp);
      float glint=aligned*visible*(1.-smoothstep(.08,.27,radius));
      s.colour+=vec3(2.4,2.6,2.8)*glint;
      vec3 skin=gTex(p*vec2(1.3,3.8)+drift.rg*.31,2.4);
      s.slope+=(skin.rg-.5)*(.068+.16*focus);
      s.colour*=.96+.08*skin.b;
      vec3 thaw=gTex(p*.32,.32);
      vec3 pits=gTex(p*1.13+thaw.rg*.18,1.13);
      float lip=smoothstep(.04,.31,gWear)*(1.-smoothstep(.36,.7,gWear));
      float ledge=smoothstep(.15,.31,gWear)*(1.-smoothstep(.31,.44,gWear));
      s.colour+=vec3(.14,.16,.19)*ledge;
      s.slope+=ledge*(pits.rg-.5)*.51;
      float crust=smoothstep(.32,.68,pits.g+.41*(thaw.b-.5));
      s.ao=1.-lip*(1.-crust)*.48;
      s.colour*=mix(vec3(1.),vec3(.43,.39,.35),lip*(1.-crust));
      s.slope=mix(s.slope,(pits.rg-.5)*.16,lip);
      ${bootTrail(points)}
    }`
  // Retain packed snow on raised sections. Dark seepage joins the
  // wheel beds only where melt has reached the adjacent soil.
  const melt = (x,z)=>noise(x*.76,z*.56,23)+.29*(noise(x*5,z*5,45)-.5)
  layers[1].mask = (x,z)=>Math.max(stand.thaw(x,z),smooth(.31,.86,melt(x,z)-4*stand.drift(x,z)+.48*ways.mask(x,z)-.23-.13*smooth(.28,.65,noise(x*7,z*9,88))))
  layers.push(layer('puddleIce',0xffffff,(x,z)=>{
    const pool=1-Math.hypot((x-.67)*2.1,(z-11.82)*1.5)
    return smooth(.42,.64,Math.max(pool,ways.mask(x,z)*(.21+melt(x,z)*.61)+.31*(noise(x*1.6,z*1.35,22)-.5)))
  }))
}
if (park) layers.push(layer('slabs',0xa8a490,(x,z)=>smooth(1.7,1.9,x)*(1-smooth(2.64,2.77,x))*smooth(5.1,5.32,z)))
const textures = await loading
performance.mark('build-start')
const section={}
function snowBed(x,z) {
  ways.sample(x,z,section)
  // A broad compressed lane with shallow tyre beds. Keep high-frequency
  // crystals in the material instead of amplifying wear on mesh vertices.
  const d=Math.abs(x-centre(z))
  const drift=noise(x*1.6,z*1.3,96)
  const bed=Math.exp(-(((d-.65+.09*(drift-.5))/.31)**2))
  const pack=smooth(.74,1.58,d)
  const bedrock=terrain(x,z)-.24
  const shelf=noise(x*.54,z*.89,775)+.17*(drift-.5)
  const cornice=.078*smooth(.44,.55,shelf)*(1-smooth(.56,.92,shelf))*pack
  const rim=.043*smooth(.12,.29,section.wear)*(1-smooth(.29,.49,section.wear))
  return rim+cornice+stand.drift(x,z)+section.height+(1-pack)*.72*(bedrock-section.height)+.022-bootDepth(x-centre(z),z)+.055*pack*drift-.022*bed+.012*(drift-.5)
}
const ground = createSurfaces({layers,grounds:createGrounds({height:winter?snowBed:ways.height}),textures,
  quality:low?'low':'high',size:[60,60],cell,looseness:park?.24:.6,damp:park?.09:vines?.05:ways.damp,wear:ways.mask,sun:sun.position})
scene.add(ground.group)
if(winter){
  const material=ground.mesh.material, compile=material.onBeforeCompile
  material.onBeforeCompile=(shader,renderer)=>{
    compile.call(material,shader,renderer)
    shader.fragmentShader=shader.fragmentShader.replaceAll("mineral(p,wx,wy,s);",`
      {
        vec3 powder=s.colour;
        vec2 driftSlope=s.slope;
        mineral(p,wx,wy,s);
        float groundShare=smoothstep(.03,.58,max(mask.r,mask.g));
        s.colour=mix(powder,s.colour,groundShare);
        s.slope=mix(driftSlope,s.slope,groundShare);
      }`)
  }
}
const wind=heath && !matchMedia("(prefers-reduced-motion: reduce)").matches?{value:0}:null
const support = dress(scene,id,ways,low,meshHeight(ground.mesh,cell),ground.mesh.material,centre,winter ? layers[2].mask : null,stand,wind)
if(heath) valleyMist(scene)
performance.measure('build','build-start')
const keys = new Set()
addEventListener('keydown',e=>{
  if(!e.target.matches?.('select,input') && /^Key[WASD]$/.test(e.code) && !e.altKey && !e.ctrlKey && !e.metaKey) keys.add(e.code)
})
addEventListener('keyup',e=>keys.delete(e.code))
addEventListener('blur',()=>keys.clear())
camera.rotation.order='YXZ'
const startZ=view===2?18:12
camera.position.set(centre(startZ)+(winter?.67:view===1?0:[.18,-.41,.63,-.23,-.16,0][id]),0,startZ)
camera.rotation.y=view===1?0:[.072,-.07,.041,-.028,.012,-.056][id]
camera.rotation.x = [-.21,-1.15,-.12][view]
let dirty = true
renderer.domElement.onpointermove = e=>{
  if (!e.buttons) return
  camera.rotation.y -= e.movementX*.004
  camera.rotation.x = T.MathUtils.clamp(camera.rotation.x-e.movementY*.004,-1.54,1.54)
  dirty = true
}
function resize(){
  camera.aspect = innerWidth/innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth,innerHeight)
  dirty = true
}
resize()
addEventListener('resize',resize)
let last = 0
redrawOnRestore(renderer,()=>{dirty = true})
renderer.setAnimationLoop(time=>{
  if(time-last<1000/(keys.size || dirty ? 60 : 30)-.5) return
  const dt = Math.min(.05,(time-last)/1000)
  last = time
  if (!dirty && !keys.size && !wind) return
  if(wind) wind.value=time*.001
  const forward = (keys.has('KeyW')-keys.has('KeyS'))*dt*2
  const side = (keys.has('KeyD')-keys.has('KeyA'))*dt*2
  const p = camera.position, a = camera.rotation.y
  p.x = T.MathUtils.clamp(p.x+side*Math.cos(a)-forward*Math.sin(a),-29,29)
  p.z = T.MathUtils.clamp(p.z-forward*Math.cos(a)-side*Math.sin(a),-29,29)
  p.y = support(p.x,p.z)+(view===1?.4:1.7)
  renderer.render(scene,camera)
  dirty = false
  if(document.title!=="Ways ready"){
    performance.measure("ways-first-submit",{start:0})
    document.title = "Ways ready"
  }

})
