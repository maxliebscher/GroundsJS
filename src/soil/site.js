// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Keep transferable field samples separate from the query functions.
// Bed-local fields in metres. Only the sun mask admits direct light. The
// sky also reaches the litter in a fully shaded patch.
import { hash4 } from '../hash.js'
import { woodlandColonies } from '../moss-colonies.js'
import { forestRoots, outcropField } from '../outcrops.js'
import { clamp, mix, smooth, swellNoise as noise } from '../surfaces/base.js'
import { checkArea, finite } from '../validation.js'

function stones(seed) {
  // Each outcrop and its damp apron stay inside the parent cell.
  const roll = [], patch = [], pitch = 1.37
  return (x,z) => {
    const i = Math.floor(x/pitch), j = Math.floor(z/pitch)
    hash4(i,j,seed+291,roll)
    if (roll[3] < .42) return 0
    const u = x - pitch*(i+.22+.56*roll[0])
    const v = z - pitch*(j+.22+.56*roll[1])
    const r = .056 + .135*roll[2]**2
    if (Math.abs(u) > 1.38*r || Math.abs(v) > 1.38*r) return 0
    hash4(i,j,seed+292,patch)
    const a = (u+v*(patch[0]-.5)*.8)/r, b = v*(1.08+patch[1]*.45)/r
    const d = Math.max(a*a+b*b,1.22*a-.4*b,-.83*a-.94*b)
    return r * (.26+.33*patch[2]) * Math.sqrt(Math.max(0,1-d)) *
      (.91+.18*noise(17*x,21*z,seed+293))
  }
}

// A worn footway follows a bend through the field. Narrower wear
// branches off on one side. Both are measured across the tread in metres.
function footway(seed) {
  const [a,b,c] = hash4(0,0,seed+618)
  const angle = .18+.69*b, dx = Math.cos(angle), dz = Math.sin(angle)
  const offset = (a<.5 ? -1 : 1)*(2.9+1.55*c)
  return (x,z,rough)=>{
    const u = x*dx+z*dz, v = z*dx-x*dz
    const centre = offset+1.06*Math.sin(.33*u+6*a)+.34*Math.sin(.72*u+4*b)
    const edge = .073*rough+.11*(noise(1.7*u,2.4*v,seed+653)-.5)
    const d = v-centre+edge
    const width = .211+.145*noise(.57*u,.71*v,seed+654)
    const tread = 1-smooth(.22*width,1.35*width,Math.abs(d))
    const branch = d+Math.sign(offset)*.38*Math.max(0,u+1.7)**1.17
    const spur = (1-smooth(0,width,Math.abs(branch)))*smooth(-1.7,.1,u)
    const wear = .74+.30*noise(.37*u,.64*v,seed+655)
    return clamp(Math.max(tread,.70*spur)*wear)
  }
}

function sampler({ wood, autumn, long, seed, size, centre, shade, height, outcrops }) {
  const angle = seed*.7421
  const caps = outcrops ? outcropField(outcrops) :
    wood && forestRoots(size, centre, { cos:Math.cos(angle), sin:Math.sin(angle), scale:1 })
  const stone = wood && !outcrops && stones(seed)
  const path = long && footway(seed)
  const point = []
  return (x,z,out) => {
    // Keep the local habitat (openings, shelter and litter retention)
    // independent of the projected area of the light source.
    const warp = noise(.49*x-.21*z,.53*z+.18*x,seed+1)-.5
    const u = .82*x+.57*z+.43*warp, v = .82*z-.57*x-.29*warp
    const rise = noise(.31*u,.39*v,seed+2)-.5
    const roll = noise(1.25*u,1.91*v,seed+3)-.5
    const bank = noise(4.2*u+roll,4.7*v,seed+4)
    const grain = noise(13*x-6*z,13*z+6*x,seed+5)
    const hollow = smooth(.006,.22,-.47*rise-.49*roll-.32*(bank-.5))
    const y = (.32*rise+.118*roll+.037*(bank-.5)+.011*(grain-.5)) * (wood ? 1 : .62)
    const opening = wood ? noise(.56*u,1.23*v,seed+6) :
      noise(.78*u+.17*v+.36*roll,.82*v-.19*u-.46*rise,seed+103)
    const gap = noise(2.61*u+.3*roll,3.54*v+.6*warp,seed+7)
    const fleck = wood ? noise(8.4*x+3*z,8.4*z-3*x,seed+8) : 0
    const light = .51*opening+.27*gap+.15*fleck+.07*grain
    const edge = autumn ? .573 : .616
    const sun = shade === undefined ? (wood ? smooth(edge-.043,edge+.057,light) : 1) :
      1-clamp(finite(typeof shade === 'function' ? shade(x,z) : shade,'Shade'))

    const cap = caps && caps(x,z,point)
    const root = cap ? cap[0] : 0
    const pebble = stone ? stone(x,z) : 0
    const rock = Math.max(outcrops && cap ? cap[1] : 0,smooth(.002,.016,pebble))
    const lift = Math.max(pebble,cap ? cap[2] : 0)
    const grainLine = cap && root ? cap[3]*270 : 0
    const shelter = !wood && shade===undefined ? (long ? .45 : .12)+.33*bank : 1-sun
    const wet = clamp(.035+.38*hollow+.18*shelter+.13*(1-bank)+.09*warp+(wood ? .043 : 0))
    const pocket = smooth(.20,.87,.49*noise(1.7*u,2.1*v,seed+9)+.25*gap+.26*bank)
    const old = .43*noise(.57*u,.92*v,seed+10)+.36*bank+.21*grain
    // Broad changes in productivity affect the amount and brightness of
    // cut fibre and crowns together, independent of the direct lighting.
    // Change direction and scale at each octave. Otherwise the banks
    // form regular diagonal bands when seen straight down from 30 m.
    const growth = wood ? .5 : smooth(.29,.71,.52*opening+
      .26*noise(1.59*u-1.1*v+.28*warp,1.49*v+1.02*u-.32*roll,seed+104)+
      .22*noise(.32*u+.23*v,.46*v-.21*u,seed+105))
    out.y = y + lift + (height ? finite(height(x,z),'Height') : 0)
    out.sun = sun
    out.wet = wet
    out.rock = rock
    out.root = root*(1-rock)
    out.bark = grainLine
    out.hollow = hollow
    out.lift = lift
    out.drift = wood ? clamp(.11+.84*pocket+.29*hollow-.15*sun) :
      clamp((long ? .36 : .12)+.55*pocket+.21*shelter-.12*hollow+.27*(growth-.5))
    if (!wood) {
      // Finer grasses and broader yellow-green leaves grow together in
      // irregular stands. Keep the smaller patches within a mower pass.
      const species = noise(.38*u-.19*v+.22*rise,.44*v+.15*u+.23*warp,seed+133)
      const stand = long ? .39*species+.61*noise(1.43*x+.48*z,.96*z-.68*x,seed+134) :
        .76*species+.24*noise(.55*x+.29*z,.48*z-.35*x,seed+134)
      out.species = smooth(.27,.73,stand)
      const dry = noise(.35*u-.06*v+.21*roll,.48*v+.21*u-.14*warp,seed+132)
      out.cured = smooth(.57,.84,.57*dry+.36*(1-wet)+.07*bank)
      // The centre-to-centre distance of adjacent passes is 1.82 m.
      // Reverse the lay across the whole swath, including the cut tips.
      const across = .80*x-.60*z
      const lane = long ? 0 : Math.sin(across*Math.PI/1.82+seed*.381)
      out.lay = 2*smooth(-.49,.49,lane)-1
      if (long) {
        // Several neighbouring crowns belong to one stand. Low ribbons
        // of damp ground run along the slope and cross those boundaries.
        const s = .91*x-.41*z+1.7*warp, t = .41*x+.91*z+.75*roll
        const reach = noise(.155*s,.255*t,seed+141)
        const broad = noise(.32*t+.12*s,.29*s-.21*t,seed+142)
        out.variety = smooth(.31,.72,.64*reach+.27*broad+.09*pocket)
        const low = noise(.094*t-.045*s,.29*s+.17*t+.18*roll,seed+143)
        out.swale = smooth(.49,.81,.82*low+.18*(.5-rise)-.15*roll)
        out.trail = path(x,z,roll+bank-.5)
      }
    }
    out.growth = growth
    out.bed = bank
    out.age = old
    out.grain = grain
  }
}

// Convolve the openings with a uniform solar disc. At a 20 m crown height
// a half-degree diameter gives a 174.5 mm penumbra. Subsample the rim of
// each kernel cell once. Full sun and full shade are fixed points.
export function canopyLight(field,w,h,dx,dz) {
  const radius = 20*Math.tan(Math.PI/720)
  const rx = Math.min(w-1,Math.floor(radius/dx+.5)), rz = Math.min(h-1,Math.floor(radius/dz+.5))
  const taps = []
  let total = 0
  for (let z=-rz; z<=rz; z++) for (let x=-rx; x<=rx; x++) {
    let weight = 0
    for (let j=-3; j<=3; j++) for (let i=-3; i<=3; i++)
      if (((x+i/7)*dx)**2+((z+j/7)*dz)**2<=radius**2) weight++
    if (weight) taps.push({ x,z,weight,offset:x+z*w })
    total+=weight
  }
  const sun = new Uint8Array(w*h)
  for (let k=0; k<sun.length; k++) sun[k] = field[k*4]
  for (let j=0,k=0; j<h; j++) for (let i=0; i<w; i++,k++) {
    let light = 0
    if (i>=rx && i<w-rx && j>=rz && j<h-rz) {
      for (const tap of taps) light+=sun[k+tap.offset]*tap.weight
    } else for (const tap of taps)
      light+=sun[clamp(i+tap.x,0,w-1)+w*clamp(j+tap.z,0,h-1)]*tap.weight
    field[k*4] = Math.round(light/total)
  }
}

// A fixed, common lattice for queries, the adaptive mesh, contact fitting
// and filtered masks. Every level is an integer subdivision of the same bed.
export function soilSamples(kind, options = {}, window) {
  const wood = kind === 'beech'
  const { size:bounds = [36,36], centre = [0,0], seed = 41, season = 'autumn', cut = 'mown',
    height, shade, outcrops } = options
  const size = window?.size ?? bounds
  if (window) {
    // Keep interpolation and the first climate texel anchored to the
    // original lattice, even when only a sub-rectangle is populated.
    const layout = {x0:centre[0]-bounds[0]/2,z0:centre[1]-bounds[1]/2,
      w:Math.ceil(bounds[0])*32+1,h:Math.ceil(bounds[1])*32+1}
    window = { ...window,layout }
  }
  checkArea(size,centre)
  if (Math.max(...size)>64) throw new RangeError('Soil beds support up to 64 m per side')
  if (!Number.isSafeInteger(seed)) throw new RangeError('Seed must be an integer')
  if (wood && !['summer','autumn'].includes(season)) throw new RangeError('Season must be summer or autumn')
  if (!wood && !['mown','long'].includes(cut)) throw new RangeError('Cut must be mown or long')
  if (height != null && typeof height !== 'function') throw new TypeError('Expected height(x, z) in metres')
  if (outcrops != null && !Array.isArray(outcrops)) throw new TypeError('Expected an array of outcrops')
  const autumn = wood && season==='autumn', long = !wood && cut==='long'
  const columns = Math.ceil(size[0])*32, rows = Math.ceil(size[1])*32
  const w = columns+1, h = rows+1, count = w*h
  const dx = size[0]/columns, dz = size[1]/rows
  const x0 = centre[0]-size[0]*.5, z0 = centre[1]-size[1]*.5
  const x1 = x0+size[0], z1 = z0+size[1]
  // The mesh and the cell address must both survive the float32 trip.
  // Use group translation for a bed far from the scene origin.
  for (const [lo,hi,step] of [[x0,x1,dx],[z0,z1,dz]]) {
    if (Math.fround(lo)===Math.fround(lo+step) || Math.fround(hi-step)===Math.fround(hi))
      throw new RangeError('Soil vertices coincide at this scale or centre')
  }
  for (const cap of outcrops ?? []) {
    const points = cap.kind==='stone' ? [cap.centre] : cap.points
    for (const point of points) {
      finite(point?.[0],'Outcrop X')
      finite(point?.[1],'Outcrop Z')
    }
  }
  const sample = sampler({ wood, autumn, long, size:bounds, centre, seed, height, shade, outcrops })
  const heights = new Float32Array(count), climate = new Uint8ClampedArray(4*count)
  const ground = new Uint8ClampedArray(4*count)
  // Preserve the leaf supply before clipping it to exposed roots. The
  // overhead projection uses this to let low wood sink into the drifts.
  const fall = wood && !outcrops ? new Uint8Array(count) : null
  // The CPU transfers these fields to the pigment and orientation
  // of individual pieces before projecting them into the survey.
  const stride = wood ? 1 : long ? 5 : 3
  const habitat = new Uint8ClampedArray(count*stride)
  const pile = new Float32Array(count), point = {}
  const colonies = woodlandColonies(seed), growth = []
  // The first pass finds the raised obstacles. Their shoulders catch
  // moisture and leaves in the second pass, even across a lattice edge.
  for (let j=0,k=0; j<h; j++) for (let i=0; i<w; i++,k++) {
    sample(x0+i*dx,z0+j*dz,point)
    heights[k] = finite(Math.fround(point.y),'Soil height')
    pile[k] = point.lift
    climate[4*k] = 255*point.sun
    climate[4*k+1] = 255*point.wet
    climate[4*k+2] = 255*point.age
    climate[4*k+3] = 255*point.drift
    ground[4*k] = 255*point.root
    ground[4*k+1] = 255*point.rock
    ground[4*k+2] = 255*point.hollow
    const tone = .28*point.bed+.31*point.grain+.41*point.age+point.bark
    ground[4*k+3] = 255*(wood ? tone : mix(.5,mix(tone,point.growth,.63),.56))
    if (!wood) {
      const p = stride*k
      habitat[p] = 255*point.species
      habitat[p+1] = 255*point.cured
      if (long) {
        habitat[p+2] = 255*point.trail
        habitat[p+3] = 255*point.variety
        habitat[p+4] = 255*point.swale
      } else habitat[p+2] = 127*point.lay+128
    }
  }
  const span = Math.min(7,Math.max(1,Math.round(.09/Math.max(dx,dz))))
  for (let j=0,k=0; j<h; j++) for (let i=0; i<w; i++,k++) {
    const p = k*4, x = x0+i*dx, z = z0+j*dz
    const contact = Math.max(pile[k-Math.min(i,span)],pile[k+Math.min(columns-i,span)],
      pile[k-Math.min(j,span)*w],pile[k+Math.min(rows-j,span)*w])
    const apron = smooth(.002,.036,contact-.59*pile[k])
    const exposed = smooth(.014,.064,pile[k])
    // Sheltered pockets of thatch hold moisture even in direct daylight.
    // They are independent of the projected sun mask.
    const pocket = wood ? 0 : smooth(.43,.73,noise(3.13*x-.81*z,2.77*z+1.23*x,seed+154))
    const damp = clamp(climate[p+1]/255+.23*apron-.19*exposed+.14*pocket)
    const age = climate[p+2]/255, grain = ground[p+3]/255
    const shelter = !wood && shade===undefined ? (long ? .46 : .17)+.29*age : 1-climate[p]/255
    const suitability = clamp(.38*shelter+.57*damp+.71*age-(wood ? .82 : .64)
      +.72*apron-.55*exposed+(long ? .06 : .23)*pocket)
    colonies(x,z,suitability,damp,age,grain,noise(x*15,z*14,seed+12),growth)
    if (wood) {
      // A low ribbon of litter catches just beyond the moss apron.
      // Compare with the raised wood and stone on both sides.
      const r = 3*span
      const shoulder = Math.max(pile[k-Math.min(i,r)],pile[k+Math.min(columns-i,r)],
        pile[k-Math.min(j,r)*w],pile[k+Math.min(rows-j,r)*w])
      const trap = smooth(.005,.056,shoulder-pile[k])
      habitat[k] = 255*clamp(.65*trap+.31*apron+.55*ground[p+2]/255)*(1-exposed)
    }
    const moss = clamp(growth[0]*(wood ? 1.19 : .98))
    heights[k] += growth[1]*(wood ? .68 : .34)
    climate[p+1] = damp*255
    climate[p+2] = moss*255
    if (fall) fall[k] = climate[p+3]
    climate[p+3] = 255*clamp(climate[p+3]/255+.26*apron)*(1-.96*exposed)*(1-.91*moss)
  }

  // A supplied light field already describes the incident light.
  if (wood && shade===undefined) canopyLight(climate,w,h,dx,dz)
  return { wood, autumn, long, window, canopy:wood && shade===undefined,
    drought:!wood && options.drought===true, seed, w, h, dx, dz, x0, z0, x1, z1, heights,
    climate:new Uint8Array(climate.buffer), ground:new Uint8Array(ground.buffer), fall, habitat }
}

export function soilSite(kind,options) {
  return readSite(soilSamples(kind,options))
}

export function readSite(data) {
  const { wood,long,w,h,x0,x1,z0,z1,dx,dz,climate,heights,ground,habitat } = data
  const columns = w-1, rows = h-1, stride = long ? 5 : 3
  const {x0:origin,z0:back} = data.window?.layout ?? data
  const offsetX = (x0-origin)/dx, offsetZ = (z0-back)/dz
  const inside = (x,z) => x>=x0 && x<=x1 && z>=z0 && z<=z1
  // The two diagonals alternate to match the binary triangle subdivision.
  function read(x,z,out) {
    const a = clamp((x-origin)/dx-offsetX,0,columns), b = clamp((z-back)/dz-offsetZ,0,rows)
    const i = Math.min(columns-1,Math.floor(a)), j = Math.min(rows-1,Math.floor(b))
    const k = i+j*w, odd = (i+j)&1
    const u = odd ? 1-(a-i) : a-i, v = b-j
    const lo = k+odd, hi = k+1-odd+w, mid = u>v ? k+1-odd : k+odd+w
    const l = 1-Math.max(u,v), m = Math.abs(u-v), r = Math.min(u,v)
    const y = l*heights[lo]+m*heights[mid]+r*heights[hi]
    if (!out) return y
    const channel = (array,n,stride=4) =>
      (l*array[lo*stride+n]+m*array[mid*stride+n]+r*array[hi*stride+n])/255
    out.y = y
    out.sun = channel(climate,0)
    out.damp = channel(climate,1)
    out.moss = channel(climate,2)
    out.drift = channel(climate,3)
    out.root = channel(ground,0)
    out.rock = channel(ground,1)
    out.hollow = channel(ground,2)
    out.tone = channel(ground,3)
    if (wood) out.trap = channel(habitat,0,1)
    else {
      out.species = channel(habitat,0,stride)
      out.cured = channel(habitat,1,stride)*(1-smooth(.35,.73,out.damp))*(1-.64*out.moss)
      out.lay = long ? 0 : (255*channel(habitat,2,stride)-128)/127
      if (long) {
        out.trail = channel(habitat,2,stride)
        out.variety = channel(habitat,3,stride)
        out.swale = channel(habitat,4,stride)
      }
    }
    return out
  }
  return { ...data,inside,read }
}

export function poreWater(damp,rain) {
  return mix(damp,1,rain)
}

// Cracking is limited to dry exposed ground even when the sediment texture
// repeats under a shaded bank. The same envelope is used by the TSL graph.
export function crackExposure(sun,water,moss) {
  return smooth(.51,.91,sun)*(1-smooth(.20,.49,water))*(1-smooth(.03,.38,moss))
}
