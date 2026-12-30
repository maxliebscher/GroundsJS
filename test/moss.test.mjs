// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { createSurfaces, growthModes } from '../src/index.js'
import { country } from '../src/surfaces/country.js'
import { apronGap, seepageBed } from '../examples/moss-drainage.js'

function patch(growth, extra = {}) {
  return createSurfaces({
    layers: ['slabs'], size: [1, 1],
    weather: { growth, moss: 1, age: 1, moisture: 1, shade: 1, ...extra },
  })
}

test('moss keeps the carrying surface and responds to tread and age', () => {
  const bed = patch('carpet')
  const worn = patch('carpet', { wear: 1 })
  const newStone = patch('carpet', { age: 0 })
  let rise = 0
  for (let i = 0; i < 10; i++) {
    const x = i / 10 - .45
    const hit = bed.surfaceAt(x, .12)
    assert.equal(hit.name, 'slabs')
    assert.equal(hit.kind, 'stone')
    assert.equal(hit.height, bed.at(x, .12))
    assert.ok(hit.wet > 0)
    assert.equal(worn.at(x,.12), newStone.at(x,.12))
    rise = Math.max(rise, hit.height - worn.at(x,.12))
  }
  assert.ok(rise > .005 && rise < .04)
  for (const ground of [bed, worn, newStone]) ground.dispose()
})

test('cup shoots reuse instance buffers and cull at distance', () => {
  const bed = patch('cups')
  const shoots = bed.group.getObjectByName('grounds-moss')
  const buffer = shoots.instanceMatrix
  const camera = { position: new Vector3(0, .4, 0) }
  for (const quality of ['low', 'medium', 'high']) {
    bed.setQuality(quality)
    bed.update(camera)
    assert.equal(shoots.instanceMatrix, buffer)
  }
  assert.ok(shoots.count > 0)
  camera.position.y = 15
  bed.update(camera)
  assert.equal(shoots.visible, false)
  bed.dispose()
})

test('crust alone adds no rise or shoots', () => {
  const bed = patch('mint', { moss: 0 })
  const bare = patch('mint', { moss: 0, age: 0 })
  assert.equal(bed.at(.14,.14), bare.at(.14,.14))
  assert.equal(bed.group.getObjectByName('grounds-moss'), undefined)
  bed.dispose()
  bare.dispose()
})

test('fertile shoots have finite normals and survive eye height near the observer', () => {
  const bed = patch('carpet')
  const tips = bed.group.getObjectByName('grounds-moss')
  const { position, normal, color } = tips.geometry.attributes
  assert.equal(position.count, color.count)
  for (let i=0; i<normal.count; i++) {
    assert.ok(Math.abs(new Vector3().fromBufferAttribute(normal,i).length() - 1) < .001)
  }
  bed.update({ position: new Vector3(0,1.7,0) })
  assert.ok(tips.count > 0)
  bed.dispose()
})

test('cup walls and recessed bowls have nondegenerate faces', () => {
  const bed = patch('cups')
  const { position, normal, color } = bed.group.getObjectByName('grounds-moss').geometry.attributes
  assert.equal(position.count, color.count)
  const n = new Vector3()
  for (let i=0; i<normal.count; i++) assert.ok(n.fromBufferAttribute(normal,i).length() > .99)
  bed.dispose()
})

test('algal film follows wet paving without raising the walkable surface', () => {
  const film = patch('film', { moss: 0, algae: 1, moisture: x => x > 0 ? 1 : 0 })
  const stone = patch('film', { moss: 0, algae: 0, moisture: x => x > 0 ? 1 : 0 })
  for (const x of [-.32, 0, .32]) {
    assert.equal(film.at(x,.13), stone.at(x,.13))
    assert.equal(film.surfaceAt(x,.13).kind, 'stone')
  }
  assert.ok(film.surfaceAt(.32,.13).wet > film.surfaceAt(-.32,.13).wet)
  assert.equal(film.group.getObjectByName('grounds-moss'), undefined)
  film.dispose()
  stone.dispose()
})

test('seeded climate changes the moss footprint reproducibly', () => {
  const profile = seed => {
    const bed = patch('carpet', { seed })
    const heights = Array.from({length: 21}, (_,i)=>bed.at(.042*i-.42,.15))
    bed.dispose()
    return heights
  }
  assert.deepEqual(profile(71), profile(71))
  assert.notDeepEqual(profile(71), profile(72))
})

test('forest pads raise the walking surface only on mature ground', () => {
  const bed = age => createSurfaces({
    layers: ['forestFloor'], size: [1, 1],
    weather: { growth: 'carpet', moss: 1, age, moisture: 1, shade: 1 },
  })
  const mature = bed(1), bare = bed(0)
  let peak = 0
  for (let i = -9; i <= 9; i++) for (let j = -9; j <= 9; j++) {
    const x = i / 20, z = j / 20
    const rise = mature.at(x,z) - bare.at(x,z)
    assert.equal(mature.at(x,z), mature.surfaceAt(x,z).height)
    peak = Math.max(peak, rise)
  }
  assert.ok(peak > .055 && peak < .14)
  mature.dispose()
  bare.dispose()
})

test('washed path cushions rise above cement and yield to wear', () => {
  const bed = wear => createSurfaces({
    layers: ['aggregate'], size: [1,1],
    weather: { growth:'carpet', moss:1, moisture:1, shade:1, age:1, wear },
  })
  const live=bed(0), worn=bed(1)
  let peak=0
  for(let i=-9;i<=9;i++) for(let j=-9;j<=9;j++){
    const x=i*.05, z=j*.05
    peak=Math.max(peak,live.at(x,z)-worn.at(x,z))
    assert.equal(live.surfaceAt(x,z).height, live.at(x,z))
  }
  assert.ok(peak>.015 && peak<.036)
  live.dispose()
  worn.dispose()
})

test('heath sprays spread wider than their height with finite leaf normals', () => {
  const bed = patch('lava')
  const geometry = bed.group.getObjectByName('grounds-moss').geometry
  geometry.computeBoundingBox()
  const size = geometry.boundingBox.getSize(new Vector3())
  assert.ok(size.x > 2*size.y && size.z > 2*size.y)
  const { normal } = geometry.attributes
  const n = new Vector3()
  for(let i=0;i<normal.count;i++) assert.ok(n.fromBufferAttribute(normal,i).length()>.99)
  bed.dispose()
})

test('joint runners cast shadows beyond the central star', () => {
  const bed = patch('joints', { edge: () => 0 })
  const runner = bed.group.getObjectByName('grounds-moss')
  assert.ok(runner.castShadow)
  runner.geometry.computeBoundingBox()
  assert.ok(runner.geometry.boundingBox.max.x > .015)
  bed.update({ position: new Vector3(0,1.7,3.2) })
  const shoots = bed.group.getObjectsByProperty('name','grounds-moss')
  assert.ok(shoots.some(mesh => mesh.visible && mesh.count > 0))
  bed.update({ position: new Vector3(0,9,12) })
  assert.ok(shoots.every(mesh => !mesh.visible || mesh.count === 0))
  bed.dispose()
})

test('cup thalli stay low while mature cups survive a standing view', () => {
  const bed = patch('cups')
  const mesh = bed.group.getObjectByName('grounds-moss')
  const deposit = bed.uniforms.gDeposit.value.image.data
  for (let i=3;i<deposit.length;i+=4) assert.ok(deposit[i] <= .00651)
  bed.update({ position: new Vector3(0,1.7,2) })
  assert.ok(mesh.count > 0 && mesh.count < mesh.userData.fullCount)
  bed.dispose()
})

test('river crowns and mortar repeat after the packing cache wraps', () => {
  const bed = country.find(surface => surface.name === 'pebbles')
  const pitch = bed.clods.cell
  const samples = []
  for (let i=-8;i<=8;i++) {
    const a=bed.clods.site(i,-3)
    const b=bed.clods.site(i+1,-3)
    assert.ok(a.radius+b.radius <= Math.hypot(a.x-b.x,a.z-b.z))
    samples.push(bed.paint(a.x*pitch,a.z*pitch))
    bed.paint((a.x+512)*pitch,(a.z+8)*pitch)
  }
  for (let i=-8;i<=8;i++) {
    const a=bed.clods.site(i,-3)
    assert.deepEqual(bed.paint(a.x*pitch,a.z*pitch),samples[i+8])
  }
})

test('heath peat cannot raise uncolonised or fully trodden basalt', () => {
  const bed = extra => createSurfaces({
    layers: ['volcanic'], size: [1,1],
    weather: { growth:'lava', moss:1, moisture:1, shade:1, age:1, ...extra },
  })
  const bare=bed({ moss:0 }), fresh=bed({ age:0 }), worn=bed({ wear:1 })
  try {
    for(let i=-4;i<=4;i++) {
      const x=i*.1
      assert.equal(fresh.at(x,.12),bare.at(x,.12))
      assert.equal(worn.at(x,.12),bare.at(x,.12))
    }
  } finally {
    for(const ground of [bare,fresh,worn]) ground.dispose()
  }
})

test('schist cushions lift footing and recede on worn rock', async () => {
  const { schist } = await import('../examples/moss-schist.js')
  const bed = wear => createSurfaces({
    layers: [{ surface: schist }], size: [1,1],
    weather: { growth:'carpet', moss:1, moisture:1, shade:1, age:1, wear },
  })
  const live=bed(0), worn=bed(1)
  try {
    let peak=0
    for(let i=-9;i<=9;i++) for(let j=-9;j<=9;j++){
      const x=i*.05, z=j*.05
      const hit=live.surfaceAt(x,z)
      assert.equal(hit.kind,'stone')
      assert.equal(hit.height,live.at(x,z))
      peak=Math.max(peak,hit.height-worn.at(x,z))
    }
    assert.ok(peak>.045 && peak<.13)
  } finally {
    live.dispose()
    worn.dispose()
  }
})

test('garden fractures stop at slab boundaries and leave the verge free of joints', async () => {
  const { corner, walk, verge } = await import('../examples/moss-garden.js')
  const panel=walk()
  assert.ok(verge(0,0)<0 && verge(2,0)>0)
  assert.equal(panel.depth(2,0),0)
  assert.ok(panel.depth(0,0)<0)
  let deepest=0
  for(let i=-40;i<40;i++){
    const x=i*.025
    assert.equal(Math.abs(corner(x,.5)),0)
    assert.equal(Math.abs(corner(-.5,x)),0)
    for(let j=-40;j<40;j++) deepest=Math.min(deepest,corner(x,j*.025))
  }
  assert.ok(deepest<-.02 && deepest>=-.032)
})

test('washed joints follow both skewed courses without changing pebble footing type', async () => {
  const { panelGap, washedPanels } = await import('../examples/moss-garden.js')
  const panels=washedPanels()
  assert.equal(panels.name,'pebbles')
  assert.ok(panelGap(.34,.21)>.2)
  for(const n of [-2,-1,0,1,2]){
    const x=.38*n, z=-.43*n
    assert.ok(panelGap(n*1.21-.17*z-.12,z)<1e-12)
    assert.ok(panelGap(x,n*1.64+.17*x-.37)<1e-12)
  }
})

test('moss dressing follows the actual triangle mesh including the positive plot limits', async () => {
  const { meshHeight }=await import('../examples/moss-fringe.js')
  const ground=patch('lava')
  try {
    const height=meshHeight(ground,1)
    const p=ground.mesh.geometry.attributes.position
    for(let i=0;i<p.count;i++){
      const y=height(p.getX(i),p.getZ(i))
      assert.ok(Math.abs(y-p.getY(i))<.00001)
    }
    assert.equal(height(.51,.52),height(.5,.5))
  } finally { ground.dispose() }
})

test('warped slab coordinates agree with the original depth sampler', async () => {
  const { walk,courseX,courseZ }=await import('../examples/moss-garden.js')
  const { getSurface }=await import('../src/surfaces/index.js')
  const panel=walk(),slab=getSurface('aggregate')
  for(let i=-16;i<=16;i++){
    const x=i*.072,z=i*.119
    assert.equal(panel.depth(x,z),slab.depth(courseX(x,z),courseZ(x,z)))
  }
})

test('film drainage follows staggered flags and meets across tilted edges', () => {
  for (let row = -4; row <= 4; row++) {
    const z = .6 * row
    const x = .9 * (1 - .5 * row)
    assert.ok(apronGap(x, z + .24) < 1e-12)
    assert.ok(apronGap(x + .45, z + .24) > .23)
    assert.ok(Math.abs(seepageBed(.17, z - 1e-7) - seepageBed(.17, z + 1e-7)) < .0001)
    assert.ok(Math.abs(seepageBed(x - 1e-7, z + .24) - seepageBed(x + 1e-7, z + .24)) < .0001)
  }
})

test('public growth modes match the fixed studies and retain the stone carrier', () => {
  assert.ok(Object.isFrozen(growthModes))
  assert.equal(new Set(growthModes).size, 10)
  for (const mode of growthModes) {
    const ground = patch(mode, { algae: mode === 'film' ? 1 : 0 })
    assert.equal(ground.surfaceAt(0, 0).kind, 'stone')
    assert.ok(Number.isFinite(ground.at(0, 0)))
    ground.dispose()
  }
})

test('dense moss stores only the prefix the nearest view can draw', async () => {
  const { deposits }=await import('../src/weather.js')
  const cover=deposits({moss:1},null,{sample:()=>1},[1,1],[.5,.5],()=>0,()=>0,'slabs')
  try {
    const m=cover.group.getObjectByName('grounds-moss')
    cover.update(new Vector3(.5,.2,.5),8)
    assert.equal(m.count,850)
    assert.equal(m.instanceMatrix.count,m.count)
    assert.equal(m.instanceColor.count,m.count)
    assert.equal(m.userData.fullCount,m.count)
  } finally { cover.dispose() }
})
