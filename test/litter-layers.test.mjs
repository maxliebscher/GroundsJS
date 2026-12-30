// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { MeshStandardMaterial, Ray, ShaderLib, Vector3 } from 'three'
import { createGrounds, createLitter, createSurfaces } from 'groundsjs'
import { forestBatches } from '../src/litter/variants.js'
import { form } from '../src/litter/forms.js'
import { species } from '../src/litter/leaves.js'
import { bearing } from '../src/litter/bearing.js'
import { ownerOf } from '../src/ownership.js'
import { readLayers } from '../src/material.js'

const options = { size: [.8,.6], layers: ['slabs'], density: 80, deposit: () => 1,
  grounds: createGrounds({ seed: 6, height: () => 0 }) }
const tiles = g => g.group.children.filter(t => t.isLOD)
const shader = material => {
  const sh = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }
  material.onBeforeCompile(sh)
  return sh
}
function positions(g) {
  const result = []
  for (const tile of tiles(g)) {
    const m = tile.children[0]
    for (let i=0; i<m.count; i++) result.push(m.instanceMatrix.array[16*i+12], m.instanceMatrix.array[16*i+14])
  }
  return result
}

test('exposed humus retains contrast without hard pigment boundaries between fragments', () => {
  const [{ surface }] = readLayers(['forestFloor'])
  const point = {}
  function red(x, z) {
    const { rgb, gain } = surface.paint(x, z, .005, point)
    return (rgb >> 16) ** 2 * gain / (255 * 255)
  }
  let low = 1, high = 0, step = 0
  for (let i = -48; i <= 48; i++) for (let j = -48; j <= 48; j++) {
    const x = .023 * i, z = .021 * j
    const a = red(x, z)
    low = Math.min(low, a)
    high = Math.max(high, a)
    step = Math.max(step, Math.abs(a - red(x + .0001, z)), Math.abs(a - red(x, z + .0001)))
  }
  assert.ok(high - low > .045, 'fine debris should survive the soil bake')
  assert.ok(step < .008, 'a tenth of a millimetre must not switch soil colour')
})

test('six blades, wood and shingle have indexed, curved close, middle and distant forms', () => {
  const silhouettes = new Set()
  for (const kind of [...species,'wood','stone','pebble']) {
    let count = Infinity
    for (const level of [0,1,2]) {
      const g = form(kind, level, 2)
      try {
        const { position, normal, uv, color, blade } = g.attributes
        for (const a of [position,normal,uv,color,blade]) {
          assert.equal(a.count, position.count)
          assert.ok(a.array.every(Number.isFinite))
        }
        assert.ok(g.index.array.every(i => i < position.count))
        assert.ok(g.index.count > 0 && g.index.count < count, kind)
        count = g.index.count
        g.computeBoundingBox()
        assert.ok(g.boundingBox.max.y - g.boundingBox.min.y > .02, kind)
        if (!level) silhouettes.add(g.boundingBox.max.z.toFixed(5))
      } finally { g.dispose() }
    }
  }
  assert.equal(silhouettes.size,9)
})

test('placement and leaf ageing are deterministic at the two ends of the decay range', () => {
  const make = decay => createLitter({ ...options, seed: 915, species: ['oak'], season: 'winter', decay })
  const fresh = make(0), again = make(0), old = make(1)
  try {
    assert.deepEqual(positions(fresh), positions(again))
    for (const [g, age] of [[fresh,0],[old,1]]) {
      const phases = new Set()
      for (const tile of tiles(g)) {
        assert.equal(tile.name,'grounds-oak')
        const { litterState } = tile.children[0].geometry.attributes
        for (let i=0; i<litterState.count; i++) {
          assert.equal(litterState.getX(i),age)
          phases.add(litterState.getY(i))
        }
      }
      assert.equal(phases.size,Math.ceil(.8*.6*80))
    }
    const a = tiles(fresh)[0].children[0]
    const b = tiles(old)[0].children[0]
    assert.notDeepEqual(a.instanceColor.array,b.instanceColor.array)
    const outlines = tiles(fresh).map(t => t.children[0].geometry.attributes.position.array)
    assert.ok(tiles(old).some(t => outlines.every(points =>
      points.some((v,i) => v !== t.children[0].geometry.attributes.position.array[i]))))
  } finally { fresh.dispose(); again.dispose(); old.dispose() }
})

test('invalid placement options and failing callbacks release the borrowed host', () => {
  const host = new MeshStandardMaterial(), before = host.onBeforeCompile
  const invalid = [{species:[]}, {species:['grass']}, {decay:1.2}, {decay:NaN}, {season:'wet'}]
  try {
    for (const extra of invalid) {
      assert.throws(() => createLitter({ ...options, material:host, ...extra }), RangeError)
      assert.equal(host.onBeforeCompile,before)
      assert.equal(ownerOf(host),undefined)
    }
    let count = 0
    assert.throws(() => createLitter({ ...options, material:host, deposit() {
      if (++count === 4) throw Error('Stop deposit')
      return 1
    }}), /Stop deposit/)
    assert.equal(host.onBeforeCompile,before)
    assert.equal(ownerOf(host),undefined)
  } finally { host.dispose() }
})

test('the forest mix has no live blades and respects a deciduous species list', () => {
  const g = createSurfaces({ ...options, litter: { species:['hornbeam'], density: 180, deposit:()=>1 } })
  try {
    const names = new Set(tiles(g).map(t => t.name))
    assert.deepEqual(names,new Set(['grounds-hornbeam','grounds-wood','grounds-stone','grounds-pebble']))
    assert.equal(g.surfaceAt(0,0).name,'slabs')
  } finally { g.dispose() }
})

test('a stem bridges a hollow on two contacts, with the same rule for all three meshes', () => {
  const floor = (x,z) => .027 * x + .036 * z + (Math.abs(x) > .073 ? .009 : 0)
  for (let i=0; i<3; i++) {
    const twig = form('wood',i,0)
    try {
      const p = { cx:0, cz:0, dx:.29, dz:0, length:.29, breadth:.29, curl:1, flat:1 }
      const { dry, wet } = bearing(floor)(twig,p)
      assert.deepEqual(dry,wet)
      const pos = twig.attributes.position
      let min = Infinity, max = -Infinity
      for (let i=0; i<pos.count; i++) {
        const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
        const gap=dry[3]+dry[0]*x+dry[1]*y+dry[2]*z-floor(.29*x,.29*z)
        assert.ok(gap>=0)
        if (gap<.0002) { min=Math.min(min,x); max=Math.max(max,x) }
      }
      assert.ok(min<-.22 && max>.22, 'a contact on each bank')
    } finally { twig.dispose() }
  }
})

test('a fallen blade leans on a small stone and comes down on the other side', () => {
  const rock = form('pebble',0,1), leaf = form('beech',0,0)
  const land = bearing(() => 0)
  const p = {cx:.038, cz:0, dx:.042, dz:0, length:.042, breadth:.04, curl:1, flat:1}
  try {
    land(rock,p)
    const cap = land(leaf,{ ...p, cx:0, dx:.13, length:.13, breadth:.13, flat:.18 })
    for (const plane of [cap.dry,cap.damp,cap.wet]) {
      assert.ok(plane[0] > .007)
      assert.ok(plane[3] > .004)
      assert.ok(plane[3] - .5*plane[0] < .003)
    }
  } finally { rock.dispose(); leaf.dispose() }
})

test('the same curled leaves flatten and darken in rain, then recover without moving sideways', () => {
  const g = createLitter({ ...options, species:['beech'] })
  try {
    const mesh = tiles(g)[0].children[0]
    const matrix = mesh.instanceMatrix
    const dry = matrix.array.slice(), light = mesh.material.color.r
    g.setWetness(1)
    assert.ok(mesh.material.color.r < light*.6)
    for (let i=0; i<matrix.count; i++) {
      const k=i*16
      assert.equal(matrix.array[k+12],dry[k+12])
      assert.equal(matrix.array[k+14],dry[k+14])
      assert.ok(matrix.array[k+5] < .21*dry[k+5])
    }
    const version = matrix.version
    g.setWetness(1)
    assert.equal(matrix.version,version)
    g.setWetness(0)
    assert.deepEqual(matrix.array,dry)
  } finally { g.dispose() }
})

test('overlapping level bands give way to a baked field, with no static re-uploads', () => {
  const g = createLitter({ ...options, size:[.14,.14], density:700, species:['beech'] })
  try {
    const eye = { position: new Vector3() }
    const rows = tiles(g)
    const total = rows.reduce((a,t)=>a+t.children[0].count,0)
    assert.ok(total > 0)
    const at = distance => {
      eye.position.set(0,distance,0)
      g.update(eye)
      return [0,1,2].map(level=>rows.reduce((a,t)=>a+t.children[level].count,0))
    }
    assert.deepEqual(at(.5),[total,0,0])
    assert.deepEqual(at(1.05),[total,total,0])
    assert.deepEqual(at(2),[0,total,0])
    const versions = () => rows.flatMap(t=>t.children.flatMap(m=>[m.instanceMatrix.version,
      m.instanceColor.version, m.geometry.attributes.litterState.version]))
    const stable=versions()
    for (let i=0;i<30;i++) at(2+.0001*i)
    assert.deepEqual(versions(),stable)
    assert.deepEqual(at(3),[0,total,total])
    assert.deepEqual(at(4),[0,0,total])
    assert.deepEqual(at(5.5),[0,0,total])
    assert.deepEqual(at(10),[0,0,0])
    g.group.scale.setScalar(2)
    assert.deepEqual(at(4),[0,total,0])
    const sh=shader(g.mesh.material)
    assert.ok(sh.uniforms.gLitter.value.image.data.some(Boolean))
    assert.match(sh.fragmentShader,/textureGrad\(gLitter/)
    const m=shader(rows[0].children[0].material)
    assert.match(m.fragmentShader,/cellNoise<vBand.x/)
    assert.match(m.fragmentShader,/discard/)
  } finally { g.dispose() }
})

test('litter and ground clones keep their generated fields through owner disposal', () => {
  const g=createLitter({...options,species:['oak']})
  const m=tiles(g)[0].children[0].material
  const clone=m.clone(), ground=g.mesh.material.clone()
  const t=shader(m).uniforms.litterTissue.value, map=shader(g.mesh.material).uniforms.gLitter.value
  let freed=0
  for(const a of [t,map]) a.addEventListener('dispose',()=>freed++)
  try {
    assert.equal(shader(clone).uniforms.litterTissue.value,t)
    assert.equal(shader(ground).uniforms.gLitter.value,map)
    g.dispose(); g.dispose()
    assert.equal(freed,0)
    clone.dispose()
    assert.equal(freed,1)
    ground.dispose()
    assert.equal(freed,2)
  } finally { g.dispose(); clone.dispose(); ground.dispose() }
})

test('a hollow and the lee of a prop catch more litter than exposed ground', () => {
  function sample(height, contacts) {
    const g=createLitter({ bedType:'forest', size:[2,1.8], layers:['slabs'], density:210,
      seed:524, grounds:createGrounds({height}), contacts })
    try {
      const xs=positions(g).filter((_,i)=>!(i%2))
      const count=(l,r)=>xs.filter(x=>x>=l && x<r).length
      return { centre:count(-.04,.04), blocked:count(-.11,.11), lee:count(.14,.21) }
    } finally { g.dispose() }
  }
  const flat=sample(()=>0)
  const hollow=sample(x=>.29*Math.abs(x))
  const prop=sample(()=>0,[{shade:x=>+(Math.abs(x)<.14)}])
  assert.ok(hollow.centre > 1.4*flat.centre, 'valley floor')
  assert.ok(prop.blocked < .35*flat.blocked, 'clear footprint')
  assert.ok(prop.lee > flat.lee, 'sheltered strip')
})

test('a newly visible level has the same supports as a direct first view at that distance', () => {
  const make=()=>createLitter({...options,bedType:'shingle'})
  const walked=make(), direct=make()
  const at=d=>({position:new Vector3(0,d,0)})
  try {
    walked.update(at(.5))
    walked.setWetness(.6)
    walked.update(at(10))
    walked.setWetness(.8)
    direct.setWetness(.8)
    for (const [level,d] of [[1,2],[2,4],[0,.5]]) {
      walked.update(at(d))
      direct.update(at(d))
      for (const [i,tile] of tiles(walked).entries()) {
        const a=tile.children[level], b=tiles(direct)[i].children[level]
        assert.ok(a.count > 0)
        assert.deepEqual(a.instanceMatrix.array,b.instanceMatrix.array)
        assert.deepEqual(a.geometry.attributes.litterState.array,b.geometry.attributes.litterState.array)
      }
    }
  } finally { walked.dispose(); direct.dispose() }
})

test('forest draws preserve all template triangles, normals, pigment and tissue coordinates', () => {
  const sources = new Map(), expected = []
  for (const kind of [...species, 'stone', 'pebble', 'wood']) {
    for (let variant=0; variant<(species.includes(kind) ? 6 : 3); variant++) {
      const shapes = [0,1,2].map(level => form(kind, level, variant))
      const item = {}
      sources.set(kind + variant, { tx:0, tz:0, kind, variant, shapes, items:[item] })
      expected.push({ item, shapes:shapes.map(g => ({ ...g.attributes, index:g.index.array })) })
    }
  }
  const { groups, map } = forestBatches(sources)
  try {
    assert.ok(groups.size <= 5)
    const { data } = map.image
    const batches = [...groups.values()]
    for (const { item, shapes } of expected) for (let level=0; level<3; level++) {
      const g = batches.find(b => b.items.includes(item)).shapes[level]
      const { position, normal, uv, color, blade, index } = shapes[level]
      assert.ok(g.index.count >= index.length)
      if (level && blade.getX(0) !== 6) {
        assert.equal(g.index.count, index.length, 'only forked wood needs padding beyond the near band')
      }
      for (let k=0; k<g.index.count; k++) {
        const a = 12*(item.offsets[level]+g.index.array[k])
        // Padding collapses to a point, irrespective of the next form in the table.
        const b = index[k] ?? 0
        assert.equal(data[a+3],blade.getX(b))
        assert.equal(data[a+7],uv.getX(b))
        assert.equal(data[a+11],uv.getY(b))
        for (let j=0; j<3; j++) {
          assert.equal(data[a+j],position.array[b*3+j])
          assert.equal(data[a+4+j],normal.array[b*3+j])
          assert.equal(data[a+8+j],color.array[b*3+j])
        }
      }
    }
  } finally {
    map.dispose()
    for (const { shapes } of sources.values()) for (const g of shapes) g.dispose()
  }
})

test('compressed autumn leaves follow wear, have relief and use the same pigment for baked-only display', () => {
  const opts = { ...options, layers:['forestFloor'], size:[1.6,.9], seed:131,
    density:65, wear:x=>x<0 ? 1 : 0, bedType:'autumn' }
  const solid=createLitter(opts), flat=createLitter({ ...opts, bakedOnly:true })
  const none=createLitter({ ...opts, density:0 })
  try {
    const a=shader(solid.mesh.material), b=shader(flat.mesh.material)
    assert.ok(tiles(solid).length>0 && tiles(flat).length===0)
    assert.ok(!shader(none.mesh.material).uniforms.gMatWindow)
    assert.ok(!b.fragmentShader.includes('float coverShade='))
    const { data, width, height }=a.uniforms.gLitter.value.image
    assert.deepEqual(b.uniforms.gLitter.value.image.data,data)
    const rect=a.uniforms.gMatWindow.value
    const w=Math.round(width*rect.z), top=Math.round(height*rect.y)
    let path=0, intact=0, slope=0
    for (let j=top; j<height; j++) for (let i=0; i<w; i++) {
      const k=4*(i+j*width)
      if (i<w*.4) path+=data[k+3]
      if (i>w*.6) intact+=data[k+3]
      if (data[k+1]!==128 || data[k+2]!==128) slope++
    }
    assert.ok(intact>2*path && path>0)
    assert.ok(slope>.05*w*(height-top))
    assert.ok(a.fragmentShader.includes('float buried='))
    assert.equal(a.uniforms.gLitter.value.generateMipmaps,true)
  } finally { solid.dispose(); flat.dispose(); none.dispose() }
})

test('forest quality and overrides control loose draws without removing the bed', () => {
  for (const [quality,bakedOnly,visible] of [['low',undefined,false],['low',false,true],['high',true,false]]) {
    const g=createSurfaces({ size:[1,1],quality,layers:['forestFloor'],
      litter:{bakedOnly, density:100, seed:121, deposit:()=>1} })
    try {
      assert.equal(tiles(g).length>0,visible)
      const sh=shader(g.mesh.material)
      assert.ok(sh.uniforms.gMatWindow && sh.uniforms.gNeedleWindow)
      assert.ok(!sh.uniforms.gLitter, 'keep the ground sampler count unchanged')
      assert.equal(sh.uniforms.gNeedles.value.isDataTexture,true)
    } finally { g.dispose() }
  }
})

test('a long low-quality woodland still carries compressed leaves across tile boundaries', () => {
  const g=createLitter({ bedType:'forest',size:[27,.32],quality:'low',seed:121,
    density:65,wear:0,deposit:()=>1,species:['oak'],weather:null })
  try {
    assert.equal(tiles(g).length,0)
    const sh=shader(g.mesh.material)
    const { data,width,height }=sh.uniforms.gLitter.value.image
    const rect=sh.uniforms.gMatWindow.value
    const first=Math.round(height*rect.y), n=Math.round(width*rect.z)
    const cover=[0,0,0]
    for (let j=first; j<height; j++) for(let i=0; i<n; i++) {
      if (data[4*(j*width+i)+3]) cover[Math.floor(3*i/n)]++
    }
    assert.ok(cover.every(count=>count>0))
  } finally { g.dispose() }
})

test('three shafts perched on a stone tip settle on two separated bearings', () => {
  // The middle arrangement includes a bank. Check vertices in both
  // directions against real triangles, including small rock tips.
  const cases = [
    [[0,-.212195,-.157831,.239211],[0,-.005989,-.071351,.064276]],
    [[0,.218567,-.075383,.253601],[2,.090404,.036824,.084265]],
    [[1,.255623,-.136701,.299682],[1,-.074695,-.059326,.091947]],
  ]
  for (const [i,[wood,rock]] of cases.entries()) {
    const floor = i===1 ? (x,z)=>.16*x+.24*z : ()=>0
    const settle=bearing(floor)
    function place(kind,[variant,dx,dz,breadth]) {
      const g=form(kind,0,variant), length=Math.hypot(dx,dz)
      const pose=settle(g,{kind,dx,dz,length,breadth,cx:0,cz:0,curl:1,flat:1})
      assert.deepEqual(pose.dry,pose.wet)
      const a=pose.dry, p=g.attributes.position
      const vertices=Array.from({ length:p.count }, (_,k)=>{
        const x=p.getX(k), z=p.getZ(k)
        return new Vector3(x*dx-z*dz*breadth/length, a[3]+a[0]*x+a[1]*p.getY(k)+a[2]*z,
          x*dz+z*dx*breadth/length)
      })
      const index=g.index.array
      g.dispose()
      return { vertices, index }
    }
    const stone=place('stone',rock), twig=place('wood',wood)
    const ray=new Ray(), hit=new Vector3()
    let left=Infinity, right=-Infinity
    function measure(point,gap) {
      assert.ok(gap>=-1e-6,'penetration')
      if (gap>.0005) return
      const u=(point.x*wood[1]+point.z*wood[2])/(wood[1]**2+wood[2]**2)
      left=Math.min(left,u); right=Math.max(right,u)
    }
    for (const [source,other,sign] of [[twig,stone,1],[stone,twig,-1]]) {
      const { vertices:v, index:idx }=other
      ray.direction.set(0,-sign,0)
      for (const p of source.vertices) {
        if (sign===1) measure(p,p.y-floor(p.x,p.z))
        ray.origin.set(p.x,sign,p.z)
        for(let j=0; j<idx.length; j+=3) {
          if (ray.intersectTriangle(v[idx[j]],v[idx[j+1]],v[idx[j+2]],false,hit)) measure(p,sign*(p.y-hit.y))
        }
      }
    }
    assert.ok(right-left>.2,'shaft rests on an isolated crown')
  }
})
