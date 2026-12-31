// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Corrected the pale beech swatch and bounded the pigment of fallen leaves.
import { Color } from 'three'
import { ownerOf } from '../ownership.js'
import { finite } from '../validation.js'
import { roots } from './roots.js'
import { form } from './forms.js'
import { species } from './leaves.js'
import { litterLevels } from './levels.js'
import { bearing } from './bearing.js'
import { leafMat } from './mat.js'
import { forestBatches } from './variants.js'
import { pile } from './support.js'

const beds = {
  crossing:['seed','needle','rot','duff','crumb','splinters','rot'], roots:['rot','chip'], ivy:['rot','needle','crumb','rot','chip','needle','bark','crumb','beech','rot'],
  drift:['splinters','wood','wood','chip','splinters','wood','splinters','bark'],
  autumn:['maple','oak','birch','hornbeam','beech','poplar','beech','oak'],
  forest:['oak','beech','beech','maple','hornbeam','birch','poplar','oak','beech','wood','wood','stone','pebble','pebble'],
  shingle:['stone','stone','pebble','pebble','pebble'],
  mulch:['beech','oak','hornbeam','birch','oak','needle','poplar','maple','bark','beech','chip','oak'],
  needles:['needle','thuja','thuja','cone','needle','thuja','needle','thuja','needle','thuja','thuja','needle','thuja'],
  verge:['straw','straw','chip','straw','straw','straw','straw','straw','wood'],
  wall:['petal','seed','petal']
}
// Open woodland favours broad leaves. Other surfaces keep their existing mix.
const woodland = [...beds.forest, 'beech', 'oak', 'birch', 'maple', 'hornbeam']
const colours = {
  splinters:[0x987d60,0xd3c3a9,0x645043], bark:[0x493326,0x674737],
  wood:[0x734e32,0x926946,0x533926,0x896347], chip:[0x694331,0x996742],
  husk:[0xb79962,0xe3c582,0xd1ae75,0xe9d9b8],
  crumb:[0x71442b,0x785030,0x885735,0x503825],
  oak:[0x884a25,0xa65d32,0xc1894b], birch:[0xdbaf3a,0xd5a64e,0xb99831],
  poplar:[0xe0ba4b,0xc08932,0xce933f], hornbeam:[0x8c5631,0xb57541,0x9e652e],
  pebble:[0x70685d,0x837c6a,0x554f49,0x938369], stone:[0x706758,0x655b54,0x827968,0x96826b],
  beech:[0xae6129,0xc47a38,0xb6a68d],
  maple:[0xf6c84c,0xd18a32,0xa95232,0xebaa52,0xd4a347,0xc38f4a,0xecd480], rot:[0x644333,0x855a32,0x483929],
  duff:[0x683e2a,0x966345,0x503b30], needle:[0x946241,0x624437], thuja:[0xb26e49,0x643a28], cone:[0x503329],
  straw:[0xd3b680,0x99805b], seed:[0xb59262], petal:[0xffefd7,0xf5c794,0xf6d8cc,0xe9d8a9]
}
const lengths={husk:.043,crumb:.055,duff:.18,splinters:.24,bark:.13,wood:.36,chip:.11,oak:.115,birch:.073,hornbeam:.097,poplar:.092,stone:.081,pebble:.053,beech:.081,maple:.123,rot:.105,needle:.088,thuja:.215,cone:.042,straw:.44,seed:.024,petal:.024}
const ages = { spring: .2, summer: .12, autumn: .32, winter: .71 }
const clamp = x => Math.max(0, Math.min(1, x))

function colourOf(kind, phase, light, age, season, blade) {
  const tones = colours[kind]
  const c = new Color(tones[Math.floor(phase * tones.length)])
  if (blade) {
    if (season === 'spring' || season === 'summer')
      c.lerp(new Color(phase < .5 ? 0x7c792e : 0x657032), (1 - age) * (season === 'summer' ? .86 : .61))
    if (season === 'winter') c.lerp(new Color(0x756048), .49)
    c.lerp(new Color(0x563320), age * .87)
  }
  // The same pigment feeds both the distant print and the live leaf.
  // Keep the hue when a bright swatch lands in an exposed patch.
  if (blade) light = Math.min(light,.52 / Math.max(c.r,c.g,c.b))
  return c.multiplyScalar(light)
}

// The weather layer supplies the same collection field as the small
// needle scatter. A caller's deposit or transport remains authoritative.
export function settleLitter(ground, setup, options) {
  const { size, centre, contacts, floor, catchment, slab, info } = setup
  const { bedType = 'forest', density = bedType === 'forest' ? 45 : 160, wind = 0, pressure = () => 0,
    deposit, transport, sourceBounds, season = 'autumn', decay, species: selection,
    bakedOnly = bedType === 'forest' && ground.quality === 'low' } = options
  let seed = options.seed ?? 42
  finite(seed, 'Litter seed')
  finite(wind, 'Litter wind')
  const forest = ground.layers.length === 1 && ground.layers[0].surface.name === 'forestFloor'
  const leafy = forest && ['forest','autumn','mulch'].includes(bedType)
  const kinds = forest && bedType === 'forest' ? woodland : beds[bedType]
  if(!Array.isArray(kinds) || !Number.isFinite(density) || density<0) throw new RangeError('Invalid litter bed or density')
  if(sourceBounds && (sourceBounds.length!==4 || !sourceBounds.every(Number.isFinite)
    || sourceBounds[2]<sourceBounds[0] || sourceBounds[3]<sourceBounds[1]))
    throw new RangeError('Invalid litter source bounds')
  if (!Object.hasOwn(ages, season) || (decay != null && !(Number.isFinite(decay) && decay >= 0 && decay <= 1)))
    throw new RangeError('Expected spring, summer, autumn or winter and decay between 0 and 1')
  if (selection && (!Array.isArray(selection) || !selection.length || !selection.every(s => species.includes(s))))
    throw new RangeError('Expected one or more deciduous leaf species')
  const slabDrift = slab && bedType === 'autumn'
  const levels = litterLevels(ground), owner = ownerOf(ground.mesh.material)
  const rootSeed=seed
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const [width,depth]=size, x0=centre[0]-width/2,z0=centre[1]-depth/2
  const rooted = ['ivy','roots','crossing'].includes(bedType)
  if (rooted) {
    owner.onRelease(roots(ground, levels.root(), rand, centre[0] - Math.min(.62, width*.25), centre[1], bedType))
    seed = rootSeed
  }
  const at = rooted ? (x,z) => ground.at(x,z) ?? floor(x,z) : floor
  const tiles = new Map(), pending = [[], [], []]
  const columns = Math.ceil(width / 10), rows = Math.ceil(depth / 10)
  const sx = width / columns, sz = depth / rows
  // An upwind source may lie entirely outside the bed. Clip after
  // transport, or skip out-of-bounds samples early when nothing moves.
  const [minX,minZ,maxX,maxZ]=sourceBounds??[x0,z0,x0+width,z0+depth]
  const startX=transport?minX:Math.max(minX,x0),startZ=transport?minZ:Math.max(minZ,z0)
  const spanX=transport?maxX-startX:Math.max(0,Math.min(maxX,x0+width)-startX)
  const spanZ=transport?maxZ-startZ:Math.max(0,Math.min(maxZ,z0+depth)-startZ)
  const count=spanX*spanZ*density*({low:.24,medium:.55,high:1}[ground.quality])
  finite(count, 'Litter candidate count')
  const support = count ? pile(size, centre, at, ground.quality) : null
  const weight = decay ?? (bedType === 'mulch' ? .76 : ages[season])
  const driftX = .066*Math.cos(wind), driftZ = -.066*Math.sin(wind)
  const project = bakedOnly ? [bearing(at)] : [bearing(at), bearing(at), bearing(at)]
  function settle(tile, p) {
    p.fit = project.map((fit, i) => fit(tile.shapes[i], p))
    support.place(tile.shapes[0], p)
    tile.items.push(p)
  }
  for(let i=0;i<count;i++){
    let x=startX+rand()*spanX,z=startZ+rand()*spanZ
    // Trace short streamlines before settling. The callback gives a local
    // displacement in metres for the whole deposition event.
    if(transport){
      for(let step=0;step<4;step++){
        const d=transport(x,z)
        x+=finite(d?.[0], 'Litter transport X')*.25
        z+=finite(d?.[1], 'Litter transport Z')*.25
      }
      if(x<x0||x>x0+width||z<z0||z>z0+depth) continue
    }
    let trap=0, open=1
    if(slabDrift && !transport){
      // Reduce travel at the nearest lip of a staggered 90 × 60 cm slab.
      // Windward corners trap pieces on both axes. Preserve open joints
      // between gusts and keep a loose scatter on the slab faces.
      const row=Math.floor(z/.6)
      const u=x/.9+.5*(row&1)
      const ex=(u-Math.round(u))*.9,ez=z-.6*Math.round(z/.6)
      const gust=.54+.22*Math.sin(7*x+3*z)+.19*Math.sin(11*z-5*x)
      // Near a T-junction the cross seam arrests moving fragments
      // before they can blow across the next slab.
      const lip=Math.exp(-62*ex*ex),seam=Math.exp(-88*ez*ez)
      const corner=lip*seam
      const pullX=Math.min(.97,(gust+.58*corner)*lip)
      const pullZ=Math.min(.97,(gust+.58*corner)*seam)
      trap=Math.min(1,.32*(lip+seam)+.81*corner)*Math.max(0,gust)
      x=Math.max(x0,Math.min(x0+width,x-ex*pullX))
      z=Math.max(z0,Math.min(z0+depth,z-ez*pullZ))
    }
    // A down-slope step into a hollow. A raised lip upwind makes a
    // sheltered pocket, but its crest is still exposed to the wind.
    if (!deposit && !transport && !slabDrift) {
      const d = .077
      const y = at(x,z)
      let lowest = y, nextX = x, nextZ = z, high = y
      for (let k = 0; k < 4; k++) {
        const a = Math.max(x0, Math.min(x0+width, x + (k === 0 ? d : k === 1 ? -d : 0)))
        const b = Math.max(z0, Math.min(z0+depth, z + (k === 2 ? d : k === 3 ? -d : 0)))
        const h = at(a,b)
        if (h < lowest) { lowest = h; nextX = a; nextZ = b }
        high = Math.max(high, h)
      }
      const move = .84 * clamp((y-lowest)*56)
      x += (nextX-x)*move
      z += (nextZ-z)*move
      trap = clamp(23 * (high - y - .42 * (y - lowest)))
      if (info) {
        const covered = clamp(info.sample(x,z,2))
        const shelter = info.sample(x-driftX,z-driftZ,2)
        trap = Math.max(trap, clamp(shelter-covered))
        open = 1 - .93*covered
      }
    }
    const cross=(x-centre[0])*Math.cos(wind)-(z-centre[1])*Math.sin(wind)
    const along=(x-centre[0])*Math.sin(wind)+(z-centre[1])*Math.cos(wind)
    const bank=cross-.39*Math.sin(along*1.7)-.14*Math.sin(along*5+x)
    const eddy=.5+.3*Math.sin(along*3+cross*4)+.2*Math.sin(z*12-x*6)
    const amount = deposit ? finite(deposit(x,z), 'Litter deposit')
      : bedType === 'forest' && forest ? (.26 + .56*eddy + .8*(catchment?.sample(x,z,2) ?? .1))
        * (1-.78*setup.fields.sample(x,z,3))
      : bedType === 'forest' ? .14 + .4*eddy + .72*(catchment?.sample(x,z,2) ?? .1)
      : .026 + (.38+.81*eddy)*Math.exp(-bank*bank*(.7+3*eddy)) + .42*eddy**3
    const press = clamp(finite(pressure(x,z), 'Litter pressure'))
    let wake = 0
    if (slabDrift && !transport && !deposit) {
      const offset = .055 + .052 * eddy
      const a = x - offset*Math.cos(wind), b = z + offset*Math.sin(wind)
      wake = clamp(160 * (support.top(a,b)-at(a,b)))
    }
    if(rand()>open*((amount+.61*wake)*(1-.68*press)+trap*(deposit?0:.46))) continue
    // Thin fragments catch in depressions and survive trampling.
    const fragments=bedType==='mulch' && i<count*(.14+.52*press)
    // Light broken husks accumulate along the toe before the
    // heavier winged seeds settle. Keep whole flowers on the fringe.
    const toe=bedType==='wall' && amount>.69 && eddy>.28
    let kind = fragments ? 'crumb' : bedType==='wall' && i<count*(toe?.53:.27) ? 'husk'
      : bedType==='autumn' && !selection && i<count*(.13+.39*press+.24*trap) ? 'crumb'
      : bedType==='needles' && i<count*.42 ? 'duff'
      : bedType==='drift' && i<count*.18 ? 'splinters' : kinds[Math.floor(rand()*kinds.length)]
    const blade = species.includes(kind), mineral = kind==='pebble' || kind==='stone'
    if (blade && selection) kind = selection[Math.floor(rand()*selection.length)]
    const phase = rand()
    const age = blade ? clamp(weight + (phase-.5)*Math.min(.6, 2*weight, 2-2*weight)) : 0
    const variant = Math.floor(rand()*(kind==='petal'?5:3)) + (blade && rand()<age*.82 ? 3 : 0)
    // Heavy branches strand at the leading edge and turn with the
    // current. Lighter twigs collect at wider angles around them.
    const rollSize=rand()
    const sizeRoll=toe && kind==='husk'?.51+.49*rollSize:rollSize*(!fragments && bedType==='mulch'?1-.54*press:1)
    const snag=bedType==='drift' && kind==='wood' && sizeRoll>.944 && eddy>.48
    // Lightweight petals reach further into the wake than heavy cups.
    const petalScale=kind==='petal'?.54+.33*eddy+.13*(variant===1):1
    const length = lengths[kind] * (blade ? .63+.64*sizeRoll : mineral ? .33+.72*sizeRoll :
      kind==='wood' ? .26+.82*sizeRoll : .12+sizeRoll**1.65) * (snag?1.57:petalScale)
    const spread=wake>.35?1.7:snag?.54:kind==='petal'?1.2+3.1*eddy:bedType==='verge'?1.25:4
    const flow=wind+Math.PI*.5+.7*Math.cos(along*1.7)
    const scuff=bedType==='mulch'?press*press:0
    const angle=flow+(Math.PI*.5-flow)*scuff+(rand()-.5)*spread*(1-.62*scuff)
    const dx=Math.cos(angle)*length,dz=-Math.sin(angle)*length
    const curl = mineral || kind==='wood' ? .82+.33*rand() :
      (1-.87*press)*(.68+.48*rand())*(1-.71*age*age)
    const flat = blade || kind==='rot' ? curl*.18 : curl
    const breadth = length*(.82+.36*rand())
    const colour = colourOf(kind, phase, .68+.56*rand(), age, season, blade)
    const col = Math.min(columns-1, Math.floor((x-x0)/sx)), row = Math.min(rows-1, Math.floor((z-z0)/sz))
    const key = (row*columns+col) + kind + variant
    let tile = tiles.get(key)
    if (!tile) {
      const shapes = bakedOnly && !(leafy && blade)
        ? [form(kind, 0, variant)] : [0,1,2].map(level => form(kind, level, variant))
      tile = { tx: x0+(col+.5)*sx, tz: z0+(row+.5)*sz, kind, variant, shapes, items: [] }
      tiles.set(key, tile)
    }
    const p = { kind, cx:x, cz:z, dx, dz, length, breadth, colour, age, phase, curl, flat }
    if (slabDrift) settle(tile, p)
    else pending[mineral ? 0 : kind==='wood' ? 1 : 2].push(tile, p)
  }
  for (const layer of pending) for (let i=0; i<layer.length; i+=2) settle(layer[i], layer[i+1])
  if (tiles.size) {
    const mat = leafy
      ? leafMat(tiles, setup, ground.quality, { seed: rootSeed, season, density, bedType }) : null
    if (!bakedOnly) {
      const packed = leafy && forestBatches(tiles)
      // Only live geometry needs to stay with the owner after baking.
      for (const tile of (packed ? packed.groups : tiles).values()) {
        owner.local.push(...tile.shapes)
        levels.add(tile, tile.familyData ? packed.map : null)
      }
    }
    support.bake(ground, contacts, mat, bakedOnly)
  } else if (rooted) ground.setContacts(contacts)
  levels.tint()
  return levels.update
}
