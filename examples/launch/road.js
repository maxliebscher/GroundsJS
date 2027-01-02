// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import {createSurfaces} from '../../src/surfaces.js'
import {createGrounds} from '../../src/height.js'
import {swellNoise} from '../../src/surfaces/base.js'
import {getSurface} from '../../src/surfaces/index.js'
import {looseFill} from './stones.js'
import {layCourse} from './tiles.js'
import {meadow} from './meadow.js'
import {stations,roadZ,laneWidth,pitch,roadLength,mix,roadFinish,railX,railZ,runPull,ease,roadCount} from '../../tools/story.mjs'
import {levelBed,tileScale,bedShift,courseHeight} from './road-height.js'
import {lightSurface} from './forest.js'
import {dies} from './titles.js'


// All the sections stay in world space. Only the approaching camera moves.
// Lighter and darker minerals have different diffuse gains under the same sky.
const pale=new Set(['snow','windCrust','slush','saltPan','oldConcrete','roadSlabs','terrazzo','largeTerrazzo','puddleIce'])
const dark=new Set(['asphalt','roadAsphalt','forestFloor','lavaRafts','treadPlate','volcanic','brokenAsphalt','slateScree','ironMud'])
// Grass, seedlings, moss and plants between stones share the same low cover.
const planted=new Set(['forestFloor','forestTrack','roadSlabs','bed','sown','wildCobbles','tilth','volcanic','pavers','slabs'])
const damp=new Set(['rainPits','cobbles','cartTrack','slush','puddleIce','washedSilt','tramJunction','dryingPool','ironMud'])
function section(station,side,textures,uniforms) {
  const name=side<0?station.shoe:station.paw, surface=getSurface(name)
  const x=station.x,z=side*laneWidth*.5
  const [dx,dz]=bedShift(name,x,z)
  const weather=name==='forestFloor'?{
    growth:'joints',moss:.88,moisture:.79,shade:.73,age:.93,wear:.102,
    edge:(a,b)=>.258*(swellNoise(4.5*a-1.6*b,4.5*b+1.6*a,213)-.56)
  }:undefined
  const bed=createSurfaces({
    layers:[{surface:name,scale:tileScale(name)}],centre:[x-dx,z-dz],size:[pitch,laneWidth],cell:.014,
    grounds:createGrounds({height:(a,b)=>levelBed(a+dx,b+dz),seed:station.i+77}),
    textures,weather,wear:.38,looseness:name==='gravel'?.87:.43,
    damp:damp.has(name)?.49:.04,wetness:damp.has(name)?.87:.147,quality:'high',
    sun:uniforms.sun.value
  })
  // One fixed scatter LOD per bed. Reversing the camera cannot reshuffle it.
  const anchor=new T.PerspectiveCamera(42,16/9,.01,12)
  anchor.position.set(x-dx,.66,z-dz+.32)
  anchor.lookAt(x-dx,0,z-dz)
  anchor.updateMatrixWorld()
  bed.update(anchor)
  if(name==='encaustic')layCourse(bed,x-dx,z-dz,station.frame,uniforms)
  looseFill(bed,station,name,side,uniforms)
  const lap={value:0}
  const look={x,z,lap,dx,dz,planted:surface.blades||planted.has(name),
    leafy:name==='forestFloor'||name==='forestTrack',response:surface.step.hard?.07:.91,
    level:({forestFloor:.39,wildCobbles:.45,sown:.47,pebbles:.476,rammedEarth:.516,terrazzo:.604})[name]??
      (pale.has(name)?.581:dark.has(name)?.351:.499),gain:pale.has(name)?.79:.828}
  lightSurface(bed.group,uniforms,{road:look})
  bed.group.position.set(dx,0,dz)
  bed.group.name=name
  bed.group.traverse(m=>{
    if(!m.geometry)return
    if(!m.boundingSphere) m.computeBoundingSphere?.()
    const holder=m.isInstancedMesh?m:m.geometry
    if(!holder.boundingSphere)holder.computeBoundingSphere()
    if(!holder.userData.roadBounds){
      holder.boundingSphere.radius+=1.36
      holder.userData.roadBounds=true
    }
  })
  return {bed,lap,dx,dz}
}

// Low, pale stone breaking the water. Survey the plane once through the
// final lens, so the count stays planted throughout the pullback.
function countBed(uniforms) {
  const lens=new T.PerspectiveCamera(42,16/9,.018,116)
  railView(lens,railX(roadFinish),1)
  lens.updateMatrixWorld()
  const mask=dies([roadCount.word],1664,400,184)
  const mesh=new T.PlaneGeometry(1,1,832,200)
  const p=mesh.attributes.position, ray=new T.Vector3()
  for(let i=0;i<p.count;i++){
    const x=337+554*p.getX(i), y=430-133*p.getY(i)
    ray.set(x/480-1,1-y/270,0).unproject(lens).sub(lens.position)
    ray.multiplyScalar((-.09-lens.position.y)/ray.y).add(lens.position)
    p.setXYZ(i,ray.x,ray.y,ray.z)
  }
  const rise={value:0}
  const stone=new T.Mesh(mesh,new T.ShaderMaterial({
    uniforms:{grain:uniforms.grain,sun:uniforms.sun,mask:{value:mask},rise},
    vertexShader:`
      uniform sampler2D mask,grain;
      uniform float rise;
      varying vec3 world;
      void main(){
        world=position;
        float grit=texture2D(grain,position.xz*.19).r-.5;
        float d=texture2D(mask,vec2(uv.x,1.-uv.y)).r-.5+.019*grit;
        float top=smoothstep(-.032,.078,d);
        world.y=-.202+.019*smoothstep(-.099,-.041,d)+top*.068+.006*grit;
        world.y-=.151*(1.-rise);
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:`
      uniform sampler2D grain;
      uniform vec3 sun;
      varying vec3 world;
      void main(){
        vec3 n=normalize(cross(dFdx(world),dFdy(world)));
        float key=max(0.,dot(n,sun));
        float fleck=texture2D(grain,world.xz*.232).r-.5;
        float high=smoothstep(-.192,-.138,world.y);
        vec3 rock=vec3(.69,.693,.662)+vec3(.394,.361,.305)*key+.072*fleck;
        gl_FragColor=vec4(mix(vec3(.114,.27,.317),rock,high),1.);
      }`
  }))
  stone.userData.update=frame=>{
    rise.value=ease(roadCount.from-30,roadCount.from,frame)
    stone.visible=rise.value>0
  }
  return stone
}

export function course(uniforms,textures,playing=false) {
  const group=new T.Group(), beds=new Map(), banks=new Map()
  let count
  function shore(live) {
    if(!banks.has(live)) {
      const field=meadow(uniforms,live)
      banks.set(live,field)
      group.add(field)
    }
    for(const [key,field] of banks)field.visible=key===live
  }
  shore(playing)
  function build(i) {
    if(beds.has(i)||!stations[i]) return
    const site=stations[i]
    const pair=[section(site,-1,textures,uniforms),section(site,1,textures,uniforms)]
    beds.set(i,pair)
    for(const {bed} of pair){
      bed.group.visible=false
      group.add(bed.group)
    }
    return pair
  }
  function top(i,lane,u,v) {
    build(i)
    const {bed,dx,dz}=beds.get(i)[lane]
    return bed.at(u-dx,v-dz)
  }
  group.userData.at=(x,z)=>courseHeight(x,z,top)
  group.userData.build=build
  group.userData.frame=(q,camera)=>{
    const live=q.shot.name==='play',wide=!live&&q.frame>=roadFinish-36
    if(!live&&!count) {
      count=countBed(uniforms)
      group.add(count)
    }
    count?.userData.update(live?0:q.frame)
    const x=q.ball.x
    shore(live)
    for(const site of stations) {
      // The loop moves only on the far side, more than ten metres off camera.
      const offset=live?Math.round((x-site.x)/roadLength)*roadLength:0
      // At the lower angle the receding lane stays in view longer.
      const visible=wide||Math.abs(site.x+offset-x)<(live?3.47:5.76)
      if(visible) build(site.i)
      const pair=beds.get(site.i)
      if(!pair)continue
      for(const {bed,lap,dx} of pair){
        bed.group.visible=visible
        if(!visible) continue
        lap.value=offset
        bed.group.position.x=dx+offset
        bed.update(null,q.t)
        bed.setSun(uniforms.sun.value)
      }
    }
  }
  return group
}

// The camera follows a straight chord as the road bends. After the last pair,
// it rises and pulls back at the same angle as the lens widens.
const aerial=new T.Vector3(18.84,6.41,12.41)
const axis=aerial.clone().sub(new T.Vector3(13.42,1.44,0)).normalize()
function railView(cam,x,pull) {
  const lift=(9**pull-1)/8
  cam.position.set(x,.012,railZ(x)+.07).addScaledVector(axis,1.64).lerp(aerial,lift)
  cam.rotation.set(-Math.asin(axis.y),Math.atan2(axis.x,axis.z),0,'YXZ')
  cam.fov=mix(43,52.4,pull)
  cam.updateProjectionMatrix()
}
export function roadCamera(cam,q) {
  if(q.shot.name==='play'){
    const x=q.ball.x-.241,z=mix(roadZ(q.ball.x-.165),q.ball.z,.53)
    cam.position.set(x,1.056,z+1.124)
    cam.up.set(0,1,0)
    cam.lookAt(x,.014,z)
    cam.fov=46
    cam.updateProjectionMatrix()
    return {camera:cam,x,z}
  }
  const x=railX(q.frame)
  railView(cam,x,runPull(q.frame))
  return {camera:cam,x,z:railZ(x)}
}
