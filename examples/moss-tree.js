// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// The example joins a mature oak to the terrain using the tree's ground samples.
// Modified to root forest shoots directly in the relief of the bark.
// Interleave the oak's static inputs to leave spare WebGPU buffer slots.
// Break up the carpet between root pockets to expose woodland litter.
import { BufferGeometry, Float32BufferAttribute, Mesh, Vector3 } from 'three'
import { interleaveAttributes } from 'three/addons/utils/BufferGeometryUtils.js'
import { attribute, mix, smoothstep, texture, uniform, uv, vec2, vec4 } from 'three/tsl'
import { hash4 } from '../src/hash.js'
import { raster } from '../src/litter/support.js'
import { surfaceDetails } from '../src/surfaces.js'
import { moisture, woodlandPigment } from '../src/nodes/moss.js'
import { growMatureTree } from 'weedsjs/trees'
import { createMatureGrove } from 'weedsjs/grove'
import { matureMaterial } from 'weedsjs/grove-nodes'
import { clamp, smooth, swellNoise as noise } from '../src/surfaces/base.js'

const cx = .54, cz = -.068, scale = .66
const still = { x:0, z:0 }

// Each buttress breaks the soil at a different radius. Interpolate the
// measured shoulder around the stem, then ease back to grade outwards.
function terrain({ mound, pockets }) {
  const rim = mound.map(({ at, rise, run }) => ({
    radius:scale*Math.hypot(at[0],at[2]), rise:scale*(rise+at[1]), run:scale*run,
  }))
  const bays = pockets.map(({ at, radius, amount }) => ({
    x:cx+scale*at[0], z:cz+scale*at[2], radius:scale*radius, lift:scale*amount,
  }))
  function shoulder(x,z,grade) {
    const r = Math.hypot(x-cx,z-cz)
    if (r > 2) return grade ? 0 : r-1
    const u = (1-Math.atan2(z-cz,x-cx)/(2*Math.PI))*rim.length
    const i = Math.floor(u), t = u-i, a = rim[i%rim.length], b = rim[(i+1)%rim.length]
    const d = r - ((1-t)*a.radius+t*b.radius)
    if (!grade) return d
    let h = ((1-t)*a.rise+t*b.rise)*(1-smooth(0,(1-t)*a.run+t*b.run,d))
    for (const bay of bays) {
      const q = ((x-bay.x)**2+(z-bay.z)**2)/bay.radius**2
      if (q<1) h = Math.max(h,bay.lift*(1-q)**2)
    }
    return h
  }
  function pocket(x,z) {
    let v = 0
    for (const bay of bays) {
      const q = ((x-bay.x)**2+(z-bay.z)**2)/bay.radius**2
      v = Math.max(v,1-smooth(.02,2,q))
    }
    return v
  }
  const bank = (x,z) => shoulder(x,z,false)
  // Two worn strips join beyond the trunk. Their margins break into
  // shaded hollows on the lower side and a drier, higher bank opposite.
  function path(x,z) {
    const channel = .83+.38*Math.sin(.94*x+.35)+.17*noise(x*1.6,z,81)
    const branch = -.63-.37*x+.27*Math.sin(1.7*x)
    const width = .19+.21*noise(.91*x,.74*z,324)
    const cut = Math.min(Math.abs(z-channel),Math.abs(z-branch)+.41*smooth(-.3,1.3,x))
    return (1-smooth(.34*width,1.65*width,cut))*smooth(.05,.46,bank(x,z))
  }
  const basin = (x,z) => noise(.63*x+.26*z,.71*z-.37*x,322)
  function height(x,z) {
    const rise = .118*(.51-basin(x,z))+.046*(noise(1.14*x,1.45*z,32)-.5)
      +.027*z-.034*path(x,z)
    const edge = 1-smooth(1.1,1.9,Math.hypot(x-cx,z-cz))
    return rise + edge*Math.max(0,shoulder(x,z,true)-rise)
  }
  const shade = (x,z) => clamp(.19+.57*noise(.77*x-.35*z,.86*z+.38*x,550)
    +.38*(1-smooth(.04,1.09,bank(x,z)))+.23*pocket(x,z))
  const loose = (x,z) => clamp(.19+.34*basin(x,z)+.23*shade(x,z)+.34*pocket(x,z)
    +.19*noise(4*x,3*z,513)-.31*path(x,z))
  const weather = {
    growth:'carpet', wind:[-.89,.38], moss:1, seed:371, litter:.68, puddles:.91,
    litterMix:[.966,.034,0,0],
    litterBed:(x,z)=>clamp(.15+.45*loose(x,z)+.41*pocket(x,z))*(1-.64*path(x,z)),
    shade, moisture:(x,z)=>clamp(.24+.54*basin(x,z)+.23*pocket(x,z)),
    drainage:(x,z)=>.69-.43*basin(x,z), wear:(x,z)=>.055+.945*path(x,z),
    age(x,z) {
      const mature = .11+.89*smooth(.28,.65,.43*shade(x,z)+.34*basin(x,z)+.23*noise(1.53*x,1.31*z,357))
      // Fresh drifts bury short runners on the ground. Leave established
      // colonies in the root angles and keep the paths beyond the collar.
      const d = weather.treeFoot(x,z)
      if (d>=.64) return mature
      const exposed = smooth(.008,.078,d)*(1-smooth(.26,.64,d))
      const drift = .68*noise(5.3*x+2.7*z,6.1*z-2.6*x,1576)+.32*noise(13*x-6*z,14*z+6*x,1579)
      return mature*(1-.98*exposed*smooth(.32,.54,drift-.055*pocket(x,z)))
    },
  }
  const litter = {
    bedType:'forest', seed:815, density:38, wind:2.74,
    deposit:(x,z)=>clamp(.21+.47*loose(x,z)+.4*pocket(x,z)+.21*noise(4*x,5*z,841))
      *smooth(-.04,.052,weather.treeFoot(x,z))*(1-.74*path(x,z)),
  }
  return { height, weather, loose, litter, pocket }
}

// Project the displaced root triangles into the soil. Follow each ray
// inwards to the first exposed shoulder. The lowest strands can overlap
// the earth here without clearing a strip around the whole root fan.
function collar(wood, points, height) {
  const size = 301, half = (size-1)/2, step = .01
  const px = [], pz = [], top = new Float32Array(size*size).fill(-Infinity)
  for (const i of points.keys()) if (points[i]) {
    px[i] = half+(points[i].x-cx)/step
    pz[i] = half+(points[i].z-cz)/step
  }
  raster(wood,size,size,px,pz,(k,i,j,a,b,c,u,v)=>{
    top[k] = Math.max(top[k],points[a].y*(1-u-v)+points[b].y*u+points[c].y*v)
  })
  const rim = new Float32Array(360)
  for (let i=0; i<rim.length; i++) {
    const theta = i*2*Math.PI/rim.length, dx = Math.cos(theta), dz = Math.sin(theta)
    for (let r=half; r>0; r--) {
      const x = Math.round(r*dx), z = Math.round(r*dz)
      if (top[half+x+(half+z)*size] > height(cx+x*step,cz+z*step)+.052) {
        rim[i] = r*step
        break
      }
    }
  }
  return (x,z) => {
    const u = (1+Math.atan2(z-cz,x-cx)/(2*Math.PI))*rim.length
    const i = Math.floor(u), t = u-i
    return Math.hypot(x-cx,z-cz)-(1-t)*rim[i%rim.length]-t*rim[(i+1)%rim.length]
  }
}

function rootSites(wood, chart, site, sun) {
  const { position, normal, detail, uv } = wood.attributes
  const vertices = new Set(wood.index.array), points = [], normals = []
  const habitat = new Float32BufferAttribute(new Float32Array(2*position.count),2)
  // The grove offsets its near vertices along the normal by the sampled
  // bark depth. Use the same triangle corners through the whole tuft LOD.
  for (const i of vertices) {
    const n = normals[i] = new Vector3().fromBufferAttribute(normal,i)
    points[i] = new Vector3().fromBufferAttribute(position,i).addScaledVector(n,scale*detail.getX(i))
  }
  const { height, pocket, weather } = site
  const [wx,wz] = weather.wind
  weather.treeFoot = collar(wood,points,height)
  for (const i of vertices) {
    const {x,y,z} = points[i], n = normals[i], h = y-height(x,z)-.009
    if (h<-.06 || h>.37) continue
    const bay = pocket(x,z), up = smooth(.07,.88,n.y)
    // The trunk shelters its far side from the sun. The direction of
    // the prevailing rain selects individual faces within that shade.
    const shade = smooth(-.54,.54,sun.x*(cx-x)+sun.z*(cz-z))
    const windward = smooth(-.24,.82,wx*n.x+wz*n.z)
    const damp = clamp(.13+.3*windward+.21*shade+.26*bay+.23*up)
    const patch = noise(6.7*x-4.1*z+3*y,5.3*z+3.8*x-6*y,704)
    const seam = smooth(.006,.085,h)*(1-smooth(.16,.29,h))
    const climb = .025+.218*windward*shade+.053*up+.04*bay+.068*(patch-.43)
    const front = 1-smooth(climb-.045,Math.min(.317,climb+.061),h)
    const channel = 1-smooth(-.011,.006,detail.getX(i))
    const base = clamp(.36*up+.29*damp+.14*bay+.11*seam+.22*channel+.42*(patch-.51))
    habitat.setXY(i,base*front*smooth(-.048,.002,h),damp)
  }
  wood.setAttribute('barkBed',habitat)
  // Sample by area. Slender triangles near a cleft have
  // the same chance per square centimetre as the large shoulders.
  const sites = [], p = new Vector3(), n = new Vector3(), edge = new Vector3(), ix = wood.index.array
  const { width, height:rows, data } = chart.image
  // The single oak's bark chart has an eight-texel guard on each side.
  const span = width-16
  for (let j=0; j<ix.length; j+=3) {
    const a=ix[j], b=ix[j+1], c=ix[j+2]
    if (!(habitat.getX(a)+habitat.getX(b)+habitat.getX(c))) continue
    const twice = edge.subVectors(points[b],points[a]).cross(p.subVectors(points[c],points[a])).length()
    const trials = Math.floor(3600*twice+hash4(j,371,412)[0])
    for (let k=0; k<trials; k++) {
      const [u,v] = hash4(j,k,5413)
      const r = Math.sqrt(u), l = 1-r, m = r*(1-v), t = r*v
      const col = Math.floor(width*(l*uv.getX(a)+m*uv.getX(b)+t*uv.getX(c)))
      const x = 8+((col-8)%span+span)%span
      const y = Math.floor(rows*(l*uv.getY(a)+m*uv.getY(b)+t*uv.getY(c)))
      const depth = data[4*(x+y*width)+2]/255
      const furrow = 1-smooth(.34,.565,depth)
      const amount = l*habitat.getX(a)+m*habitat.getX(b)+t*habitat.getX(c)
      const cover = smooth(.28,.83,amount+.39*(furrow-.46))
      if (cover<.015) continue
      p.copy(points[a]).multiplyScalar(l).addScaledVector(points[b],m).addScaledVector(points[c],t)
      n.copy(normals[a]).multiplyScalar(l).addScaledVector(normals[b],m).addScaledVector(normals[c],t).normalize()
      if (n.y<-.18 || p.y-height(p.x,p.z)>.318) continue
      const moisture = l*habitat.getY(a)+m*habitat.getY(b)+t*habitat.getY(c)
      sites.push({ at:p.toArray(), normal:n.toArray(), cover, moisture })
    }
  }
  weather.barkSites = sites
}

// Paint tiny runners into the existing bark, using the forest leaf atlas
// and its dry-to-wet palette. The silhouette belongs to the shoots alone.
function barkFinish(material,chart,uniforms) {
  const bank = attribute('barkBed','vec2')
  const width = chart.image.width
  const wrapped = uv().x.mul(width).sub(8).mod(width-16).add(8).div(width)
  const field = texture(chart,vec2(wrapped,uv().y)).grad(uv().dFdx(),uv().dFdy())
  const furrow = smoothstep(.34,.565,field.b).oneMinus()
  const coord = attribute('detail','vec4').yz.mul(scale*4.8)
  const leaf = texture(uniforms.gMossTile.value,coord)
  const amount = smoothstep(.28,.83,bank.x.add(furrow.sub(.46).mul(.39)))
  const pad = smoothstep(.37,.88,amount)
  const tip = mix(leaf.g,leaf.r,pad).mul(.92).add(.08)
  const wet = moisture(uniform(uniforms.gWet.value).onObjectUpdate(()=>uniforms.gWet.value),bank.y)
  const pigment = woodlandPigment({
    dry:bank.y.oneMinus().mul(wet.mul(.64).oneMinus()), sheltered:bank.y, vigour:amount,
    tip, growth:bank.y, pad, amount, exposed:pad.mul(.5).add(.44),
    young:amount, apex:smoothstep(.22,.75,tip), grain:leaf.a, fleck:leaf.b, gap:tip.oneMinus(),
  }).mul(wet.mul(.26).mul(tip.mul(.45).oneMinus()).oneMinus())
  const fringe = tip.sub(.48).mul(.52).mul(smoothstep(0,.15,amount))
  const cover = smoothstep(.16,.8,amount.add(fringe)).mul(.93)
  const bark = material.colorNode
  material.vertexColors = false
  material.colorNode = vec4(mix(bark.rgb.mul(attribute('color','vec3')),pigment,cover),bark.a)
  material.roughnessNode = mix(material.roughnessNode,.83,cover)
}

export function treeStudy(camera, sun) {
  const oak = growMatureTree('oak',{ seed:371, height:12.5, age:56, lift:5.48,
    season:'winter', moss:0, rootOffsets:[0,0,0,0,0,0] })
  const site = terrain(oak.ground)
  let chart
  const grove = createMatureGrove([oak],[{ at:[cx,0,cz], scale }],{
    material(map,...args) {
      chart ??= map.userData.baked
      return matureMaterial(map,...args)
    },
  })
  grove.update(camera,0,still)
  // Keep the live bark chart, normals and material. Limit the study to
  // the bole below the first branches so no canopy hides the survey.
  const source = grove.group.children.find(m=>m.visible)
  const { attributes, index, drawRange } = source.geometry
  const p = attributes.position, keep = []
  for (let i=0; i<drawRange.count; i+=3) {
    const a = index.getX(i), b = index.getX(i+1), c = index.getX(i+2)
    if (Math.min(p.getY(a),p.getY(b),p.getY(c))<2.88) keep.push(a,b,c)
  }
  const wood = new BufferGeometry()
  for (const [name,attribute] of Object.entries(attributes)) wood.setAttribute(name,attribute)
  wood.setIndex(keep)
  const stem = new Mesh(wood,source.material)
  stem.name = 'Oak buttresses'
  stem.castShadow = stem.receiveShadow = true
  rootSites(wood,chart,site,sun)
  // The cropped bole is one mesh. These per-vertex values are fixed
  // after planting. Keep the original attribute names and float precision
  // for the grove material and pack four streams in a single buffer.
  const keys = ['base','loose','uv','barkBed']
  const packed = interleaveAttributes(keys.map(name=>wood.getAttribute(name)))
  keys.forEach((name,i)=>wood.setAttribute(name,packed[i]))
  return {
    ...site,
    mount(ground) {
      if (ground.uniforms?.gMossTile) barkFinish(stem.material,chart,ground.uniforms)
      // The oak and settled leaves are outside the loose-needle batches.
      // Count their current LODs, including both sides of a leaf fade.
      const details = surfaceDetails.get(ground.mesh)
      if (details) {
        const leaves = ground.group.children.filter(m=>m.isLOD)
        details.reserve = () => {
          let triangles = wood.index.count/3 * (stem.castShadow ? 2 : 1)
          for (const lod of leaves) for (const part of lod.children) if (part.visible)
            triangles += part.count*part.geometry.index.count/3
          return triangles
        }
      }
      return stem
    },
    update() { grove.update(camera,0,still) },
    dispose() { wood.dispose(); grove.dispose() },
  }
}
