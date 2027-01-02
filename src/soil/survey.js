// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// CPU projection used directly and in the module worker. The output
// contains only plain scalars and arrays. Texture creation stays on the page.
import { clamp, mix, smooth } from '../surfaces/base.js'

export const reflectanceScale = 384
export const reliefScale = .032 // metres per unit of filtered height
export const channels = 5 // premultiplied pigment, slopes, coverage and local Y

// Coordinates below are texel centres. A border lets pieces and their
// contact shadows cross from one page into the next, including at a wrap.
export function press(stamps,width,height,x0,z0,rx,rz,detail,crowns,coverageOnly=false) {
  const color = new Uint8ClampedArray(width*height*(coverageOnly ? 1 : 4))
  const slope = detail && new Float32Array(width*height*3)
  function stamp(item) {
    const { model, cx,cz,dx,dz,breadth,length,curl,rgb } = item
    const mips = stamps.get(model)
    if (!mips) return
    const size = length*Math.max(rx,rz)
    const level = clamp(Math.floor(Math.log2(128/size)+.20),0,mips.length-1)
    const ink = mips[level], stride = 192 >> level, texels = 128 >> level
    const u = (cx-x0)*rx-.5, v = (cz-z0)*rz-.5
    const c = dx/length, s = dz/length, a = texels/length, b = texels/breadth
    const box = mips.bounds[level]
    const x = u+(box.x*dx-box.z*breadth*s)*rx, z = v+(box.x*dz+box.z*breadth*c)*rz
    const ex = (box.w*Math.abs(dx)+box.h*breadth*Math.abs(s))*rx
    const ez = (box.w*Math.abs(dz)+box.h*breadth*Math.abs(c))*rz
    const left = Math.max(0,Math.ceil(x-ex)), right = Math.min(width-1,Math.floor(x+ex))
    const top = Math.max(0,Math.ceil(z-ez)), bottom = Math.min(height-1,Math.floor(z+ez))
    const rise = item.kind==='beech' ? .001+(item.layer ?? item.band)*.0021 : .0006
    // Narrow upright blades leave contact shade at the crown. Treating
    // their tips as solid walls between adjacent soil texels makes a dark
    // halo that vanishes when the print minifies.
    const upright = item.kind==='grass' || item.kind==='clover' || item.kind==='herb' ||
      item.kind==='tillers' || item.kind==='panicle'
    const relief = upright ? .008 : length*curl
    const elevation = crowns && upright ? length*curl*255/.18 : 0
    const lx = c*a/rx, lz = s*a/rz, mx = -s*b/rx, mz = c*b/rz
    const scale = reflectanceScale*(1-.15*item.age)
    for (let j=top; j<=bottom; j++) for (let i=left; i<=right; i++) {
      const l = Math.floor((i-u)*lx+(j-v)*lz+stride*.5)
      const m = Math.floor((i-u)*mx+(j-v)*mz+stride*.5)
      if (l<0 || l>=stride || m<0 || m>=stride) continue
      const q = (m*stride+l)*channels, opacity = ink[q+3]
      if (!opacity) continue
      const k = j*width+i, p = 4*k, f = 1-opacity
      if (coverageOnly) {
        color[k] = color[k]*f+255*opacity
        continue
      }
      const gain = ink[q]*scale
      color[p] = color[p]*f+gain*rgb[0]
      color[p+1] = color[p+1]*f+gain*rgb[1]
      color[p+2] = color[p+2]*f+gain*rgb[2]
      color[p+3] = color[p+3]*f+255*opacity
      if (elevation) crowns[k] = crowns[k]*f+elevation*ink[q+4]
      if (slope) {
        const sx = ink[q+1]*curl, sz = ink[q+2]*curl*length/breadth
        slope[3*k] = slope[3*k]*f+c*sx-s*sz
        slope[3*k+1] = slope[3*k+1]*f+s*sx+c*sz
        const height = opacity*rise+ink[q+4]*relief
        slope[3*k+2] = slope[3*k+2]*f+clamp(height/reliefScale,0,opacity)
      }
    }
  }
  return { stamp, color, slope }
}

// Opposite horizon samples cancel on a tilted plane. Measure the loss
// of sky between high banks, first across individual imprints, then at
// root scale. Keep this in the GPU climate field, away from the dry RGB.
export function skyLoss(site,coverage,crowns) {
  const {w,h,dx,dz,climate,heights,wood} = site
  const field = climate.slice(), top = new Float32Array(w*h)
  for (let k=0; k<top.length; k++) {
    const cover = coverage[4*k+3]/255
    const pile = wood ? .008+.014*climate[4*k+3]/255 : .007
    top[k] = heights[k]+cover*pile+(crowns ? crowns[k] : 0)
  }
  function horizon(k,stride,step) {
    const rise = .5*(top[k-stride]+top[k+stride])-top[k]
    return Math.max(0,rise)/(step+Math.abs(rise))
  }
  for (let j=0,k=0; j<h; j++) for (let i=0; i<w; i++,k++) {
    const x = Math.min(i,w-1-i), z = Math.min(j,h-1-j)
    const fine = (x ? horizon(k,1,dx) : 0)+(z ? horizon(k,w,dz) : 0)
    const broad = (x>=5 ? horizon(k,5,5*dx) : 0)+(z>=5 ? horizon(k,5*w,5*dz) : 0)
    field[4*k+3] = 255*clamp(.65*fine+.52*broad,0,.53)
  }
  return field
}

// The near shader resolves the boundary between two pigments. At survey
// scale use the fractional coverage of the miniature shoots instead.
export const mossLeaf = [.088,.111,.022], mossTip = [.053,.063,.008]
export function underlay(site,base) {
  const mixed = new Uint8ClampedArray(base.length)
  for (let p=0; p<base.length; p+=4) {
    const mask = site.climate[p+2]/255, tone = site.drought ? .5 : base[p+3]/255
    for (let c=0; c<3; c++) {
      const mat = mossLeaf[c]*(.38+.96*tone)+mossTip[c]*smooth(.47,.84,tone)
      mixed[p+c] = mix(base[p+c],mat*reflectanceScale,mask)
    }
  }
  return mixed
}

// Restore short wavelengths lost when averaging blades into the two
// coarser prints. The meadow uses a softer diagonal response to avoid
// crosshatching on narrow stems. Both stencils cancel smooth ramps.
function detail(above,row,below,k,wood) {
  const axial = above[k]+below[k]+row[k-4]+row[k+4]
  const corners = above[k-4]+above[k+4]+below[k-4]+below[k+4]
  return wood ? row[k]-.5625*axial+.3125*corners : row[k]-.225*axial-.025*corners
}

export function restoreDetail(site,data,width,height,mean) {
  const page = !mean
  // Calibrated against the 320 texel/m print, in linear RGB. Old broad
  // leaves lose less energy than a thin piece of cut grass.
  const amount = page ? (site.wood ? (site.autumn ? .205 : .35) : site.long ? .425 : .39) :
    site.wood ? (site.autumn ? .38 : .68) : site.long ? 1.42 : 1.25
  // A page is premultiplied. Remove the coverage edge of its typical
  // substrate to avoid a bright keyline. Leave the actual area untouched.
  const balance = site.long ? [.123,.136,.16] : [.104,.130,.183]
  const bed = page && (site.wood ? [.079,.044,.022] : [.063,.035,.019])
  const stride = 4*width
  let above = data.slice(0,stride), row = data.slice(stride,2*stride)
  let below = new Uint8ClampedArray(stride)
  for (let j=1; j<height-1; j++) {
    const start = j*stride
    below.set(data.subarray(start+stride,start+2*stride))
    for (let k=4; k<stride-4; k+=4) {
      if (page && !row[k+3]) continue
      const coverage = page ? detail(above,row,below,k+3,site.wood)*reflectanceScale/255 : 0
      for (let c=0; c<3; c++) {
        const residual = detail(above,row,below,k+c,site.wood)-(page ? coverage*bed[c] : 0)
        // Keep the low-frequency brightness of the grass banks stable.
        const level = page || site.wood ? 0 : balance[c]*(mean[c]-row[k+c])
        const value = row[k+c]+amount*(residual+level)
        data[start+k+c] = page ? Math.min(value,row[k+3]) : value
      }
    }
    const tmp = above
    above = row; row = below; below = tmp
  }
}

// Estimate the variance lost to bilinear reconstruction. For a square of
// four samples integrate the squared bilinear polynomial over [0,1]².
// The coefficients of the squares, adjacent products and opposite products
// are 1/9, 1/9 and 1/18 respectively. A sparse pass is enough on large beds.
export function reconstruction(data,w,h) {
  const sum = [0,0,0], squares = [0,0,0], filtered = [0,0,0]
  const step = Math.max(1,Math.floor(Math.sqrt(w*h)/384))
  let count = 0
  for (let j=0; j<h-1; j+=step) for (let i=0; i<w-1; i+=step) {
    count++
    for (let c=0; c<3; c++) {
      const k = (j*w+i)*4+c
      const a = data[k], b = data[k+4], d = data[k+4*w], e = data[k+4*w+4]
      const q = a*a+b*b+d*d+e*e
      sum[c]+=(a+b+d+e)/4
      squares[c]+=q/4
      filtered[c]+=(q+(a+e)*(b+d)+.5*(a*e+b*d))/9
    }
  }
  return sum.map((s,c)=>{
    const dc = s*s/count
    return filtered[c]-dc>.001*count ? clamp(Math.sqrt((squares[c]-dc)/(filtered[c]-dc)),1,1.5) : 1
  })
}

// A single bright or dark texel can blink when the camera crosses its
// centre. Bound only reversals along a row or column, leaving ramps and
// steps intact. Work in approximate display light, then mix the original
// linear RGB neighbours. Three rows keep the result independent of scan
// direction without another survey-sized allocation.
export function limitPeaks(data,width,height) {
  const stride = 4*width
  function read(row,j) {
    for (let k=0,p=j*stride; k<stride; k+=4,p+=4) {
      row[k] = data[p]
      row[k+1] = data[p+1]
      row[k+2] = data[p+2]
      row[k+3] = Math.sqrt(.2126*row[k]+.7152*row[k+1]+.0722*row[k+2])
    }
  }
  let a = new Float32Array(stride), b = new Float32Array(stride), c = new Float32Array(stride)
  read(a,0)
  read(b,1)
  for (let j=1; j<height-1; j++) {
    read(c,j+1)
    for (let k=4; k<stride-4; k+=4) {
      const l = b[k-1], r = b[k+7], t = a[k+3], d = c[k+3], y = b[k+3]
      const low = Math.max(Math.min(l,r),Math.min(t,d))-2.15
      const high = Math.min(Math.max(l,r),Math.max(t,d))+2.9
      if (y>=low && y<=high) continue
      const dark = y<low, goal = dark ? low : high
      const vertical = dark ? Math.min(t,d)>Math.min(l,r) : Math.max(t,d)<Math.max(l,r)
      const sum = vertical ? t*t+d*d : l*l+r*r
      const weight = (goal*goal-y*y)/(sum-2*y*y)
      for (let p=k; p<k+3; p++) {
        const pair = vertical ? a[p]+c[p] : b[p-4]+b[p+4]
        data[j*stride+p] = b[p]+weight*(pair-2*b[p])
      }
    }
    const previous = a
    a = b; b = c; c = previous
  }
}

// Average the same upright imprints that occlude the soil. Samples in
// this field are millimetres above the earth on a 12.5 cm lattice. The
// height of the visible tips exceeds the area-weighted stem height.
function canopyHeights({w,h,long},crowns) {
  const nx = (w-1)/4+1, nz = (h-1)/4+1
  const top = new Uint8ClampedArray(nx*nz)
  for (let j=0,k=0; j<nz; j++) for (let i=0; i<nx; i++,k++) {
    let y = 0
    for (let v=-2; v<=2; v++) {
      const row = clamp(4*j+v,0,h-1)*w
      let line = 0
      for (let u=-2; u<=2; u++) line+=crowns[row+clamp(4*i+u,0,w-1)]*(3-Math.abs(u))
      y+=line*(3-Math.abs(v))
    }
    top[k] = Math.min(long ? 220 : 48,y/81*(long ? 3400 : 2800))
  }
  return new Uint8Array(top.buffer)
}

// Build a low-pass reference from the actual projected leaves and stems.
// The grid has 8 samples/m. A separable 1–2–1 tent spans three cells.
// Alpha scales the residual so an entire dark bank cannot mask the
// smaller shapes lying across it. Everything is fixed in ground space.
function surveyBands(site,data,width,mean,canopy) {
  const {w,h,x0,z0,dx,dz,wood,long,autumn} = site
  const nx = (w-1)/4, nz = (h-1)/4
  const side = width/nx
  const low = new Float32Array(nx*nz*4)
  const map = new Uint8ClampedArray(low.length)
  const point = {}
  for (let j=0,k=0; j<nz; j++) for (let i=0; i<nx; i++,k+=4) {
    const l = i*side, r = l+side, t = j*side, b = t+side
    let red = 0, green = 0, blue = 0
    for (let z=t; z<b; z++) for (let p=(z*width+l)*4; p<(z*width+r)*4; p+=4) {
      red+=data[p]; green+=data[p+1]; blue+=data[p+2]
    }
    const n = (r-l)*(b-t)
    low[k] = red/n
    low[k+1] = green/n
    low[k+2] = blue/n
  }
  const lum = (r,g,b)=>.2126*r+.7152*g+.0722*b
  const grey = lum(...mean)*reflectanceScale
  // Grass has very little blue. Carry each output channel's rounding
  // error to the next sample to preserve the integrated stand colour.
  const carry = [0,0,0]
  const compress = wood ? (autumn ? .55 : .69) : long ? .99 : 1.08
  for (let j=0,k=0; j<nz; j++) for (let i=0; i<nx; i++,k+=4) {
    const step = 4*nx
    const a = i ? -4 : 0, b = i+1<nx ? 4 : 0
    const t = j ? -step : 0, d = j+1<nz ? step : 0
    const row = p=>low[p+a]+2*low[p]+low[p+b]
    for (let c=0; c<3; c++) {
      const p = k+c
      const value = (row(p+t)+2*row(p)+row(p+d))/16+carry[c]
      map[p] = value
      if (!wood) carry[c] = value-map[p]
    }
    low[k+3] = lum(map[k],map[k+1],map[k+2])
  }
  // Estimate exposure over a wider patch than the local colour. This
  // leaves the variation among adjacent hummocks and 20–50 cm drifts.
  const light = (i,j)=>low[4*(clamp(j,0,nz-1)*nx+clamp(i,0,nx-1))+3]
  for (let j=0,k=0; j<nz; j++) for (let i=0; i<nx; i++,k+=4) {
    const wide = .25*(light(i-2,j)+light(i+2,j)+light(i,j-2)+light(i,j+2))
    const y = mix(low[k+3],wide,wood ? .23 : .54)
    let gain = clamp(1+compress*(grey/Math.max(7,y)-1),.59,1.65)
    const x = x0+(4*i+2)*dx, z = z0+(4*j+2)*dz
    site.read(x,z,point)
    if (wood) {
      // Accumulated leaves carry a lighter rim just outside the darker
      // exposed wood. Keep the centre of a stone or moss cushion distinct.
      gain*=1+.32*(point.trap-.47*point.hollow)-.29*point.root-.19*point.rock-.14*point.moss
    } else if (long) {
      // Only the backs of flattened stems brighten the footpath.
      // Let the individual projected plants carry the stand colour.
      gain*=1+.31*point.trail
    } else {
      // A single, broad change in reflectance follows the direction
      // of the bent blades. The cut swath has no wheel-edge highlight.
      gain*=1+.091*point.lay+.044*(point.species-.5)+.036*(point.cured-.24)
    }
    if (canopy) {
      // Occlusion in hollows between neighbouring groups of stems.
      // Compare heights locally so a broad damp stand keeps its colour.
      const stride = nx+1
      const meanHeight = (x,z)=>{
        const id = clamp(z,0,nz-1)*stride+clamp(x,0,nx-1)
        return .25*(canopy[id]+canopy[id+1]+canopy[id+stride]+canopy[id+stride+1])
      }
      const top = meanHeight(i,j)
      const neighbours = .25*(meanHeight(i-2,j)+meanHeight(i+2,j)+meanHeight(i,j-2)+meanHeight(i,j+2))
      const rim = (top-neighbours)*(long ? .005 : .012)
      const light = (top-(long ? 120 : 29))*(long ? .0012 : .0019)
      // A trail is already flattened in the stem print. Give the
      // exposed straw only the shade of stems still above it.
      gain*=1+clamp(rim+light,-.17,.12)*(long ? 1-.74*point.trail : 1)
    }
    map[k+3] = 128*gain
  }
  return new Uint8Array(map.buffer)
}

// Gradients in screen pixels. Leave the footprint above one pixel
// at 30 m and 1440 lines, even when boosting leaf-scale contrast.
export function surveyFilter(site) {
  if (site.autumn) return { fine:1.28, detail:.07, sky:4 }
  if (site.wood) return { fine:1.34, detail:.465, sky:4 }
  // Combined absorption and shading by the tall blades above the print.
  // Fit in linear light to the eye photograph averaged over a far pixel.
  if (site.long) return { fine:1.48, detail:.19, sky:4, transmission:[.797,.857,.505] }
  return { fine:1.36, detail:.22, sky:4 }
}

// The colour pixels lie inside the bed, while the climate samples
// include the boundary vertices. Integrate the box centred on each
// vertex. With three pixels per interval the outer samples count half.
function coverageAtVertices(site,factor,color,blades,field,crowns) {
  const {w,h} = site, width = (w-1)*factor, height = (h-1)*factor
  const stride = color.length/(width*height)
  const r = Math.ceil(factor*.5)
  for (let j=0,k=0; j<h; j++) for (let i=0; i<w; i++,k++) {
    let area = 0, cover = 0, crown = 0
    for (let v=-r; v<r; v++) {
      const y = j*factor+v
      if (y<0 || y>=height) continue
      const weight = factor===3 && (v===-2 || v===1) ? .5 : 1
      for (let u=-r; u<r; u++) {
        const x = i*factor+u
        if (x<0 || x>=width) continue
        const p = y*width+x, a = factor===3 && (u===-2 || u===1) ? .5*weight : weight
        area+=a
        cover+=a*color[stride*(p+1)-1]
        if (blades) crown+=a*blades[p]
      }
    }
    field[4*k+3] = cover/area
    if (crowns) crowns[k] = .18*crown/(255*area)
  }
}

export function surveyGrid({ w,h }) {
  // The 26-degree nadir lens resolves 104 px/m at 30 m and 1440 lines.
  // Keep the 36 m bed at 96 texels/m. Larger beds step down to 64
  // texels/m if the projection would exceed 4096 on either side.
  const factor = 3*Math.max(w-1,h-1)<=4096 ? 3 : 2
  // No half-cell guard band. The first five mip levels always halve
  // evenly, with no change of sampling phase across an odd-sized map.
  const width = (w-1)*factor, height = (h-1)*factor
  return {factor,width,height}
}

// Match each stamp to the bilinear substrate at its pixel centre. The
// distant woodland underlay also supplies a local gain in its last byte.
export function compositeSurvey({w,h},factor,color,base,hasGain=false) {
  const sums = [0,0,0], width = (w-1)*factor
  const read = (p,x,z)=>{
    const row = p+4*w
    return mix(mix(base[p],base[p+4],x),mix(base[row],base[row+4],x),z)
  }
  for (let j=0; j<h-1; j++) for (let i=0; i<w-1; i++) {
    const k = 4*(j*w+i)
    for (let v=0; v<factor; v++) for (let u=0; u<factor; u++) {
      const p = ((j*factor+v)*width+i*factor+u)*4
      const x = (u+.5)/factor, z = (v+.5)/factor
      const gap = 1-color[p+3]/255
      const gain = hasGain ? read(k+3,x,z)/128 : 1
      for (let c=0; c<3; c++) {
        color[p+c] = gain*(color[p+c]+gap*read(k+c,x,z))
        sums[c]+=color[p+c]
      }
    }
  }
  return sums
}

export function surveyData(site,stamps,scan) {
  const {w,h,dx,dz,x0,x1,z0,z1,climate,ground,wood} = site
  const {factor,width,height} = surveyGrid(site)
  // Integrate upright foliage separately from the contact of fallen
  // material. Only its obstruction of the sky remains in the GPU field.
  const blades = wood ? null : new Uint8ClampedArray(width*height)
  const crowns = wood ? null : new Float32Array(w*h)
  const overhead = site.window?.view==='far'
  const meter = site.window?.meter
  // At altitude only the shelter field needs the regular footprint.
  // The second projection supplies all visible woodland pigment.
  const coverageOnly = !!(overhead && wood && meter && site.fall)
  const { color,stamp } = press(stamps,width,height,x0,z0,factor/dx,factor/dz,false,blades,coverageOnly)
  scan(x0,z0,x1,z1,stamp,{fines:false})
  const base = new Uint8ClampedArray(w*h*4)
  if (coverageOnly) {
    coverageAtVertices(site,factor,color,null,base,null)
    return {mean:meter.mean,meanClimate:meter.meanClimate,gain:meter.gain,climate:skyLoss(site,base)}
  }
  const mean = [0,0,0]
  const organic = wood ? [.079,.044,.022] : [.063,.035,.019]
  const bark = [.129,.086,.055], stone = [.135,.117,.093]
  for (let p=0; p<base.length; p+=4) {
    const wet = climate[p+1]/255
    const root = ground[p]/255, rock = ground[p+1]/255
    const hollow = ground[p+2]/255, tone = ground[p+3]/255
    const dry = (.49+.97*tone+.21*(1-wet))*(1-.25*hollow)
    for (let c=0; c<3; c++) {
      const bed = mix(mix(organic[c]*dry,bark[c]*(tone*1.14+.43),root),stone[c]*(tone*.69+.61),rock)
      base[p+c] = reflectanceScale*bed
    }
    base[p+3] = site.drought ? 255*Math.max(rock,root) : ground[p+3]
  }
  const mixed = underlay(site,base)
  const pivot = compositeSurvey(site,factor,color,mixed)
  coverageAtVertices(site,factor,color,blades,mixed,crowns)
  restoreDetail(site,color,width,height,pivot.map(v=>v/(width*height)))
  limitPeaks(color,width,height)
  for (let p=0; p<color.length; p+=4) {
    mean[0]+=color[p]; mean[1]+=color[p+1]; mean[2]+=color[p+2]
  }
  const average = meter?.mean ?? mean.map(v=>v/(width*height*reflectanceScale))
  const sky = skyLoss(site,mixed,crowns), totals = [0,0,0,0]
  for (let k=0; k<sky.length; k+=4) for (let c=0; c<4; c++) totals[c]+=sky[k+c]
  const meanClimate = meter?.meanClimate ?? totals.map(v=>v/(255*w*h))
  if (overhead && site.fall)
    return {mean:average,meanClimate,gain:[1,1,1],climate:sky}
  const canopy = crowns && canopyHeights(site,crowns)
  return {
    mean:average,meanClimate,canopy,
    bands:surveyBands(site,color,width,average,canopy),
    gain:meter?.gain ?? reconstruction(color,width,height),
    base:overhead ? null : new Uint8Array(base.buffer), far:new Uint8Array(color.buffer), climate:sky
  }
}
