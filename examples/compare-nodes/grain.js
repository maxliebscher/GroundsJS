// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Readback experiment only. Excluded from the timed path and the library.
import { Matrix3, Matrix4 } from 'three'

const linear=Float32Array.from({ length: 256 }, (_,i) =>
  i<=10 ? i/3294.6 : ((i/255+.055)/1.055)**2.4)
const encode=x=>255*(x<=.0031308 ? 12.92*x : 1.055*x**(1/2.4)-.055)

// Box-filter a high-resolution crop in linear light. Return the number of
// clipped source pixels so the display measurement cannot be mistaken for HDR.
export function resolveCrop(bytes,w,h,scale,out,display) {
  let clipped=0
  if (bytes.length!==4*w*h*scale*scale || out.length!==w*h) throw new RangeError('Wrong crop size')
  const weight=1/(scale*scale)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let r=0, g=0, b=0
    for(let j=0;j<scale;j++)for(let i=0;i<scale;i++){
      const k=4*((y*scale+j)*w*scale+x*scale+i)
      if(bytes[k]===255 || bytes[k+1]===255 || bytes[k+2]===255)clipped++
      r+=linear[bytes[k]]
      g+=linear[bytes[k+1]]
      b+=linear[bytes[k+2]]
    }
    const p=y*w+x
    out[p]=weight*(.2126*r+.7152*g+.0722*b)
    if(display){
      display[4*p]=encode(r*weight)
      display[4*p+1]=encode(g*weight)
      display[4*p+2]=encode(b*weight)
      display[4*p+3]=255
    }
  }
  return clipped
}

// Map the plane y = slope * x to pixel centres. Both draw paths have identical
// XY clip conventions. Only the depth coordinate differs.
export function bedProjection(camera,w,h,x,y,slope=0) {
  const e=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).elements
  for(let i=0;i<4;i++)e[i]+=slope*e[i+4]
  const u=w/2-x-.5, v=h/2-y-.5
  return new Matrix3().set(
    w*.5*e[0]+u*e[3],w*.5*e[8]+u*e[11],w*.5*e[12]+u*e[15],
    v*e[3]-h*.5*e[1],v*e[11]-h*.5*e[9],v*e[15]-h*.5*e[13],
    e[3],e[11],e[15])
}

export function reprojectionError(previous,current,w,h,toPrevious) {
  let sum=0,count=0
  const m=toPrevious.elements
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const q=m[2]*x+m[5]*y+m[8]
    const u=(m[0]*x+m[3]*y+m[6])/q, v=(m[1]*x+m[4]*y+m[7])/q
    if(!(u>=0 && v>=0 && u<w-1 && v<h-1))continue
    const a=Math.floor(u), b=Math.floor(v), k=b*w+a, du=u-a, dv=v-b
    const top=previous[k]+du*(previous[k+1]-previous[k])
    const bottom=previous[k+w]+du*(previous[k+w+1]-previous[k+w])
    const error=current[y*w+x]-(top+dv*(bottom-top))
    sum+=error*error
    count++
  }
  if(!count || !Number.isFinite(sum))throw new Error('Empty motion overlap')
  return { sum, count }
}

export function grainCheck(pixels,view,steps,paired = true) {
  const width=pixels.canvas.width, height=pixels.canvas.height, w=width/4, h=height/4
  const x=(width-w)/2, y=({ Walk: 468, Close: 285, Far: 628 })[view]-h/2
  const sheet=document.createElement('canvas'), frames=12
  sheet.width=4*w
  const rows=paired?3:2
  sheet.height=2*rows*(h+26)
  const ctx=sheet.getContext('2d')
  ctx.fillStyle='#17191b'
  ctx.fillRect(0,0,sheet.width,sheet.height)
  ctx.font='15px monospace'
  ctx.fillStyle='#ece4cd'
  const display=ctx.createImageData(w,h)
  const stats={ frames, crop: { x,y,w,h }, classic: {}, nodes: {} }
  const reference=Array.from({length:paired?frames:1},()=>new Float32Array(w*h))
  function record(side,enabled,renderer,fixture) {
    const { camera,scene,pose }=fixture
    const name=side?'nodes':'classic', row=stats[name]
    let previous=new Float32Array(w*h), current=new Float32Array(w*h)
    let last, sum=0,count=0, energy=0, total=0, clips=0, referenceClips=0
    const show=(j,type,label)=>{
      const left=w*(j/3), top=(side*rows+type)*(h+26)
      ctx.fillText(name+'   '+label+'   '+view+'   frame '+(j+1),left+8,top+18)
      ctx.putImageData(display,left,top+26)
    }
    for(let j=0;j<frames;j++){
      const ref=reference[paired?j:0]
      pose(.5+(j-(frames-1)/2)/steps)
      const now=bedProjection(camera,width,height,x,y,fixture.slope)
      const print=j%3===0
      renderer.render(scene,camera)
      pixels.drawImage(renderer.domElement,0,0)
      clips+=resolveCrop(pixels.getImageData(x,y,w,h).data,w,h,1,current,print && display.data)
      if(print)show(j,enabled,paired?(enabled?'filtered':'off'):'native')
      if(!enabled){
        try {
          camera.setViewOffset(width*4,height*4,x*4,y*4,width,height)
          renderer.render(scene,camera)
          pixels.drawImage(renderer.domElement,0,0)
          referenceClips+=resolveCrop(pixels.getImageData(0,0,width,height).data,w,h,4,ref,print && display.data)
          if(print)show(j,rows-1,'4x reference')
        } finally { camera.clearViewOffset() }
      }
      for(let k=0;k<current.length;k++){
        energy+=current[k]
        total+=ref[k]
        current[k]-=ref[k]
      }
      if(last){
        const e=reprojectionError(previous,current,w,h,last.multiply(now.clone().invert()))
        sum+=e.sum
        count+=e.count
      }
      last=now
      const swap=current
      current=previous
      previous=swap
    }
    if(!(total>0 && energy>0))throw new Error('Empty grain reference')
    const result={ rms: Math.sqrt(sum/count), samples: count, meanRatio: energy/total, clipped: clips/(w*h*frames) }
    if(enabled){
      row.on=result
      row.temporalRatio=row.off.rms>0 ? row.on.rms/row.off.rms : null
    } else {
      row[paired?'off':'native']=result
      row.referenceClipped=referenceClips/(16*w*h*frames)
    }
  }
  return { record, stats, image: () => sheet.toDataURL('image/png') }
}
