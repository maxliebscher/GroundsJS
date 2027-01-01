// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {createWays} from '../../src/ways.js'
import {getSurface} from '../../src/surfaces/index.js'
import {swellNoise} from '../../src/surfaces/base.js'
import {pitch,laneWidth,roadLength,roadZ,roadPhase,fairing,wrap,stations,ease} from '../../tools/story.mjs'

const sin=Math.sin,tau=Math.PI*2
// The middle span slopes gently under the level rail.
export function grade(x) {
  const p=roadPhase(x),a=tau*p/roadLength
  return (.103*sin(a)+.039*sin(3*a+.93))*(1-.8*fairing(p))
}
const points=Array.from({length:95},(_,i)=>{
  const x=i*.41-8
  return [x,roadZ(x)]
})
const ways=createWays({lines:[{points,width:1.52,ditch:.06}],terrain:(x,z)=>{
  const rise=ease(.63,4.76,Math.abs(z-roadZ(x)))
  return grade(x)+rise*(.63*swellNoise(.74*x,.61*z,781)+.16*sin(x*1.72+z*2.7))
}})
export function verge(x,z) {
  const edge=Math.abs(z-roadZ(x)), d=Math.max(0,edge-laneWidth)
  const islands=swellNoise(.361*x,.51*z,517)
  const hill=ease(8.7,17.6,edge)
  const bank=ways.height(x,z)-grade(x)+.048
  const shore=ease(.06,.64+islands*1.72,d)
  const y=grade(x)-.042+bank*ease(.026,.71,d)+.04*Math.sin(13*x+z*2.7)*ease(.02,.31,d)
  const crag=swellNoise(2.4*x,2.1*z,123)
  const bed=-.87+islands*.59+.146*sin(.43*x+.71*z)+.115*(crag-.52)
  const ridge=.78+2.43*swellNoise(.15*x,.18*z,779)+.38*islands+.21*crag
  return y+(bed-y)*shore+hill*ridge
}
// Match both value and slope across the landscape beyond the live join.
export function loopVerge(x,z) {
  const phase=x-roadLength*Math.floor(x/roadLength)
  if(phase<=roadLength*.62) return verge(phase,z)
  const other=verge(phase-roadLength,z)
  if(phase>=roadLength*.84)return other
  const w=ease(.62,.84,phase/roadLength)
  return (1-w)*verge(phase,z)+w*other
}
export function levelBed(x,z) {
  const mid=Math.round(x/pitch)*pitch
  const side=Math.abs(z)
  const border=Math.min(side,laneWidth-side,pitch*.5-Math.abs(x-mid))
  return grade(x)-.009*(1-ease(.0,.014,border))+.006*sin(4.64*z)
}
const scales={parquet:.44,floorboards:.65,cobbles:.72,planks:.67,slabs:.54,
  treadPlate:.71,encaustic:.6,roadSlabs:.59,romanMosaic:.285,clinker:.74,largeTerrazzo:.68}
export const tileScale=name=>scales[name]??1
// Origin-sensitive designs need their identifying feature in the tile.
const origins={romanMosaic:[0,0],encaustic:[.011,.03],tramJunction:[.82,.614],
  zebraCrossing:[.254,0],lavaRafts:[.37,.14],puddleIce:[-.128,.034],
  dryingPool:[.216,-.3],roadSlabs:[.112,.03],ploughed:[.1,-.28]}
export const bedShift=(name,x,z)=>{
  const o=origins[name]
  return o?[x-o[0],z-o[1]]:[0,0]
}
export function courseHeight(x,z,lookup) {
  const u=wrap(x), v=z-roadZ(x)
  if(Math.abs(v)>laneWidth) return verge(u,z)
  const site=stations[Math.round(u/pitch)]??stations[0]
  const surface=getSurface(v<0?site.shoe:site.paw)
  const edge=Math.min(Math.abs(v),laneWidth-Math.abs(v),pitch*.5-Math.abs(u-site.x))
  const level=levelBed(u,v)
  if(typeof lookup==='function'){
    const y=lookup(site.i,v<0?0:1,u,v)
    if(y!=null)return level+(y-level)*ease(0,.047,edge)
  }
  const scale=tileScale(surface.name)
  const [dx,dz]=bedShift(surface.name,site.x,Math.sign(v)*laneWidth*.5)
  return level+scale*(surface.swell?.((u-dx)/scale,(v-dz)/scale)??0)*ease(0,.047,edge)
}
// Find the highest support under the lower spherical cap. A tennis ball
// bridges a joint, even when the centre line passes straight through it.
export function support(x,z,r,at=courseHeight) {
  let seat=at(x,z)
  for(const fraction of [.36,.71]){
    const distance=fraction*r, drop=r-Math.sqrt(r*r-distance*distance)
    for(let i=0;i<8;i++){
      const a=i*tau/8
      seat=Math.max(seat,at(x+distance*Math.cos(a),z+distance*Math.sin(a))-drop)
    }
  }
  return seat
}
export const bendGLSL=`
const float wayLength=${roadLength.toFixed(5)};
float wayFair(float p) {
  return smoothstep(4.5,7.23,p)*(1.-smoothstep(15.3,18.3,p));
}
float wayZ(float x) {
  float p=mod(x,wayLength),a=6.28318530718*p/wayLength;
  return mix(.836*sin(2.*a)+.44*sin(a+1.),.166*p-2.166,.47*wayFair(p));
}
float wayY(float x) {
  float p=mod(x,wayLength),a=6.28318530718*p/wayLength;
  return (.103*sin(a)+.039*sin(3.*a+.93))*(1.-.8*wayFair(p));
}
`
