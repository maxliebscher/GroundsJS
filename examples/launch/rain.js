// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Splash and sound use the same impact time.
import * as T from 'three'
import {hash4} from '../../src/hash.js'
import {fps,splash} from '../../tools/story.mjs'

export function rain(scene,uniforms) {
  const count=1400, positions=new T.BufferAttribute(new Float32Array(count*6),3)
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',positions)
  const rain=new T.LineSegments(geometry,new T.LineBasicMaterial({
    color:0xcaeeff, opacity:.21, transparent:true, depthWrite:false
  }))
  rain.frustumCulled=false
  const crown=new T.InstancedMesh(new T.IcosahedronGeometry(1,1),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms,
    vertexShader:`
      varying vec3 N,p;
      void main(){
        p=(instanceMatrix*vec4(position,1.)).xyz;
        N=normal;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader:`
      varying vec3 N,p;
      void main(){
        vec3 n=normalize(N), v=normalize(cameraPosition-p);
        float edge=pow(1.-abs(dot(n,v)),1.6);
        float spark=pow(max(0.,dot(normalize(vec3(-.6,.41,.681)),n)),19.);
        vec3 col=mix(vec3(.171,.257,.312),vec3(.99,.756,.288),smoothstep(.2,.8,n.y));
        gl_FragColor=vec4(col+vec3(.55,.684,.867)*edge+spark,.32+.44*edge+.23*spark);
      }
    `
  }),880)
  crown.frustumCulled=false
  scene.add(rain,crown)
  const pose=new T.Object3D()
  const ripples=Array.from({length:8},()=>new T.Vector4())
  uniforms.ripples={value:ripples}
  const drops=Array.from({length:count},(_,i)=>hash4(i,648,38))
  return (q,land)=>{
    const track=q.shot.name==='track'
    const mud=q.shot.name==='mud'
    const wet=mud||q.shot.name==='rain'||q.shot.name==='thaw'||track&&uniforms.wet.value>0
    rain.visible=q.shot.name==='rain'||track&&wet&&uniforms.wear.value<1
    rain.material.opacity=track?.21*uniforms.wet.value*(1-uniforms.wear.value):.21
    crown.visible=wet&&!mud
    if(!wet) return
    for(let i=0;i<count;i++){
      const [u,v,w,r]=drops[i], y=2.7*T.MathUtils.euclideanModulo(w-q.s*(4.08+v)/2.7,1)
      const x=land.mid+(track?4:13)*(u-.5)+.22*y, z=track?3*r-2.85:5.8*(r-.5)
      const length=track?.017+.047*r:.062+.082*r
      positions.setXYZ(i*2,x,y,z)
      positions.setXYZ(i*2+1,x+length*.22,y+length,z)
    }
    positions.needsUpdate=true
    let j=0
    for(let i=0;i<8;i++){
      const e=q.marks.at(-i-1)
      if(!e) {ripples[i].set(0,0,1,0);continue}
      const time=(q.frame-e.frame)/fps, paw=e.kind==='paw'
      ripples[i].set(e.x,e.z,time,paw?.53:1.)
      if(mud||time>.64) continue
      const power=(paw?.64:e.frame===splash?1.22:1)*(q.shot.name==='thaw'?.71:1)
      for(let k=0;k<117*power&&j<880;k++){
        const [u,v,w,r]=hash4(k,e.seed??e.frame,885)
        const t=time-u*.035
        if(t<0) continue
        const reach=(.063+t*(.15+.77*r))*power
        const x=e.x+reach*Math.sin(w*6.283), z=e.z+reach*Math.cos(w*6.283)*.78
        const y=t*(.54+v*1.21)*power-4.9*t*t
        if(y<0) continue
        pose.position.set(x,land.at(x,z)+y,z)
        const radius=(.00056+.0035*u**4)*power
        pose.scale.set(radius,radius*(1.04+2.7*Math.exp(-t*18)),radius)
        pose.rotation.set(Math.sin(6.283*w)*.77,0,-.59*Math.cos(6.283*w))
        pose.updateMatrix()
        crown.setMatrixAt(j++,pose.matrix)
      }
    }
    crown.count=j
    crown.instanceMatrix.needsUpdate=true
  }
}
