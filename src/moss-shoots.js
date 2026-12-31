// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated shoot families, their footing and shared draws for colour and shadow.
// Modified joint stands to carry an anchored pad and folded fringe.
// Share the woodland geometry, pigments and draw budget with bark anchors.
// Fit upright, creeping and feathered shoots to sheltered cobble gaps.
import {
  BufferGeometry, Color, DataTexture, DoubleSide, Float32BufferAttribute, Frustum, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, MeshStandardMaterial, RepeatWrapping, Uint16BufferAttribute,
  Vector3, Vector4,
} from 'three'
import { clamp, smooth, swellNoise } from './surfaces/base.js'
import { featherShoot } from './moss.js'
import { hash4 } from './hash.js'
import { shootBatch, shootShare } from './moss-batch.js'

const size = 512
let crust, canopy

// About 0.4 mm per texel. R and G store exposed tips of upright and
// creeping shoots. B and A store the two corresponding folded heights.
// Occlude older leaves before filtering, including over the repeat edges.
function foliage(forest) {
  const pixels = new Uint8ClampedArray(size * size * 4)
  const heights = new Float32Array(size * size)
  const roots = [], shape = [], blade = [], family = []
  for (let layer = 0; layer < 2; layer++) {
    heights.fill(0)
    function leaf(x, z, angle, length, width, bend, base, rise, tint) {
      const dx = Math.cos(angle), dz = Math.sin(angle)
      const r = width + Math.abs(bend)*.25
      const x0 = Math.floor(x + Math.min(0,length*dx) - r), x1 = x + Math.max(0,length*dx) + r
      const z0 = Math.floor(z + Math.min(0,length*dz) - r), z1 = z + Math.max(0,length*dz) + r
      for (let j = z0; j < z1; j++) for (let i = x0; i < x1; i++) {
        const u = i+.5-x, v = j+.5-z
        const t = (dx*u + dz*v)/length
        if (t <= 0 || t >= 1) continue
        const arc = t*(1-t)
        const w = width*(.20 + 3.89*arc)*(1 - .83*t*t)
        const q = (dx*v - dz*u - bend*arc)/w
        const fold = 1 - Math.abs(q)
        if (fold < 0) continue
        const k = (i & (size-1)) + size*(j & (size-1))
        const h = base + rise*t + .12*arc + .081*fold
        if (h <= heights[k]) continue
        heights[k] = h
        const light = forest && !layer
          ? .07 + t*(.16+.6*t) + .32*fold + .12*q
          : .12 + t*.63 + .20*fold + .055*q
        pixels[4*k+layer] = 255*tint*light
        pixels[4*k+2+layer] = 255*h
      }
    }
    const count = layer ? 202 : forest ? 3510 : 2110
    for (let i = 0; i < count; i++) {
      const [u,v,turn,scale] = hash4(i,layer,831,roots)
      const [a,b,c,d] = hash4(i,layer,915,shape)
      const x = size*u, z = size*v, h = .045+.53*b, tint = .32+.85*b
      if (layer) {
        const axis = (a-.5)*1.24, len = 46+scale*80, gap = 6+3*c
        for (let j = 0; j < len; j += gap) {
          const t = j/len
          const bearing = axis + (turn-.5)*t, stem = axis + .5*(turn-.5)*t
          const px = x+j*Math.cos(stem), pz = z+j*Math.sin(stem)
          const span = (.23+3.1*t*(1-t))*(13+16*d)
          leaf(px, pz, bearing, gap+2, 1.31, 0, h+.075*t, .015, tint*.8)
          for (let side = -1; side <= 1; side += 2) {
            const [w,q,e,r] = hash4(i,Math.floor(j)+side,1117,blade)
            leaf(px, pz, bearing+side*(1.28-.67*t+.47*(q-.5)), span*(.61+.56*w),
              1.75+1.97*e, -side*13*r, h+.075*t, .08+.14*e, tint*(.81+.34*q))
          }
        }
      } else if (forest) {
        // A leader and four smaller side shoots share a bearing. Vary
        // the reach and spread together, leaving cuts between families.
        const leader = i%5 === 0
        if (leader) hash4(i/5,0,352,family)
        const [cx,cz,health,bearing] = family
        const radius = leader ? 0 : Math.sqrt(u)*(11+22*health)
        const sx = size*cx+radius*Math.cos(6.283*v), sz = size*cz+radius*Math.sin(6.283*v)
        const span = leader ? .88+.39*scale : .48+.55*scale
        const angle = 6.283*bearing+1.73*(a-.5), dx = Math.cos(angle), dz = Math.sin(angle)
        const reach = (6+9*turn)*span
        const base = .02+.21*health+.315*b+(leader ? .048 : 0)
        const pigment = .28+.38*d+.2*health+.31*b
        leaf(sx,sz,angle,reach+4,1.14*span,2*(turn-.5),base,.29,pigment)
        for (let j = 0; j < 7; j++) {
          const [w,q,e,r] = hash4(i,j,931,blade)
          const t = (j+.42*w)/8, side = j&1 ? -1 : 1
          const axis = angle+side*(1.18-.79*t+.58*(q-.5))
          leaf(sx+t*reach*dx,sz+t*reach*dz,axis,(7+6*e)*(1-.32*t)*span,(.85+1.14*q)*span,
            -side*(2+5*r)*span,base+.20*t,.12+.16*c,pigment*(.57+.26*e+.48*t))
        }
      } else {
        const reach = 7+9*scale
        for (let j = 0; j < 9; j++) {
          const [w,q,e,r] = hash4(i,j,931,blade)
          leaf(x, z, a*6.283+2.40*j+.49*(w-.5), reach*(.62+.51*e-.039*j), 1.21+1.61*q,
            9*(r-.5), h+.013*j, .18+.12*c, tint*(.69+.38*e+.016*j))
        }
      }
    }
  }
  return new Uint8Array(pixels.buffer)
}

export function shootMap(forest) {
  const data = forest ? (canopy ??= foliage(true)) : (crust ??= foliage(false))
  const texture = new DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

// Fit an orthogonal frame to the actual triangles. Keep the azimuth in
// the bed plane. A long frond also follows the chord beneath its midrib.
export function shootFrame(top, positions) {
  const normal = new Vector3(), along = new Vector3(), across = new Vector3()
  const feet = []
  for (let i = 0; i < positions.length; i+=3) {
    const x = positions[i], y = positions[i+1], z = positions[i+2]
    if (y <= -.002 && !feet.some(p => p.x === x && p.y === y && p.z === z))
      feet.push({ x, y, z })
  }
  return (matrix, x, z, angle, scale, rise, creeping = false, width = scale, lean = 0) => {
    const r = .004*scale
    const gx = (top(x+r,z)-top(x-r,z))/(2*r)
    const gz = (top(x,z+r)-top(x,z-r))/(2*r)
    const u = Math.cos(angle), v = -Math.sin(angle)
    const foot = top(x,z)
    let pitch = u*gx + v*gz
    if (creeping) {
      const reach = .034*scale
      pitch = (top(x+reach*u,z+reach*v)-foot)/reach
    }
    along.set(u,pitch,v).normalize()
    normal.set(-gx,1,-gz).normalize()
    across.crossVectors(along,normal).normalize()
    if (creeping) normal.crossVectors(across,along)
    if (lean) {
      normal.addScaledVector(along,lean).normalize()
      along.crossVectors(normal,across)
    }
    matrix.makeBasis(along.multiplyScalar(scale),normal.multiplyScalar(rise),across.multiplyScalar(width))
    // At a crest the tangent plane can clear the next triangle. Plant
    // every basal corner, even where an outer leaf straddles a crease.
    let seat = foot
    if (!creeping) {
      const e = matrix.elements
      for (let i = 0; i < feet.length; i++) {
        const p = feet[i]
        const floor = top(x+p.x*e[0]+p.y*e[4]+p.z*e[8],z+p.x*e[2]+p.y*e[6]+p.z*e[10])
        seat = Math.min(seat,floor-p.x*e[1]-p.y*e[5]-p.z*e[9]-.00035)
      }
    }
    matrix.setPosition(x,seat,z)
  }
}

// Each small stand has visible stems, ascending lateral leaves and one
// optional fruit. Vary their heights and inclinations within the stand.
export function crownShoots(pos, rgb) {
  function leaf(x, y, z, dx, dy, dz, phi, width, colour) {
    // Fold around the midrib. One shoulder catches light while the
    // other curves behind the stem. Both share the same pointed tip.
    const u = Math.cos(phi)*width, v = Math.sin(phi)*width
    const l = [x+.57*dx+.44*u-v, y+.57*dy-.00027, z+.57*dz+.44*v+u]
    const r = [x+.62*dx+.26*u+v, y+.62*dy-.00036, z+.62*dz+.26*v-u]
    pos.push(x,y,z, ...l, x+dx,y+dy,z+dz, x,y,z, x+dx,y+dy,z+dz, ...r)
    const base = [.32,.19,.068], edge = [.71,.71*colour,.24], tip = [1.21,1.31*colour,.48]
    rgb.push(...base,...edge,...tip,...base,...tip,...edge)
  }
  for (let j = 0; j < 4; j++) {
    const [a,b,c,d] = hash4(j,37,983)
    const turn = j*2.4, r = .0046*Math.sqrt(j)
    const x = r*Math.cos(turn), z = r*Math.sin(turn)
    const h = .009 + .005*b, width = .00096 + .00067*c
    const phi = turn+1.6*a, dx = .0038*Math.cos(phi), dz = .0038*Math.sin(phi)
    leaf(x,-.003,z,dx,h,dz,phi,width,1)
    for (let k = 0; k < 3; k++) {
      const t = .19 + .18*k, axis = phi+2.4*(k+1)
      const reach = .0029+.0018*d-.0003*k
      leaf(x+t*dx,t*h-.003,z+t*dz,dx*.32+Math.cos(axis)*reach,(.62-.10*k)*h,
        dz*.32+Math.sin(axis)*reach,axis,width*(1.05-.08*k),.86+.07*k)
    }
  }
  const stem = pos.length/3
  const foot = [-.00028,-.002,0], knee = [.0015,.014,.0004], head = [.0037,.018,.0015]
  pos.push(...foot,.00028,-.002,0, ...knee, ...knee,.00205,.014,.0004,...head,
    ...foot,...knee,.00205,.014,.0004, ...head,.00205,.014,.0004,.0042,.018,.0015)
  for (let i = 0; i < 12; i++) rgb.push(1.7,.45,.16)
  leaf(...head,.0028,.0006,.0001,.1,.00096,.65)
  for (let i = rgb.length-18; i < rgb.length; i+=3) {
    rgb[i] *= 3.8
    rgb[i+1] *= 1.24
  }
  return stem
}

// One aligned word per template vertex. Keep the fruiting stem separate so only
// mature shoots bear capsules. A creeping leaf ages along its midrib.
export function shootStages(geometry, stem = Infinity, creeping = false) {
  const { position, color } = geometry.attributes
  const stage = new Uint16BufferAttribute(position.count*2, 2, true)
  for (let i = 0; i < position.count; i++) {
    const fresh = smooth(.001, .009, position.getY(i))
    stage.setXY(i, +(i >= stem), creeping ? .45*fresh+.55*smooth(0,.038,position.getX(i)) : fresh)
    if (i >= stem) color.setXYZ(i, .34*color.getX(i), .55*color.getY(i), .68*color.getZ(i))
  }
  geometry.setAttribute('uv', stage)
}

// Short fans creep over the soil. Their two staggered centres share a
// bearing, so the carpet reads differently from both a tuft and a frond.
function carpet(pos,rgb) {
  for (let j = 0; j < 2; j++) for (let k = 0; k < 6; k++) {
    const angle = 2.4*k + .71*j, x = Math.cos(angle), z = Math.sin(angle)
    const span = .0095 * (1-.07*k)
    const dx = (j-.5)*.007, h = (.003+.00068*k)*.79
    const foot = [dx,-.0027,0], tip = [dx+span*x,h,span*z]
    const shoulder = [dx+.48*span*x-.0014*z,h*.72,.48*span*z+.0014*x]
    const edge = [dx+.68*span*x+.0012*z,h*.37,.68*span*z-.0012*x]
    pos.push(...foot,...shoulder,...tip,...foot,...tip,...edge)
    rgb.push(.09,.13,.04, .84,.93,.36, 1.31,1.56,.86, .09,.13,.04, 1.31,1.56,.86, .45,.64,.26)
  }
}

// A pad has a buried skirt, an unbroken shoulder and a handful of
// folded shoots. Only the shoulder is smooth. The blades crease along
// their midribs and project out over the sawn or rounded edge.
function jointPad() {
  const pos = [], rgb = [], index = [], sides = 7
  const point = (x,y,z,t,c=1) => {
    pos.push(x,y,z)
    rgb.push(t,t*c,t*.55)
    return pos.length/3-1
  }
  const top = point(.001,.0085,-.0007,1.16,1.09)
  for (let i=0; i<sides; i++) {
    const a = i*2*Math.PI/sides, r = .96+.16*Math.cos(a*3+1)
    const x = .012*r*Math.cos(a), z = .008*r*Math.sin(a)
    const base = point(x,-.0048,z,.23,.74)
    point(.86*x,.0037+.0011*Math.sin(a*2),.86*z,.79)
    const next = 1+2*((i+1)%sides)
    index.push(base,base+1,next+1, base,next+1,next, base+1,top,next+1)
  }
  for (let i=0; i<11; i++) {
    const edge = i<sides, a = edge ? i*2*Math.PI/sides : i*2.4
    const u = Math.cos(a), v = Math.sin(a)
    const x = u*(edge ? .0064 : .001), z = v*(edge ? .0042 : .001)
    const y = edge ? .0031 : .0065, reach = edge ? .0068 : .0046
    const rise = (edge ? .0062 : .0076)+.0023*Math.sin(i*1.35)
    const w = .00135+.00042*Math.cos(i*4)
    const start = point(x,y,z,.42)
    const left = point(x+.51*reach*u-w*v,y+.61*rise,z+.51*reach*v+w*u,.91,1.17)
    const tip = point(x+reach*u,y+rise,z+reach*v,1.61,1.21)
    const right = point(x+.66*reach*u+w*v,y+.34*rise,z+.66*reach*v-w*u,.69)
    index.push(start,left,tip,start,tip,right)
  }
  const shape = new BufferGeometry()
  shape.name = 'joint'
  shape.setAttribute('position',new Float32BufferAttribute(pos,3))
  shape.setAttribute('color',new Float32BufferAttribute(rgb,3))
  shape.setIndex(index)
  shape.computeVertexNormals()
  shootStages(shape)
  return shape
}

function template(name, pos, rgb) {
  const shape = new BufferGeometry()
  shape.name = name
  shape.setAttribute('position', new Float32BufferAttribute(pos,3))
  shape.setAttribute('color', new Float32BufferAttribute(rgb,3))
  shape.computeVertexNormals()
  shootStages(shape, name === 'sporophyte' ? 0 : Infinity)
  return shape
}

// Only the node adapter consumes this state. No shader hook is installed
// on the private material used for geometry and depth registration.
export const shootState = new WeakMap()

export function growShoots(group, map, climate, top, size, centre, weather, profile, wetness, bed, tile) {
  const { forest, cobbles } = bed
  // Split the cobble allowance across the three forms. Each tile stays
  // below the former 224 rosettes even when all three stands are full.
  const perForm = forest ? 960 : cobbles ? 52 : 224
  const inverseRange = 1 / (forest ? 3.15 : 4.65)
  const eye = { value: new Vector4() }, capacity = { value: perForm }
  const material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: .86 })
  shootState.set(material, { eye, capacity, wetness, jointTile:forest ? null : tile })
  const frustum = new Frustum(), projection = new Matrix4()
  const tiles = [], batches = [], shapes = []
  function shape(geometry, limit = perForm) {
    const align = shootFrame(top, geometry.attributes.position.array)
    const stand = { geometry, align, limit, batch: shootBatch(geometry), records: [], count: 0 }
    shapes.push(stand)
    return stand
  }
  let crown, frond, fruit, runner
  if (forest) {
    const pos = [], rgb = []
    const stem = 3*crownShoots(pos, rgb)
    crown = shape(template('cushion', pos.slice(0,stem), rgb.slice(0,stem)))
    frond = feather(7)
    // Only fertile stands submit the seta and capsule. Other shoots
    // have no hidden triangles or fruit vertices in the shadow pass.
    fruit = shape(template('sporophyte', pos.slice(stem), rgb.slice(stem)), 3)
  }
  const pos = [], rgb = []
  function feather(limit) {
    const geometry = featherShoot()
    geometry.name = 'feathery'
    shootStages(geometry, Infinity, true)
    return shape(geometry,limit)
  }
  if (forest || cobbles) carpet(pos,rgb)
  const mat = forest ? shape(template('carpet',pos,rgb),94) : shape(jointPad())
  if (cobbles) {
    runner = shape(template('carpet',pos,rgb))
    frond = feather()
  }
  const transform = new Matrix4(), colour = new Color()
  const straw = new Color(0xa58a3d), spring = new Color(0x617c27), bronze = new Color(0x986237)
  const axis = -Math.atan2(profile.y,profile.x)
  const x0 = centre[0]-size[0]/2, z0 = centre[1]-size[1]/2
  const stride = .56
  const trials = Math.min(forest ? 1220 : 2600,
    Math.ceil((forest ? 390000 : 780000)*stride*stride / (size[0]*size[1])))
  const seed = weather.seed ?? 0, scatter = [], random = []
  function submit(stand, damp, cover, high, vigour, shelter, a, c, x, z) {
    const dry = 1-smooth(.22,.84,shelter)
    if (forest) {
      colour.setHex(stand === crown ? 0x795223 : stand === frond ? 0x717c2b : 0x61772c)
      if (stand === crown) colour.lerp(spring,clamp(.17+.75*vigour+.28*(a-.5)+.14*(shelter-.5)))
    } else {
      const age = swellNoise(4.5*x+.62*z,3.8*z-.79*x,seed+203)
      colour.setHex(stand===runner ? 0x7d8436 : stand===frond ? 0x668346 : 0x719038)
        .lerp(bronze,1-smooth(.22,.51,age+.23*(damp-.6)))
    }
    colour.lerp(straw,forest ? .51*dry+.16*(1-cover) : .74*dry)
      .multiplyScalar((stand === frond ? .62 : .88)*(.69+.26*cover+.29*high+.13*c))
    append(stand,damp)
  }
  function append(stand, damp) {
    const record = stand.records[stand.count++] ??= new Float32Array(20)
    transform.toArray(record)
    colour.toArray(record,16)
    record[19] = damp
  }
  function plantGap(x,z,cover,damp,high,[,,r,t],[a,b,c,d]) {
    const run = smooth(.3,.83,.63*damp+.37*cover)
    const stand = a < .55-.24*run ? mat : a < .88-.19*run ? runner : frond
    if (stand.count >= stand.limit || cover < .26) return
    // At full size a feather reaches 40 mm from its base, the others
    // under 30 mm. Check the corners so diagonal tracks stay clear too.
    const wear = weather.wear
    if (typeof wear==='function') {
      const reach = stand===frond ? .042 : .032
      if (wear(x,z)>.55 || wear(x-reach,z-reach)>.62 || wear(x+reach,z-reach)>.62 ||
          wear(x-reach,z+reach)>.62 || wear(x+reach,z+reach)>.62) return
    }
    // Estimate the tangent of a winding cut from opposite samples
    // on four axes. Short feathers point into the fuller end.
    const east = map.sample(x+.018,z,0)+map.sample(x-.018,z,0)
    const north = map.sample(x,z+.018,0)+map.sample(x,z-.018,0)
    const diag = map.sample(x+.013,z+.013,0)+map.sample(x-.013,z-.013,0)
    const cross = map.sample(x+.013,z-.013,0)+map.sample(x-.013,z+.013,0)
    let yaw = -.5*Math.atan2(diag-cross,east-north) + (b-.5)*(stand===mat ? 2.4 : .61)
    const dx = .02*Math.cos(yaw), dz = -.02*Math.sin(yaw)
    const ahead = map.sample(x+dx,z+dz,0), behind = map.sample(x-dx,z-dz,0)
    if (stand===frond ? ahead<behind : r>.5) yaw += Math.PI
    const join = smooth(.16,.76,Math.min(ahead,behind))
    const fringe = smooth(.12,.56,cover)
    let spread, width, lift
    if (stand===mat) {
      spread = .49+.91*d
      width = .72+.56*t
      lift = .47+.88*t+.42*high
    } else if (stand===runner) {
      spread = .98+.49*d+.90*join
      width = .81+.71*t
      lift = .80+.64*r
    } else {
      spread = .402+.218*d+.21*join
      width = .46+.45*t
      lift = .39+.5*r
    }
    const tilt = (c-.34)*(stand===mat ? .68 : .27)
    stand.align(transform,x,z,yaw,spread*fringe,lift*fringe,false,width*fringe,tilt)
    submit(stand,damp,cover,high,0,.64*damp+.36*climate.sample(x,z,1),a,c,x,z)
  }
  function flush() {
    for (const stand of shapes) if (stand.count) {
      stand.batch.add(stand.records,stand.count)
      stand.count = 0
    }
  }
  for (let i = Math.floor(x0/stride); i*stride < x0+size[0]; i++)
    for (let j = Math.floor(z0/stride); j*stride < z0+size[1]; j++) {
      for (let n = 0; n < trials; n++) {
        const [u,v,r,t] = hash4(i,j,seed+n,scatter)
        const [a,b,c,d] = hash4(i,j,7231+n,random)
        const x = (i+u)*stride+.041*(a-.5), z = (j+v)*stride+.041*(b-.5)
        if (x<x0 || z<z0 || x>x0+size[0] || z>z0+size[1]) continue
        const cover = map.sample(x,z,0)
        const occupied = forest ? smooth(.11,.61,cover) : .86*smooth(.17,.79,cover)
        if (c >= occupied*(1-clamp(weather.snow ?? 0))) continue
        const high = smooth(profile.z,profile.w,map.sample(x,z,3))
        const damp = climate.sample(x,z,0)
        if (cobbles) {
          plantGap(x,z,cover,damp,high,scatter,random)
          continue
        }
        const vigour = smooth(.62,.97,cover)
        const creeping = forest && a > .28 + .67*high
        const stand = !forest ? mat : creeping && r < .14+.8*damp ? frond :
          r < .15+.79*high ? crown : mat
        if (stand.count >= stand.limit) continue
        const fringe = smooth(.12,.56,cover)
        let scale = (forest ? .65+.91*d : .61+.76*d)*(.48+.52*fringe)
        let yaw = 6.283*b, stretch = forest ? .68+.62*c : .71+.36*cover
        if (!forest) {
          // Align the long dimension with the protected run. A few
          // short axes spill over the lip at an intersection.
          const along = map.sample(x-.014,z,0)+map.sample(x+.014,z,0)
          const across = map.sample(x,z-.014,0)+map.sample(x,z+.014,0)
          yaw = (along>across ? 0 : Math.PI*.5)+(b-.5)*1.3+(r>.5 ? Math.PI : 0)
          stretch = .56+.59*high+.22*t
        } else if (stand === crown) {
          if (c > 1-.34*(1-vigour)*high) continue
          scale *= 1+(.20-.29*vigour)*high
          stretch *= .74+.40*high
        } else if (stand === frond) {
          const gx=map.sample(x-.018,z,0)-map.sample(x+.018,z,0)
          const gz=map.sample(x,z-.018,0)-map.sample(x,z+.018,0)
          yaw = axis+1.16*(b-.5)+.62*(gx*profile.y-gz*profile.x)
        }
        stand.align(transform,x,z,yaw,scale,scale*stretch,stand === frond)
        const shelter = .64*damp+.36*climate.sample(x,z,1)
        submit(stand,damp,cover,high,vigour,shelter,a,c,x,z)
        if (stand === crown && fruit.count < fruit.limit && high > .45 && cover > .63 &&
            t < .026 && swellNoise(2.7*x-.8*z,2.4*z+1.1*x,seed+941) > .53) {
          colour.setHex(0xb6752b)
          append(fruit,damp)
        }
      }
      flush()
    }

  if (forest && weather.barkSites) {
    // Keep a separate prefix for the vertical surface in each tile. Its
    // records join the existing shape batches and fade with the same eye.
    const patches = new Map(), normal = new Vector3(), along = new Vector3(), across = new Vector3()
    for (const site of weather.barkSites) {
      const { at:[x,y,z], cover } = site
      if (x<x0 || z<z0 || x>x0+size[0] || z>z0+size[1] || y<top(x,z)-.003) continue
      const [a,b] = hash4(Math.round(4000*x),Math.round(4000*z),seed+Math.round(4000*y),random)
      if (a>=cover*(1-clamp(weather.snow ?? 0))) continue
      const key = Math.floor(x/.23)+','+Math.floor(z/.23)
      if (!patches.has(key)) patches.set(key,[])
      patches.get(key).push({ site, rank:b })
    }
    for (const patch of patches.values()) {
      // Favour sheltered clusters when the rank budget runs low. Keep
      // scattered shoots on the margins as the camera draws closer.
      patch.sort((a,b)=>a.rank*(.43+.57*b.site.cover)-b.rank*(.43+.57*a.site.cover))
      for (const { site, rank } of patch) {
        const { at:[x,y,z], cover, moisture } = site
        const [a,b,c,d] = hash4(rank*65536,seed,4232,random)
        const high = smooth(.32,.85,cover)
        const stand = a<.092 ? frond : a<.39+.5*high ? crown : mat
        const scale = (.67+.87*b)*(.74+.52*high)*(stand===frond ? .84 : 1.04)
        const rise = scale*(.55+.55*high)
        normal.fromArray(site.normal).normalize()
        along.set(0,1,0)
        if (Math.abs(normal.y)>.96) along.set(1,0,0)
        along.addScaledVector(normal,-normal.dot(along)).normalize()
        along.applyAxisAngle(normal,(d-.5)*(stand===frond ? 3.8 : Math.PI*2))
        across.crossVectors(along,normal)
        transform.makeBasis(along.multiplyScalar(scale),normal.multiplyScalar(rise),across.multiplyScalar(scale))
        transform.setPosition(x,y,z)
        submit(stand,moisture,cover,high,smooth(.62,.97,cover),.64*moisture+.36*cover,b,c,x,z)
      }
      flush()
    }
  }

  for (const { batch } of shapes) if (batch.tiles.length) {
    const mesh = batch.build(material)
    batches.push(batch)
    group.add(mesh)
    for (const tile of batch.tiles) {
      tile.mesh = mesh
      tile.triangles = batch.triangles
      tiles.push(tile)
    }
  }
  let rounding, demand, clip
  return {
    material,
    update(view, camera, world) {
      eye.value.set(view.x, view.y, view.z, inverseRange)
      clip = camera?.isCamera && !camera.isArrayCamera
      if (clip) {
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(world)
        frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth)
      }
      rounding = demand = 0
      for (let i = 0; i < tiles.length; i++) {
        const tile = tiles[i], s = tile.sphere
        const distance = tile.box.distanceToPoint(view)
        const live = clamp(1 - distance*inverseRange)
        tile.weight = live*live*live
        // Ease the shadow margin out of the reserve as the camera turns.
        let margin = 0
        if (clip && live > 0) {
          for (let j = 0; j < 6; j++)
            margin = Math.min(margin, frustum.planes[j].distanceToPoint(s.center)+s.radius+.09)
        }
        tile.visible = live > 0 && margin >= 0
        tile.unit = tile.triangles*(tile.mesh.castShadow ? 2 : 1)
        tile.cost = live > 0 ? tile.unit*(margin < 0 ? smooth(-.42,0,margin) : 1) : 0
        rounding += tile.cost
        demand += tile.weight*tile.cost
      }
    },
    // Reserve room for one rounding error per active tile. A common rank
    // limit fades both colour and shadow even under the triangle budget.
    limit(available, quality) {
      const maximum = quality === 'low' ? 0 : perForm * (quality === 'medium' ? .48 : 1)
      const budget = Math.max(0, shootShare*available-rounding)
      let ranks = demand ? budget/demand : 0
      // Sparse margins and creeping fronds can exhaust their prefix long
      // before a dense crown. Redistribute only demonstrably unused ranks.
      for (let pass = 0; pass < 2 && ranks < maximum; pass++) {
        let left = budget, slope = demand
        for (let i = 0; i < tiles.length; i++) {
          const d = tiles[i]
          if (d.cost && ranks*d.weight >= d.fullCount) {
            left -= d.fullCount*d.cost
            slope -= d.weight*d.cost
          }
        }
        ranks = slope > 1e-8 ? left/slope : maximum
      }
      capacity.value = Math.min(maximum, ranks)
      // Budget the same continuous prefixes even when their last triangles
      // have zero area. Otherwise unrelated litter flickers as tips recede.
      let reserved = 0
      for (let i = 0; i < tiles.length; i++) {
        const tile = tiles[i]
        tile.count = tile.visible ? Math.min(tile.fullCount, Math.ceil(capacity.value*tile.weight)) : 0
        reserved += tile.count*tile.unit
      }
      for (let i = 0; i < batches.length; i++) batches[i].pack(eye.value, capacity.value, clip && frustum)
      return reserved
    },
    dispose() {
      material.dispose()
      for (const shape of shapes) shape.geometry.dispose()
    },
  }
}
