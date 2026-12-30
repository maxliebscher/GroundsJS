// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {CanvasTexture,Matrix4} from 'three'

// Rasterise the same procedural fans that settled on the pavement. A
// displaced outline records the last wet position before the next gust.
export function leafPrints(group,[width,depth]){
  const canvas=document.createElement('canvas'),scale=256
  canvas.width=width*scale
  canvas.height=depth*scale
  const ctx=canvas.getContext('2d')
  ctx.fillRect(0,0,canvas.width,canvas.height)
  const matrix=new Matrix4()
  for(const tile of group.children){
    if(!tile.isLOD) continue
    const mesh=tile.children[0],rim=mesh.geometry.userData.printRim
    if(!rim) continue
    const p=mesh.geometry.attributes.position
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,matrix)
      // LOD positions and mesh offsets cancel in bed coordinates.
      const m=matrix.elements,x=m[12],z=m[14]
      const gust=Math.sin(x*11+z*28)
      if(gust<.34||Math.hypot(m[0],m[2])<.055) continue
      ctx.setTransform(scale*m[0],scale*m[2],scale*m[8],scale*m[10],
        scale*(x+width/2-.022*gust),scale*(z+depth/2+.088*gust))
      ctx.beginPath()
      for(const k of rim) ctx.lineTo(p.getX(k),p.getZ(k))
      ctx.closePath()
      // Dry islands break the transfer inside the outline. Main
      // veins stay darker where the ribs pressed on the paving.
      ctx.fillStyle='rgba(255,255,255,'+(.22+.3*gust)+')'
      ctx.fill()
      ctx.lineWidth=.039
      ctx.strokeStyle='white'
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(-.72,0)
      ctx.lineTo(.41,0)
      // Lobe tips on the six-degree maple margin in forms.js.
      for(const j of [11,20,40,49]){
        const end=rim[j]
        ctx.moveTo(-.16,0)
        ctx.lineTo(p.getX(end),p.getZ(end))
      }
      ctx.stroke()
    }
  }
  const mask=new CanvasTexture(canvas)
  mask.flipY=false
  return mask
}
