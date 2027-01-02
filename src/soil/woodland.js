// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Return the distance projection as transferable bytes.
// The fitted sheets and the original rolling prints still meet the fully
// exposed wood at close range. User-supplied outcrops keep their own cover.
import { clamp, mix, smooth, swellNoise as noise } from '../surfaces/base.js'
import {
  compositeSurvey, limitPeaks, mossLeaf, mossTip, press, reflectanceScale,
  restoreDetail, surveyGrid
} from './survey.js'

// A root flare occupies several directions around a point. A thin exposed
// limb fills very few of them. Look for shoulders, not a tracing of every
// exposed centreline. Drift runs along the contour on the low side.
export function woodlandCover(site) {
  const { w,h,x0,z0,dx,dz,seed,heights,ground,climate,fall,autumn } = site
  const cover = new Uint8ClampedArray(w*h*4)
  const base = new Uint8ClampedArray(w*h*4)
  const contour = new Float32Array(w*h)
  const stone = [.127,.111,.089], wood = [.109,.065,.033], soil = [.079,.044,.022]
  const shoulder = Math.max(1,Math.round(.125/dx))
  const slope = Math.max(1,Math.round(.31/dx))
  const support = k=>Math.max(ground[4*k],ground[4*k+1])/255
  for (let j=0,k=0; j<h; j++) for (let i=0; i<w; i++,k++) {
    const x = x0+i*dx, z = z0+j*dz, p = 4*k
    const a = Math.min(i,shoulder), b = Math.min(w-i-1,shoulder)
    const c = w*Math.min(j,shoulder), d = w*Math.min(h-j-1,shoulder)
    const apron = (support(k-a)+support(k+b)+support(k-c)+support(k+d)+
      .6*(support(k-a-c)+support(k-a+d)+support(k+b-c)+support(k+b+d)))/6.4
    const flare = smooth(.12,.59,apron+.11*support(k))
    const rock = ground[p+1]/255, hollow = ground[p+2]/255, tone = ground[p+3]/255
    const wet = climate[p+1]/255
    const l = heights[k-Math.min(i,slope)], r = heights[k+Math.min(w-1-i,slope)]
    const t = heights[k-w*Math.min(j,slope)], s = heights[k+w*Math.min(h-1-j,slope)]
    // The local gradient is (r-l, s-t). Turn ninety degrees to find
    // the tangent for blades trapped along this side of a depression.
    contour[k] = Math.atan2(r-l,t-s)
    const trough = smooth(.001,.054,.25*(l+r+t+s)-heights[k])
    const lee = smooth(-.019,.086,.74*(l-r)+.46*(t-s))
    const bank = noise(.26*x-.14*z,.33*z+.12*x,seed+421)
    const u = x+.15*lee+.12*(tone-.5), v = z+.13*trough+.067*wet
    const colony = noise(1.38*u+.51*v,1.52*v-.31*u,seed+422)
    const fringe = noise(6.7*x-2.1*z,7.3*z+2.7*x,seed+423)
    const openings = noise(2.4*x+z,2.1*z-.82*x,seed+(autumn ? 424 : 425))
    const refuge = Math.max(.94*flare,.85*rock,wet*(.21+.79*hollow),.66*trough)
    const mat = .32*bank+.19*colony+.14*fringe+.22*openings+.13*tone
    const cushion = smooth(.69,.85,mat+.24*refuge+.09*wet)*smooth(.24,.62,refuge)
    // Sections of decayed wood show through the mat at the old fracture.
    // Nearby leaves hide most narrow limbs and part of the stones.
    const rotten = smooth(.60,.78,.55*bank+.23*fringe+.22*openings)
    const exposed = Math.max(rock*(.41+.48*colony),ground[p]/255*rotten*(.16+.84*flare))
    const pile = smooth(.16,.88,.36*trough+.37*hollow+.33*lee+.115*colony)
    const drift = clamp(.54*fall[k]/255+.54*pile+.044)
    cover[p] = 255*cushion
    cover[p+1] = 255*exposed
    cover[p+2] = 255*drift
    cover[p+3] = 255*pile

    const dry = (.49+.97*tone+.21*(1-wet))*(1-.25*hollow)
    for (let q=0; q<3; q++) {
      const debris = mix(wood[q],stone[q],rock)*(.52+.92*tone)
      const earth = mix(soil[q]*dry,debris,exposed)
      const moss = mossLeaf[q]*(.41+.86*tone)+mossTip[q]*smooth(.47,.84,tone)
      base[p+q] = reflectanceScale*mix(earth,moss,cushion)
    }
    base[p+3] = 128*(1+.27*(pile-.43)-.16*(wet-.48))
  }
  return {cover,base,contour}
}

// Project the original seed stream a second time with the shelter field.
// This keeps individual leaf colours and the order of the strata. A
// filtered, unlit RGBA sample replaces both distance taps above the
// fade. Match the regular survey density and keep its mip chain in phase.
export function woodlandDrifts(site,stamps,scan,mean) {
  const { w,dx,dz,x0,x1,z0,z1 } = site
  const { cover,base,contour } = woodlandCover(site)
  const {factor,width,height} = surveyGrid(site)
  const { color,stamp } = press(stamps,width,height,x0,z0,factor/dx,factor/dz,false)
  const drape = (x,z,point)=>{
    const p = 4*(Math.round((x-x0)/dx)+w*Math.round((z-z0)/dz))
    point.moss = cover[p]/255
    point.root = cover[p+1]/255
    point.rock = 0
    point.drift = cover[p+2]/255
    point.trap = cover[p+3]/255
    point.contour = contour[p/4]
  }
  scan(x0,z0,x1,z1,stamp,{fines:false,drape})
  const sum = compositeSurvey(site,factor,color,base,true)
  // Match the mean of the real bed without any local inverse-luma halo.
  const scale = site.window?.meter?.scale ??
    mean.map((v,c)=>v*reflectanceScale*width*height/Math.max(1,sum[c]))
  for (let p=0; p<color.length; p+=4) for (let c=0; c<3; c++) color[p+c]*=scale[c]
  restoreDetail(site,color,width,height,mean)
  limitPeaks(color,width,height)
  return {bytes:new Uint8Array(color.buffer),scale}
}
