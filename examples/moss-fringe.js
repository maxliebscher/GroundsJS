// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import { hash4 } from '../src/hash.js'
import { readField } from '../src/material.js'
import { smooth, swellNoise } from '../src/surfaces/base.js'

// Attach trailing shoots to the downhill edge of each pad. The deposit
// supplies the root density. Look downslope to avoid strands on flat stone.
export function fringe(ground, width, reach) {
  const pos=[], rgb=[]
  const lip=meshHeight(ground,width)
  const map=ground.uniforms.gDeposit.value.image
  const samples=readField(ground.uniforms.gDeposit.value)
  const cover=(x,z)=>{
    const col=Math.floor((x/width+.5)*map.width)
    const row=Math.floor((z/width+.5)*map.height)
    return samples[4*(col+row*map.width)]
  }
  for(let i=-135;i<=135;i++){
    const x=i*.007
    for(let j=-80;j<=58;j++){
      const [a,b,c,d]=hash4(i,j,182)
      const z=j*.009+.008*b
      const density=cover(x,z)
      if(density<.24 || density-cover(x,z+.046)<.11) continue
      const root=lip(x,z)
      const drop=root-lip(x,z+.035)
      if(drop<.014) continue
      const wet=smooth(.23,.71,swellNoise(11*x,8*z,574))
      const length=Math.min(drop*1.1,reach*(.25+.75*wet)*(.4+.6*a))
      if(wet+.48*a<.49) continue
      const stems=width>3 ? 2 : 4
      for(let n=0;n<stems;n++){
        const [u,v,w,t]=hash4(i,j,1821+n)
        const height=length*(.32+.67*w)*(.51+.49*wet)
        const count=4+Math.floor(height/.003)
        const anchor=x+.016*(v-.5), base=lip(anchor,z+.005*u)
        let last
        for(let k=0;k<count;k++){
          const f=k/count, theta=k*2.4+t*6
          const px=anchor+.033*(c-.5)*f+.007*Math.sin(f*5+t*6)*f
          const py=base-.002+.009*Math.sin(f*3.14)-height*f*f
          const pz=z+(.024+.019*d)*Math.sin(f*1.91)+.005*u
          const dx=Math.cos(theta),dz=Math.sin(theta)
          const r=.004+.005*u
          if(last){
            pos.push(...last,px,py,pz,px+.0008,py,pz+.0006)
            rgb.push(.058,.034,.01,.025,.032,.006,.064,.043,.009)
          }
          last=[px,py,pz]
          const tone=(1-.69*f)*(.88+.91*t)
          pos.push(px,py-.004,pz,px+.002*dz,py,pz-.002*dx,px+r*dx,py+.005*v,pz+r*dz)
          rgb.push(.014,.019,.004,.046,.069,.009,tone*(.092+.162*d),tone*.224,tone*(.025+.058*c))
        }
      }
    }
  }
  if(!pos.length) return
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geo.computeVertexNormals()
  const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide}))
  mesh.castShadow=mesh.receiveShadow=true
  ground.group.add(mesh)
}

export function meshHeight(ground,width){
  // Match the split of the square study grid, including coarse eye views.
  const grid=ground.mesh.geometry, vertices=grid.attributes.position
  const cells=Math.round(Math.sqrt(grid.index.count/6))
  function lip(x,z){
    const u=T.MathUtils.clamp((x/width+.5)*cells,0,cells), v=T.MathUtils.clamp((z/width+.5)*cells,0,cells)
    const i=Math.min(cells-1,Math.floor(u)), j=Math.min(cells-1,Math.floor(v)), a=u-i, b=v-j
    const k=6*(j*cells+i), index=grid.index.array
    return (1-Math.max(a,b))*vertices.getY(index[k])+
      Math.min(a,b)*vertices.getY(index[k+2])+Math.abs(a-b)*vertices.getY(index[k+(a>b?5:1)])
  }
  return lip
}

// Upright crowns overlap the downhill fringe. Curl their folded leaves
// away from the contact and lean into free space at a ledge.
export function crowns(ground,width,quality){
  const pos=[],rgb=[]
  for(let n=0;n<11;n++){
    const angle=n*2.4,r=.009-.00044*n
    const leaf=(f,w,h)=>[r*f*Math.cos(angle)-w*Math.sin(angle),h,r*f*Math.sin(angle)+w*Math.cos(angle)]
    const root=leaf(.05,0,.001*n-.004),rib=leaf(.59,0,.005+.00062*n)
    const end=leaf(1,0,.006+.00083*n)
    for(const sign of [-1,1]){
      const flank=leaf(.56,.0017*sign,.0038+.00069*n)
      pos.push(...root,...flank,...rib,...rib,...flank,...end)
      for(const gain of [.14,.58,.96,.96,.58,1.63]) rgb.push(gain*.193,gain*.32,gain*.056)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geo.computeVertexNormals()
  const count=quality==='medium'?3900:width>3?7800:12300
  const outer=width>3 ? Math.floor(count*.56) : 0
  const mesh=new T.InstancedMesh(geo,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),count+outer)
  const lip=meshHeight(ground,width),pose=new T.Object3D(),tint=new T.Color()
  const map=ground.uniforms.gDeposit.value.image
  const samples=readField(ground.uniforms.gDeposit.value)
  mesh.count=0
  function plant(i,x,z,c,d,scale){
    const k=Math.floor((z/width+.5)*map.height)*map.width+Math.floor((x/width+.5)*map.width)
    const cover=samples[4*k]
    const skirt=smooth(.06,.45,cover)
    if(cover<.063+.36*c) return
    scale*=.46+.54*skirt
    const [u,v,w]=hash4(i,0,1551)
    const y=lip(x,z)
    const drop=T.MathUtils.clamp((y-lip(x,z+.014))/.016,-1,1)
    const pad=swellNoise(15*x,14*z,452)
    pose.position.set(x,y-.002,z)
    pose.rotation.set(.63*drop+.42*(u-.5),6.28*v,.51*(w-.5))
    pose.scale.setScalar(scale*(.54+.88*d)*(.56+.87*pad))
    pose.updateMatrix()
    mesh.setMatrixAt(mesh.count,pose.matrix)
    mesh.setColorAt(mesh.count++,tint.setRGB(.63+.62*w,.56+.52*pad,.54+.68*c))
  }
  for(let i=0;i<count;i++){
    const [a,b,c,d]=hash4(i,0,1547)
    const x=(a-.5)*(width>3?1.87:.96)
    plant(i,x,.15-.26*x+.14-.88*b,c,d,1)
  }
  // Sample small families only on occupied outlying shelves. Use wider
  // crowns at distance to retain their silhouette across a pixel.
  const limit=mesh.count+outer
  for(let i=0;i<outer*8&&mesh.count<limit;i++){
    const [a,b,c,d]=hash4(i,0,1614)
    const x=(a-.5)*8,z=1.28-6.46*b
    if(Math.hypot(x,z)<.96 || Math.abs(x)>.92*(2.7-z)) continue
    for(let n=0;n<6&&mesh.count<limit;n++){
      const [u,v,w]=hash4(i,n,1653)
      plant(count+i*6+n,x+.085*(u-.5),z+.085*(v-.5),c*.79,w,.87+.58*d)
    }
  }
  mesh.castShadow=width<=3
  mesh.receiveShadow=true
  ground.group.add(mesh)
}
