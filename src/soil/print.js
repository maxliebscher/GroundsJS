// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Wrap transferable projections and prepare a smaller worker stamp set.
// Flatten the actual curled forms once, in their own coordinates. These
// are CPU stencils. Box filtering coverage and pigment together preserves
// the contribution of a 2 mm stem even when a texel spans several cm.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three'
import { raster } from '../litter/support.js'
import { leafRow, soilTissue, span, tissueSide } from './beech.js'
import { channels, surveyData, surveyGrid } from './survey.js'
export {
  compositeSurvey, limitPeaks, mossLeaf, mossTip, press, reconstruction, reflectanceScale,
  reliefScale, restoreDetail, skyLoss, surveyFilter, surveyGrid, underlay
} from './survey.js'

export function soilTexture(name,data,w,h,repeat=false) {
  const map = new DataTexture(data,w,h)
  map.name = name
  if (repeat) map.wrapS = map.wrapT = RepeatWrapping
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

function projection({ kind, shape, fine }) {
  const g = fine ?? shape
  const { position:p, normal:n, uv } = g.attributes
  const tissue = kind==='beech' && soilTissue()
  const side = 192, pixels = side*side
  const x = new Float32Array(p.count), z = new Float32Array(p.count)
  const heights = new Float32Array(pixels).fill(-Infinity)
  const ink = new Float32Array(pixels*channels)
  for (let i=0; i<p.count; i++) {
    x[i] = p.getX(i)*128+95.5
    z[i] = p.getZ(i)*128+95.5
  }
  raster(g,side,side,x,z,(k,i,j,a,b,c,f,t,light)=>{
    const l = 1-f-t
    const y = l*p.getY(a)+f*p.getY(b)+t*p.getY(c)
    if (y<=heights[k]) return
    heights[k] = y
    const ny = l*n.getY(a)+f*n.getY(b)+t*n.getY(c)
    const scale = (ny<0 ? -1 : 1)/Math.max(.45,Math.abs(ny))
    let gain = light*1.12
    if (tissue) {
      const u = l*uv.getX(a)+f*uv.getX(b)+t*uv.getX(c)
      const v = l*uv.getY(a)+f*uv.getY(b)+t*uv.getY(c)
      const q = 4*(8+Math.round(span*u)+tissueSide*(leafRow+Math.round(span*(v-.5))))
      gain *= (.37+1.34*tissue[q]/255+.49*tissue[q+3]/255)*
        (1.08-.66*tissue[q+2]/255)
    }
    const off = k*channels
    ink[off] = gain
    ink[off+1] = scale*(l*n.getX(a)+f*n.getX(b)+t*n.getX(c))
    ink[off+2] = scale*(l*n.getZ(a)+f*n.getZ(b)+t*n.getZ(c))
    ink[off+3] = 1
    ink[off+4] = y
  })
  const mips = [ink]
  for (let size=side; size>=6; size/=2) {
    const next = new Float32Array(size*size*channels/4), last = mips.at(-1), step = size*channels
    let dest = 0
    for (let j=0; j<size; j+=2) for (let i=0; i<size; i+=2) {
      const at = (j*size+i)*channels
      for (let c=at; c<at+channels; c++)
        next[dest++] = (last[c]+last[c+channels]+last[c+step]+last[c+step+channels])*.25
    }
    mips.push(next)
  }
  // Tight bounds for each filtered silhouette. Thin stalks and narrow
  // blades otherwise visit a square of mostly empty texels per imprint.
  mips.bounds = mips.map((ink,level)=>{
    const n = side>>level, scale = 128>>level
    let l = n, r = 0, t = n, b = 0
    for (let j=0; j<n; j++) for (let i=0; i<n; i++) if (ink[channels*(j*n+i)+3]) {
      l = Math.min(l,i); r = Math.max(r,i+1)
      t = Math.min(t,j); b = Math.max(b,j+1)
    }
    return { x:(l+r-n)*.5/scale, z:(t+b-n)*.5/scale, w:(r-l)*.5/scale, h:(b-t)*.5/scale }
  })
  mips.heights = heights
  return mips
}

export function printForms(forms) {
  const stamps = new Map()
  for (const model of forms) if (model.kind!=='moss' && model.kind!=='cushion')
    stamps.set(model,projection(model))
  return stamps
}

// The survey never uses contact heights or the finest stamp levels.
// Keep those arrays, the scene graph and all Three objects on this side.
export function surveyStamps(stamps,size) {
  // Fractional beds fit a whole number of 32-cell blocks, so a very
  // small plot may need finer levels after all.
  const first = size?.some(n=>!Number.isInteger(n)) ? 0 : 2
  const compact = new Map()
  for (const [{kind},levels] of stamps) {
    const mips = {length:levels.length,bounds:levels.bounds}
    for (let i=first; i<levels.length; i++) mips[i] = levels[i]
    compact.set({kind},mips)
  }
  return compact
}

export function surveyTextures(site,data) {
  const {w,h} = site
  const {width,height} = surveyGrid(site)
  const { mean, meanClimate, gain, base, far, climate, bands, drifts } = data
  // Odd-sized climate mip levels depend on the parent lattice. Leave
  // the unused border empty while preserving the original sampler phase.
  const layout = site.window?.meter ? {...site.window.layout,dx:site.dx,dz:site.dz} : site
  function field(bytes) {
    if (layout===site) return bytes
    const padded = new Uint8Array(layout.w*layout.h*4)
    for (let j=0; j<h; j++) {
      const row = (j+(layout.h-h)/2)*layout.w
      padded.set(bytes.subarray(4*j*w,4*(j+1)*w),4*(row+(layout.w-w)/2))
    }
    return padded
  }
  const maps = {
    mean,meanClimate,gain,layout,
    climate:soilTexture('Sun, pore water, moss and sky loss',field(climate),layout.w,layout.h)
  }
  if (base) maps.base = soilTexture('Soil and moss tone',field(base),layout.w,layout.h)
  if (far) {
    maps.far = soilTexture('Projected ground',far,width,height)
    maps.bands = soilTexture('Survey neighbourhood',bands,(w-1)/4,(h-1)/4)
  }
  if (drifts) maps.drifts = soilTexture('Woodland drifts',drifts,width,height)
  return maps
}

export function survey(site,stamps,scan) {
  return surveyTextures(site,surveyData(site,stamps,scan))
}
