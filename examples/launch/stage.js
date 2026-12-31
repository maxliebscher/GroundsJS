// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import {hash4} from '../../src/hash.js'
import {stations,roadLength,runPull,shots,radius,ease,mix,fps,trackHolds,trackState,
  packX,packZ,poster,settleDepth,packBeats,pickupTime,meshProgress,meltDepth,snowDescent} from '../../tools/story.mjs'
import {field, printPass, noiseMap} from './field.js'
import {forest} from './forest.js'
import {clay as clayBed} from './clay.js'
import {cartTrack} from './track.js'
import {spindrift} from './sand.js'
import {soilFloor} from './soil.js'
import {thaw} from './thaw.js'
import {dies} from './titles.js'
import {course,roadCamera} from './road.js'
import {support} from './road-height.js'
import {tennis} from './tennis.js'
import {crane,flurry,treeline} from './pack.js'
import {snowGrid,printSnow,rake} from './poster.js'
import {twilight,winterVertex,winterFragment} from './winter.js'
import {rain} from './rain.js'
import {shade} from './shade.js'
import {powder} from './powder.js'
import {roll,followRelief,rollingField,contactField} from './roll.js'
import {lens} from './lens.js'
import {groundVertex, groundFragment} from './terrain.js'

const skyFragment=/* glsl */`
uniform vec3 sun, fog;
uniform sampler2D grain;
varying vec3 world;
float n(vec2 p){return texture2D(grain,(p+.5)/256.).r;}
uniform int sceneID;
${twilight}
void main(){
  vec3 ray=normalize(world-cameraPosition);
  if(sceneID==12){gl_FragColor=vec4(twilight(ray,sun),1.);return;}
  float glare=max(0.,dot(ray,sun));
  float a=atan(ray.x,-ray.z);
  float ca=distance(ray,sun);
  vec3 sky=mix(fog,vec3(.29,.505,.758),smoothstep(.0,.32,ray.y));
  sky+=vec3(.28,.155,.037)*pow(glare,12.);
  for(int i=0;i<5;i++){
    float j=float(i);
    vec2 p=vec2(4.*a,j*5.);
    float h=.064*n(p)+.044*n(p*3.1)+.017*n(p*14.)+.004*n(p*63.)-.011*j;
    float ridge=1.-smoothstep(h-.002,h+.002,ray.y);
    vec3 hill=mix(vec3(.109,.192,.286),fog,.66-.118*j+.136*glare);
    float face=n(vec2(a*61.+ray.y*48.,ray.y*33.+j*4.));
    hill+=.064*(face-.5)*smoothstep(.005,.05,ray.y);
    sky=mix(sky,hill,ridge);
  }
  sky=mix(sky,fog,1.-smoothstep(-.012,.042,ray.y));
  sky+=vec3(1.,.53,.145)*(.27*pow(glare,33.)+.47*exp(-ca*16.));
  sky+=vec3(1.,.96,.79)*(1.-smoothstep(.021,.024,ca));
  gl_FragColor=vec4(sky,1.);
}`
const solidVertex=`
  varying vec3 world,axis;
  void main(){
    axis=position;
    world=(modelMatrix*vec4(position,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }`

function landscape() {
  const geo=new T.PlaneGeometry(2,2,658,454), pos=geo.attributes.position
  const spread=(v,w)=>v*w*(.532+.468*v*v)+Math.sign(v)*64*Math.pow(Math.max(0,Math.abs(v)-.77)/.23,4)
  for(let i=0;i<pos.count;i++) pos.setXY(i,spread(pos.getX(i),2.69),spread(pos.getY(i),1.81))
  return geo
}

// Put sub-millimetre coverage across the letter rows and let the apron
// coarsen away from them. Its grid stays fixed while the camera moves.
function writingGrid() {
  const geo=new T.PlaneGeometry(2,2,1060,380), pos=geo.attributes.position
  const spread=(a,half)=>half*a+Math.sign(a)*11*Math.max(0,(Math.abs(a)-.86)/.14)**4
  for(let i=0;i<pos.count;i++)pos.setXY(i,spread(pos.getX(i),.57),spread(pos.getY(i),.221))
  return geo
}
// Changed the opening to one constant-heading dolly. The ground beneath
// a boot stays in view as it compresses. No lens switches on the impacts.
export function cameraRig(cam,over,q,land) {
  const {s,ball:b,shot:{name}}=q
  const u=(q.frame-q.shot.from)/(q.shot.frames-1)
  if(name==='play'||name==='run')return roadCamera(cam,q)
  if(name==='pack')return crane(over,q)
  let x,z,y,dx=0,h,d,fov
  switch(name){
    case 'snow': {
      // Changed the approach to a single descent from the sunrise. Follow
      // the ball on a level heading, tilting down only after the rebound.
      const dip=snowDescent(s)
      x=-.137+.117*s+.007*s*s
      z=mix(-.087,.092,dip)
      cam.position.set(x,mix(.343,.318,dip),mix(.865,.602,dip))
      cam.rotation.set(-mix(.161,.506,dip),0,0,'YXZ')
      cam.fov=38
      cam.updateProjectionMatrix()
      return {camera:cam,x,z}
    }
    case 'mud':
      x=b.x-.225; z=.041; y=.009; h=.783; d=.707; fov=38
      break
    case 'grove':
      x=b.x-.23; z=.068; y=.045+.01*u; dx=.055
      h=.56+.096*u; d=.837; fov=41
      break
    case 'rain':
      x=b.x-.211; z=.069; y=.011; h=.35; d=.872; fov=39
      break
    case 'thaw':
      x=b.x-.239; z=.057; y=.079+.031*u; h=.694; d=.821; fov=39
      break
    case 'dune':
      x=b.x-.242; z=.043; y=.037-.171*u
      h=.49; d=1.003; fov=42
      break
    case 'clay':
      x=b.x-.009+.108*u; z=.034-.122*u; y=-.03+.124*u
      h=1.31; d=.994; fov=39
      break
    case 'track':
      x=land.mid; z=-.276; dx=.019*(1-2*u)
      h=.87-.046*u; d=.84-.041*u; y=land.at(x,z)+.008; fov=43
      break
  }
  cam.position.set(x+dx,y+h,z+d)
  cam.up.set(0,1,0)
  cam.lookAt(x,y,z)
  cam.fov=fov
  cam.updateProjectionMatrix()
  return {camera:cam,x,z}
}

function debris(scene) {
  const geometry=new T.IcosahedronGeometry(1,0)
  const material=new T.MeshBasicMaterial()
  const mesh=new T.InstancedMesh(geometry,material,1200)
  const pose=new T.Object3D(), tint=new T.Color()
  mesh.frustumCulled=false
  scene.add(mesh)
  return (q,land)=>{
    let count=0
    const id=q.shot.id, snow=[0,12,13].includes(id)
    const color=snow?0xe2edfa:id===14?0x927657:id===15?0xb5c6cf:[0,0x684230,0xe6b274,0x779126,0x719331,0xc16419,0xc87940,0x9ec2d3,0,0x826145,0xe9a954,0x827a69][id]
    for(const m of q.marks){
      const t=(q.frame-m.frame)/fps
      if(id===7||t>.79||t<0) continue
      const power=m.kind==='sit'?.27:m.kind==='ball'?.61*m.force+.12:m.kind==='paw'?.56:1
      for(let j=0;j<(snow?286:96)*power&&count<1200;j++){
        const [u,v,w,r]=hash4(j,m.seed??m.frame,63)
        const a=u*Math.PI*2,dt=t-r*.045
        if(dt<0) continue
        const reach=(.047+v*dt*.94)*power
        const x=m.x+reach*Math.cos(a)+(m.kind==='ball'?.17:-.24)*dt
        const z=m.z+reach*Math.sin(a)
        const lift=(w*1.52+.22)*power*dt-4.9*dt*dt
        if(lift<-.015) continue
        pose.position.set(x,land.at(x,z)+lift,z)
        const size=(.00079+.00455*r**5)*power
        pose.scale.set(size,size*(1+v),size*.72)
        pose.rotation.set(dt*j,u*7,r*8)
        pose.updateMatrix()
        mesh.setMatrixAt(count,pose.matrix)
        mesh.setColorAt(count++,tint.setHex(color).multiplyScalar(snow?.81+v*.63:.46+v*1.14))
      }
    }
    mesh.count=count
    mesh.instanceMatrix.needsUpdate=true
    if(count) mesh.instanceColor.needsUpdate=true
  }
}

export function stage(canvas,textures) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:new URLSearchParams(location.search).get('gpu')==='low-power'?'low-power':'high-performance',preserveDrawingBuffer:true})
  const scene=new T.Scene(), cam=new T.PerspectiveCamera(39,16/9,.018,116)
  const over=new T.PerspectiveCamera(33,16/9,.012,138)
  const sunLight=new T.DirectionalLight(0xffe6bf,4.2)
  scene.add(sunLight,new T.HemisphereLight(0xe4efff,0x927057,1.52))
  const sets=new Map(), fields=new Map(), stamps=printPass(renderer)
  const uniforms=Object.fromEntries(Object.entries({
    grain:noiseMap(),marks:stamps.map,centre:stamps.centre,span:stamps.span,focus:new T.Vector2(),
    hills:null,mid:0,depth:0,title:null,dies:null,sun:new T.Vector3(),fog:new T.Vector3(),
    ball:new T.Vector4(),heightPx:540,time:0,local:0,sceneID:0,wet:0,wear:0,meshMix:0,meltDepth:0
  }).map(([k,value])=>[k,{value}]))
  const sunlight=shade(renderer,uniforms), shower=rain(scene,uniforms)
  const add=(geometry,vertexShader,fragmentShader)=>{
    const mesh=new T.Mesh(geometry,new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,side:T.DoubleSide}))
    mesh.frustumCulled=false
    scene.add(mesh)
    return mesh
  }
  const fine=writingGrid(), close=landscape()
  const sand=new T.PlaneGeometry(2,2,1272,630)
  const pos=sand.attributes.position
  for(let i=0;i<pos.count;i++){
    const u=pos.getX(i),v=pos.getY(i)
    const apron=t=>Math.sign(t)*41*Math.max(0,(Math.abs(t)-.86)/.14)**4
    pos.setXY(i,3.813*u+apron(u),1.297*v+apron(v))
  }
  const terrain=add(close,groundVertex,groundFragment)
  // Changed the end shot to use a denser tiled bed only during the lift and hold.
  const approach=new T.PlaneGeometry(2,2,810,494), overhead=snowGrid()
  const snow=printSnow(uniforms)
  const ending=add(approach,winterVertex,winterFragment)
  const wind=spindrift(scene,uniforms)
  const powderFall=flurry(scene), spruce=treeline(scene,uniforms)
  const ball=tennis(uniforms)
  scene.add(ball)
  const sky=add(new T.SphereGeometry(84,42,24),solidVertex,skyFragment)
  const scatter=debris(scene), dust=powder(scene,uniforms), expose=lens(renderer)
  const orientations=roll(), U=uniforms
  const trackHeight=rollingField((x,z)=>support(x,z,radius,sets.get('run')?.userData.at))
  function get(shot) {
    if(!fields.has(shot.name)) fields.set(shot.name,field(shot))
    const land=fields.get(shot.name)
    if((shot.name==='run'||shot.name==='play')&&!sets.has('run')){
      const road=course(uniforms,textures,shot.name==='play')
      road.visible=false
      sets.set('run',road)
      scene.add(road)
    }
    if(shot.name==='mud'&&!sets.has('mud')){
      const earth=soilFloor(uniforms)
      sets.set('mud',earth)
      scene.add(earth)
    }
    if(shot.name==='grove') {
      if(!sets.has('grove')) {
        const trees=forest(uniforms)
        sets.set('grove',trees)
        trees.visible=false
        scene.add(trees)
      }
      land.at=sets.get('grove').userData.at
    }
    if(shot.name==='thaw'&&!sets.has('thaw')){
      const ice=thaw(uniforms)
      ice.visible=false
      sets.set('thaw',ice)
      scene.add(ice)
      land.at=ice.userData.at
    }
    if(!land.fitted&&['grove','thaw'].includes(shot.name)) {
      followRelief(orientations,shot,rollingField(land.at))
      land.fitted=true
    }
    if(shot.name==='pack')snow.prepare()
    if(shot.name==='track'&&!U.dies.value) U.dies.value=dies(trackHolds.map(h=>h.word),1152,576,250,.79)
    if(!sets.has(shot.name) && ['clay','track'].includes(shot.name)){
      const group=shot.name==='track'?cartTrack(land,uniforms):clayBed(land,uniforms)
      sets.set(shot.name,group)
      group.visible=false
      scene.add(group)
    }
    return land
  }
  function draw(q) {
    const {shot,ball:b,t,s}=q, land=contactField(get(shot),shot,s)
    const road=shot.name==='run'||shot.name==='play'
    const set=sets.get(road?'run':shot.name)
    for(const group of sets.values()) group.visible=group===set
    ending.visible=shot.name==='pack'
    terrain.visible=!road&&!ending.visible&&!['mud','grove','thaw'].includes(shot.name)
    const {x,z,camera}=cameraRig(cam,over,q,land)
    const horizon=!ending.visible||-camera.rotation.x<camera.fov*Math.PI/360+.045
    spruce.visible=ending.visible&&horizon
    const clock=ending.visible?pickupTime(s):s
    if(ending.visible) {
      ending.geometry=q.frame-shot.from>packBeats.rise?overhead:approach
      const shift=ease(3.91,5.19,clock)
      stamps.draw(q,mix((b.x+packX)/2,poster.x,shift),mix((b.z+packZ)/2,poster.z,shift),
        mix(4.5,2.8,shift),mix(2.1+Math.abs(b.z-packZ)*1.23,1.75,shift))
    }
    else if(road){
      const pull=shot.name==='run'?runPull(q.frame):0
      stamps.draw(q,mix(b.x-.4,roadLength*.475,pull),b.z*(1-pull),6+21*pull,3+1.6*pull)
    }
    else stamps.draw(q,land.mid,0)
    const clay=shot.name==='clay'
    terrain.geometry=close
    const snap=90
    U.focus.value.set(Math.round(x*snap)/snap,Math.round(z*snap)/snap)
    if(ending.visible) U.focus.value.set(x,z)
    if(shot.id===10){terrain.geometry=sand;U.focus.value.set(land.mid,0)}
    U.mid.value=land.mid
    U.hills.value=land.map
    if(clay||['track','snow'].includes(shot.name)) {
      terrain.geometry=fine
      if(shot.name==='snow') U.focus.value.set(land.mid,.04)
      else if(clay) { U.focus.value.set(land.mid,-.364) }
      else U.focus.value.set(land.mid,-.351)
    }
    U.depth.value=road?.023:shot.id===10?shot.depth*.61:shot.depth
    U.time.value=t
    U.local.value=clock
    U.meltDepth.value=shot.name==='thaw'?meltDepth(s):0
    U.sceneID.value=shot.id
    const state=trackState(s)
    U.wet.value=state.rain
    U.wear.value=state.wheel
    U.meshMix.value=clay?meshProgress(s):0
    // Changed the track sun to rake lower only as the wheel passes.
    U.sun.value.set(...({
      track:[-.724,.465-.096*ease(0,1,state.wheel),-.51],thaw:[-.69,.315,-.64],snow:[.183,.099,-.988],play:[-.51,.201,-.858],rain:[.41,.42,-.8],dune:[-.91,.233,.21],
      pack:[-.412+.031*q.u,.075-.021*q.u,-.91],grove:[-.64,.247,-.736]
    }[shot.name]??[-.69,.55,-.56])).normalize()
    U.fog.value.set(...({thaw:[.802,.841,.887],snow:[.947,.763,.664],grove:[.841,.803,.501],rain:[.229,.321,.435]}[shot.name]??[.85,.739,.594]))
    if(road){
      if(shot.name==='run')U.sun.value.set(.222,.788,-.857).normalize()
      else U.sun.value.set(-.1084,.831,-.857).normalize()
      U.fog.value.set(.728,.803,.831)
    }
    if(ending.visible&&clock>3)rake(U.sun.value,q.frame-shot.from)
    const seat=ending.visible?.006*(1-ease(.97,1.37,clock))+settleDepth(s)-shot.depth*.106*ease(3,4,clock)
      :clay?-.009*(1.-U.meshMix.value):0
    // Only integrate as far as the furthest seek. The live controller uses
    // this same spherical support and never needs to build the full route.
    if(shot.name==='run'&&q.frame>(land.rolled??shot.from)){
      followRelief(orientations,shot,trackHeight,land.rolled??shot.from,q.frame)
      land.rolled=q.frame
    }
    const y=road?trackHeight.at(b.x,b.z)+b.r+b.lift:land.at(b.x,b.z)+b.r+b.lift-shot.depth*.106-seat
    ball.position.set(b.x,y,b.z)
    ball.scale.setScalar(b.r)
    ball.quaternion.copy(q.spin ?? orientations[q.frame])
    U.ball.value.set(b.x,y,b.z,b.r)
    if(ending.visible)snow.update(renderer,q)
    ball.userData.dress(q,camera)
    sunLight.position.copy(U.sun.value).multiplyScalar(15)
    set?.userData.frame?.(q,camera)
    sunlight(road||shot.name==='mud'?null:set?.userData.casters??set,x,z)
    sky.visible=!road&&horizon
    sky.position.copy(camera.position)
    scatter(q,land)
    wind(q)
    powderFall(q)
    shower(q,land)
    U.heightPx.value=canvas.height
    dust(q,land)
    const point=ball.position.clone()
    if(shot.name==='track'||shot.name==='clay') point.set(x,land.at(x,z),z)
    if(shot.name==='snow'||shot.name==='mud'){
      // Keep focus on the surface until the ball enters the frame.
      point.set(x,land.at(x,z),z)
    }
    expose(scene,camera,point,q)
    return {camera,land}
  }
  function prepareNext(shot) {
    const next=shots[shot.order+1]
    if(next) get(next)
  }
  let prepared=-1
  const run=shots.find(shot=>shot.name==='run')
  async function prepareCourse() {
    if(prepared<0){
      get(run)
      prepared=0
    } else {
      const pair=sets.get('run').userData.build(prepared++)
      if(pair) await Promise.all(pair.map(({bed})=>renderer.compileAsync(bed.group,cam,scene)))
    }
    return prepared<stations.length
  }
  return {draw,prepareNext,prepareCourse,trackHeight,restore:snow.invalidate,resize:(w,h)=>{cam.aspect=w/h;renderer.setSize(w,h,false)},renderer}
}
