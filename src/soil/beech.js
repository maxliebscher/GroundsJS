// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Revised the European beech blade. Pressed veins use the same
// coordinates as the pigment, the physical fold and the relief.
import { clamp, smooth, swellNoise as noise } from '../surfaces/base.js'

const { abs, sin, cos, PI, max, min } = Math
const tau = PI*2

export function bladeWidth(t) {
  return .003+(.309-.084*t)*max(0,sin(PI*t))**(.59+.22*t)
}

export function blade(variant,source,rgb,uv) {
  const phase = variant*2.39
  for (let i=0; i<=36; i++) {
    const t = i/36, arch = sin(t*PI), breadth = bladeWidth(t)
    const tip = t**5, heel = (1-t)**5
    const spine = .016+.011*sin(t*5+phase)+.008*sin(t*11+phase)
      +(.031+.027*cos(phase))*heel+(.047+.073*sin(phase))*tip
    const bend = .026*arch*sin(t*4+phase)
    for (let j=-4; j<=4; j++) {
      const side = Math.sign(j), amount = abs(j)/4
      const wave = sin(t*tau*7+phase+side*.8+.38*sin(11*t+side))
      const width = breadth*(1+.031*wave+.021*side*sin(t*5+phase))
      // A single worn form has a bite and a short tear down a vein.
      const bite = variant===4 && j>0 ? .23*Math.exp(-((t-.615)**2)/.0012)+
        .36*max(0,1-abs(t-13/36)/.036) : 0
      const span = (width-breadth*bite)*amount
      const rolled = (variant===2 && j<0) || (variant===5 && j>0)
      const curl = (rolled ? 1.91 : .25+.24*cos(phase+side))*(.51+.49*arch)
      // Integrate an arc across each wing, then tilt it about the midrib.
      // Its length stays constant through a fold, including an overhang.
      const tilt = .115+.12*cos(phase)+.23*side*sin(5*t+phase)+.087*sin(t*12+side)
      const angle = tilt+curl*amount
      const y = amount ? span*(cos(tilt)-cos(angle))/(angle-tilt) : 0
      const z = amount ? span*(sin(angle)-sin(tilt))/(angle-tilt) : 0
      // The panel between two veins dries into an arch. Avoid a
      // symmetrical bowl by varying the twist down each wing.
      const rib = cos(tau*(t-.79*span-(side<0 ? .061 : .048))/.114)
      const pleat = arch*amount*(.009-.016*rib)
      const ripple = amount*amount*arch*(.016*wave+.021*sin(11*t+side*2+phase))
      source.push(t-.5-.017*tip+.006*heel,spine+y+ripple+pleat,bend+side*z)
      const light = 1-.08*amount+.041*arch*wave+.027*cos(8*t+phase+side)-.054*arch*amount*rib
      rgb.push(light,light,light)
      uv.push(t,.5+side*span)
    }
  }
}

export const tissueSide = 512
// U occupies [8,503]. Y is centred on the midrib or twig axis. Both
// rectangles have a guard band so the last useful mip stays in the page.
export const leafRow = 176, twigRow = 436, span = 495, twigSpan = 66
let atlas
export function soilTissue() {
  if (atlas) return atlas
  const pixels = new Uint8ClampedArray(tissueSide*tissueSide*4)
  for (let j=0,k=0; j<tissueSide; j++) for (let i=0; i<tissueSide; i++,k+=4) {
    const u = clamp((i-8)/span)
    if (j>=354) {
      const y = (j-twigRow)/twigSpan
      const warp = y+.19*noise(4*u,3*y,673)
      const fibre = noise(10*u,35*warp,80), ring = noise(21*u,13*warp,84)
      const split = smooth(.71,.95,fibre)*smooth(.33,.57,ring)
      pixels[k] = 255*(.10+.56*fibre+.22*ring+.15*noise(i,j,55))
      pixels[k+1] = 255*(.23+.46*fibre+.14*ring-.38*split)
      pixels[k+2] = 255*split
      pixels[k+3] = 255*smooth(.71,.91,ring)
      continue
    }
    const v = (j-leafRow)/span, r = abs(v), t = clamp(r/bladeWidth(u))
    // Eight nearly parallel secondaries per wing. Keep the line straight
    // all the way to the lip. The two sides are slightly offset.
    const a = u-.79*r-(v<0 ? .061 : .048)
    const index = clamp(Math.round(a/.114),0,7)
    const dx = a-.114*index
    const mid = 1-smooth(.0024*(1-u),.0081-.005*u,r)
    const vein = 1-smooth(.0013,.0058-.0026*t,abs(dx))
    const press = max(1-smooth(.003,.015,abs(dx)),1-smooth(.004,.019-.006*u,r))
    const fibres = noise(58*a,80*v,904), grain = noise(i,j,719)
    const warp = noise(27*a,44*r,497)
    const cross = abs(sin(PI*(46*(r+.79*u)+.51*warp+.17*fibres+.05*grain)))
    const link = abs(sin(PI*(83*a+.81*fibres+.43*warp)))
    const net = max(1-smooth(.06,.32,cross),.57*(1-smooth(.04,.31,link)))*(.48+.52*fibres)
    const fleck = noise(9*u,11*v,444), cloud = noise(20*u,23*v,645)
    const ridge = max(mid,vein*(.98-.19*t))
    const furrow = .5+.5*cos(tau*dx/.114)
    const lip = smooth(.947,.996,t)
    pixels[k] = 255*(.098+.172*fleck+.19*cloud+.215*fibres+.16*grain+.16*net+.09*lip-.142*press)
    pixels[k+1] = 255*(.29-.085*furrow+.15*fibres+.13*grain+.17*net+.48*ridge-.23*press)
    pixels[k+2] = 255*(.047+.15*lip+.068*(1-fleck))
    pixels[k+3] = 255*min(1,ridge+.22*net)
  }
  atlas = new Uint8Array(pixels.buffer)
  return atlas
}
