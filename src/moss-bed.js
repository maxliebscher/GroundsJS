// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated relief, shoot density and ageing pigments for woodland colonies.
// Modified the placement of cushions that escape from deep joints.
// Modified the distant woodland canopy to carry colony colour and sparse margins.
// Pass the joint type to the shoot placement step.
import { DataUtils, Vector4 } from 'three'
import { fieldUpload } from './fields.js'
import { shootMap, growShoots } from './moss-shoots.js'
import { finite } from './validation.js'
import { hash4 } from './hash.js'
import { clamp, smooth, swellNoise } from './surfaces/base.js'

// XY is the prevailing direction of the runners. ZW are the heights in
// metres where the sheltered skirt gives way to exposed growing tips.
export function mossProfile(surface, weather) {
  if (!(weather?.moss > 0)) return null
  const forest = surface === 'forestFloor' && weather.growth === 'carpet'
  const paving = surface === 'wildCobbles' || surface === 'roadSlabs'
  const joints = weather.growth === 'joints'
    ? paving || surface === 'cobbles' || surface === 'slabs'
    : paving && !weather.growth && !(weather.mud > .56)
  if (!forest && !joints) return null
  const wind = weather.wind
  const angle = wind && (wind[0] || wind[1]) ? Math.atan2(wind[1], wind[0]) : .68 + 2.4 * (weather.seed ?? 0)
  return new Vector4(Math.cos(angle), Math.sin(angle), forest ? .016 : .002, forest ? .056 : .012)
}

// The bevel and the entire stone scale together. On large slab plots a
// sawn joint can fit between two samples. Include its shoulders without
// widening the actual stone relief or the sediment mask.
export function jointHabitat(layer, depth, spacing) {
  const relief = layer.surface.relief * layer.scale
  const sawn = layer.surface.name === 'slabs' || layer.surface.name === 'roadSlabs'
  const step = Math.min(.008*layer.scale, spacing)
  const shelter = low => smooth(.46*relief, .93*relief, low)
  if (sawn) return (x, z, low, margin = 0) => {
    const pocket = Math.max(shelter(low), .68*margin)
    if (pocket >= .72) return pocket
    const flank = -Math.min(depth(x-step,z), depth(x+step,z), depth(x,z-step), depth(x,z+step))
    const lip = shelter(flank)
    if (!lip) return pocket
    const tongue = smooth(.44,.78,swellNoise(15*x+6*z,17*z-4*x,712))
    return Math.max(pocket, lip*(.095+.57*tongue))
  }
  // Rounded stones have low flanks as well as joints. Retain the damp
  // floor of the gap and favour a pocket enclosed in two directions.
  const span = .016*layer.scale
  return (x, z, low, margin = 0) => {
    const pocket = shelter(low)
    if (pocket === 0) return 0
    const cross = Math.max(Math.min(depth(x-span,z), depth(x+span,z)),
      Math.min(depth(x,z-span), depth(x,z+span)))
    const trough = smooth(.04*relief, .44*relief, low+cross)
    return pocket * (.61 + .39*Math.max(margin, trough, smooth(.80*relief, relief, low)))
  }
}

// Check the host's records before building any stand.
function checkBark(sites) {
  if (!Array.isArray(sites)) throw new TypeError('Expected an array of barkSites')
  for (const site of sites) {
    if (site?.at?.length!==3 || site.normal?.length!==3)
      throw new TypeError('Expected bark position and normal triples')
    const { at, normal, cover, moisture } = site
    for (let i=0; i<3; i++) {
      finite(at[i],'Bark position')
      finite(normal[i],'Bark normal')
    }
    if (finite(Math.hypot(...normal),'Bark normal')<1e-8)
      throw new RangeError('Expected a nonzero bark normal')
    if (finite(cover,'Bark cover')<0 || cover>1 || finite(moisture,'Bark moisture')<0 || moisture>1)
      throw new RangeError('Expected bark cover and moisture in [0,1]')
  }
}

// Distances are in bed metres. A tree excludes growth inside the bark.
// Broken shade and trapped water favour the lee just outside the trunk.
// Root and stone caps use their real footprint, including tapered forks.
export function prepareMoss(layer, weather, depth, spacing, caps, wetness) {
  const name = layer.surface.name, profile = mossProfile(name, weather)
  if (!profile) return null
  const forest = name === 'forestFloor', point = []
  const foot = forest && weather.treeFoot
  if (foot != null && forest && typeof foot !== 'function') throw new TypeError('Expected treeFoot(x, z) in metres')
  if (forest && weather.barkSites != null) checkBark(weather.barkSites)
  const distance = (x,z) => finite(foot(x,z), 'Tree foot distance')
  const root = (x,z) => caps(x,z,point)[0]
  let tile
  const bed = {
    forest, profile, sawn: name === 'slabs' || name === 'roadSlabs',
    survey: forest && caps?.grove ? woodlandSurvey : null,
    cobbles: name === 'wildCobbles' || name === 'cobbles',
    joint: forest ? null : jointHabitat(layer, depth, spacing),
    colonies: forest ? woodlandColonies(weather.seed) : null,
    climate: read => (x,z) => {
      const field = read(x,z)
      // Broad water fronts survive even in a uniformly shaded plot.
      const front = swellNoise(.63*x-.29*z, .51*z+.32*x, (weather.seed ?? 0)+1593)
      let lee = 0
      if (forest && caps) {
        const a = root(x-.081*profile.x, z-.081*profile.y)
        const b = root(x+.046*profile.x, z+.046*profile.y)
        lee = Math.max(.83*a, .43*b) * (1-root(x,z))
      }
      if (foot) {
        const d = distance(x,z)
        const wind = distance(x-.09*profile.x,z-.09*profile.y)
        const collar = smooth(-.015,.043,d)*(1-smooth(.09,.32,d+.09*(front-.5)))
        lee = Math.max(lee, collar*(.45+.55*smooth(-.04,.05,d-wind)))
      }
      field[0] = clamp(field[0] * (.76+.34*front) + .18*lee)
      field[1] = clamp(field[1] * (1+.85*lee))
      return field
    },
    support(x,z) {
      let open = 1
      if (caps) {
        const bank = caps(x,z,point)
        open = 1-smooth(.015,.94, caps.grove ? bank[0] : Math.max(bank[0],bank[1]))
      }
      return foot ? open*smooth(0,.044,distance(x,z)) : open
    },
    tile: () => tile ??= shootMap(forest),
    shoots: (group, map, climate, top, size, centre) =>
      growShoots(group, map, climate, top, size, centre, weather, profile, wetness, bed, tile),
  }
  return bed
}

// Two sweeps measure the distance in metres to dense growth. The field
// is temporary and never uploaded. Distances beyond the last shoot saturate.
function fringeDistance(data, width, height, dx, dz) {
  const d = new Float32Array(width*height)
  const diagonal = Math.hypot(dx,dz)
  for (let k=0; k<d.length; k++) d[k] = data[4*k]>.46 ? 0 : .2
  for (const step of [1,-1]) {
    for (let n=0; n<d.length; n++) {
      const k = step>0 ? n : d.length-1-n
      if (!d[k]) continue
      const x = k%width, row = k-step*width
      if (x-step>=0 && x-step<width) d[k] = Math.min(d[k],d[k-step]+dx)
      if (row<0 || row>=d.length) continue
      d[k] = Math.min(d[k], d[row]+dz,
        x>0 ? d[row-1]+diagonal : .2, x+1<width ? d[row+1]+diagonal : .2)
    }
  }
  return d
}

// On the coarse grid the individual stem meshes have already disappeared.
// Join low saddles where there are living neighbours on both sides.
// Vary the longer chord across the bank, leaving isolated crowns small.
// Keep CPU support and the original near upload intact.
function woodlandSurvey(deposit, geometry, size, centre, riseAt) {
  const { data, width, height } = deposit.texture.image
  const upload = fieldUpload(deposit.texture), near = upload.image.data, wide = near.slice()
  const dx = size[0]/width, dz = size[1]/height
  const distance = fringeDistance(data,width,height,dx,dz), random = []
  const x0 = centre[0]-size[0]/2, z0 = centre[1]-size[1]/2
  const ax = Math.max(1,Math.round(.029/dx)), az = Math.max(1,Math.round(.029/dz))
  const at = (i,j) => 4*(clamp(i,0,width-1)+clamp(j,0,height-1)*width)
  for (let j=0; j<height; j++) for (let i=0; i<width; i++) {
    const k = 4*(i+j*width), c = data[k], h = data[k+3]
    if (c<=.001) continue
    const x = x0+(i+.5)*dx, z = z0+(j+.5)*dz
    const tongue = swellNoise(3.12*x-2.27*z,3.8*z+1.93*x,6132)
    const bank = swellNoise(.84*x+.71*z,1.56*z-.47*x+.41*tongue,6133)
    const spread = smooth(.21,.76,.62*bank+.38*tongue)
    let coverSum = 0, heightSum = 0
    for (let u=-1; u<=1; u++) for (let v=-1; v<=1; v++) {
      const t = at(i+u*ax,j+v*az)
      coverSum += data[t]
      heightSum += data[t+3]
    }
    const along = Math.min(data[at(i-3*ax,j-az)],data[at(i+3*ax,j+az)])
    const across = Math.min(data[at(i+ax,j-3*az)],data[at(i-ax,j+3*az)])
    const link = (.32+.68*tongue)*along+(.85-.61*tongue)*across
    const join = smooth(.02,.4,c)*smooth(.15,.64,coverSum/9)*spread
    const blend = .24+.39*spread
    const density = (c*(1-blend)+coverSum/9*blend)*(.76+.4*tongue)
    let cover = clamp(density+.47*join*link)*smooth(.001,.08,c)
    const rise = (h*(1-blend)+heightSum/9*blend)*(.78+.44*tongue-.18*spread)
    const mat = join*(.009+.019*link)*(1-smooth(.015,.07,rise))
    let pile = Math.max(.010*smooth(.065,.71,cover),rise)+mat
    // The woodland shader reads vigour from red above .62. Joining the
    // banks used to pin it to 1. Retain the original family signal on
    // the crown, with a different stage of drying across each stand.
    const gap = distance[k/4]
    if (!gap) {
      const family = smooth(.64,.99,.58*c+.42*coverSum/9)
      const damp = swellNoise(2.94*x+1.53*z+.31*tongue,3.26*z-1.97*x,6134)
      const tone = .61+.37*smooth(.135,.81,.34*family+.66*damp)
      cover += (tone-cover)*smooth(.44,.71,cover)
    } else {
      // The final 10–20 cm carry broken runners and isolated leaf tips.
      // The original deposit still excludes exposed wood and bare paths.
      const reach = .10+.10*spread
      if (gap<reach) {
        const trail = 1-gap/reach
        const tuft = smooth(.24,.78,swellNoise(15*x-6*z,18*z+9*x,6135))
        const [roll,bud] = hash4(Math.floor(x/dx),Math.floor(z/dz),6136,random)
        const tip = roll<trail*(.09+.31*tuft) ? .44+.19*bud : 0
        const strand = trail*(.16+.30*tuft)
        const fringe = Math.max(strand,tip)*smooth(.001,.018,c)
        cover = Math.max(cover,fringe)
        pile = Math.max(pile,.016*smooth(.12,.55,fringe))
      }
    }
    wide[k] = DataUtils.toHalfFloat(cover)
    wide[k+3] = DataUtils.toHalfFloat(pile)
  }
  // Filter the new support over the footprint of a coarse vertex, then
  // replace just the moss rise. Keep roots and the soil underneath intact.
  const p = geometry.attributes.position
  const heightAt = (i,j) => DataUtils.fromHalfFloat(wide[at(i,j)+3])
  for (let i=0; i<p.count; i++) {
    const x = p.getX(i), z = p.getZ(i)
    const u = Math.floor((x-x0)/dx), v = Math.floor((z-z0)/dz)
    const h = .36*heightAt(u,v)+.16*(heightAt(u-ax,v)+heightAt(u+ax,v)+heightAt(u,v-az)+heightAt(u,v+az))
    p.setY(i,p.getY(i)+h-riseAt(x,z))
  }
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  // Only a change of grid invalidates the upload and cached GPU slopes.
  // If the host rewrites the deposit its newer samples take precedence.
  const version = deposit.texture.version
  return far => {
    const pixels = far ? wide : near
    if (upload.image.data === pixels || deposit.texture.version!==version) return
    upload.image.data = pixels
    upload.needsUpdate = true
  }
}

// A colony has an older central dome and one or two off-centre lobes.
// The largest lobe including its offset fits inside 1.13 cell widths,
// so the nine neighbours give the same envelope on either side of a cell.
export function woodlandColonies(seed = 0) {
  const pitch = .287
  const cache = [], nearby = [], primary = [], shape = []
  let lastX, lastZ
  function family(i, j) {
    // Reuse a few rows as the deposit is built, even on very large plots.
    const slot = (j & 3) * 128 + (i & 127)
    const previous = cache[slot]
    if (previous?.i === i && previous.j === j) return previous.lobes
    const lobes = []
    const [a,b,c,d] = hash4(i, j, seed + 4101, primary)
    const [turn,growth,side,lean] = hash4(i, j, seed + 4102, shape)
    const x = (i + .13 + .74*a) * pitch, z = (j + .13 + .74*b) * pitch
    const radius = .061 + .170*c**1.38, height = .025 + .033*growth + .028*c
    const vigour = smooth(.12,.94,growth-.2*c+.29*lean)
    const u = Math.cos(6.283*turn), v = Math.sin(6.283*turn)
    function add(x, z, major, minor, top, dx, dz) {
      lobes.push({ x, z, ux: dx/major, uz: dz/major, vx: -dz/minor, vz: dx/minor, top, vigour })
    }
    add(x, z, radius, radius*(.41+.51*d), height, u, v)
    const arm = (side > .5 ? 1 : -1) * radius * (.32+.19*lean)
    const r = radius * (.47+.235*d)
    add(x+arm*u-.48*r*v, z+arm*v+.48*r*u, r, r*(.68+.26*lean), height*(.65+.24*side), v, -u)
    if (lean > .26) add(x-.74*arm*u+.56*radius*v, z-.74*arm*v-.56*radius*u, .86*r, .79*r, height*.72, u, v)
    cache[slot] = { i, j, lobes }
    return lobes
  }

  return (x, z, growth, damp, patch, tuft, grit, out) => {
    const habitat = smooth(.115, .585, growth + .097*(grit-.5))
    if (habitat === 0) { out[0] = out[1] = 0; return }
    // Bend families as a whole around the local drains and exposed soil.
    const u = .8*x - .6*z + .127*patch + .023*tuft + .013*grit + .086*(damp-.5)
    const v = .6*x + .8*z + .098*swellNoise(3*x, 4*z, 787) + .019*grit
    const i = Math.floor(u/pitch), j = Math.floor(v/pitch)
    if (i !== lastX || j !== lastZ) {
      nearby.length = 0
      for (let a = i-1; a <= i+1; a++) for (let b = j-1; b <= j+1; b++) nearby.push(...family(a, b))
      lastX = i
      lastZ = j
    }
    // Damp hollows carry a connected mat. Dry shoulders keep individual
    // mounds. Follow the same drainage and shelter that decide occupancy.
    const bank = swellNoise(1.37*x-.82*z, 2.19*z+1.15*x, 619)
    const spread = smooth(.47,.81,.62*bank + .20*damp + .18*patch)
    const seam = .010 + .018*spread
    let dome = 0, vigour = .55
    for (let k = 0; k < nearby.length; k++) {
      const s = nearby[k], dx = u-s.x, dz = v-s.z
      const m = dx*s.ux + dz*s.uz, n = dx*s.vx + dz*s.vz
      const q = 1 - m*m - n*n
      if (q <= 0) continue
      const h = s.top*q*(1.49-.49*q)
      vigour += (s.vigour-vigour)*smooth(-.007,.007,h-dome)
      // Only blend overlapping shoulders. Preserve the open cuts between them.
      const shoulder = Math.max(0, 1-Math.abs(dome-h)/seam)
      dome = Math.max(dome, h) + .38*Math.min(seam, dome, h)*shoulder*shoulder
    }
    const mat = spread*spread*spread*(.018 + .011*patch + .014*tuft)
    const shoulder = Math.max(0, 1-Math.abs(dome-mat)/.031)
    dome = Math.max(dome, mat) + .44*Math.min(.031,dome,mat)*shoulder*shoulder
    // A closed canopy lifts the crown above its sparse fringe.
    dome *= .47 + .75*smooth(.004,.036,dome) - .18*smooth(.041,.080,dome)
    const feather = smooth(.19, .49, .45*tuft + .33*patch + .17*bank + .12*grit)
    const cover = habitat * (.08 + .92*Math.max(smooth(0, .023, dome), feather))
    // Let stems run out ahead of the raised bank. The last fragments
    // have pigment but almost no rise, even on an abrupt stone boundary.
    const rooted = smooth(.06,.68,cover)
    const skirt = .003 + .005*patch + .005*tuft + .007*grit
    const density = 1 - smooth(0,.026,dome)*(.33-.32*vigour)
    out[0] = clamp(cover * (.8+.24*growth)*density)
    out[1] = cover*skirt*(.17+.83*rooted) + rooted*habitat*dome*(.49+.29*damp+.16*spread+.175*tuft+.20*(grit-.5))
  }
}
