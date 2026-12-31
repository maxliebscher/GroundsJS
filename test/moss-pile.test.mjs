// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated rank and shadow checks for shared forest draws.
// Check joint shoots, wheel clearances, wet cobbles and the old course pitches.
// Check the distant mats and the exact return to the walking surface.
// Check the WebGPU resource limits on the relief compute pipeline.
// Check cobble growth along a shaded seam and across the worn edge.
import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferGeometry, Float32BufferAttribute, Matrix4, MeshStandardMaterial, Vector3, Vector4 } from 'three'
import { MeshStandardNodeMaterial, WGSLNodeBuilder } from 'three/webgpu'
import { ownerOf } from '../src/ownership.js'
import { sourceOf } from '../src/nodes/material.js'
import * as standard from '../src/index.js'
import * as nodes from '../src/nodes/index.js'
import { fieldUpload } from '../src/fields.js'
import { shootBatch } from '../src/moss-batch.js'
import { build, checkWebGPU } from './nodes/build.mjs'

const options = { layers: ['forestFloor'], size: [3, 2], litter: false }
function patch(run) {
  const bed = nodes.createSurfaces(options)
  try {
    const map = bed.uniforms.gDeposit.value
    run(standard.readField(map), map.image.width, map.image.height, bed)
  } finally { bed.dispose() }
}

test('occupied woodland has distinct low fronds and tall crowns with a valley between the modes', () => patch(data => {
  // Select interiors, so the descending skirts cannot account for the low mode.
  const bins = new Uint32Array(24)
  let count = 0
  for (let i = 0; i < data.length; i += 4) if (data[i] > .6) {
    bins[Math.min(23, Math.floor(data[i + 3] / .004))]++
    count++
  }
  const low = Math.max(...bins.slice(1, 5)), high = Math.max(...bins.slice(9, 20))
  const saddle = Math.min(...bins.slice(5, 9))
  assert.ok(count > data.length * .045)
  assert.ok(low > .07 * count && high > .045 * count && saddle < .65 * Math.min(low, high),
    '4 mm pile height bins: ' + bins.join(','))
}))

test('woodland relief retains normal contrast at walking height and four metres', () => patch((data, w, h) => {
  // Sample opposite sides of a 48-pixel feature in the 43 degree, 1080p view.
  // This measures actual displacement, independent of directional light or colour.
  for (const [height, floor] of [[1.5, .34], [4, .21]]) {
    const radius = 24 * 2 * height * Math.tan(43 * Math.PI / 360) / 1080
    const x = Math.round(radius * w / 3), z = Math.round(radius * h / 2)
    let sum = 0, n = 0
    for (let j = z; j < h - z; j++) for (let i = x; i < w - x; i++) {
      const k = 4 * (j * w + i) + 3
      if (data[k - 3] < .43) continue
      const dx = (data[k + 4*x] - data[k - 4*x]) * w / (6*x)
      const dz = (data[k + 4*z*w] - data[k - 4*z*w]) * h / (4*z)
      const slope = dx*dx + dz*dz
      sum += slope / (1 + slope)
      n++
    }
    const rms = Math.sqrt(sum / n)
    assert.ok(rms > floor && rms < .62, height + ' m normal contrast ' + rms)
  }
}))

test('woodland fringes lose their rise before the last pigment disappears', () => patch((data,w) => {
  let edges = 0, bare = 0, thin = 0, sparse = 0, interior = 0, high = 0
  for (let i=0; i<data.length; i+=4) {
    const c = data[i], h = data[i+3]
    if (c < .06 && h < .001) bare++
    if (c > .09 && c < .27) { thin += h; sparse++ }
    if (c > .66) { interior += h; high++ }
    if ((i+4) % (4*w) && (c > .45) !== (data[i+4] > .45)) edges++
  }
  assert.ok(bare > .06*data.length && edges > 200 && sparse > 200 && high > 200)
  assert.ok(thin/sparse < .003 && interior/high > 8*thin/sparse)
}))

test('the woodland survey joins crowns, softens contacts and restores the near upload', () => patch((data,w,h,bed) => {
  const field = bed.uniforms.gDeposit.value, upload = fieldUpload(field)
  const source = upload.image.data, near = bed.mesh.geometry, y = bed.at(0,0)
  const move = height => bed.update({position:new Vector3(0,y+height,0)})
  const version = upload.version
  for (const height of [.3,1.5,4]) move(height)
  assert.equal(upload.version,version)
  move(10)
  const far = standard.readField(field)
  assert.ok(bed.mesh.geometry.index.count<near.index.count)
  assert.equal(bed.at(0,0),y)
  assert.equal(upload.version,version+1)
  // Count narrow breaks between raised tips and the fraction of dense
  // moss in the dark contact band. Bare earth must remain bare.
  function stats(field) {
    let runs = 0, dark = 0, occupied = 0, high = 0
    for (let j=0; j<h; j++) for (let i=0; i<w; i++) {
      const k = 4*(i+w*j)
      if (!data[k] && field[k]) assert.fail('colonised a bare texel')
      if (field[k]>.4) {
        occupied++
        if (field[k+3]<.014) dark++
      }
      if (field[k+3]>.019) {
        high++
        if (!i || field[k-1]<=.019) runs++
      }
    }
    return { breaks:runs/high, contact:dark/occupied, occupied }
  }
  const a = stats(data), b = stats(far)
  assert.ok(b.breaks<a.breaks && b.contact<.65*a.contact,JSON.stringify({a,b}))
  assert.ok(Math.abs(b.occupied/a.occupied-1)<.15)
  // The existing woodland pigment ramps from dry to fresh between
  // .62 and .97 red. Check tall crowns separately from the thin margin.
  const tones = [0,0,0]
  let isolated = 0, outer = 0
  const dx = 3/w, dz = 2/h
  const rx = Math.ceil(.2/dx), rz = Math.ceil(.2/dz)
  for (let j=1; j<h-1; j++) for (let i=1; i<w-1; i++) {
    const k = 4*(i+w*j), c = far[k]
    if (c>.46 && far[k+3]>.035) tones[c<.72 ? 0 : c<.87 ? 1 : 2]++
    if (data[k]>.18 || c<.41) continue
    // Measure the nearest mature edge in metres, independently of the
    // two-pass distance approximation used to prepare the survey.
    let d2 = Infinity
    for (let v=Math.max(0,j-rz); v<=Math.min(h-1,j+rz); v++)
      for (let u=Math.max(0,i-rx); u<=Math.min(w-1,i+rx); u++)
        if (data[4*(u+v*w)]>.46) d2 = Math.min(d2,((u-i)*dx)**2+((v-j)*dz)**2)
    assert.ok(d2<=.2**2)
    if (d2>.1**2) outer++
    if (Math.max(far[k-4],far[k+4],far[k-4*w],far[k+4*w])<.3) isolated++
  }
  assert.ok(Math.min(...tones)>.35*Math.max(...tones),tones.join(','))
  assert.ok(isolated>50 && outer>5)
  for (const height of [10,8.25,8.4]) move(height)
  assert.equal(upload.version,version+1)
  move(1.5)
  assert.ok(bed.mesh.geometry===near && upload.image.data===source)
  assert.equal(upload.version,version+2)
  assert.ok(standard.readField(field).every((v,i)=>v===data[i]))
  move(10)
  field.image.data[0] = .25
  field.needsUpdate = true
  move(.3)
  assert.equal(standard.readField(field)[0],.25)
}))

test('only the node entry enables the living bed, both backends bind its fields and wetness', () => {
  for (const layers of [['forestFloor'], ['slabs'], ['wildCobbles']]) {
    const spec = { layers, size: [1, 1], litter: false, ...(layers[0] === 'slabs'
      ? { weather: { growth: 'joints', moss: 1, age: 1, shade: 1, moisture: 1 } } : {}) }
    const a = standard.createSurfaces(spec), b = nodes.createSurfaces(spec)
    const previous = nodes.createSurfaces({ ...spec, living: { moss:false } })
    try {
      assert.equal(a.uniforms.gMossBed, undefined)
      assert.equal(previous.uniforms.gMossBed, undefined)
      assert.deepEqual(standard.readField(a.uniforms.gDeposit.value), nodes.readField(previous.uniforms.gDeposit.value))
      assert.deepEqual(a.mesh.geometry.attributes.position.array,previous.mesh.geometry.attributes.position.array)
      const texture = fieldUpload(b.uniforms.gDeposit.value)
      assert.ok(texture.generateMipmaps)
      const tile = b.uniforms.gMossTile.value, flow = b.uniforms.gMossBed.value
      assert.ok(tile.generateMipmaps)
      assert.ok(Math.abs(Math.hypot(flow.x,flow.y)-1)<1e-6 && flow.z<flow.w)
      for (const backend of ['webgl','webgpu']) {
        const { builder, fragment } = build(b.mesh,backend)
        const inputs = builder.uniforms.fragment.map(u=>u.node.value)
        assert.ok(inputs.includes(flow) && inputs.includes(texture) && inputs.includes(tile), backend)
        assert.equal(inputs.some(t=>t?.isStorageTexture),backend==='webgpu')
        if (layers[0]!=='forestFloor') {
          // One bed sample. Only the optional sediment wall needs two
          // neighbours. A separate colour offset would cross wear cuts.
          const deposit = builder.uniforms.fragment.find(u=>u.node.value===texture)
          const fetch = (backend==='webgpu' ? 'textureSample' : 'texture')+'( '+deposit.name+','
          const reads = fragment.split(fetch).length-1
          assert.ok(reads>0 && reads<=3,backend)
        }
        assert.match(fragment,/0\.225/)
      }
      const y = b.at(.06,-.09)
      b.setWetness(.78)
      assert.equal(b.uniforms.gWet.value,.78)
      assert.equal(b.at(.06,-.09),y)
    } finally { a.dispose(); b.dispose(); previous.dispose() }
  }
})

test('quality changes keep one resolved relief read and remove close taps at medium', () => {
  const ground = nodes.createSurfaces({ ...options, size:[1.6,1.6] })
  const camera = { position:new Vector3(-.5,1.5,.1) }
  const meshes = ground.group.getObjectsByProperty('name','grounds-moss')
  const deposit = fieldUpload(ground.uniforms.gDeposit.value)
  const leaf = ground.uniforms.gMossTile.value
  let first
  try {
    for (const [quality, taps] of [['high',5],['medium',1],['low',0],['high',5]]) {
      ground.setQuality(quality)
      ground.update(camera)
      const { builder,fragment } = build(ground.mesh)
      const reads = map => {
        const u = map && builder.uniforms.fragment.find(u=>u.node.value===map)
        if (!u) return 0
        return fragment.split('\n').filter(line=>line.includes('textureSample') && line.includes(' '+u.name+',')).length
      }
      const relief = builder.uniforms.fragment.find(u=>u.node.value?.isStorageTexture)
      assert.equal(reads(relief?.node.value),quality==='low' ? 0 : 1)
      assert.equal(reads(leaf),taps)
      // One centre and the two conditional sediment probes. The five
      // neighbouring height reads belong to the cached compute pass.
      assert.equal(reads(deposit),3)
      const count = meshes.reduce((n,m)=>n+(m.visible ? m.count : 0),0)
      if (quality==='high') { first ??= count; assert.equal(count,first) }
      if (quality==='medium') assert.ok(count > 0 && count < first)
      if (quality==='low') assert.equal(count,0)
    }
  } finally { ground.dispose() }
})

test('relief dispatch is cached per device and field revision and shared with material clones', () => {
  const bed = nodes.createSurfaces({ ...options, size:[.613,.433] })
  const copy = bed.mesh.material.clone()
  try {
    const { builder } = build(bed.mesh)
    const tex = builder.uniforms.fragment.find(u=>u.node.value?.isStorageTexture).node.value
    const render = builder.updateBeforeNodes.find(node=>node.value===tex)
    const renderer = builder.renderer
    const released = []
    tex.addEventListener('dispose',()=>released.push('texture'))
    let count = 0
    renderer.compute = kernel => {
      if (++count !== 1) return
      kernel.addEventListener('dispose',()=>released.push('kernel'))
      const b = new WGSLNodeBuilder(kernel,renderer)
      b.compute = kernel
      b.build()
      checkWebGPU(b,'Moss relief')
      assert.equal(kernel.count,tex.image.width*tex.image.height)
      assert.match(b.computeShader,/texture_storage_2d<rgba8unorm, write>/)
      assert.match(b.computeShader,/textureStore\(/)
      assert.equal(b.computeShader.match(/textureSampleLevel\(/g).length,6)
      assert.match(b.computeShader,/instanceIndex >=/)
    }
    const update = () => render.updateBefore({renderer})
    update()
    bed.setWetness(.42)
    update()
    assert.equal(count,1)
    bed.setSun(new Vector3(1,.1,.2))
    update()
    assert.equal(count,2)
    bed.uniforms.gDeposit.value.needsUpdate = true
    update()
    assert.equal(count,3)
    renderer.backend.device = {}
    update()
    assert.equal(count,4)
    bed.dispose()
    assert.deepEqual(released,[])
    copy.dispose()
    assert.deepEqual(released,['kernel','texture'])
  } finally { copy.dispose(); bed.dispose() }
})

test('stone masks and depth fit alongside a shadow without losing late contact edits', () => {
  const ground = nodes.createSurfaces({ ...options, size:[.85,.61],
    outcrops:[{ kind:'stone', centre:[0,0], radius:.09 }] })
  const depth = nodes.createGroundDepth(ground,{ quality:'low' })
  let releases = 0, atlas
  try {
    const info = fieldUpload(ground.uniforms.gMap.value)
    const weather = fieldUpload(ground.uniforms.gWeather.value)
    for (const backend of ['webgpu','webgl']) {
      const { builder } = build(ground.mesh,backend,null,true)
      const maps = builder.uniforms.fragment.map(u=>u.node.value).filter(t=>t?.isTexture)
      assert.ok(maps.length <= 16 && !maps.includes(info) && !maps.includes(weather))
      const packed = maps.find(t=>t.name==='Moss contacts and climate')
      assert.ok(packed)
      if (!atlas) {
        atlas = packed
        atlas.addEventListener('dispose',()=>releases++)
      }
      assert.equal(packed,atlas)
      const update = builder.updateBeforeNodes.find(n=>n.value===packed)
      const version = packed.version
      ground.setContacts([{ shade: () => backend==='webgpu' ? .25 : .72 }])
      update.updateBefore({renderer:builder.renderer})
      update.updateBefore({renderer:builder.renderer})
      assert.equal(packed.version,version+1)
      let row = 0
      for (const {image} of [info,weather]) for (let j=0; j<image.height; j++) {
        const k = row++ * packed.image.width * 4
        assert.deepEqual(packed.image.data.subarray(k,k+image.width*4),
          image.data.subarray(4*j*image.width,4*(j+1)*image.width))
      }
    }
  } finally { depth.dispose(); ground.dispose() }
  assert.equal(releases,1)
})

test('paving crust stays short and follows the scaled recess rather than low stone crowns', () => {
  for (const [name, scale] of [['slabs', .86], ['cobbles', 1.65]]) {
    const bed = nodes.createSurfaces({ layers: [{ surface: name, scale }], size: [2, 2],
      weather: { growth: 'joints', moss: 1, age: 1, shade: .91, moisture: .85, wear: .09 } })
    try {
      const { surface } = bed.layers[0]
      const { width, height, data } = bed.uniforms.gDeposit.value.image
      let deep = 0, occupied = 0, high = 0, bare = 0, peak = 0, spill = 0
      for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
        const x = ((i+.5)*2/width-1)/scale, z = ((j+.5)*2/height-1)/scale
        const low = -surface.depth(x, z)/surface.relief
        const k = 4*(i+width*j)
        peak = Math.max(peak, data[k+3])
        if (low >= .8) {
          deep++
          if (data[k] > .4) occupied++
        } else if (low < .4) {
          high++
          if (data[k] < .1) bare++
          if (data[k] > .35) spill++
        }
      }
      assert.ok(deep > 100 && occupied > .45*deep && occupied < .96*deep, name)
      assert.ok(high > 100 && bare > .97*high, name)
      if (name==='slabs') assert.ok(spill>30)
      assert.ok(peak >= .006 && peak <= .0121, name)
    } finally { bed.dispose() }
  }
})

test('shade connects cobble pads into longer strips, leaving dry gaps and bare stones', () => {
  function strips(shade) {
    const ground = nodes.createSurfaces({ layers:['wildCobbles'], size:[2,2],
      weather:{ growth:'joints', moss:1, shade, moisture:.85, age:1, wear:.09, seed:293 } })
    try {
      const { width:w, height:h, data } = ground.uniforms.gDeposit.value.image
      const { surface } = ground.layers[0]
      let joined = 0, deep = 0, dry = 0
      for (let j=3; j<h-3; j++) for (let i=3; i<w-3; i++) {
        const x = (i+.5)*2/w-1, z = (j+.5)*2/h-1
        const k = 4*(i+w*j)
        if (-surface.depth(x,z)<.8*surface.relief) continue
        deep++
        if (data[k]<.1) dry++
        // A strip spans at least 48 mm along one of the gap directions.
        if (data[k]>.44 && [4,w*4,(w-1)*4,(w+1)*4].some(d =>
          [1,2,3].every(s=>Math.min(data[k-d*s],data[k+d*s])>.35))) joined++
      }
      assert.ok(dry>.035*deep)
      return joined/deep
    } finally { ground.dispose() }
  }
  const sunny = strips(.22), shaded = strips(.86)
  assert.ok(shaded>sunny+.12 && shaded>.45,JSON.stringify({sunny,shaded}))
})

test('cobbles honour the ground wear map even with a custom climate', () => {
  const weather = Object.freeze({ growth:'joints', moss:1, shade:.86, age:1, moisture:.85 })
  const matrix = new Matrix4(), tip = new Vector3()
  for (const name of ['wildCobbles','cobbles']) {
    const distance = name==='wildCobbles' ? (x,z) => Math.abs(x+z)*Math.SQRT1_2 : (x,z) => Math.abs(z)
    const wear = (x,z) => distance(x,z)<.14 ? .94 : .045
    const g = nodes.createSurfaces({ layers:[name], size:[2,2], wear, weather })
    try {
      const { width:w, height:h, data } = g.uniforms.gDeposit.value.image
      for (let j=0; j<h; j++) for (let i=0; i<w; i++) {
        if (wear((i+.5)*2/w-1,(j+.5)*2/h-1)<.9) continue
        const k = 4*(j*w+i)
        assert.equal(data[k],0)
        assert.equal(data[k+3],0)
      }
      g.update({ position:new Vector3(0,.35,0) })
      const shoots = g.group.getObjectsByProperty('name','grounds-moss')
      assert.ok(shoots.some(s=>s.count>0))
      for (const s of shoots) for (let i=0; i<s.count; i++) {
        s.getMatrixAt(i,matrix)
        const p = s.geometry.attributes.position
        for (let j=0; j<p.count; j++) {
          tip.fromBufferAttribute(p,j).applyMatrix4(matrix)
          assert.ok(distance(tip.x,tip.z)>.14,s.userData.form+' clears the track')
        }
      }
    } finally { g.dispose() }
  }
})

test('worn cobble gaps stay bare while sheltered ones carry raised pads and a wet film', () => {
  const wear = (x,z) => Math.abs(z)<.14 ? 1 : .05
  const g = nodes.createSurfaces({ layers:['wildCobbles'], size:[2,2], wear })
  try {
    const { width, height, data } = g.uniforms.gDeposit.value.image
    let high = 0, bare = 0, pads = 0
    for (let j=0; j<height; j++) for (let i=0; i<width; i++) {
      const z = (j+.5)*2/height-1
      const k = 4*(i+j*width)
      if (Math.abs(z)<.14) {
        assert.equal(data[k],0)
        assert.equal(data[k+3],0)
      } else {
        if (data[k+3]>.006) high++
        if (data[k]<.05) bare++
      }
    }
    assert.ok(high>.025*width*height && bare>.5*width*height)
    g.update({ position:new Vector3(0,.35,0) })
    const mesh = g.group.getObjectByName('grounds-moss')
    assert.equal(mesh.userData.form,'joint')
    const forms = g.group.getObjectsByProperty('name','grounds-moss')
    assert.equal(forms.length,3)
    const spreads = new Set(), heights = new Set(), tilts = new Set()
    for (const stand of forms) {
      assert.equal(stand.material,mesh.material)
      const a = stand.instanceMatrix.array
      for (let i=0; i<stand.count*16; i+=16) {
        const height = Math.hypot(a[i+4],a[i+5],a[i+6])
        heights.add(Math.round(5*height))
        tilts.add(Math.round(5*Math.acos(a[i+5]/height)))
        spreads.add(Math.round(3*Math.hypot(a[i],a[i+1],a[i+2])/Math.hypot(a[i+8],a[i+9],a[i+10])))
        assert.ok(Math.abs(a[i+14])>.17,'a full shoot clears the track')
      }
    }
    assert.ok(spreads.size>=7 && heights.size>=6 && tilts.size>=4)
    const m = new Matrix4(), tip = new Vector3(), p = mesh.geometry.attributes.position
    assert.ok(mesh.geometry.index && mesh.geometry.attributes.normal.array.every(Number.isFinite))
    for (let i=0; i<mesh.count; i++) {
      mesh.getMatrixAt(i,m)
      assert.ok(Math.abs(m.elements[14])>.13)
      let rise = 0
      for (let j=0; j<p.count; j++) {
        tip.fromBufferAttribute(p,j).applyMatrix4(m)
        rise = Math.max(rise,tip.y-g.at(tip.x,tip.z))
      }
      if (rise>.009) pads++
    }
    assert.ok(pads>.2*mesh.count)
    g.setWetness(.78)
    for (const backend of ['webgpu','webgl']) {
      const { fragment } = build(g.mesh,backend)
      assert.match(fragment,/0\.975\b/)
      assert.match(fragment,/0\.258\b/)
      const { builder } = build(mesh,backend)
      assert.ok(builder.uniforms.fragment.some(u=>u.node.value===g.uniforms.gMossTile.value))
    }
  } finally { g.dispose() }
})

test('hand-set cobbles break the relief correlation at the old course and block pitches', () => {
  const spec = { layers:[{surface:nodes.getSurface('wildCobbles')}], size:[.52,.52] }
  const ground = nodes.createSurfaces(spec)
  try {
    const { surface } = ground.layers[0]
    for (const [dx,dz] of [[0,.126],[0,.252],[.148,0]]) {
      let x = 0, z = 0, xx = 0, zz = 0, xz = 0, n = 0
      for (let i=0; i<170; i++) for (let j=0; j<170; j++) {
        const u = .057*i-4.9, v = .056*j-4.9
        const a = surface.depth(u,v), b = surface.depth(u+dx,v+dz)
        x+=a; z+=b; xx+=a*a; zz+=b*b; xz+=a*b; n++
      }
      const correlation = (xz-x*z/n)/Math.sqrt((xx-x*x/n)*(zz-z*z/n))
      assert.ok(Math.abs(correlation)<.08, [dx,dz,correlation])
    }
  } finally { ground.dispose() }
})

test('water retention and shade support the pile and wear exposes the base', () => {
  const climate = { growth: 'carpet', moss: 1, age: .75, moisture: .56, wear: 0, shade: .7, drainage: .2 }
  function height(change) {
    const g = nodes.createSurfaces({ ...options, size: [1, 1], weather: { ...climate, ...change } })
    try {
      const { data } = g.uniforms.gDeposit.value.image
      let total = 0
      for (let k = 3; k < data.length; k += 4) total += data[k]
      return total*4/data.length
    } finally { g.dispose() }
  }
  const shaded = height({})
  assert.ok(shaded > .015)
  for (const change of [{ drainage: 1 }, { shade: 0 }, { moisture: .1 }, { age: .2 }])
    assert.ok(height(change) < .75*shaded, JSON.stringify(change))
  assert.equal(height({ wear: 1 }), 0)
})

function recipe(material) {
  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <aomap_fragment>' }
  material.onBeforeCompile(shader)
  return shader
}

test('the forest packs the two shoot types alongside needles and duff, including their repeat guards', () => {
  const forest = nodes.createSurfaces({ layers: ['forestFloor'], size: [1, 1] })
  try {
    const { uniforms } = recipe(sourceOf(forest.mesh.material))
    const { x, y, z, w } = uniforms.gMossWindow.value
    const map = uniforms.gNeedles.value.image
    const tile = forest.uniforms.gMossTile.value.image
    const ox = Math.round(x*map.width), oz = Math.round(y*map.height)
    assert.equal(Math.round(z*map.width), tile.width)
    assert.equal(Math.round(w*map.height), tile.height)
    let distinct = 0
    for (let j = -1; j <= tile.height; j += 3) for (let i = -1; i <= tile.width; i++) {
      const a = 4*((j+oz)*map.width + i+ox)
      const b = 4*(((j+tile.height)%tile.height)*tile.width + (i+tile.width)%tile.width)
      for (let k = 0; k < 4; k++) assert.equal(map.data[a+k], tile.data[b+k])
      if (Math.abs(tile.data[b]-tile.data[b+1]) > 50) distinct++
    }
    assert.ok(distinct > tile.width*tile.height/10)
  } finally { forest.dispose() }
})

test('packing keeps every visible shoot at its own tile rank through a continuous camera move', () => {
  const geometry = new BufferGeometry(), material = new MeshStandardMaterial()
  geometry.setAttribute('position',new Float32BufferAttribute([-.003,-.002,0,.003,-.002,0,0,.014,0],3))
  const batch = shootBatch(geometry)
  const matrix = new Matrix4(), eye = new Vector4(0,0,0,1/3.15), anchor = new Vector3()
  const rankLimit = 200
  for (let tile = 0; tile < 5; tile++) {
    const records = []
    for (let rank = 0; rank < 82; rank++) {
      const row = new Float32Array(20)
      matrix.makeTranslation(tile*.52-1,.014*(rank%6),((rank*29)%82)/140).toArray(row)
      row[16] = rank
      row[17] = tile
      records.push(row)
    }
    batch.add(records,records.length)
  }
  const mesh = batch.build(material)
  try {
    const offsets = geometry.attributes.mossRank
    const buffers = [mesh.instanceMatrix,mesh.instanceColor,offsets]
    for (let step = 0; step < 181; step++) {
      const t = step/180
      eye.set(2*t-1,.3+3.7*Math.sin(Math.PI*t),.06,1/3.15)
      const visible = []
      for (const tile of batch.tiles) {
        tile.count = Math.min(tile.fullCount, Math.ceil(rankLimit*Math.max(0,1-tile.box.distanceToPoint(eye)*eye.w)**3))
        for (let i = 0; i < tile.fullCount; i++) {
          anchor.fromArray(tile.data,20*i+12)
          const keep = rankLimit*Math.max(0,1-anchor.distanceTo(eye)*eye.w)**3
          if (i < keep) visible.push([tile.data[20*i+17],i])
        }
      }
      for (const a of buffers) a.clearUpdateRanges()
      batch.pack(eye,rankLimit)
      const drawn = []
      for (let i = 0; i < mesh.count; i++) {
        const rank = offsets.getX(i)
        assert.equal(rank,mesh.instanceColor.getX(i))
        anchor.fromArray(mesh.instanceMatrix.array,16*i+12)
        const keep = rankLimit*Math.max(0,1-anchor.distanceTo(eye)*eye.w)**3
        if (rank < keep) drawn.push([mesh.instanceColor.getY(i),rank])
      }
      assert.deepEqual(drawn,visible)
      const versions = buffers.map(a => a.version)
      for (const a of buffers) {
        for (const { start, count } of a.updateRanges) assert.ok(start >= 0 && start+count <= a.array.length)
        a.clearUpdateRanges()
      }
      batch.pack(eye,rankLimit)
      assert.deepEqual(buffers.map(a => a.version), versions)
      assert.ok(buffers.every(a => a.updateRanges.length === 0))
    }
  } finally { mesh.dispose(); material.dispose(); geometry.dispose() }
})

test('forest colour and both shadow paths retain the live camera and the original tile rank', () => {
  const g = nodes.createSurfaces({ ...options, size: [1.8,1.8] })
  const shoots = g.group.getObjectsByProperty('name','grounds-moss')
  const first = shoots[0], material = first.material
  const original = material.castShadowPositionNode
  const releases = new Map()
  for (const resource of [material, g.uniforms.gMossTile.value, ...shoots.map(m=>m.geometry)])
    resource.addEventListener('dispose', () => releases.set(resource, (releases.get(resource) ?? 0)+1))
  let depth
  try {
    const {eye, capacity, wetness} = ownerOf(material).shoots
    assert.equal(wetness,g.uniforms.gWet)
    assert.ok(original.isNode)
    for (const mesh of shoots) {
      const stage = mesh.geometry.attributes.uv
      assert.equal(stage.getX(0), +(mesh.userData.form === 'sporophyte'))
      assert.equal(mesh.material, material)
    }
    const camera = { position: new Vector3() }, anchor = new Vector3()
    for (const y of [.3,.7,1.5,2.2,2.46,4,.3]) {
      camera.position.set(-.31*y,y,.06*y)
      g.update(camera)
      assert.deepEqual(eye.value.toArray().slice(0,3), camera.position.toArray())
      let visible = 0
      for (const mesh of shoots) {
        assert.ok(mesh.count <= mesh.userData.fullCount)
        if (mesh.visible) visible += mesh.count
        for (let i=0; i<mesh.count; i++) {
          anchor.fromArray(mesh.instanceMatrix.array, i*16+12)
          const weight = Math.max(0,1-camera.position.distanceTo(anchor)*eye.value.w)
          const rank = mesh.geometry.attributes.mossRank.getX(i)
          assert.ok(rank >= 0 && rank <= capacity.value*weight**3+.00011)
        }
      }
      if (y <= 1.5) assert.ok(visible > 0)
      if (y === 4) assert.equal(visible,0)
    }
    depth = nodes.createGroundDepth(g,{quality:'low'})
    assert.notEqual(material.castShadowPositionNode, original)
    for (const backend of ['webgl','webgpu']) {
      const {builder,vertex} = build(first,backend)
      assert.ok(builder.uniforms.vertex.some(u=>u.node.value===eye.value))
      assert.match(vertex,/mossRank\.x/)
      const override = new MeshStandardNodeMaterial()
      override.positionNode = material.castShadowPositionNode
      try {
        first.material = override
        const shadow = build(first,backend)
        assert.match(shadow.vertex,/mossRank\.x/)
        assert.ok(shadow.builder.uniforms.vertex.some(u=>u.node.value===eye.value))
        assert.ok(shadow.builder.uniforms.vertex.some(u=>u.node.value?.isTexture))
      } finally { first.material = material; override.dispose() }
      const floor = build(g.mesh,backend,null,true)
      assert.ok(floor.builder.uniforms.fragment.filter(u=>u.node.value?.isTexture).length<=16)
    }
    depth.setEnabled(false)
    assert.equal(material.castShadowPositionNode,original)
  } finally { depth?.dispose(); g.dispose() }
  assert.deepEqual([...releases.values()], Array(shoots.length+2).fill(1))
})
