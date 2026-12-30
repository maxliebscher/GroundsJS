// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { hash4 } from '../src/hash.js'
import { smooth, swellNoise } from '../src/surfaces/base.js'
import { readField } from '../src/material.js'
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three'

// Offset courses, with recessed corners where adjacent blocks meet.
export function nose(x, z) {
  const block = x/(.57-.14*z)+z*3+.32+.043*Math.sin(6*x)
  const gap = Math.abs(block-Math.round(block))
  return z+.023*Math.sin(2.7*x+z*4)+.011*Math.cos(8*x-z)
    +.014*Math.sin(74*Math.floor(block)+z*13)-.035*Math.exp(-32*gap)
}

const halfWidth = 1.08
export function cheek(x,z) {
  return Math.abs(x) - halfWidth + .012*Math.sin(5*z+x) + .008*Math.cos(21*z)
}

export function staircase(x,z,edges) {
  let tread=0
  for(const edge of edges) tread+=.069*(1+Math.tanh((nose(x,edge)-z)*79))
  const side=cheek(x,z)
  const rise=smooth(-.21,1.58,-z)
  const verge=.55*rise+.074*(swellNoise(x*2,z*2,779)-.5)
  // Cross joints divide the coping into pitched blocks. A diagonal
  // chip clips the exposed end, where water collects at the foot.
  const skew=x<0 ? -.042 : .034
  const corner=Math.max(0,.1-side)*.56
  const end=.29+skew-corner+.019*swellNoise(11*x,8*z,644)
  const wall=smooth(-.026,.041,end-z)*smooth(-.16,.035,z+1.88)
  const course=(z+skew+.07*side+.012*Math.sin(13*z))/.57
  const gap=Math.abs(course-Math.round(course))
  const chip=smooth(.03,.17,side)*swellNoise(17*x,15*z,645)
  const coping=.268+.49*rise+.013*Math.sin(42*Math.floor(course)+x)
    -(.017+.028*chip)*Math.exp(-34*gap)-.02*chip
  const bank=verge+wall*(coping-verge)*(1-smooth(.25,.33,side))
  return tread+(bank-tread)*smooth(-.037,.032,side)
}

// Return the exposed edge under each tread. Keep the extra faces below
// the walking surface and reuse its world-space stone and weather fields.
export function stepEdges(ground, width, edges) {
  const pos = [], fronds = [], colors = []
  const image = ground.uniforms.gDeposit.value.image
  const samples = readField(ground.uniforms.gDeposit.value)
  const cover = (x,z) => {
    const col = Math.min(image.width-1,Math.floor((x/width+.5)*image.width))
    const row = Math.max(0,Math.floor((z/width+.5)*image.height))
    return samples[4*(col+row*image.width)]
  }
  const run = Math.min(width,2*halfWidth-.048)
  const segments = Math.ceil(run / .008)
  for (const z of edges) {
    let last, previous
    for (let i = 0; i <= segments; i++) {
      const x = run * (i / segments - .5)
      const front = nose(x,z)
      const lip = front + .039 + .004*Math.sin(13*x) + .002*Math.cos(77*x)
      const y = ground.at(x,front-.048) - .005
      // Drape the apron from moist sites on the upper surface.
      const wet = smooth(.18,.68,cover(x,front-.022))
      const drape = wet*smooth(.17,.69,swellNoise(15*x,11*z,629))
      // Roll a living layer around the nosing, thinning to a dark
      // underside. Sink sparse sections into the stone between curtains.
      const rise=(.012+.014*swellNoise(107*x,z*13,637))*drape-.004
      const roll=[[x,y-.006,front-.039],[x,y+rise,front],
        [x,y+.77*rise,lip-.005],[x,y-.008,lip+rise*.42],
        [x,y-.011-.024*drape,lip-.006]]
      const tint=.28+.64*swellNoise(76*x,z*8,362)
      const palette=[[.034,.046,.006],[.13,.185,.029],[.19,.25,.043],
        [.072,.111,.013],[.017,.022,.005]]
      if(previous && (previous.drape>.15 || drape>.15)) {
        for(let k=1;k<roll.length;k++){
          for(const [section,index] of [[previous,k-1],[previous,k],[null,k-1],
            [null,k-1],[previous,k],[null,k]]){
            fronds.push(...(section?.roll ?? roll)[index])
            for(const c of palette[index]) colors.push(c*(section?.tint ?? tint))
          }
        }
      }
      previous={roll,drape,tint}
      for(let j=0;j<Math.floor(drape*34);j++){
        const [u,v,w,t]=hash4(i,j,931+Math.round(z*100))
        const px=x+.009*(u-.5), py=y+rise*(1-.23*v), pz=front+.039*v
        fronds.push(px,py-.005,pz,px+.003,py,pz+.001,
          px+.013*(w-.5),py+.003+.009*t,pz+.005*v)
        colors.push(.02,.031,.008,.057,.091,.012,.08+.14*t,.12+.17*t,.029)
      }
      for(let j=0;j<Math.floor(drape*13);j++){
        const [u,v,w,t]=hash4(i,j,712+Math.round(z*100))
        const px=x+.012*(u-.5), pz=lip+.006*v, py=y+.008*(w-.5)
        const length=drape*(.018+.056*t)
        const count=3+Math.floor(length/.003)
        for(let k=0;k<count;k++){
          const f=k/count, theta=k*2.4+u*6
          const a=px+(w-.5)*.021*f, b=py-length*f, c=pz+.008*Math.sin(f*2.7)
          const dx=Math.cos(theta), dz=Math.sin(theta)
          const r=.003+.005*v
          fronds.push(a,b+.003,c,a+.002*dz,b-.002,c-.002*dx,a+r*dx,b+.005*w,c+r*dz)
          colors.push(.02,.04,.008,.057,.091,.012,.07+.15*w,.13+.18*w,.024)
        }
      }
      const row = [[x,y,front-.053], [x,y-.002,lip-.009], [x,y-.009,lip],
        [x,y-.036,lip-.003], [x,y-.043,front-.025]]
      if (last) for (let k=1; k<row.length; k++) {
        pos.push(...last[k-1], ...last[k], ...row[k-1], ...row[k-1], ...last[k], ...row[k])
      }
      last = row
    }
  }
  // Project the cap over the inner wall. Follow its wandering face,
  // leaving open joints between blocks and a return in shadow below.
  for(const sign of [-1,1]){
    let last
    const seal=(row,front)=>{
      if(!row) return
      for(let k=2;k<row.length;k++){
        if(front) pos.push(...row[0],...row[k],...row[k-1])
        else pos.push(...row[0],...row[k-1],...row[k])
      }
    }
    const skew=sign<0 ? -.042 : .034
    for(let i=0;i<206;i++){
      const z=-1.83+i*.01
      if(z>.21+skew || Math.abs(z)>=width*.5) continue
      const course=(z+skew+.012*Math.sin(13*z))/.57
      const gap=Math.abs(course-Math.round(course))
      if(gap<.012){seal(last,true);last=null;continue}
      const x=sign*(halfWidth-cheek(sign*halfWidth,z))
      const y=ground.at(x+.084*sign,z)-.009
      const chip=.013*swellNoise(z*26,sign,675)+.024*Math.exp(-21*gap)
      // A detached flake leaves a wedge cut into both bevels.
      const flake=smooth(.55,.79,swellNoise(11*z,sign,678)+.24*(swellNoise(71*z,sign,679)-.5))
      const lip=.042-chip-.021*flake
      const row=[[x+sign*.086,y,z],[x-sign*lip,y-.004-.009*flake,z],
        [x-sign*(lip+.006),y-.014-.012*flake,z],[x-sign*lip,y-.051+chip,z],
        [x+sign*.036,y-.062+chip,z]]
      if(sign>0) row.reverse()
      if(!last) seal(row,false)
      if(last) for(let k=1;k<row.length;k++){
        pos.push(...last[k-1],...row[k-1],...last[k],...last[k],...row[k-1],...row[k])
      }
      last=row
    }
    seal(last,true)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(pos,3))
  geometry.computeVertexNormals()
  const mesh = new Mesh(geometry,ground.mesh.material)
  mesh.castShadow = mesh.receiveShadow = true
  ground.group.add(mesh)
  if(fronds.length){
    const leaves=new BufferGeometry()
    leaves.setAttribute('position',new Float32BufferAttribute(fronds,3))
    leaves.setAttribute('color',new Float32BufferAttribute(colors,3))
    leaves.computeVertexNormals()
    const apron=new Mesh(leaves,new MeshStandardMaterial({vertexColors:true,side:DoubleSide}))
    apron.castShadow=apron.receiveShadow=true
    ground.group.add(apron)
  }
}
