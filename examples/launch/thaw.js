// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import {createWays} from '../../src/ways.js'
import {createGrounds} from '../../src/height.js'
import {hash4} from '../../src/hash.js'
import {swellNoise as noise} from '../../src/surfaces/base.js'
import {winterStand} from '../ways-thaw.js'
import {trunk} from '../ways-trees.js'
import {ease,cue,ballAt,shots,impacts,shotAt} from '../../tools/story.mjs'
import {instances,relief} from './relief.js'
import {soilFloor,meadowStems} from './soil.js'

// The winter stand survey is in across-track, along-track coordinates.
const origin=ballAt(cue('thaw')+shots.find(s=>s.name==='thaw').frames/2).x
const centre=z=>.23*Math.sin(z*1.35)+.12*Math.cos(z*2.7)
const points=Array.from({length:41},(_,i)=>[centre(i-20),i-20])
const path=createWays({lines:[{points,width:1.86}],season:'winter'})
const stand=winterStand(path,centre)
// The same warped hollows control snow cover, the exposed earth and the pools.
function drift(x,z) {
  const a=x-origin
  const u=a+.22*(noise(a*2.47,z*2.47,187)-.5)+.054*(noise(a*8,z*8,72)-.5)
  const v=z+.27*(noise(z*2.9,a*2.9,517)-.5)+.073*(noise(z*9,a*9,88)-.5)
  const ridge=.62*noise(1.71*u+.79*v,1.71*v-.79*u,94)+.25*noise(4.5*u,4.7*v,65)
    +.091*noise(12*u,12*v,143)+.039*noise(33*u,33*v,23)
  return ridge+.21*ease(.49,1.59,Math.abs(v))+.85*stand.drift(z,a)-.17*stand.thaw(z,a)
}
function snowHeight(x,z) {
  const h=drift(x,z)
  const cover=ease(.443,.558,h)
  const bank=.18*ease(.83,2.4,Math.abs(z)+.54*noise(x,z,375))
  const floor=.126*(h-.294)+.009*(noise(17*x,17*z,148)-.5)
  // Thin patches of snow open first as the surface drops to the fixed water level.
  return Math.max(.002,.056+1.28*floor)+bank+cover*(.019+.013*noise(4*x,4*z,71))
}
export const thawGround=createGrounds({height:snowHeight})
export function sedge(blades=8,segments=8) {
  const pos=[],index=[]
  for(let k=0;k<blades;k++){
    const [u,v,w]=hash4(k,293,418)
    const a=2.4*k,bend=.24+.72*u,height=.56+.56*v
    for(let i=0;i<=segments;i++){
      const t=i/segments,r=.052+.09*w+t*t*bend
      const x=Math.cos(a)*r,z=Math.sin(a)*r
      const y=height*t*(1-.64*t*t*w)
      const width=(segments<7?.017:.009)*(1.07-t**3)
      for(const sign of [-1,1]) pos.push(x+sign*Math.sin(a)*width,y,z-sign*Math.cos(a)*width)
      if(i){
        const j=pos.length/3-4
        index.push(j,j+1,j+2,j+2,j+1,j+3)
      }
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setIndex(index)
  geo.computeVertexNormals()
  return geo
}
// Most blades lie in loosely aligned swathes. A few tufts stand at the verge.
function thatch(){
  const pos=[],colour=[],index=[]
  const pads=impacts.filter(e=>shotAt(e.frame).name==='thaw')
  for(let i=0;i<4100;i++){
    const [a,b,c,d]=hash4(i,0,168)
    const x=origin+(a-.5)*3.54,z=b*2.07-1.42
    const verge=ease(.18,.67,Math.abs(z)+.21*noise(4*x,3*z,932))
    const nest=noise(x*6-z*3,z*11,373)
    if(c>.108+verge*.49+.43*ease(.47,.91,nest))continue
    if(pads.some(m=>Math.hypot((x-m.x)*(m.kind==='paw'?1:.45),z-m.z)<.105+.022*d))continue
    const lean=5.*noise(x*2.7,z*2.7,547)+1.2*d
    for(let j=0;j<3+5*verge;j++){
      const [u,v,w,r]=hash4(i,j+1,388)
      const yaw=lean+1.94*(u-.5),dx=Math.cos(yaw),dz=Math.sin(yaw)
      const length=.017+(.051+.041*verge)*v,base=pos.length/3
      const height=.00066+.0033*w+.022*w**8*verge
      for(let k=0;k<=6;k++){
        const t=k/6,hook=(r-.5)*t*t*length+.0021*Math.sin(t*7+u*5)
        const reach=length*t
        const lift=.00026+height*t*(1.98-t)+.0012*Math.sin(t*5.2)
        const gain=(.66+.48*w+.16*r)*(.62+.38*t)
        for(const side of [-1,1]){
          const offset=hook+side*(.00065+.00123*r)*(1.-.91*t*t)
          pos.push(x+reach*dx-dz*offset,lift+side*.0006*(1.-t),z+reach*dz+dx*offset)
          colour.push(gain*(.46+.19*v),gain*(.345+.119*v),gain*(.185+.082*v))
        }
        if(k){const n=base+2*k;index.push(n-2,n-1,n,n,n-1,n+1)}
      }
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('colour',new T.Float32BufferAttribute(colour,3))
  geo.setIndex(index)
  return geo
}

export function thaw(uniforms) {
  const group=new T.Group(),bank=new T.Group(),floor=soilFloor(uniforms,true)
  group.add(floor,bank)
  bank.add(meadowStems(floor,thatch()))
  const stems=[]
  for(const {x:z,z:a,r} of stand.trees){
    const x=origin+a
    if(Math.abs(a)>10||z>2||z< -11)continue
    stems.push([x,snowHeight(x,z)-.08,z,r,6+8*r,r,.016,r*7,.04*r,0x645648])
  }
  instances(group,trunk(T,true),relief(uniforms,0xffffff,{fragment:`
    float split=noiseAt(P.xz*113.+P.y*.79);
    col*=.36+.44*split+.42*fleck;
    col=mix(col,vec3(.764,.808,.862),smoothstep(.72,.86,split+.166*n.y));
  `}),stems)
  group.userData.at=thawGround.at
  group.userData.casters=bank
  return group
}
