// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import {hash4} from '../../src/hash.js'

// Fine airborne grains lose their horizontal velocity far faster than the clumps.
export function powder(scene,uniforms) {
  const geo=new T.BufferGeometry(), count=1024
  const p=new T.BufferAttribute(new Float32Array(count*3),3)
  const grain=new T.BufferAttribute(new Float32Array(count*2),2)
  geo.setAttribute('position',p)
  geo.setAttribute('grainSize',grain)
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms,
    vertexShader:`
      uniform float heightPx;
      attribute vec2 grainSize;
      varying float strength;
      void main(){
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
        gl_PointSize=grainSize.x*heightPx/gl_Position.w;
        strength=grainSize.y;
      }
    `,
    fragmentShader:`
      varying float strength;
      uniform int sceneID;
      void main(){
        float r=distance(gl_PointCoord,vec2(.5))*2.;
        vec3 c=sceneID==6?vec3(.86,.541,.287):sceneID==10||sceneID==2?vec3(1.,.766,.427):vec3(1.,.964,.922);
        gl_FragColor=vec4(c,strength*(1.-smoothstep(.0,1.,r)));
      }
    `
  })
  const cloud=new T.Points(geo,material)
  cloud.frustumCulled=false
  scene.add(cloud)
  return (q,land)=>{
    const id=q.shot.id
    cloud.visible=[0,2,6,10,13].includes(id)
    if(!cloud.visible) return
    let i=0
    // Each impact has one cloud with a repeatable seed.
    for(const m of q.marks){
      const t=(q.frame-m.frame)/60
      if(t<0||t>.71) continue
      const power=m.kind==='ball'?.93*m.force:m.kind==='paw'?.49:.86
      const h=land.at(m.x,m.z)
      for(let j=0;j<320*power&&i<count;j++){
        const [u,v,w,r]=hash4(j,m.seed??m.frame,817)
        const dt=t-r*.067
        if(dt<0) continue
        const reach=(.066+(1-Math.exp(-dt*5.))*.255*v)*power
        const lift=w*power*(1-Math.exp(-dt*8))*.135-1.11*dt*dt
        if(lift<0) continue
        const x=m.x+reach*Math.cos(u*6.283)+dt*(m.kind==='ball'?.32:-.24)
        const z=m.z+reach*Math.sin(u*6.283)
        p.setXYZ(i,x,h+lift,z)
        grain.setXY(i++,(.008+.072*r*r)*power,(.052+.41*(1.-r)**6)*Math.exp(-dt*5.9))
      }
    }
    p.needsUpdate=grain.needsUpdate=true
    geo.setDrawRange(0,i)
  }
}
