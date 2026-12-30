// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import { hash4 } from '../src/hash.js'
import { readField } from '../src/material.js'
import { swellNoise } from '../src/surfaces/base.js'
import { meshHeight } from './moss-fringe.js'

// Fractured blocks and chips rest against the exposed sides of the rift.
export function clinker(ground,size,quality,rift){
  const height=meshHeight(ground,size)
  const geometry=new T.IcosahedronGeometry(1,1)
  const p=geometry.attributes.position
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    const r=.81+.37*swellNoise(3*x+z,2*y,117)
    // Cleave along three intersecting planes, keeping the shared
    // corners coincident across the unindexed crystal faces.
    const u=Math.min(x*r,.62-.25*z)
    const v=Math.min(z*r,.58+.21*x)
    p.setXYZ(i,u,Math.min(y*r,.64+.31*u-.27*v),v)
  }
  geometry.computeVertexNormals()
  const count=quality==='high'?4400:1200
  const mesh=new T.InstancedMesh(geometry,new T.MeshStandardMaterial({
    roughness:.96,map:ground.uniforms.gMineral.value
  }),count)
  mesh.material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 crust=texture2D(map,vMapUv*.41).rgb;
      vec3 grains=texture2D(map,vMapUv*1.72).rgb;
      float pore=smoothstep(.62,.79,grains.r+.24*(crust.g-.5));
      diffuseColor.rgb*=max(.15,.83+1.57*(crust.r-.5)+2.12*(grains.b-.5))*(1.-.84*pore);
      diffuseColor.rgb+=vec3(.036,.012,.007)*smoothstep(.59,.76,crust.b);
    `)
  }
  const pose=new T.Object3D(),color=new T.Color()
  mesh.count=0
  for(let i=0;i<count;i++){
    const [u,v,w,t]=hash4(i,0,414)
    const [a,b,c,d]=hash4(i,0,415)
    const extent=8
    const x=(u-.5)*extent,z=(v-.5)*extent
    if(Math.max(Math.abs(x),Math.abs(z))>size*.5-.19) continue
    const gap=rift(x,z)
    const exposure=Math.exp(-9*Math.abs(gap))
    if(gap>.076 || w>exposure*swellNoise(x*3,z*3,418)*1.62) continue
    const radius=.007+.034*b*b+.123*exposure*d**3
    pose.rotation.set(.7*(a-.5),t*6.28,1.1*(c-.5))
    pose.position.set(x,height(x,z)-radius*.11,z)
    pose.scale.set(radius,radius*(.78+.62*c),radius*(.54+.62*a))
    pose.updateMatrix()
    mesh.setMatrixAt(mesh.count,pose.matrix)
    mesh.setColorAt(mesh.count++,color.setHex(t>.79?0x40312c:0x211f22).multiplyScalar(.64+.92*b))
  }
  mesh.castShadow=mesh.receiveShadow=true
  ground.group.add(mesh)
}

// Short sedges send runners along sheltered pockets beside open rock.
export function sedges(ground,size,quality,rift){
  const pos=[],rgb=[]
  for(let n=0;n<34;n++){
    const [a,b,c,d]=hash4(n,0,622)
    const theta=n*2.4+a,dx=Math.cos(theta),dz=Math.sin(theta)
    const length=.059+.097*b
    const blade=(f,w)=>{
      const r=.014*c+length*f*f*(.31+.46*a)
      return [dx*r-dz*w,length*f*(1.38-f*(.29+.97*a)),dz*r+dx*w]
    }
    for(let i=0;i<3;i++){
      const lo=i/3,hi=(i+1)/3
      const l=.003*(1-lo),h=.003*(1-hi)
      pos.push(...blade(lo,l),...blade(lo,-l),...blade(hi,h))
      if(i<2) pos.push(...blade(lo,-l),...blade(hi,-h),...blade(hi,h))
      for(const f of i===2?[lo,lo,hi]:[lo,lo,hi,lo,hi,hi]){
        const v=.12+.92*f
        rgb.push(v*(.13+.28*d),v*(.22+.14*b),v*.057)
      }
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geo.computeVertexNormals()
  const cap=quality==='low'?110:520
  const mesh=new T.InstancedMesh(geo,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),cap)
  const pose=new T.Object3D(),height=meshHeight(ground,size)
  const span=8
  mesh.count=0
  for(let i=0;i<cap*3;i++){
    const [a,b,c]=hash4(i,0,1610)
    const x=(a-.5)*span,z=(b-.5)*span,edge=rift(x,z)
    if(Math.max(Math.abs(x),Math.abs(z))>size*.5-.19) continue
    if(edge<.021||edge>.32||c+.24>swellNoise(2*x,z,153)) continue
    for(let n=0;n<4&&mesh.count<cap;n++){
      const [u,v,w]=hash4(i,n,1612)
      const px=x+.17*(u-.5),pz=z+.23*(v-.5)
      pose.position.set(px,height(px,pz)-.009,pz)
      pose.rotation.set(0,6*v,.46*(w-.5))
      pose.scale.setScalar(.36+.92*u*u)
      pose.updateMatrix()
      mesh.setMatrixAt(mesh.count++,pose.matrix)
    }
  }
  mesh.castShadow=mesh.receiveShadow=true
  ground.group.add(mesh)
}

// Short, wind-combed filaments catch light along the exposed roll.
// Keep the roots on the rendered triangles even at the edge of a rift.
export function wool(ground,size){
  const pos=[],rgb=[]
  for(let n=0;n<18;n++){
    const [a,b,c,d]=hash4(n,0,4109)
    const x=.032*(a-.5),z=.031*(b-.5),h=.005+.012*c
    const tip=x+.012*d
    pos.push(x-.002,-.004,z,x+.002,-.004,z+.001,tip,h,z+.006*(a-.5))
    rgb.push(.09,.078,.037,.27,.25,.096,.93,.91,.59)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  const mat=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true})
  const mesh=new T.InstancedMesh(geo,mat,9600)
  mesh.count=0
  const lip=meshHeight(ground,size)
  const pose=new T.Object3D(), tint=new T.Color()
  const map=ground.uniforms.gDeposit.value.image
  const samples=readField(ground.uniforms.gDeposit.value)
  const span=size>3 ? 4.1 : 1.15
  const scale=size>3 ? 1 : .58
  for(let i=0;i<24000 && mesh.count<9600;i++){
    const [a,b,c,d]=hash4(i,0,4110)
    const x=span*(a-.5),z=span*(b-.49)
    const k=Math.floor((z/size+.5)*map.height)*map.width+Math.floor((x/size+.5)*map.width)
    if(samples[k*4]<.36+.32*d) continue
    const y=lip(x,z)
    const slope=(lip(x,z+.022)-y)/.022
    const wind=swellNoise(4*x,6*z,142)
    if(Math.abs(slope)>.93 || wind+.47*c+.36*slope<.62) continue
    pose.position.set(x,y-.002,z)
    pose.rotation.set(Math.atan(-slope),1.25*(wind-.5)+.73*(d-.5),0)
    pose.scale.setScalar(scale*(.52+.79*c))
    pose.updateMatrix()
    mesh.setMatrixAt(mesh.count,pose.matrix)
    mesh.setColorAt(mesh.count++,tint.setScalar(.26+.34*wind))
  }
  ground.group.add(mesh)
}
