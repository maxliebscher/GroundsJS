// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Report work counts for the same photographs without reading a clock.
// node --max-old-space-size=2500 tools/soil-preview.mjs mown eye,far
//
// Follow the demo cameras through the actual draw buffers, including
// the vertex morphs, visibility, cutout filtering and projected pages.
// Lighting approximates the node materials. There is one depth sample
// per pixel, no MSAA, shadow map, browser, device or graphics context.
import { mkdirSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { Matrix4, Vector3, DataUtils, FrontSide } from 'three'
import { soilTrace } from '../examples/soil-load.js'
import { photoColour, photoExposure, soilStudy, loadSoilStudy } from '../examples/soil-scene.js'
import { soilChannel } from '../test/nodes/soil-channel.mjs'
import { build } from '../test/nodes/build.mjs'
import { clamp, mix, smooth } from '../src/surfaces/base.js'
import { mossLeaf, mossTip, reconstruction, reflectanceScale, reliefScale, surveyFilter } from '../src/soil/print.js'
import { grainPitch } from '../src/soil/grain.js'
import { windows } from '../src/soil/pages.js'
import * as ranges from '../src/soil/pieces.js'

const { bladeRange, cutBladeRange, cutSpread=0, cutStandingRange, fineRange, foldRange, isFine,
  pieceRange, standingRange, supportRange, thatchRange } = ranges
// Keep the diagnostic usable against 2093cb1. Its underlayer uses
// a filtered cutout. Skipping that filter hides the original disc fault.
const turfCut = .45, turfRange = [2,3.55]

const W = 1920, H = 1080
const names = ['terrain','beech','twig','husk','crumb','moss','cast','stalk','thatch','scrap',
  'seedling','grass','clover','root','cushion','turf','herb','tillers','panicle']
const branch = names.map(name=>({
  leaf:name==='beech', twig:name==='twig',
  blade:name==='grass' || name==='tillers' || name==='panicle',
  moss:name==='moss' || name==='cushion', clover:name==='clover',
  fibre:name==='stalk' || name==='thatch', turf:name==='turf',
  live:['seedling','grass','tillers','panicle','clover','turf','herb'].includes(name)
}))
const [variant,views='eye,far',...flags] = process.argv.slice(2)
const option = key=>flags.find(v=>v.startsWith('--'+key+'='))?.split('=')[1]
const label = option('label') || 'preview'
const hide = new Set((option('hide') ?? '').split(',').filter(Boolean))
if (!['mown','long','summer','autumn'].includes(variant) ||
    !views.split(',').every(view=>['close','eye','far'].includes(view)) ||
    !/^[\w-]+$/.test(label) || [...hide].some(t=>!names.slice(1).includes(t))) {
  throw new Error('Use mown|long|summer|autumn [eye,far,close] [--label=name] [--hide=grass,turf] [--layers]')
}
const wood = variant==='summer' || variant==='autumn', long = variant==='long'
const kind = wood ? 'beech' : 'meadow', size = 36
const surveyTaps = surveyFilter({wood,autumn:variant==='autumn',long})
const folder = 'output/soil-qa/'
mkdirSync(folder,{recursive:true})

function png(file,rgba) {
  function chunk(name,data) {
    const buf = Buffer.alloc(12+data.length)
    buf.writeUInt32BE(data.length)
    buf.write(name,4)
    data.copy(buf,8)
    buf.writeUInt32BE(crc32(buf.subarray(4,-4)),buf.length-4)
    return buf
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(W)
  header.writeUInt32BE(H,4)
  header[8] = 8
  header[9] = 6
  const rows = Buffer.alloc(H*(1+4*W))
  for (let j=0; j<H; j++) rows.set(rgba.subarray(j*4*W,(j+1)*4*W),j*(1+4*W)+1)
  writeFileSync(file,Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))
  ]))
}

// Read live resources from the same offline node builder as the tests.
// A page has a one-texel guard from the adjacent world-space cell.
function resources(ground) {
  const maps = {}
  let focus, extent
  const shapes = ['soil grass 0','soil turf 0','soil beech 0','soil moss 0','soil seedling 0']
  for (const mesh of ground.group.children) {
    if (mesh!==ground.mesh && !shapes.includes(mesh.name)) continue
    const {builder} = build(mesh)
    for (const b of builder.getBindings().flatMap(g=>g.bindings)) {
      if (!b.isSampledTexture) continue
      const t = b.texture
      maps[t.name || 'moss'] = t.isDataArrayTexture ?
        { ...t.image,span:Number(t.name.split(' ').at(-2)) } : t.image
    }
    if (mesh===ground.mesh) {
      const values = builder.uniforms.fragment.map(u=>u.node.value)
      focus = values.find(v=>v?.isVector3)
      extent = values.find(v=>typeof v==='number' && v>0 && v!==1)
    }
  }
  if (!focus || !(extent>0 && extent<=(ranges.flagRange ?? standingRange)[1]))
    throw new Error('Unknown soil focus or draw radius')
  return { maps,focus,extent }
}

// Bilinear samples within one page, then linear interpolation between
// mip levels. The footprint is in texels, including for the cutout mask.
function texture(im,u,v) {
  const {width:w,height:h,data} = im
  let offset = 0
  if (im.depth) {
    const x = im.span*u, z = im.span*v, n = Math.round(Math.sqrt(im.depth))
    const col = (Math.floor(x)%n+n)%n, row = (Math.floor(z)%n+n)%n
    offset = (col+n*row)*w*h
    u = (1+(x-Math.floor(x))*(w-2))/w
    v = (1+(z-Math.floor(z))*(h-2))/h
  }
  const x = (u-Math.floor(u))*w-.5, z = (v-Math.floor(v))*h-.5
  const i = Math.floor(x), j = Math.floor(z)
  const a = (i+w)%w, b = (i+1)%w, c = offset+((j+h)%h)*w, d = offset+((j+1)%h)*w
  const rgba = []
  for (let k=0; k<4; k++) {
    const top = mix(data[4*(a+c)+k],data[4*(b+c)+k],x-i)
    const bottom = mix(data[4*(a+d)+k],data[4*(b+d)+k],x-i)
    rgba.push(mix(top,bottom,z-j)/255)
  }
  return rgba
}

const chains = new WeakMap()

function down({data,width:u,height:v}) {
  const width = Math.max(1,u>>1), height = Math.max(1,v>>1)
  const rgba = new Uint8ClampedArray(width*height*4)
  for (let z=0,d=0; z<height; z++) for (let x=0; x<width; x++,d+=4) {
    const a = (x+.5)*u/width-.5, b = (z+.5)*v/height-.5
    const i = a|0, j = b|0, k = (i+u*j)*4, l = k+4*u
    for (let c=0; c<4; c++)
      rgba[d+c] = mix(mix(data[k+c],data[k+c+4],a-i),mix(data[l+c],data[l+c+4],a-i),b-j)
  }
  return {width,height,data:rgba}
}

function mip(im,u,v,texels) {
  const lod = Math.min(Math.log2(Math.max(1,texels)),6)
  if (!lod) return texture(im,u,v)
  let levels = chains.get(im)
  if (!levels) {
    levels = [im]
    chains.set(im,levels)
  }
  while (levels.length<=Math.ceil(lod)) levels.push(down(levels.at(-1)))
  const a = texture(levels[Math.floor(lod)],u,v), b = texture(levels[Math.ceil(lod)],u,v)
  return a.map((q,c)=>mix(q,b[c],lod%1))
}

function disappear([start,limit],d,reach) {
  const end = Math.min(limit,reach)
  return smooth(end*start/limit,end,d)
}

const trace = flags.includes('--work') ? soilTrace() : undefined
const view = flags.includes('--window') ? views.split(',')[0] : undefined
const study = view || flags.includes('--worker') ?
  await loadSoilStudy(kind,variant,{size,trace,view,createWorker:soilChannel,onFallback:e=>{throw e}}) :
  soilStudy(kind,variant,{size,trace})
try {
  for (const view of views.split(',')) {
    study.pose(view)
    study.resize(W/H)
    await study.ensure?.()
    photograph(view)
  }
  if (trace) console.log('Work',trace.finish().work)
} finally {
  study.dispose()
}

function photograph(view) {
  const {camera,ground,scene} = study
  ground.update(camera)
  const { maps,focus,extent } = resources(ground)
  const P = new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
  const point = new Vector3(), half = new Vector3(), eye = new Vector3()
  const zbuf = new Float32Array(W*H).fill(Infinity), K = new Uint8Array(W*H)
  // Per visible sample: position, normal, pigment, UV, age, seed, seat,
  // footprint or two mown drying parameters. Only shade the front layer.
  const S = 18, F = new Float32Array(W*H*S)
  let triangles = 0, draws = 0
  // Count every standing blade above the terrain before inter-blade
  // occlusion. This area can exceed 100% in a closed, layered canopy.
  let terrainDepth, projected = 0, cropArea = 0

  function raster(mesh) {
    const g = mesh.geometry, ix = g.index.array, A = g.attributes, isBed = mesh===ground.mesh
    const name = isBed ? 'terrain' : mesh.material.name.split(' ')[1]
    if (hide.has(name)) return
    const type = names.indexOf(name)
    if (type<0) throw new Error('Unsupported draw '+mesh.name)
    const p = A.position.array, n = A.normal?.array, rgb = A.color?.array, uv = A.uv?.array
    const cr = A.soil_axis?.data.array, fold = A.fold?.array, shade = A.foldShade?.array
    const parent = A.soilParent?.array, slope = A.soilSlope?.array, crown = A.soilCanopy?.array
    const grass = name==='grass', cut = grass && !long, turf = name==='turf' && !!maps['Cut turf']
    const middle = ranges.isStand?.(name)
    const range = isFine(name) ? fineRange : wood ? pieceRange :
      middle ? ranges.headRange : turf ? turfRange : thatchRange
    const V = 15, count = isBed ? g.drawRange.count : ix.length
    const T = new Float32Array(A.position.count*V)
    const last = isBed ? (A.position.updateRanges[0]?.count/3 || A.position.count) : A.position.count
    const instances = g.instanceCount ?? 1
    draws++
    triangles+=count/3*instances
    for (let r=0; r<instances; r++) {
      const o = 20*r
      let age=0, phase=0, cy=0, dist=0, sink=0, shrink=1, reach
      let dx,dz,cx,cz,pitch,scale,roll,seat,ratio,red,green,blue
      if (!isBed) {
        dx = cr[o]; dz = cr[o+1]; cx = cr[o+2]; cz = cr[o+3]
        red = cr[o+8]; green = cr[o+9]; blue = cr[o+10]; ratio = cr[o+11]
        age = cr[o+12]; phase = cr[o+13]; cy = cr[o+14]
        dist = Math.hypot(cx-focus.x,cz-focus.z,focus.y)
        const morph = smooth(...supportRange,dist)
        const support = i=>mix(cr[o+4+i],cr[o+16+i],morph)
        pitch = support(0); scale = support(1); roll = support(2); seat = support(3)
        reach = extent*(.9+.1*phase)
        let fade = disappear(range,dist,reach)
        if (middle) fade = Math.max(fade,1-smooth(...ranges.tillerRise,dist))
        sink = turf || middle ? fade : smooth(.65,1,fade)
        shrink = 1-smooth(middle ? .58 : turf ? .54 : .89,1,fade)
      }
      const tips = cut && fold && !mesh.name.includes(' close')
      const bend = tips ? ranges.tipRange : long && grass ? ranges.archRange : foldRange
      const morph = fold ? smooth(...bend,dist) : 0
      for (let i=0; i<last; i++) {
        let x=p[i*3], y=p[i*3+1], z=p[i*3+2], nx,ny,nz
        const k = i*V
        if (isBed) {
          const range = Math.hypot(x-focus.x,z-focus.z,focus.y)
          const t = smooth(.78,1,range*parent[i*4+1])
          y = mix(y,parent[i*4],t)
          const j = i*A.soilSlope.itemSize
          nx = mix(slope[j],parent[i*4+2],t)
          ny = 1
          nz = mix(slope[j+1],parent[i*4+3],t)
          if (crown) {
            const lift = smooth(5.5,14,range), blend = A.soilCanopyParent
            if (blend.itemSize===4) T[k+9] = mix(blend.getZ(i),blend.getW(i),t)
            y+=mix(crown[4*i],crown[4*i+1],t)*lift
            T[k+10] = mix(crown[4*i+2],blend.getX(i),t)*lift
            T[k+11] = mix(crown[4*i+3],blend.getY(i),t)*lift
          }
        } else {
          if (grass) {
            const up = A.soil_upright.getX(i)
            const limit = cut ? (up ? cutStandingRange : cutBladeRange) : (up ? standingRange : bladeRange)
            sink = cutSpread && cut && !up ?
              smooth(Math.min(limit[0],reach*.86),Math.min(reach,limit[1]-cutSpread*(1-phase)),dist) :
              disappear(limit,dist,reach)
            shrink = 1-smooth(.58,1,sink)
          }
          if (name==='tillers') {
            const limit = A.soil_upright.getX(i) ? ranges.flagRange : ranges.tillerRange
            sink = Math.max(1-smooth(...ranges.tillerRise,dist),disappear(limit,dist,reach))
            shrink = 1-smooth(.58,1,sink)
          }
          if (fold) {
            x = mix(x,fold[i*3],morph)
            y = mix(y,fold[i*3+1],morph)
            z = mix(z,fold[i*3+2],morph)
          }
          const h = (pitch*x+roll*z)*(turf ? shrink : 1)+scale*y+seat
          const u = cx+(dx*x-dz*z*ratio)*shrink
          z = cz+(dz*x+dx*z*ratio)*shrink
          x = u
          y = turf ? h-sink*(.015+phase*.01) : mix(h,cy-.042,sink)
          const channel = a=>shade ? mix(n[i*3+a],shade[i*4+a],morph) : n[i*3+a]
          const b = channel(1)/scale, a = channel(0)-b*pitch, c = (channel(2)-b*roll)/ratio
          nx = dx*a-dz*c; ny = b*(dx*dx+dz*dz); nz = dz*a+dx*c
          const reflect = ch=>shade ? mix(rgb[i*3+ch],shade[i*4+3],morph) : rgb[i*3+ch]
          T[k+9] = reflect(0)*red
          T[k+10] = reflect(grass ? 0 : 1)*green
          T[k+11] = reflect(grass ? 0 : 2)*blue
          if (uv) {
            const arch = grass && long && fold
            T[k+12] = arch ? mix(uv[i*2],rgb[i*3+1],morph) : uv[i*2]
            T[k+13] = arch ? mix(uv[i*2+1],rgb[i*3+2],morph) :
              tips ? mix(uv[i*2+1],.5+(uv[i*2+1]-.5)*uv[i*2],morph) : uv[i*2+1]
          }
        }
        const len = Math.hypot(nx,ny,nz)
        T[k+3] = x; T[k+4] = y; T[k+5] = z
        T[k+6] = nx/len; T[k+7] = ny/len; T[k+8] = nz/len
        point.set(x,y,z).applyMatrix4(P)
        T[k] = (point.x+1)*W*.5-.5
        T[k+1] = (1-point.y)*H*.5-.5
        T[k+2] = point.z
        const e = P.elements
        T[k+14] = 1/(e[3]*x+e[7]*y+e[11]*z+e[15])
      }

      // Screen-space edges, then perspective-correct interpolation.
      for (let i=0; i<count; i+=3) {
        const a = ix[i]*V, b = ix[i+1]*V, c = ix[i+2]*V
        if (T[a+14]<=0 || T[b+14]<=0 || T[c+14]<=0) continue
        const x0=T[a], z0=T[a+1], x1=T[b], z1=T[b+1], x2=T[c], z2=T[c+1]
        const l = Math.max(0,Math.ceil(Math.min(x0,x1,x2))), t = Math.max(0,Math.ceil(Math.min(z0,z1,z2)))
        const q = Math.min(W-1,Math.floor(Math.max(x0,x1,x2))), e = Math.min(H-1,Math.floor(Math.max(z0,z1,z2)))
        if (q<l || e<t) continue
        const du = x1-x0, dv = z1-z0, ex = x2-x0, ey = z2-z0, det = du*ey-ex*dv
        if (!det || (mesh.material.side===FrontSide && det>=0)) continue
        let footprint = 0
        if (turf) {
          const map = maps['Cut turf']
          const gradient = (o,width)=>{
            const f = (T[b+o]-T[a+o])*width/det, g = (T[c+o]-T[a+o])*width/det
            return [f*ey-g*dv,du*g-ex*f]
          }
          const [ux,uy] = gradient(12,map.width), [vx,vy] = gradient(13,map.height)
          footprint = Math.max(Math.hypot(ux,vx),Math.hypot(uy,vy))
        }
        for (let z=t; z<=e; z++) for (let x=l; x<=q; x++) {
          let u = ((x-x0)*ey-(z-z0)*ex)/det, v = (du*(z-z0)-dv*(x-x0))/det, w = 1-u-v
          if (u<0 || v<0 || w<0) continue
          const k = x+z*W, depth = w*T[a+2]+u*T[b+2]+v*T[c+2]
          if ((grass || middle) && terrainDepth && depth<terrainDepth[k]) {
            projected++
            if (x>=480 && x<1440 && z>=270 && z<810) cropArea++
          }
          if (depth>=zbuf[k]) continue
          u*=T[b+14]; v*=T[c+14]; w*=T[a+14]
          const norm = 1/(u+v+w)
          if (turf) {
            const uv = f=>(T[a+f]*w+T[b+f]*u+T[c+f]*v)*norm
            if (mip(maps['Cut turf'],uv(12),uv(13),footprint)[3]<=turfCut) continue
          }
          zbuf[k] = depth
          K[k] = type
          const off = k*S
          for (let o=3; o<14; o++) F[off+o-3] = (T[a+o]*w+T[b+o]*u+T[c+o]*v)*norm
          if (det>0) for (let o=3; o<6; o++) F[off+o]*=-1
          F[off+11] = age; F[off+12] = phase; F[off+13] = cy; F[off+14] = footprint
          if (grass || middle) F[off+17] = !fold || tips ? smooth(.94,1.52,dist) : 0
          if (cut) {
            F[off+14] = rgb[3*ix[i]+1]
            F[off+15] = rgb[3*ix[i]+2]
            F[off+11] = F[off+6]/red
            F[off+16] = cr[o+15]
          }
        }
      }
    }
  }

  raster(ground.mesh)
  if (flags.includes('--layers') && !wood) terrainDepth = zbuf.slice()
  ground.group.traverseVisible(mesh=>{
    if (mesh.isMesh && mesh!==ground.mesh) raster(mesh)
  })
  if (zbuf.includes(Infinity)) throw new Error('A camera pixel has no surface')

  const climate = maps['Sun, pore water, moss and sky loss']
  const base = maps['Soil and moss tone'], far = maps['Projected ground'] ?? maps['Woodland drifts']
  const [near,mid] = windows
  // The colour survey contains both pigment and coverage. Compute
  // derivative footprints on the terrain, keeping cutouts out of them.
  const [span,depth] = study.window?.size ?? [size,size]
  const [fieldSize,fieldDepth] = study.window?.meter ? [size,size] : [span,depth]
  const rec = study.window?.meter?.gain ?? reconstruction(far.data,far.width,far.height)
  const meanBase = ground.meanReflectance
  const atlas = maps['Survey neighbourhood'], drifts = maps['Woodland drifts']
  const cm = [0,0,0,0]
  for (let k=0; k<climate.data.length; k++) cm[k%4]+=climate.data[k]/(climate.width*climate.height*255)
  if (study.window?.meter) cm.splice(0,4,...study.window.meter.meanClimate)
  const sun = scene.children.find(c=>c.isDirectionalLight), sky = scene.children.find(c=>c.isHemisphereLight)
  const dir = sun.position.clone().normalize(), sunCol = sun.color.toArray()
  const skyCol = sky.color.toArray(), floorCol = sky.groundColor.toArray()
  const lift = ground.at(0,0)
  const meanY = .2126*meanBase[0]+.7152*meanBase[1]+.0722*meanBase[2]
  const attenuation = [.74,wood ? .72 : .94,0,.67]
  const fract = x=>x-Math.floor(x)
  function stochastic(map,x,y) {
    const ax = (x-y*.57735027)*1.46,az = y*1.15470054*1.46
    let u = fract(ax),v = fract(az)
    const top = u+v>=1 ? 1 : 0,cx = Math.floor(ax)+top,cz = Math.floor(az)+top,dir = 1-top*2
    if (top) {u = 1-u;v = 1-v}
    const read = (x0,y0)=>{
      let a = fract(.1031*x0),b = fract(.103*y0),c = fract(.0973*x0)
      const d = a*(b+33.33)+b*(c+33.33)+c*(a+33.33)
      a+=d;b+=d;c+=d
      return texture(map,x+fract((a+b)*c),y+fract((a+c)*b))
    }
    const p = read(cx,cz),q = read(cx+dir,cz),r = read(cx,cz+dir)
    const a = (1-u-v)**4,b = u**4,c = v**4,den = Math.hypot(a,b,c)
    return p.map((val,i)=>.5+((val-.5)*a+(q[i]-.5)*b+(r[i]-.5)*c)/den)
  }

  function srgb(x) {
    return x<.0031308 ? 12.92*x : 1.055*x**(1/2.4)-.055
  }

  function shade(i,j) {
    const k = i+j*W,B = k*S
    const type = K[k]
    const { leaf,twig,moss:shoot,blade:grass,clover,live,turf,fibre } = branch[type]
    const x = F[B],y = F[B+1],z = F[B+2]
    let nx = F[B+3],ny = F[B+4],nz = F[B+5]
    const u = (x/fieldSize+.5)*(1-1/climate.width)+.5/climate.width
    const v = (z/fieldDepth+.5)*(1-1/climate.height)+.5/climate.height
    const distance = Math.hypot(x-focus.x,z-focus.z,focus.y)
    const footprint = delta=>K[k+delta]===0 ? Math.hypot(x-F[B+delta*S],z-F[B+delta*S+2]) : 0
    const fp = type ? 0 : Math.max(footprint(i ? -1 : 1),footprint(j ? -W : W))
    const farFade = Math.max(smooth(mid.start,mid.end,distance),smooth(1.13,3,fp*mid.density))
    const aerial = Math.max(smooth(5.5,14,distance),smooth(.009,.032,fp))*farFade
    const area = fp*(far.width/span)*mix(1,surveyTaps.fine,aerial)
    const skyStep = fp*(climate.width/fieldSize)*mix(1,surveyTaps.sky,aerial)
    let stand = 0
    function surveyAt(u,v) {
      u = (u-.5)*climate.width/(climate.width-1)*(fieldSize/span)+.5
      v = (v-.5)*climate.height/(climate.height-1)*(fieldDepth/depth)+.5
      const high = drifts ? smooth(...ranges.driftRange,distance) : 0
      const overhead = high && mip(drifts,u,v,area)
      if (high===1) return overhead
      const f = mip(far,u,v,area)
      if (!aerial) return f
      const local = mip(atlas,u,v,fp*atlas.width/span)
      stand = (local[1]-local[0])*255/reflectanceScale
      const fitted = f.map((q,c)=>c===3 ? q :
        mix(q,Math.max(.45*q,q+(q-local[c])*surveyTaps.detail)*local[3]*255/128,aerial))
      return high ? fitted.map((q,c)=>mix(q,overhead[c],high)) : fitted
    }

    const [lit,wet,moss,drift] = mip(climate,u,v,skyStep).map((q,c)=>mix(q,cm[c],attenuation[c]*aerial))
    nx*=1-.62*aerial
    nz*=1-.62*aerial
    if (!type && !wood) { nx+=F[B+7]; nz+=F[B+8] }
    const water = wet, film = smooth(.46,.96,water)
    let albedo,ao = 1,key = lit,roughness = .86,scatter = 0
    if (!type) {
      // Premultiplied rolling pages meet the filtered survey at distance.
      const average = farFade>0 ? surveyAt(u,v) : [0,0,0,0]
      const soil = farFade<1 ? texture(base,u,v) : [0,0,0,0]
      const grain = farFade===1 || fp>.0048 ? [.5,.5,.5,.5] : stochastic(maps['Mineral and fibre'],x/grainPitch,z/grainPitch)
      const nearFade = Math.max(smooth(near.start,near.end,distance),smooth(.88,2.1,fp*near.density))
      const active = disappear(wood ? pieceRange : thatchRange,distance,extent)
      const grainFade = 1-smooth(.0008,.0048,fp)
      const layers = farFade===1 ? [[0,0,0,0],[.5,.5,0,0]] : ['Litter ','Litter contact '].map(name=>{
        const a = texture(maps[name+'6 m'],x/6,z/6),b = texture(maps[name+'12 m'],x/12,z/12)
        return a.map((f,c)=>mix(f,b[c],nearFade))
      })
      const [ink,mat] = layers
      const mown = variant==='mown'
      const cover = mix(ink[3],smooth(.22,.78,ink[3]),(mown ? .32 : .68)*(1-smooth(.0022,.0061,fp)))*active
      for (let c=0; c<3; c++) ink[c]*=cover/Math.max(.005,ink[3])/Math.max(.0001,active)
      const sprig = farFade===1 || moss<.012 || fp>=.009 ? [.37,.37,.45,.45] :
        texture(maps.moss,4.8*(x+.047*wet),4.8*(z+.047*soil[1]*2.6))
      const tip = mix(sprig[1],sprig[0],smooth(.22,.91,moss))
      const foliage = mix(sprig[3],sprig[2],smooth(.22,.91,moss))
      const fringe = 4*moss*(1-moss)*grainFade
      const swatch = moss+1.74*(grain[0]-.5)*grainFade+.63*(grain[3]-.5)*grainFade+.69*(foliage-.45)+.41*(tip-.37)
      const matMask = mix(moss,smooth(.32,.68,swatch),fringe)
      const tone = soil[3]
      for (let c=0; c<3; c++) {
        const matColour = mossLeaf[c]*(.38+.96*tone)+mossTip[c]*smooth(.47,.84,tone)
        soil[c] = mix(soil[c],reflectanceScale/255*matColour,matMask)
      }
      const under = mat[2]*(1-cover)*(1-farFade)*(wood ? 1 : .54+.46*active)
      const litter = mix(cover,average[3],farFade)
      const shade = wood ? litter : mix(1-smooth(.09,.85,litter),0,1-active)
      const clear = mown ? 1-Math.max(.42*under,.23*shade) : 1-.42*under-(wood ? .16 : .23)*shade
      ao = clear*(1-drift*mix(.24,1,wood ? farFade : active))
      key*=mown ? 1-Math.max(.66*under,.39*shade) : (1-.66*under)*(1-(wood ? .18 : .39)*shade)
      const f = clamp(1+(grain[0]-.5)*1.46*grainFade,.31,1.88)*(1+(tip-.37)*1.52*matMask*(1-smooth(.0012,.009,fp)))
      albedo = [0,1,2].map(c=>{
        const local = (soil[c]*f*(1-cover)+ink[c]*active)*255/reflectanceScale
        const residual = average[c]*255/reflectanceScale-meanBase[c]
        return mix(local,Math.max(.001,meanBase[c]+residual*mix(rec[c],1,aerial)),farFade)
      })
      const blade = smooth(-.012,.045,mix(albedo[1]-albedo[0],stand,aerial*.73))*litter
      const diffuse = albedo[0]*.2126+albedo[1]*.7152+albedo[2]*.0722
      const uptake = wood ? mix(.51,.37,litter) : mix(mix(.51,.48,litter),.22,blade)
      const loss = 1-uptake*(1-Math.exp(-3.1*water))
      albedo = albedo.map((v,c)=>v*loss*(surveyTaps.transmission ?
        mix(1,surveyTaps.transmission[c],aerial*smooth(.15,.64,litter)) : 1))
      if (variant==='mown') albedo = albedo.map(a=>a*(1+.135*F[B+6]*active*(1-aerial)*litter))
      const bump = c=>((grain[c]-.5)*1.56*grainFade*(1-cover)+(mat[c-1]-.5)*2.6*active)*(1-farFade)*(1-.31*film)
      nx+=bump(1);nz+=bump(2)
      if (active>0) {
        const height = (du,dv)=>{
          const a = farFade ? surveyAt(u+du/fieldSize,v+dv/fieldDepth) : average
          const m = farFade ? mip(climate,u+du/fieldSize,v+dv/fieldDepth,skyStep)[2] : 0
          const h = farFade<1 ? mix(texture(maps['Litter contact 6 m'],(x+du)/6,(z+dv)/6)[3],
            texture(maps['Litter contact 12 m'],(x+du)/12,(z+dv)/12)[3],nearFade) : 0
          return mix(h*reliefScale*.29*active,a[3]*(wood ? .009 : .012)+a[1]*.032+m*.012,farFade)*mix(1,.08,aerial)
        }
        const step = mix(.0015,.008,farFade)
        const q = farFade===1 ?
          (average[3]*(wood ? .009 : .012)+average[1]*.032+moss*.012)*mix(1,.08,aerial) : height(0,0)
        nx+=clamp((q-height(step,0))/step,-.73,.73)
        nz+=clamp((q-height(0,step))/step,-.73,.73)
      }
      roughness = clamp(.91-.14*litter-.13*water-.34*film+Math.min(.14,fp*8),.32,1)
      const w = variant==='autumn' ? farFade*.32 : wood ? active*.5 : active*mix(.33,.66,farFade)
      if (!wood) roughness = mix(roughness,Math.max(.39,.66-.11*water-.31*film),blade)
      if (!wood) roughness = mix(roughness,Math.max(.83,roughness),active)
      const visibility = clamp(1-(long ? 1.4 : 1.2)*meanY/Math.max(.018,diffuse),-1,.70)
      const occlusion = wood ? (variant==='autumn' ? -.23 : -.34) : -.12
      const response = mix(visibility,occlusion,.73*aerial)*w
      const light = 1+Math.min(0,response)*(mown ? litter : 1)
      ao*=light
      key*=light
      scatter = wood ? 0 : Math.max(0,response)
    } else {
      // Match material branches for the loose draws that win depth.
      const open = shoot ? smooth(-.007,.003,y-F[B+13]) : smooth(-.002,.018,y-F[B+13])
      key*=wood ? .62+.38*open : .77+.23*open;ao = wood ? .68+.31*open : .81+.18*open
      albedo = [F[B+6],F[B+7],F[B+8]]
      const amount = leaf ? .37 : live ? .22 : type===4||type===5||type===13 ? .43 : .48
      const loss = 1-amount*(1-Math.exp(-3.1*water))
      if (leaf||twig) {
        const row = twig ? 436.5+66*F[B+10] : 176.5+495*(F[B+10]-.5)
        const t = texture(maps['Beech and bark'],(8.5+495*F[B+9])/512,row/512)
        const phase = F[B+12], f = .68+.28*phase
        const d = twig ? t : texture(maps['Paper and decay'],phase+f*F[B+9],phase*7.43+f*F[B+10])
        const stain = twig ? t[2] : Math.min(1,t[2]+(d[2]+.47*d[3])*(.19+.67*smooth(.88,.96,phase)))
        const vein = leaf ? t[3] : smooth(.28,.91,t[3]), spot = smooth(.36,.78,stain+F[B+11]*.18)
        const gain = (.37+mix(t[0],d[0],.38)*1.34+.49*vein)*(1-.15*F[B+11])*(1.08-.66*stain)
        albedo = albedo.map((v,c)=>v*loss*gain*mix(1,[.69,.53,.42][c],spot*(1-vein)))
      } else if (shoot) {
        const tip = texture(maps.moss,(x+y*.43)*4.8+F[B+12],(z-y*.27)*4.8+F[B+12])
        albedo = albedo.map(v=>v*loss*(1+1.43*(tip[0]-.37)))
      } else if (turf && maps['Cut turf']) {
        const t = mip(maps['Cut turf'],F[B+9],F[B+10],F[B+14])
        albedo = albedo.map((v,c)=>loss*(v*(1+(t[0]-.5)*1.31)+t[2]*[.048,.043,.018][c]))
      } else if (live) {
        const u = F[B+9], q = F[B+10]
        const row = grass || turf || type===16 ? q*88+4.5 : q*150+101.5
        const t = texture(maps['Blades and leaflets'],(u*249+3.5)/256,row/256)
        const base = 1-smooth(.02,.37,u),dry = t[2]*(F[B+12]*.57+.43)
        albedo = albedo.map((v,c)=>{
          let val = v*(1+(t[0]-.5)*1.28+t[3]*(grass ? .21 : .39))
          if (grass) {
            val*=mix(1,[1.46,.75,.93][c],base)
            val+=dry*[.066,.037,.008][c]
            if (variant!=='long') {
              const age = fract(F[B+14]+F[B+12]*.57),split = .986-.107*F[B+15]
              const rim = smooth(split,1,u+.051*(t[1]-.5)+.026*(t[2]-.55))
              const straw = mix([.151,.107,.041][c],[.385,.342,.166][c],smooth(.10,.36,age))
              const cut = F[B+17]
              val = mix(val,straw*F[B+11]*(t[0]*.84+.53),rim*(.58+.34*age)*(1-.37*cut))
              val*=1+.144*cut*F[B+16]
            }
          } else if (clover) val+=t[2]*[.062,.074,.029][c]
          return val*loss
        })
      } else if (fibre) {
        const t = texture(maps['Blades and leaflets'],((.66*F[B+9]+.31*F[B+12])*249+3.5)/256,
          ((.74*F[B+10]+.25*F[B+12])*88+4.5)/256)
        albedo = albedo.map(v=>v*loss*(1+1.66*(t[0]-.54)+.26*t[2]-.16*t[3]))
      } else {
        const g = texture(maps['Mineral and fibre'],(x+y*.63)*8+F[B+12],(z-y*.48)*8+F[B+12])
        albedo = albedo.map(v=>v*loss*(1+1.38*(g[0]-.5)))
      }
      const rough = leaf ? .89 : clover ? .96 : turf ? .81 : grass || type===10 ? .68 : .86
      roughness = rough-.11*water-(clover ? .095 : .32)*film
      if (grass) roughness = mix(roughness,Math.max(.81,roughness),F[B+17])
    }
    if (distance<1.15 && maps['Fitted soil height']) {
      const field = maps['Fitted soil height'], w = field.width
      const lim = Math.min(1.15,extent), weight = 1-smooth(lim*.77/1.15,lim,distance)
      function read(t) {
        const u = (x+t*dir.x/dir.y)*w/4-.5,v = (z+t*dir.z/dir.y)*w/4-.5
        const i = Math.floor(u),j = Math.floor(v)
        const get = (i,j)=>DataUtils.fromHalfFloat(field.data[((i+w)%w)+w*((j+w)%w)])
        return mix(mix(get(i,j),get(i+1,j),u-i),mix(get(i,j+1),get(i+1,j+1),u-i),v-j)+lift-y-t
      }
      ao*=1-.52*smooth(.0012,.011,read(0))*weight
      key*=1-.81*smooth(.0007,.0053,Math.max(read(.0033),read(.010),read(.022)))*weight
    }
    const L = Math.hypot(nx,ny,nz)||1
    nx/=L;ny/=L;nz/=L
    // Hemisphere diffuse, directional diffuse and GGX, then the
    // demo’s linear exposure and sRGB transfer.
    const direct = dir.x*nx+dir.y*ny+dir.z*nz
    const view = eye.copy(camera.position).sub(point.set(x,y,z)).normalize()
    const h = half.copy(view).add(dir).normalize()
    const hn = clamp(h.x*nx+h.y*ny+h.z*nz), nv = Math.max(.025,nx*view.x+ny*view.y+nz*view.z),nl = Math.max(.0001,direct)
    const q = roughness**4
    const D = q/Math.PI/((q-1)*hn*hn+1)**2
    const V = .5/Math.max(.0001,nl*Math.sqrt(q+(1-q)*nv*nv)+nv*Math.sqrt(q+(1-q)*nl*nl))
    const fr = .04+.96*(1-view.dot(h))**5
    const spec = D*V*fr
    const result = albedo.map((a,c)=>{
      let val = mix(floorCol[c],skyCol[c],ny*.5+.5)*sky.intensity*ao*a/Math.PI
      val+=sunCol[c]*sun.intensity*key*nl*(.96*a/Math.PI+spec)
      if ((leaf || live && !(turf && maps['Cut turf'])) && direct<0) {
        const lit = leaf ? [.064,.046,.023] : clover ? [.049,.070,.013] :
          long && (type===11 || type===17) ? ranges.bladeTransmission : [.044,.096,.018]
        val+=sunCol[c]*sun.intensity*key*(-direct)*lit[c]*a
      }
      if (scatter) val+=sunCol[c]*sun.intensity*key*scatter*a*[.46,.51,.29][c]
      return val
    })
    return result.map(v=>255*srgb(clamp(photoExposure*v)))
  }

  const out = new Uint8ClampedArray(W*H*4)
  const frame = new Uint32Array(names.length), centre = new Uint32Array(names.length)
  for (let j=0,k=0; j<H; j++) for (let i=0; i<W; i++,k++) {
    out.set(shade(i,j),4*k)
    out[4*k+3] = 255
    frame[K[k]]++
    if (i>=480 && i<1440 && j>=270 && j<810) centre[K[k]]++
  }
  const file = folder+'proof-'+kind+'-'+variant+'-'+view+'-'+label
  png(file+'.png',out)
  const stats = photoColour(out)
  console.log(file+'.png',triangles,'triangles,',draws,'draws')
  console.log('Mean sRGB',...stats.rgb.map(q=>q.toFixed(1)),'hue',stats.hue.toFixed(1),
    'luma deviation',Math.sqrt(stats.variance).toFixed(2))
  const fractions = (counts,n)=>names.map((name,i)=>counts[i] ? name+' '+(counts[i]*100/n).toFixed(2)+'%' : '').filter(Boolean)
  console.log('Frame',...fractions(frame,W*H))
  console.log('Centre',...fractions(centre,960*540))
  if (flags.includes('--layers')) {
    if (terrainDepth) console.log('Projected grass area per pixel, frame and centre',
      (projected/(W*H)).toFixed(4),(cropArea/(960*540)).toFixed(4))
    // False colour, using the winner of the same depth and opacity test.
    const palette = names.map((_,i)=>[i*73%256,i*141%256,i*37%256])
    palette[names.indexOf('grass')] = [125,207,54]
    palette[names.indexOf('turf')] = [255,53,115]
    palette[names.indexOf('tillers')] = [22,139,92]
    palette[names.indexOf('panicle')] = [255,224,111]
    for (let k=0; k<K.length; k++) out.set(palette[K[k]],4*k)
    png(file+'-layers.png',out)
  }
}
