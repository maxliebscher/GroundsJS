// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Added early checks for bark samples supplied by the host.
// Updated the camera checks for compacted shoots and varying colony density.
// Check the seating of forked twigs and the chipped, sandy slab edge.
// Check independent cone scales, their overlap and triangle cost.
// Check the footing of all cobble forms and exclude flat bark fragments.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Color, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { createGrounds, createSurfaces, readField } from '../src/nodes/index.js'
import { prepareMoss, woodlandColonies } from '../src/moss-bed.js'
import { runnerColours } from '../src/nodes/moss.js'
import { ownerOf } from '../src/ownership.js'
import { deposits } from '../src/weather.js'
import { form } from '../src/litter/forms.js'
import * as nodes from '../src/nodes/index.js'
import { build } from './nodes/build.mjs'

test('damp woodland joins small cushions into long banks while keeping individual ages', () => {
  const grow = woodlandColonies(815), out = []
  function cuts(damp) {
    // Cut horizontal transects at 43 mm. Keep all other inputs fixed to
    // distinguish colony shape and age from variation in the forest mask.
    let long = 0, short = 0, n = 0, sum = 0, second = 0
    for (let j = 0; j < 175; j++) {
      let run = 0
      for (let i = 0; i <= 175; i++) {
        grow(.02*i, .02*j, .96, damp, .62, .56, .47, out)
        if (out[1] > .043 && i < 175) {
          run++
          n++
          sum += out[0]
          second += out[0]**2
        } else if (run) {
          if (run >= 22) long++
          if (run < 4) short++
          run = 0
        }
      }
    }
    return { long, short, spread: Math.sqrt(second/n-(sum/n)**2) }
  }
  const dry = cuts(.2), damp = cuts(.89)
  assert.ok(damp.long > 80 && damp.long > 3*dry.long && damp.short > 120)
  assert.ok(damp.spread > .08 && dry.spread > .08)
})

test('a tree excludes stems, favours the lee and keeps moisture fronts broad', () => {
  const layer = { surface:{ name:'forestFloor' } }
  const weather = { seed:815,moss:1,growth:'carpet',wind:[1,0],treeFoot:(x,z)=>Math.hypot(x,z)-.1 }
  const bed = prepareMoss(layer,weather)
  assert.equal(bed.support(.08,0),0)
  assert.ok(bed.support(.12,0) > 0 && bed.support(.12,0) < 1)
  assert.equal(bed.support(.16,0),1)
  const field = bed.climate(()=>[.65,.4,.3,.2])
  const lee = field(.165,0), exposed = field(-.165,0)
  assert.ok(lee[0] > exposed[0]+.05 && lee[1] > exposed[1]+.1)
  let local = 0, broad = 0
  for (let i=0; i<1000; i++) {
    const x = i/100-5, z = 1+.4*Math.cos(i*.02)
    const wet = field(x,z)[0]
    local += Math.abs(wet-field(x+.016,z)[0])
    broad += Math.abs(wet-field(x+1.5,z)[0])
  }
  assert.ok(broad > 30 && local < .05*broad)
  assert.throws(()=>prepareMoss(layer,{ ...weather, treeFoot:2 }),/treeFoot/)
  assert.throws(()=>prepareMoss(layer,{ ...weather, treeFoot:()=>NaN }).support(0,0),/Tree foot/)
})

test('a bark site requires position, direction and two finite fractions', () => {
  const layer = { surface:{ name:'forestFloor' } }
  const input = { at:[0,.08,0], normal:[1,0,0], cover:.8, moisture:.5 }
  const prepare = barkSites => prepareMoss(layer,{ growth:'carpet', moss:1, barkSites })
  assert.ok(prepare([input]).forest)
  assert.throws(()=>prepare(input),/barkSites/)
  for (const change of [{ at:[0,0] }, { at:[NaN,0,0] }, { normal:[0,0,0] }, { normal:[1,0,Infinity] },
    { cover:1.1 }, { moisture:-.1 }, { moisture:undefined }]) {
    assert.throws(()=>prepare([{...input,...change}]),/bark/i)
  }
})

test('a ten-metre bed has no correlated repeat at the leaf, colony and plot pitches', () => {
  const grow = woodlandColonies(815), out = []
  function height(x,z) {
    grow(x,z,.83,.68,.62,.56,.47,out)
    return out[1]
  }
  for (const [dx,dz] of [[1/4.8,0],[.287*.8,-.287*.6],[.287*3,.287*4],[0,2],[5,0],[0,5]]) {
    let a=0, b=0, aa=0, bb=0, ab=0, n=0
    for (let i=0; i<80; i++) for (let j=0; j<80; j++) {
      const x = i/8-5, z = j/8-5
      if (Math.max(Math.abs(x+dx),Math.abs(z+dz))>5) continue
      const h = height(x,z), k = height(x+dx,z+dz)
      a+=h; b+=k; aa+=h*h; bb+=k*k; ab+=h*k; n++
    }
    const r = (ab*n-a*b)/Math.sqrt((aa*n-a*a)*(bb*n-b*b))
    assert.ok(Math.abs(r)<.25,'repeat at '+[dx,dz]+' m, r = '+r)
  }
})

test('authored stones and roots interrupt the mat only under their footprint', () => {
  const weather = { growth: 'carpet', moss: 1, shade: .93, moisture: .91, age: 1, wear: .05, drainage: .1 }
  const outcrops = [{ kind: 'stone', centre: [.18,.06], radius: .12 },
    { kind: 'root', points: [[-.18,-.21],[-.18,.26]], radius: .086 }]
  function heights(features) {
    const g = createSurfaces({ layers: ['forestFloor'], size: [.8,.8], weather, litter: false, outcrops: features })
    try {
      const field = g.uniforms.gDeposit.value, data = readField(field)
      const { width, height } = field.image
      return [[.18,.06],[-.18,-.16],[.31,-.23]].map(([x,z]) => {
        const i = Math.floor((x/.8+.5)*width), j = Math.floor((z/.8+.5)*height)
        return data[4*(i+width*j)+3]
      })
    } finally { g.dispose() }
  }
  const open = heights([]), covered = heights(outcrops)
  // Even the low carpet must clear the bare caps by several millimetres.
  assert.ok(open.every(h => h > .003))
  assert.ok(covered[0] < .001 && covered[1] < .001)
  assert.equal(covered[2], open[2])
})

test('the runner palette stays olive in linear light under the cool sky and matches both node shaders', () => {
  const pigments = runnerColours
  const gain = new Color(1.69,1.81,1.97)
  const sky = new Color(0xe1eeff)
  for (const pigment of pigments) {
    const { r, g, b } = new Color(...pigment).multiply(gain).multiply(sky)
    assert.ok(b < .47*r && g > .9*r && g < 1.8*r)
  }
  const bank = nodes.createSurfaces({ layers: ['forestFloor'], size: [.8,.8], litter: false })
  try {
    for (const api of ['webgl','webgpu']) {
      const { fragment } = build(bank.mesh, api)
      for (const rgb of pigments) assert.ok(fragment.includes(rgb.join(', ')), api)
    }
  } finally { bank.dispose() }
})

test('the visible forest prefix includes folded top and rim shoots perpendicular to the actual bank', () => {
  const patch = createSurfaces({ layers: ['forestFloor'], size: [2.8,2.8], litter: false,
    grounds: createGrounds({ seed: 815, height: () => 0 }) })
  try {
    const meshes = patch.group.getObjectsByProperty('name','grounds-moss')
    assert.deepEqual(meshes.map(m=>m.userData.form).sort(), ['carpet','cushion','feathery','sporophyte'])
    const camera = new PerspectiveCamera(43,16/9,.015,75)
    const { eye: mossEye, capacity: mossRanks } = ownerOf(meshes[0].material).shoots
    const base = new Vector3(), x = new Vector3(), up = new Vector3(), z = new Vector3()
    const { normal, position } = meshes.find(m => !m.geometry.index).geometry.attributes
    // Both sides of the leaf share the midrib but face different directions.
    assert.ok(x.fromBufferAttribute(position,0).equals(z.fromBufferAttribute(position,3)))
    assert.ok(x.fromBufferAttribute(position,2).equals(z.fromBufferAttribute(position,4)))
    const fold = x.fromBufferAttribute(normal,0).dot(z.fromBufferAttribute(normal,3))
    assert.ok(fold > 0 && fold < .995)
    for (const height of [.3,1.5]) {
      camera.position.set(.366-.78*height,height,-.201+.12*height)
      camera.lookAt(.366,.02,-.201)
      patch.update(camera)
      let visible = 0, tilted = 0, crest = 0, rim = 0, cost = 0
      const forms = new Set()
      const fruit = meshes.find(m=>m.userData.form==='sporophyte')
      assert.ok(fruit.count > 0 && fruit.count < meshes.reduce((n,m)=>n+m.count,0)*.04)
      for (const m of meshes) {
        if (!m.visible) continue
        const g = m.geometry
        cost += (g.index?.count ?? g.attributes.position.count)/3*m.count
        if (m.userData.form === 'sporophyte') continue
        const data = m.instanceMatrix.array
        for (let i = 0; i < m.count; i++) {
          const j = 16*i
          base.fromArray(data,j+12)
          const keep = mossRanks.value*Math.max(0,1-camera.position.distanceTo(base)*mossEye.value.w)**3
          const rank = g.attributes.mossRank.getX(i)
          if (keep-rank <= .5*(1+.21*keep)) continue
          const y = base.y
          base.project(camera)
          if (Math.max(Math.abs(base.x),Math.abs(base.y),Math.abs(base.z)) > 1) continue
          forms.add(m.userData.form)
          visible++
          if (y > .045) crest++
          if (y < .030) rim++
          x.fromArray(data,j).normalize()
          up.fromArray(data,j+4).normalize()
          z.fromArray(data,j+8).normalize()
          assert.ok(Math.abs(up.dot(x)) < 1e-5 && Math.abs(up.dot(z)) < 1e-5)
          if (Math.abs(x.y)+Math.abs(z.y) > .16) tilted++
        }
      }
      assert.ok(visible > (height < 1 ? 70 : 150) && tilted > .35*visible)
      assert.deepEqual([...forms].sort(),['carpet','cushion','feathery'])
      assert.ok(crest > 25 && rim > 5)
      assert.ok(cost < 60000)
    }
  } finally { patch.dispose() }
})

const climate = { get: () => .61, sample: () => .84 }
const field = { sample: (x,z,c) => c === 3 ? .008 : .71 }
const top = (x,z) => .25*x+.23*z-.56*Math.abs(z-.16)

test('same-height colonies vary density, size and pigment across the same draw', () => {
  const w = { growth: 'carpet', moss: 1 }
  const young = x => Math.cos(10*Math.PI*x) > 0
  const bed = { sample: (x,z,c) => c === 3 ? .06 : c === 0 ? (young(x) ? .97 : .62) : .1 }
  const scatter = deposits(w,climate,bed,[1.12,1.12],[0,0],()=>0,()=>0,'forestFloor',null,null,
    prepareMoss({surface: nodes.getSurface('forestFloor'), scale: 1}, w, top, .008, null, {value:0}))
  try {
    scatter.update(new Vector3(0,.3,0),4)
    scatter.coat.limit(495000)
    const mesh = scatter.group.getObjectByName('grounds-moss')
    const a = mesh.instanceMatrix.array, tint = mesh.instanceColor
    const stands = [0,1].map(() => ({ size: 0, count: 0, hue: 0, shades: new Set() }))
    for (let i = 0; i < mesh.count; i++) {
      const j = 16*i, stand = stands[+young(a[j+12])]
      stand.size += Math.hypot(a[j],a[j+1],a[j+2])
      const ratio = tint.getY(i)/tint.getX(i)
      stand.hue += ratio
      stand.shades.add(ratio.toFixed(2))
      stand.count++
    }
    const [old, fresh] = stands
    assert.ok(fresh.count > old.count*1.14)
    assert.ok(old.size/old.count > 1.18*fresh.size/fresh.count)
    assert.ok(old.hue/old.count < 1 && fresh.hue/fresh.count > 1.2)
    assert.ok(old.shades.size > 12 && fresh.shades.size > 12)
  } finally { scatter.dispose() }
})

test('the basal corners of short cobble shoots stay in the mesh across a crease', () => {
  const w = { moss: 1 }
  const scatter = deposits(w,climate,field,[.93,.93],[.5,.5],top,()=>-.02,'wildCobbles',null,null,
    prepareMoss({surface: nodes.getSurface('wildCobbles'), scale: 1}, w, top, .008, null, {value:.2}))
  try {
    const forms = scatter.group.getObjectsByProperty('name','grounds-moss')
    assert.deepEqual(new Set(forms.map(m=>m.userData.form)),new Set(['joint','carpet','feathery']))
    const v = new Vector3(), m = new Matrix4()
    for (const shoots of forms) {
      const p = shoots.geometry.attributes.position
      let tips = 0
      for (let i = 0; i < shoots.count; i++) {
        shoots.getMatrixAt(i,m)
        for (let j = 0; j < p.count; j++) {
          v.fromBufferAttribute(p,j).applyMatrix4(m)
          const gap = v.y-top(v.x,v.z)
          if (p.getY(j) <= -.002) assert.ok(gap < -.0002)
          else if (gap > 0) tips++
        }
      }
      assert.ok(tips > .3*shoots.count*p.count,shoots.userData.form)
    }
  } finally { scatter.dispose() }
})

test('both arms of fallen twigs lie on the soil even across a root shoulder', () => {
  const w = { growth:'carpet', treeFoot:()=>1, moss:1, litter:1, litterBed:1, litterMix:[0,1,0,0] }
  const soil = (x,z) => .063*x+.022*Math.sin(13*z)*Math.cos(8*x)
  const scatter = deposits(w,climate,field,[.93,.93],[.5,.5],soil,()=>-.02,'forestFloor',null,null,
    prepareMoss({surface:nodes.getSurface('forestFloor'), scale:1}, w, soil, .008, null, {value:0}))
  try {
    let branches = 0, contact = 0
    for (const mesh of scatter.group.getObjectsByProperty('name','grounds-litter')) {
      const { position:p, uv } = mesh.geometry.attributes
      for (let i=0; i<p.count; i++) {
        const gap = p.getY(i)-soil(p.getX(i),p.getZ(i))
        assert.ok(gap>=-.00026 && gap<.007)
        if (gap<=0) contact++
        if (Math.abs(uv.getX(i)-4.9)<1e-5) branches++
      }
    }
    assert.ok(contact>30 && branches>10)
  } finally { scatter.dispose() }
})

test('individual scales overlap along the cone and stand proud of their sockets', () => {
  for (let variant=0; variant<3; variant++) {
    const shape = form('fallenCone',false,variant)
    try {
      const { position:p, color } = shape.attributes
      const ids = shape.index.array
      assert.ok(ids.length/3<=120)
      // Separate the woody core from the plates by triangle connectivity.
      const links = Array.from({length:p.count},()=>[])
      for (let i=0; i<ids.length; i++) links[ids[i]].push(ids[i%3===2 ? i-2 : i+1])
      const seen = new Set(), scales = []
      for (let i=0; i<p.count; i++) if (!seen.has(i)) {
        const part = new Set([i])
        for (const j of part) {
          seen.add(j)
          for (const k of links[j]) part.add(k)
        }
        const byTone = [...part].sort((a,b)=>color.getX(a)-color.getX(b))
        const root = byTone[0], lip = byTone.at(-1)
        if (color.getX(lip)<1) continue
        const radius = j => Math.hypot(p.getY(j)-.31,p.getZ(j))
        assert.ok(radius(lip)>radius(root)+.045)
        scales.push({ start:p.getX(root), end:p.getX(lip), angle:Math.atan2(p.getZ(lip),p.getY(lip)-.31) })
      }
      assert.ok(scales.length>=20)
      const overlap = scales.filter(a=>scales.some(b=>b.start>a.start && b.start<a.end-.018 &&
        Math.cos(a.angle-b.angle)>.48))
      assert.ok(overlap.length>=.65*scales.length)
    } finally { shape.dispose() }
  }
})

test('small cones in the needle bed have closed scales and rest on the mesh', () => {
  const w = { growth: 'carpet', moss: 1, litter: 1, litterBed: 1, litterMix: [0,0,1,0] }
  const scatter = deposits(w,climate,field,[.93,.93],[.5,.5],top,()=>-.02,'forestFloor',null,null,
    prepareMoss({surface: nodes.getSurface('forestFloor'), scale: 1}, w, top, .008, null, {value:0}))
  try {
    const g = scatter.group.getObjectByName('grounds-litter').geometry
    const p = g.attributes.position, index = g.index.array
    let start = 0, cones = 0
    for (const end of g.userData.pieceEnds) {
      assert.ok(end-start>6,'no flat chips bridging the cushions')
      let seat = Infinity
      const edges = new Map()
      for (let j = start; j < end; j++) {
        const a = index[j], b = index[j%3 === 2 ? j-2 : j+1]
        const key = Math.min(a,b)*p.count+Math.max(a,b)
        edges.set(key, (edges.get(key) ?? 0)+1)
        seat = Math.min(seat,p.getY(a)-top(p.getX(a),p.getZ(a)))
      }
      assert.ok([...edges.values()].every(n => n === 2))
      assert.ok(seat < 0 && seat > -.002)
      cones++
      start = end
    }
    assert.ok(cones > 10)
  } finally { scatter.dispose() }
})

test('crusted slab joints trace the shallow bedding on both backends and bare slabs retain their depth', () => {
  for (const weather of [null, { growth: 'joints', moss: 1, shade: .9, moisture: .85 }]) {
    const g = nodes.createSurfaces({ layers: ['slabs'], size: [.8,.8], weather })
    try {
      for (const backend of ['webgl','webgpu']) {
        const { fragment } = build(g.mesh,backend)
        const bed = weather ? /- ?0\.0038\b/g : /- 0\.008\b/g
        assert.ok(fragment.match(bed)?.length >= 4, backend)
        for (const colour of ['0.069, 0.048, 0.029','0.324, 0.229, 0.127'])
          assert.equal(fragment.includes(colour),!!weather)
      }
    } finally { g.dispose() }
  }
})
