// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import {form} from '../../src/litter/forms.js'
import {hash4} from '../../src/hash.js'
import {fps,impacts,roadZ,pitch,laneWidth} from '../../tools/story.mjs'
import {pebble} from './track.js'
import {instances} from './relief.js'

// Flight is attached to each piece, not re-seeded when it comes into view.
// Leaves settle flat on the soil after a hop.
function looseMaterial(uniforms,leaf){
  const mat=new T.MeshStandardMaterial({roughness:.92,side:T.DoubleSide,vertexColors:leaf})
  mat.customProgramCacheKey=()=>leaf?'pressed-leaf':'skipping-stone'
  mat.onBeforeCompile=shader=>{
    shader.uniforms.contactTime=uniforms.time
    shader.uniforms.contactScene=uniforms.sceneID
    shader.vertexShader=`
      attribute vec4 flight;
      attribute vec2 rest;
      uniform float contactTime;
      uniform int contactScene;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 origin=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
      float u=clamp((contactTime-flight.w)/rest.y,0.,1.);
      if(contactScene==13)u=pressureAt(vec2(origin.x,origin.z+wayZ(origin.x))).r;
      float f=u*(2.-u);
      float lift=4.*u*(1.-u);
      float spin=flight.z*lift*${leaf?'11.4':'6.1'};
      mat2 turn=mat2(cos(spin),sin(spin),-sin(spin),cos(spin));
      transformed.xy=turn*transformed.xy;
      transformed.xz=turn*transformed.xz;
      vec3 motion=vec3(flight.x*f,flight.z*lift+f*rest.x,flight.y*f);
      transformed+=inverse(mat3(instanceMatrix))*motion;
    `)
  }
  return mat
}
const litter=['forestTrack','forestFloor']
const gravel=['gravel','pebbles','wadiGravel','ballast','slateScree']
export function looseFill(bed,station,name,side,uniforms) {
  const leaf=litter.includes(name)
  if(!leaf&&!gravel.includes(name))return
  const count=leaf?(name==='forestFloor'?67:391):743
  const palette=leaf?[0x67503a,0x694831,0x836142,0x4c402e,0x917143,0x52432b]:
    [0x807566,0x948578,0x655b57,0x574e46,0x6a645c,0x947c61]
  // Only nearby impacts disturb the scatter.
  const contacts=station.frame===null?[]:impacts.filter(e=>e.ground===name&&e.frame>=station.frame&&e.frame<=station.frame+12)
  const mat=looseMaterial(uniforms,leaf)
  for(let j=0;j<3;j++){
    const shape=leaf?form(['oak','beech','lime'][j],false,j):pebble(j)
    const list=[],flight=[],rest=[]
    for(let i=j;i<count;i+=3) {
      const [u,v,w,r]=hash4(i,station.i,625)
      const [a,b,c,k]=hash4(i,station.i,621)
      const size=leaf?.043+.05*w:(.0026+.019*w**4)*(name==='pebbles'?1.42:1)
      const pad=(leaf?.53:1.28)*size+.007
      const x=station.x+(pitch-2*pad)*(u-.5),z=side*(pad+(laneWidth-2*pad)*v)
      const y=bed.at(x,z),g=leaf?.0011+.00165*c:.178*size
      let tx=x,tz=z,lift=0,frame=station.frame??0
      for(const e of contacts){
        const dx=x-e.x,dz=z+roadZ(x)-e.z
        const sn=Math.sin(e.yaw),cs=Math.cos(e.yaw)
        const dist=Math.hypot((cs*dx+sn*dz)/(e.kind==='shoe'?.196:.084),(-sn*dx+cs*dz)/(e.kind==='shoe'?.107:.072))
        if(dist>1.17)continue
        const push=(1.-.73*dist)*(.056+.114*b)
        tz+=Math.sign(dz)*push
        tx+=(a-.391)*push
        lift=(leaf?.032+.124*k:.018+.066*k)*e.force
        frame=e.frame
        break
      }
      tx=T.MathUtils.clamp(tx,station.x-pitch*.5+pad,station.x+pitch*.5-pad)
      tz=side*T.MathUtils.clamp(tz*side,pad,laneWidth-pad)
      flight.push(tx-x,tz-z,lift,frame/fps)
      rest.push(bed.at(tx,tz)-y,leaf?.237+.214*a:.135+.147*c)
      list.push([x,y+g,z,size,size*(leaf?.26:.51+.38*a),size*(.62+.37*b),
        (leaf?.061:.28)*(a-.5),6.28*r,(leaf?.081:.38)*(b-.5),palette[i%6]])
    }
    shape.setAttribute('flight',new T.InstancedBufferAttribute(new Float32Array(flight),4))
    shape.setAttribute('rest',new T.InstancedBufferAttribute(new Float32Array(rest),2))
    instances(bed.group,shape,mat,list)
  }
}
