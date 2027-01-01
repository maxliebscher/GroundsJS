// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Gave white clover a pale chevron below a thin network of veins.
// Sub-millimetre material scans made entirely in memory. Periodic input
// lets the shader rotate or offset a sample across a mip boundary.
import { hash4, hashWord } from '../hash.js'
import { clamp, mix, smooth, swellNoise as noise } from '../surfaces/base.js'
import { soilTexture } from './print.js'

const side = 512, mask = side-1, n = side*side
const index = (x,z) => (x&mask)+side*(z&mask)

function field(count,seed) {
  const values = new Float32Array(count*count)
  for (let j=0; j<count; j++) for (let i=0; i<count; i++)
    values[j*count+i] = (hashWord(i,j,seed)&65535)/65536
  return (x,z) => {
    const a = x*count/side, b = z*count/side
    const l = Math.floor(a), t = Math.floor(b)
    const u = smooth(0,1,a-l), v = smooth(0,1,b-t)
    const i = (l+count)%count, j = (t+count)%count, r = (i+1)%count, s = (j+1)%count
    return mix(mix(values[i+j*count],values[r+j*count],u),mix(values[i+s*count],values[r+s*count],u),v)
  }
}

function finish(name,pitch,heights,pixels) {
  const step = .5*side/pitch
  for (let z=0; z<side; z++) for (let x=0; x<side; x++) {
    const k = index(x,z), u = index(x-1,z), v = index(x+1,z)
    const a = index(x,z-1), b = index(x,z+1)
    const hollow = (heights[u]+heights[v]+heights[a]+heights[b]-4*heights[k])*step
    pixels[k*4] *= 1-clamp(.19*hollow,0,.47)
    pixels[k*4+1] = 128+98*step*(heights[u]-heights[v])
    pixels[k*4+2] = 128+98*step*(heights[a]-heights[b])
  }
  return soilTexture(name,new Uint8Array(pixels.buffer),side,side,true)
}

// Use a different piece of this field on every blade. The ribs remain
// fixed in the unrolled coordinates of the sheet, the decay does not.
// R is paper colour, G relief, B oxidation and A dark pit centres.
export function decayMap(seed) {
  const cloud = field(6,seed+43), colony = field(21,seed+44), pore = field(123,seed+45)
  const pixels = new Uint8ClampedArray(n*4)
  for (let j=0,k=0; j<side; j++) for (let i=0; i<side; i++,k+=4) {
    const a = cloud(i,j), b = colony(i,j), c = pore(i,j)
    const dust = (hashWord(i,j,seed+46)&65535)/65536
    const out = .46*a+.34*b+.14*c+.06*dust
    const blotch = smooth(.594,.742,out)
    const pit = smooth(.70,.94,c+.11*dust)*smooth(.44,.67,out)
    const edge = 4*blotch*(1-blotch)
    pixels[k] = 92+46*a+32*b+32*(dust-.5)+19*edge
    pixels[k+1] = 86+48*dust+31*c-62*pit-38*blotch
    pixels[k+2] = 17+35*b+32*a+104*blotch+37*edge
    pixels[k+3] = 255*pit
  }
  const map = soilTexture('Paper and decay',new Uint8Array(pixels.buffer),side,side,true)
  map.anisotropy = 4
  return map
}

export const grainPitch = .128

// Two guarded strips. Flow along the blade, across its width, never in
// screen space. R is reflectance, G relief, B bleaching and A the rib.
export function coverMap(seed) {
  const { abs, sin, cos, PI } = Math
  const pixels = new Uint8ClampedArray(256*256*4)
  for (let j=0,k=0; j<256; j++) for (let i=0; i<256; i++,k+=4) {
    const blade = j<96, t = clamp((i-3)/249)
    const r = blade ? (j-48)/44 : (j-176)/75
    const fleck = noise(i*.53,j*.57,seed+231)
    const bloom = noise(t*11,r*(blade ? 2 : 8),seed+321)
    const edge = smooth(.87,1,abs(r))
    if (blade) {
      const strand = r+.033*sin(t*PI*2+r*.71)+.011*(bloom-.5)
      const rib = 1-smooth(.011,.107,abs(strand))
      const fold = .5+.5*cos(strand*PI*9)
      const fibre = noise(t*3,42*strand,seed+112)
      pixels[k] = 255*(.177+.23*fibre+.18*fold+.21*bloom+.048*fleck+.05*edge)
      pixels[k+1] = 255*(.096+.28*fibre+.19*fold+.13*fleck+.38*rib)
      pixels[k+2] = 255*clamp(.24*edge+.51*smooth(.68,.87,fibre+.19*bloom)+.5*smooth(.91,1,t))
      pixels[k+3] = 255*rib
    } else {
      const mid = 1-smooth(.009,.058,abs(r))
      const angle = t-.17*abs(r)-.036*r*r
      const pair = 1-smooth(.023,.16,abs(sin(PI*(7.6*angle+.051*bloom))))
      const vein = Math.max(mid,pair*(.77-.22*abs(r)))
      const net = noise(34*angle,34*r,seed+103)
      const arrow = (1-smooth(.021,.101,abs(t-.649+.19*abs(r)+.045*(net-.5))))*smooth(.98,.70,abs(r))
      pixels[k] = 255*(.216+.2*net+.23*bloom+.129*fleck+.13*edge)
      pixels[k+1] = 255*(.22+.22*net+.19*fleck+.34*vein)
      pixels[k+2] = 255*arrow*(.71+.28*fleck)
      pixels[k+3] = 255*vein
    }
  }
  const map = soilTexture('Blades and leaflets',new Uint8Array(pixels.buffer),256,256)
  map.anisotropy = 4
  return map
}

export function aggregateMap(seed) {
  const heights = new Float32Array(n), pixels = new Uint8ClampedArray(n*4)
  const aggregate = field(13,seed+21), silt = field(47,seed+22), grit = field(187,seed+23)
  for (let z=0,k=0; z<side; z++) for (let x=0; x<side; x++,k++) {
    const a = aggregate(x,z), b = silt(x,z), c = grit(x,z)
    const speck = (hashWord(x,z,seed+24)&65535)/65536
    const cavity = Math.max(0,.39-b-.2*(c-.5))
    heights[k] = .0023*a+.00097*b+.00032*c+.00019*speck-.0012*cavity
    pixels[4*k] = 49+43*a+54*b+37*c+27*speck-69*cavity
    pixels[4*k+3] = 39+112*c+58*a
  }
  const shape = [], tone = []
  // Crystals break out of a dark matrix. Slivers and fibrous remains lie
  // across the grains and arch a fraction of a millimetre above them.
  for (let j=0; j<4800; j++) {
    const [u,v,a,b] = hash4(j,0,seed+25,shape)
    const [c,d,e,f] = hash4(j,1,seed+25,tone)
    const x = u*side, z = v*side, az = Math.PI*2*a
    const dx = Math.cos(az), dz = Math.sin(az)
    const fibre = j>=4510
    const radius = fibre ? 5+36*b*b : .74+8.1*b**4
    const width = fibre ? .49+1.39*d : radius*(.49+.49*d)
    const bend = fibre ? radius*(c-.5)*.51 : 0
    const light = fibre ? 128+107*e : 63+139*e+68*f**9
    const top = heights[index(Math.floor(x),Math.floor(z))]
    for (let iy=Math.floor(z-radius-1); iy<=z+radius+1; iy++)
      for (let ix=Math.floor(x-radius-1); ix<=x+radius+1; ix++) {
        const s = ((ix-x)*dx+(iy-z)*dz)/radius
        if (Math.abs(s)>=1) continue
        const t = ((iy-z)*dx-(ix-x)*dz-bend*s*s)/width
        const k = index(ix,iy)
        const edge = fibre ? 1-Math.abs(t)-s**6 : 1-s*s-t*t-.17*Math.abs(s-t)+.14*(pixels[k*4+3]/255-.5)
        if (edge<=0) continue
        const h = top+.00011+Math.sqrt(edge)*width*(fibre ? .00019 : .00023)
        if (heights[k]>h) continue
        heights[k] = h
        pixels[k*4] = light*(.67+.34*Math.sqrt(edge))*(.79+.41*pixels[4*k]/255)
        pixels[k*4+3] = fibre ? 203+47*f : 25+179*c
      }
  }
  return finish('Mineral and fibre',grainPitch,heights,pixels)
}

// Periodic warped Voronoi fracture network. R carries the dark cut and
// crumbling lip, GB their actual slopes, A the area of open fissure.
// The shader gates all four together by sun, moss and saturation.
export const crackPitch = .625
export function fractureMap(seed) {
  const cells = 8, pitch = side/cells
  const heights = new Float32Array(n), pixels = new Uint8ClampedArray(n*4)
  const clay = field(9,seed+30), drag = field(24,seed+31), chip = field(92,seed+32)
  const sites = []
  for (let j=0; j<cells; j++) for (let i=0; i<cells; i++)
    sites.push(hash4(i,j,seed+33))
  for (let z=0,k=0; z<side; z++) for (let x=0; x<side; x++,k++) {
    const a = clay(x,z), b = drag(x,z), c = chip(x,z)
    const u = (x+24*a+8*b+3*c)/pitch
    const v = (z+21*clay(z+19,x)+9*drag(z,x+41)+3*chip(z,x))/pitch
    const i = Math.floor(u), j = Math.floor(v)
    let first = Infinity, second = Infinity, weight = 0, last = 0
    for (let r=j-1; r<=j+1; r++) for (let l=i-1; l<=i+1; l++) {
      const site = sites[(l+cells)%cells+cells*((r+cells)%cells)]
      const distance = (u-l-.13-.74*site[0])**2+(v-r-.13-.74*site[1])**2
      if (distance<first) {
        second = first; last = weight
        first = distance; weight = site[2]
      } else if (distance<second) { second = distance; last = site[2] }
    }
    const edge = .5*pitch*(Math.sqrt(second)-Math.sqrt(first))
    const stress = smooth(.26,.65,.31*(weight+last)+.29*a+.16*b+.10*c)
    const width = .32+1.30*stress*stress
    const cut = stress*(1-smooth(.09,width+.51*c,edge))
    const lip = stress*smooth(.28,width+.45,edge)*(1-smooth(width+.49,width+2.6,edge))
    heights[k] = -.0033*cut+.00085*lip
    pixels[4*k] = 128-106*cut+31*lip
    pixels[4*k+3] = 255*cut
  }
  return finish('Shrinkage cracks',crackPitch,heights,pixels)
}
