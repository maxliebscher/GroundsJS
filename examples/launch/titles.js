// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import {ease,fps,packBeats,roadCount} from '../../tools/story.mjs'

// Wait for the bundled font to avoid capturing fallback text.
const family='Inter Tight'
export const letterSpacing=-.02
const em=512
const capRatio=1490/2048
let loaded
export function loadType() {
  return loaded??=openType()
}
async function openType() {
  const url=new URL('./type/InterTight.ttf',import.meta.url)
  try {
    const face=new FontFace(family,'url("'+url.href+'") format("truetype")',{weight:'100 900'})
    await face.load()
    document.fonts.add(face)
    for(const weight of [600,800]) {
      const faces=await document.fonts.load(weight+' 32px "'+family+'"','GroundsJS')
      if(!faces.includes(face)) throw Error('Weight '+weight+' unavailable')
    }
  } catch(error) {
    throw Error('Cannot load Inter Tight from '+url.href+'. '+error.message,{cause:error})
  }
}

// Set the individual ink boxes at display size. A physical ridge must
// survive between adjoining bowls even where the side bearings are tiny.
export function typeset(text,measure,spacing=letterSpacing) {
  let pen=0,right=0
  const glyphs=[]
  for(const glyph of text) {
    const box=measure(glyph)
    const x=glyphs.length?Math.max(pen,right+em*.025+box.actualBoundingBoxLeft):box.actualBoundingBoxLeft
    glyphs.push({glyph,x})
    right=x+box.actualBoundingBoxRight
    pen=x+box.width+spacing*em
  }
  return {glyphs,width:right}
}

export const snowDie={width:4096,height:768,inset:48,baseline:684}

// One distance channel per impression. The bevel and the bed are sampled
// from this same contour in both the displacement and lighting passes.
export function dies(words,width,height,cap,aspect=1) {
  const tile=document.createElement('canvas')
  tile.width=width
  tile.height=height
  const c=tile.getContext('2d',{willReadFrequently:true})
  const size=width*height
  const channels=words.length===1?1:4
  const data=new Uint8Array(size*channels)
  c.font='800 '+em+'px "'+family+'"'
  c.fontKerning='none'
  c.textAlign='left'
  const dist=new Float32Array(size)
  for(const [ch,word] of words.entries()){
    const run=typeset(word,g=>c.measureText(g))
    const scale=cap?cap/(em*capRatio):(width-2*snowDie.inset)/run.width
    const left=(width-run.width*scale*aspect)/2
    c.resetTransform()
    c.clearRect(0,0,width,height)
    c.setTransform(scale*aspect,0,0,scale,left,cap?(height+cap)/2:snowDie.baseline)
    for(const {glyph,x} of run.glyphs)c.fillText(glyph,x,0)
    const alpha=c.getImageData(0,0,width,height).data
    // A two-pass chamfer distance transform, truncated at 32 texels.
    for(let i=0;i<size;i++){
      const a=alpha[4*i+3]
      const edge=(a>127)!==(alpha[4*i-1]>127)||(a>127)!==(alpha[4*(i-width)+3]>127)
      dist[i]=edge||a>0&&a<255?Math.abs(a/255-.5):32
    }
    for(const dir of [1,-1]){
      const row=dir*width
      for(let i=dir===1?width+1:size-width-2;i>width&&i<size-width-1;i+=dir){
        dist[i]=Math.min(dist[i],1+dist[i-dir],1+dist[i-row],
          Math.SQRT2+Math.min(dist[i-row-1],dist[i-row+1]))
      }
    }
    for(let i=0;i<size;i++){
      data[i*channels+ch]=Math.round(127.5+(alpha[i*4+3]>127?1:-1)*dist[i]*127.5/32)
    }
  }
  const map=new T.DataTexture(data,width,height,channels===1?T.RedFormat:T.RGBAFormat)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

export function titles(canvas) {
  const c=canvas.getContext('2d')
  return ({s,shot})=>{
    c.setTransform(canvas.width/1920,0,0,canvas.height/1080,0,0)
    c.clearRect(0,0,1920,1080)
    const pack=shot.name==='pack', f=s*fps
    if(!pack||f<packBeats.overhead){
      c.save()
      if(pack)c.globalAlpha=1-ease(packBeats.rise,packBeats.overhead,f)
      const edge=c.createRadialGradient(960,511,250,960,511,1230)
      edge.addColorStop(0,'#1c130900')
      edge.addColorStop(1,'#0e172439')
      c.fillStyle=edge
      c.fillRect(0,0,1920,1080)
      c.restore()
    }
    if(!pack||f<=packBeats.fade)return
    c.save()
    const fade=ease(packBeats.fade,packBeats.clear,f),size=26/capRatio
    const baseline=984+8*(1-fade)
    c.globalAlpha=fade
    c.fillStyle='#0a2441'
    c.font='600 '+size+'px "'+family+'"'
    c.letterSpacing=-.01*size+'px'
    c.textAlign='left'
    c.fillText(roadCount.word+' for Three.js',96,baseline)
    c.textAlign='right'
    c.fillText('github.com/maxliebscher/GroundsJS',1824,baseline)
    c.restore()
  }
}
