// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { readLayers } from '../src/material.js'
import { smooth, swellNoise } from '../src/surfaces/base.js'

export const fieldMargin = `
void buriedTilth(vec2 p,inout Surface s){
  roughTilth(p,s);
  float exposed=texture2D(gMask,(gWp.xz-gBox.xy)/gBox.zw).g;
  vec3 tongue=gTex(gWp.xz*vec2(.65,1.73),1.73);
  vec3 grains=gTex(p*6.,6.);
  float low=1.-smoothstep(-.026,-.008,s.depth);
  float toe=1.-smoothstep(.42,.99,exposed);
  float burial=smoothstep(.01,.74,toe*(.47+.61*tongue.g+.43*low+.36*(grains.b-.5)));
  s.depth=mix(s.depth,max(s.depth,-.008+.004*grains.g),burial);
  s.colour=mix(s.colour,vec3(.46,.341,.213)*(.57+.86*grains.r),burial);
  s.slope*=1.-.94*burial;
  s.ao=mix(s.ao,.96,burial);
}
#undef tilthSurface
#define tilthSurface buriedTilth
`

// World anchors keep the walker independent of ripple direction.
export const trail = `
void walkedSand(vec2 p,inout Surface s){
  sandSurface(p,s);
  vec2 ground=gWp.xz;
  float stride=.69;
  float i=floor(ground.x/stride+.5);
  vec4 seed=hash4(ivec2(int(i),0),514u);
  float side=mod(i,2.)*2.-1.;
  float centre=-8.+.39*sin(i*.238)+side*(.064+.052*seed.b);
  vec2 d=ground-vec2(i*stride+.11*(seed.r-.5),centre);
  d.y-=d.x*(.14*cos(i*.238)+side*.115);
  // The heel lands first. Only the outside edge connects it to the
  // forefoot, which pushes loose sand ahead at toe-off.
  d.y*=side;
  vec3 scatter=gTex(ground*4.8,4.8);
  float heel=length((d+vec2(.079,0.))*vec2(.87,1.))-.045;
  float arch=length((d-vec2(-.017,.021))*vec2(.36,1.))-.024;
  float ball=length((d-vec2(.063,-.004))*vec2(.77,1.))-.059;
  float pad=min(heel,min(arch,ball));
  float toe=smoothstep(.058,.136,d.x);
  pad+=(.017+.034*toe)*(scatter.b-.5);
  float push=toe*smoothstep(.18,.67,scatter.r)*(1.-smoothstep(.0,.049,abs(pad-.021)));
  float load=.66+.34*smoothstep(.01,.08,abs(d.x+.016));
  float worn=(.57+.43*seed.g)*(1.-smoothstep(.019,.055,gFp));
  float sole=worn*load*(1.-smoothstep(-.025,.016,pad));
  float lip=worn*(1.-smoothstep(0.,.031,abs(pad-.016)));
  s.depth=mix(s.depth,-.031,sole)+.0065*lip+.012*push*worn;
  s.slope*=1.-sole;
  s.colour*=1.-.52*sole+.08*lip+.15*push*worn;
  s.ao*=1.-.43*sole;
  // As individual edges stop resolving, integrate a soft sole footprint
  // over the pixel. Keep this out of displacement and the close view.
  float farPrint=smoothstep(.017,.048,gFp)*(1.-smoothstep(.085,.18,gFp));
  float width=min(.12,.71*gFp);
  float area=1.-smoothstep(-.024-width,.018+width,pad);
  float trace=farPrint*area*min(1.,.064/max(.001,gFp));
  s.colour*=1.-(.44+.24*seed.g)*trace;
  s.ao*=1.-.32*trace;
}
#undef sandSurface
#define sandSurface walkedSand
`

// On this sheet the third overlay is the advancing sand front.
// The crossing occupies the last channel in the north and the first
// channel in the south. Follow the same deposit across the common edge.
export function sandOnSetts(channel) {
  return `
void dustSetts(vec2 p,inout Surface s){
  cobblesSurface(p,s);
  vec2 uv=(gWp.xz-gBox.xy)/gBox.zw;
  // Bring both taps parallel to the shared sheet edge before they
  // would clamp to a different sample on either side.
  vec2 stepUV=vec2(.47,.32*smoothstep(0.,.65,abs(gWp.z)))/gBox.zw;
  float load=texture2D(gMask,uv).${channel};
  float lee=texture2D(gMask,uv-stepUV).${channel};
  float plume=texture2D(gMask,uv+stepUV).${channel};
  vec3 grain=gTex(gWp.xz*5.7,5.7);
  float supply=sqrt(.58*load+.23*lee+.19*plume)*(.78+.36*grain.g);
  float recess=1.-smoothstep(-.015,-.002,s.depth);
  float fill=smoothstep(.02,.48,supply)*recess;
  float veil=smoothstep(.05,.81,supply+.12*(grain.b-.5));
  float dust=max(veil,fill);
  s.depth=mix(s.depth,max(s.depth,-.005+.004*grain.r),dust);
  s.ao=mix(s.ao,.94,dust);
  s.slope*=1.-.91*dust;
  s.rough=mix(s.rough,.96,dust);
  s.colour=mix(s.colour,vec3(.46,.341,.213)*(.58+.84*grain.g),dust);
}
#undef cobblesSurface
#define cobblesSurface dustSetts
`
}

export const blownSand = `
void buriedFlags(vec2 p,inout Surface s){
  weatheredSlabs(p,s);
  float cover=texture2D(gMask,(gWp.xz-gBox.xy)/gBox.zw).b;
  vec3 gust=gTex(p*vec2(1.47,.36),1.47);
  vec3 dust=gTex(p*8.6,8.6);
  float joint=1.-smoothstep(-.011,-.004,s.depth);
  // A shallow saltation tail fills the recesses before it hides the face.
  float flux=sqrt(cover)*(.61+.55*gust.g+.28*(dust.b-.5));
  float fill=smoothstep(.018,.28,flux)*joint;
  float veil=smoothstep(.04,.79,flux+.19*(dust.b-.5));
  float deposit=max(fill,veil);
  s.ao=mix(s.ao,.96,deposit);
  s.slope*=1.-.84*deposit;
  s.depth=mix(s.depth,max(s.depth,-.004+.005*dust.r),deposit);
  s.colour=mix(s.colour,vec3(.46,.341,.213)*(.57+.86*dust.g),deposit);
  s.rough=mix(s.rough,.97,deposit);
}
#undef slabsSurface
#define slabsSurface buriedFlags
`

// Follow the centre used by pressure(). A shield of packed mud protects
// parts of each lug print after the rest has been worn down.
export const tyreBed=`
void rolledEarth(vec2 p,inout Surface s){
  trackVerge(p,s);
  vec2 site=gWp.xz;
  float offset=site.y-8.-.22*sin(.47*site.x+.56)-.08*sin(site.x*1.21);
  float lateral=abs(offset)-.68-.055*sin(site.x*1.7+offset);
  vec3 spoil=gTex(site*3.1,3.1);
  vec3 pack=gTex(site*.32,.32);
  float across=abs(lateral+.012*(spoil.r-.5));
  float lane=smoothstep(.45,.91,gWear)*(1.-smoothstep(.119,.184,across));
  float grip=lane*smoothstep(.28,.65,pack.g+.26*gI.g+.42*(spoil.g-.5));
  float phase=(site.x+.64*across+.041*step(0.,lateral)+.09*sign(offset)
    +.014*(spoil.b-.5))/.158;
  float band=fract(phase+.5)-.5;
  float aa=.72*gFp/.158;
  float lug=1.-smoothstep(.087,.157+aa,abs(band));
  float groove=grip*lug*smoothstep(.002,.021,across)*(1.-smoothstep(.013,.052,gFp));
  // Squeeze a ragged lip ahead of the lug. Break the ridge where
  // loose fragments have dropped back into the cut.
  vec3 fines=gTex(site*8.6+.074*spoil.rb,8.6);
  float shear=band-.17+.11*(fines.b-.5);
  float lip=(1.-smoothstep(.028,.103+aa,abs(shear)))*grip
    *smoothstep(.26,.64,fines.g+.36*(spoil.r-.5))*(1.-smoothstep(.008,.028,gFp));
  float slumped=groove*smoothstep(.57,.78,fines.r+.31*(spoil.g-.5));
  groove-=.73*slumped;
  s.depth+=(.004+.008*fines.b)*lip-.009*groove;
  s.colour=mix(s.colour,vec3(.19,.132,.075)*(.74+.63*fines.g),.68*lip);
  s.ao*=1.-.24*slumped;
  s.ao*=1.-.33*groove;
  s.colour*=1.-.37*groove;
  s.rough=mix(s.rough,.59,groove);
}
#undef rammedEarthSurface
#define rammedEarthSurface rolledEarth
`

// The same wandering wheel centres drive compaction, moisture and rubble.
export function trackOffset(x, z) {
  return z - 8 - .22 * Math.sin(.47 * x + .56) - .08 * Math.sin(x * 1.21)
}

function pressure(x, z) {
  const offset = trackOffset(x, z)
  if (Math.abs(offset)>1.65) return 0
  const gap = Math.abs(offset) - .68 - .055 * Math.sin(x * 1.7 + offset)
  // A second pass slips off the original tyre line on softer patches.
  const slip=smooth(.3,.72,swellNoise(x*.48,Math.sign(offset)*3,641))
  const width=.122+.092*swellNoise(x*.72,z*2.6,301)+.054*slip
  // A loaded tyre flattens a contact patch. The two sides break down
  // independently as loose material falls back into the rut.
  const brokenEdge = swellNoise(x * 4.7, z * 7.3, 312) - .5
  const side = gap / (width + .105 * brokenEdge)
  const older=(gap+.174*slip)/(.14+.056*slip)
  return Math.max(Math.exp(-(side ** 2)*(.36+.64*side**2)),
    .72*slip*Math.exp(-(older**4)))
}

// A pair of traffic bands crosses the seam between the two study sheets.
// Broad settlement and the polishing mask use the same drifting axle.
function wheelLoad(x,z) {
  if (Math.abs(z)>1.55) return 0
  const centre=.23*Math.sin(.63*x)+.12*Math.sin(1.47*x+.6)
  const offset=z-centre
  const gap=Math.abs(offset)-.74-.044*Math.sin(2.1*x+offset)
  const edge=.23+.18*swellNoise(x*1.6,z*4,144)
  return (1-smooth(.065,edge,Math.abs(gap)))*(.69+.31*swellNoise(x*.76,z,144))
}

export const wear = (x, z) => Math.abs(z)<3.8
  ? .13+.87*wheelLoad(x,z)
  : .5 + (1 - smooth(1.7, 3.3, Math.abs(z - 8))) * (.86 * pressure(x, z) - .37)
// Sheltered pockets retain water. Use this same field for the rooted
// geometry and for the low cover sampled from the moisture atlas.
export function moisturePocket(x,z) {
  if(z<1.6 || z>14.6) return 0
  const reach=Math.min(-bankDistance(x,z,4),bankDistance(x,z,12))
  if(reach<-.24) return 0
  const clump=swellNoise(x*1.21,z*1.55,492)+.58*swellNoise(x*4,z*4,714)
  const margin=smooth(.51,1.04,clump-.18*Math.min(1.7,reach))
  if(Math.abs(z-8)>2) return margin
  // Water collects behind the outer lip where wheels push soil aside.
  const bank=1-smooth(.09,.49,Math.abs(Math.abs(trackOffset(x,z))-1.22))
  return Math.max(margin,bank*smooth(.42,.91,clump))
}
export function damp(x,z) {
  const rut=Math.abs(z-8)<3 ? .54*smooth(.37,.96,pressure(x,z))*swellNoise(x*.83,z,401) : 0
  return Math.max(rut,.27*moisturePocket(x,z))
}

// The road pinches between two banks. Keep a continuous central strip
// across the shared sheet edge, including the widest transition.
export function bankDistance(x,z,boundary) {
  const sign=Math.sign(boundary)
  const inner=Math.abs(boundary)===4
  const bend=Math.sin(x*.49+boundary*.53)
  const fan=swellNoise(x*.23,z*.52,71)-.5
  const reach=inner ? Math.max(1.71,2.95+.64*bend+1.12*fan+sign*1.54*Math.sin(.33*x+.5)) : 13.2+1.45*bend+2.35*fan
  return sign*reach-z
}

// Fine sand blows in from the outer bank. Long fingers run downwind
// across the flags, with a second, much shorter wind shadow at the road.
// A breach in the dune carries a lobe across both study sheets.
export function spill(x,z) {
  if(z < -6 || z > 3 || Math.abs(x-6) > 5) return 0
  const centre=6-.58*z+.73*(swellNoise(x*.55,z*.72,825)-.5)
  const width=2.45-.43*z
  const profile=1-smooth(.09,1,Math.abs(x-centre)/width)
  const toe=1-smooth(.35,2.7,z+1.6*(swellNoise(x*.9,z*.7,826)-.5))
  return profile*toe*smooth(-6,-3,z)*(1-smooth(4,5,Math.abs(x-6)))*
    (1-smooth(2.5,3,z))
}

export function drift(x,z) {
  if(z<10) return 0
  const tongue=swellNoise(x*.69+z*.29,z*.21,541)
  const grains=swellNoise(x*3.6,z*2.7,742)-.5
  const front=18.8-4.9*smooth(.39,.92,tongue)+.53*grains+.21*(swellNoise(x*7,z*3,744)-.5)
  const outer=smooth(-1.61,1.08,z-front)
  const inner=(1-smooth(.25,1.53,Math.abs(bankDistance(x,z,12))))*smooth(.24,.79,tongue+.48*grains)
  return smooth(10,10.6,z)*Math.max(inner,outer)
}

export function edge(surface, boundary) {
  return {
    surface,
    mask(x, z) {
      if (boundary===-4 && z>=0) return spill(x,z)
      if (Math.abs(boundary-z)>(Math.abs(boundary)===4 ? 4 : 5.5)) return boundary>z ? 1 : 0
      const distance=bankDistance(x,z,boundary)
      if (distance>1.65) return 1
      if (distance< -1.65) return boundary===-4 ? spill(x,z) : 0
      const bank = 1.04 * (swellNoise(x * .74, z * .68, 61) - .5)
      const wash = .49 * (swellNoise(x * 3.6, z * 3.8, 41) - .5)
      const weight=boundary===-12 ? smooth(-1.51,1.48,distance+.54*bank+.37*wash) : smooth(-.87, .87, distance + bank + wash)
      return boundary===-4 ? Math.max(weight,spill(x,z)) : weight
    },
  }
}

// Secondary drainage threads join the main scour at irregular intervals.
export function runnel(x,z) {
  const offset = trackOffset(x,z)
  if (Math.abs(offset)>1.43) return 0
  const drift = swellNoise(x*1.35,z*2.7,406)-.5
  const channel = Math.abs(offset-.16*drift-.13*Math.sin(x*2.1))
  const fork = Math.abs(Math.abs(offset)-1.04-.37*drift)
  const bar=smooth(.27,.72,swellNoise(x*.69,z*1.41,336))
  const braid=Math.abs(offset+.21*bar-.072*Math.sin(x*3.1))
  const median=Math.max(1-smooth(.04,.18+.21*bar,channel),
    bar*(1-smooth(.03,.16,braid)))
  return Math.max(median,1-smooth(.024,.195,fork))
}

export function alluvium(x,z) {
  if (Math.abs(z-8)>2) return 0
  return runnel(x,z)*(.53+.47*swellNoise(x*1.7,z*3,312))
}

// Washed gravel collects along the crown and crumbling shoulders.
export const rubble = {
  cell: .043, share: .94, radius: [.004, .052], broken: true, sink: -.095, height: .79,
  palette: [0x948676, 0xaaa49c, 0x797470, 0x756050, 0xa79687],
  accept(x, z) {
    const d = Math.abs(trackOffset(x, z))
    const crown = 1 - smooth(.08, .53, d)
    const shoulder = 1 - smooth(.08, .39, Math.abs(d - 1.08))
    const runoff = swellNoise(x * 2.6, z * 3.9, 901)
    const fines = swellNoise(x * 16, z * 16, 402)
    return runoff + .58 * fines + .21 * crown + .12 * shoulder + .72 * runnel(x,z) - .68 * pressure(x, z) > 1.17
  },
}

export function furrow(x,z) {
  const turn=.14*Math.sin(x*.39)+.083*(swellNoise(x*1.3,z*.55,42)-.5)
  // A passing share wanders with the resistance of the previous cut.
  const drift=.15*(swellNoise(x*.63,z*.92,626)-.5)
  return (z+x*.135+turn+drift)/.57
}

// The last share of a pass opens a deeper channel between groups.
export function furrowWater(x,z) {
  if(z>=-9) return 0
  const row=furrow(x,z)
  const channel=1-smooth(.045,.31,Math.abs(row-Math.round(row)))
  return smooth(.03,.91,bankDistance(x,z,-12))*channel*
    (.05+.36*smooth(.28,.75,swellNoise(x*.76,z*.65,147)))
}

// Leave compact patches between broken aggregates.
export function brokenSoil(x, z) {
  // Deep sand covers whole clods before it covers the tallest stalks.
  if(bankDistance(x,z,-12)<.31-.38*swellNoise(x*3,z*3,527)) return false
  const row=furrow(x,z)
  const crest=smooth(.19,.62,row-Math.floor(row))
  return swellNoise(x*3,z*5,216)+.58*swellNoise(x*17,z*13,253)+.58*crest>.77
}

// Field passes span the full sheet. Keep metre-scale displacements in the
// walking surface so that the camera and scattered clods follow the same bed.
export function endBank(x,z) {
  if(Math.abs(x)<=16) return 0
  const rise=smooth(16,20,Math.abs(x))
  const crest=1-smooth(21,25,Math.max(Math.abs(x),Math.abs(z)))
  return rise*crest*(.19+.62*swellNoise(x*.123,z*.13,647)+.28*swellNoise(x*.37,z*.37,148))
}

// The immutable study mesh samples the same 8 cm lattice for both
// sheets. Reuse those heights for the many off-grid scatter queries.
export function studyHeight(north,south) {
  const sheets=north && south ? [readLayers(north),readLayers(south)] : null
  function elevation(x,z) {
    let y=landscape(x,z)
    if(!sheets) return y
    const layers=sheets[z>=0 ? 0 : 1]
    let remaining=1
    for(let i=layers.length-1;i>=0 && remaining>0;i--){
      const {mask,surface,cos,sin,scale}=layers[i]
      const weight=remaining*(mask ? mask(x,z) : 1)
      if(weight && surface.swell){
        y+=weight*scale*surface.swell((x*cos+z*sin)/scale,(z*cos-x*sin)/scale)
      }
      remaining-=weight
    }
    return y
  }
  const size=501
  const heights=new Float32Array(size*size)
  // A fixed station may never visit the opposite half. Fill only the
  // requested scanlines, keeping the shared centre row in a single cache.
  const ready=new Uint8Array(size)
  function fillRow(j){
    const z=j*.08-20
    for(let i=0;i<size;i++) heights[j*size+i]=elevation(i*.08-20,z)
    ready[j]=1
  }
  return (x,z)=>{
    if(Math.max(Math.abs(x),Math.abs(z))>20) return elevation(x,z)
    const u=(x+20)*12.5,v=(z+20)*12.5
    const i=Math.min(499,Math.floor(u)),j=Math.min(499,Math.floor(v))
    if(!ready[j]) fillRow(j)
    if(!ready[j+1]) fillRow(j+1)
    const k=j*size+i,a=u-i,b=v-j
    const bottom=heights[k]+a*(heights[k+1]-heights[k])
    const top=heights[k+size]+a*(heights[k+size+1]-heights[k+size])
    return bottom+b*(top-bottom)
  }
}

export function landscape(x, z) {
  const field = z < -9 ? smooth(-.25,.78,bankDistance(x,z,-12)) : 0
  let height = z>10 ? drift(x,z)*(.022+.065*swellNoise(x*1.6,z*.82,541)) : 0
  if (Math.abs(z)<3.8) {
    const load=wheelLoad(x,z)
    if (load) height-=load*(.025+.028*swellNoise(x*.56,z*1.7,257))
  }
  // Rain cuts across the unrolled shoulder. The higher, unwashed
  // islands survive between narrow drainage fingers.
  if(z>3 && z<14){
    const d=Math.abs(trackOffset(x,z))
    const shoulder=smooth(.82,1.43,d)*(1-smooth(3.1,4.7,d))
    const fan=swellNoise(x*1.04,z*.88,949)
    const cut=Math.abs(swellNoise(x*2.7+fan,z*.94,951)-.49)
    const ledge=swellNoise(x*5.7,z*4.9,957)
    height+=shoulder*(.135*(fan-.36)+.076*(ledge-.5)
      -.063*(1-smooth(.012,.13,cut))*(1.15-fan))
  }
  if (Math.abs(z - 8) < 2.91) {
    const d = Math.abs(trackOffset(x, z))
    const roll = pressure(x, z)
    // An undercut tyre wall occasionally slumps into the wheel bed.
    // Keep the compacted centre low but interrupt its continuous outline.
    const wall=d-.68-.055*Math.sin(x*1.7+trackOffset(x,z))
    const slip=smooth(.41,.78,swellNoise(x*1.9,z*2.7,461))
    const shear=swellNoise(x*7.4,z*6.2,463)-.5
    const bank=1-smooth(.027,.164,Math.abs(Math.abs(wall)-.21+.095*shear))
    const slough=slip*(.024*roll-.047*bank)+.076*shear*bank
    const washout = swellNoise(x * .93, z * 2.4, 288)
    const ridge = (1 - smooth(.08, .55, d)) * smooth(.18,.77,washout)
    const berm = (1 - smooth(.03,.24,Math.abs(d-.97))) * swellNoise(x * 2.5,z * 3,368)
    const spoil = swellNoise(x * 6.7, z * 7.4, 377) - .5
    height += (1 - smooth(1.3, 2.6, d)) * (
      (1-roll)*slough + .033 * ridge + .053 * berm - .028 * runnel(x,z) + (.046 + .058 * ridge) * spoil * (1 - .82 * roll)
      - roll * (.028 + .058 * swellNoise(x, z * 2, 133) + .036*(1-washout)))
  }
  if (field > 0) {
    const row = furrow(x,z)
    const trough = Math.abs(row-Math.round(row))
    const broken = swellNoise(x * 5.2, row * 2.8, 118)
    const banks = swellNoise(x * 1.3, row, 515)
    // The plough turns a slab onto one side. A shallow back meets a
    // short collapse face, interrupted where the slice has crumbled.
    const phase = row-Math.floor(row)
    const slice = Math.min(phase/.76,(1-phase)/.24)
    const brokenLip = Math.max(0,broken-.37)
    const crumble = smooth(.18,.73,swellNoise(x*1.1,z*1.4,203))
    const slump=smooth(.31,.78,swellNoise(x*3.1,row*2.7,718))
    const ploughed = (1-.68*slump)*(.143*slice-.062)*(.64+.55*banks)*(.68+.32*crumble)
      + .105*brokenLip*slice - .036*(1-smooth(.03,.16,trough))
    // Fallen pieces refill the trench first, smoothing the step at
    // the foot of the cut while leaving the crest exposed.
    const infill = (1-smooth(.02,.23,trough))*(.012+.036*broken)
    const floor = .031*(banks-.5)+.028*(broken-.5)
    // Where a slice has disintegrated the crest falls into the trench.
    // Neighbouring passes keep separate collapse regions.
    const collapse=smooth(.3,.67,swellNoise(x*.69,row*1.41,602)+.39*(broken-.5))
    const rubble=.093*(broken-.49)+.076*(swellNoise(x*7,z*8,603)-.5)
    // Intersect the lifted slice with a second series of cross breaks.
    // Collapse the thin web between intact chunks into the trench.
    const fault=swellNoise(x*3.4+row*.43,row*1.83,820)
    const web=1-smooth(.02,.18,Math.abs(fault-.49))
    // A torn lip leaves separate islands of the lifted slice. Drop
    // collapsed material to the downhill side of each break.
    const faultLine=swellNoise(x*5.3+row*.36,row*1.6,813)
    const gap=smooth(.52,.72,faultLine+.22*(broken-.5))
    const tear=web*(.061+.055*broken)*slice+.083*gap*slice
      -.038*gap*(1-smooth(.02,.31,trough))
    const pass=1-smooth(.035,.38,Math.abs(row-4*Math.round(row/4)))
    const troughLoad=1-smooth(.02,.23,trough)
    const turnout=.042*pass+.034*troughLoad*(.17+.83*banks)*(1-.83*collapse)
    height += field * (floor + (1-.73*collapse)*(ploughed-tear) + infill-turnout
      + collapse*(rubble-.017) - .021)
  }
  const sand = z < -1 ? smooth(.03,1.66,bankDistance(x,z,-4))*(1-field) : 0
  if (sand > 0) {
    // Broad windward ramps end in a short steeper slip face. A second,
    // oblique wave breaks the crests where the wind changes direction.
    const gust = swellNoise(.19*x-.18*z,.29*z+.07*x,852)
    const wind = .52*(gust-.5) + x * .26 + z * .103 + .37 * swellNoise(x * .24, z * .47, 51)
    const phase = wind - Math.floor(wind)
    const crest = .57+.23*gust
    const slope = Math.min(phase/crest,(1-phase)/(1-crest))
    // The lee face dies out in sheltered hollows between overlapping dunes.
    const shelter = smooth(.18,.71,swellNoise(x*.31,z*.42,853))
    const dune = smooth(0, 1, slope) * (.41+.59*shelter) * (.17 + .32 * swellNoise(x * .21, z * .38, 42))
    const swale = swellNoise(x * .64, z * .91, 87)
    height += sand * (dune - .13 + .088 * (swale - .5))
  }
  return height+endBank(x,z)+.126*spill(x,z)**2
}
