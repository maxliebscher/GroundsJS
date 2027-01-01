import test from 'node:test'
import assert from 'node:assert/strict'
import { createSurfaces, getSurface } from '../src/index.js'
import { stripping, fissure } from '../src/surfaces/earth-clay.js'
import { surge } from '../src/surfaces/earth-volcanic.js'
import { basin, bloom, saltWash, screeLoad, ditch, shear, swale, floodplain, runoff, condensate, windRib, vents } from '../src/surfaces/earth-beds.js'
import { bankSkin, earth } from '../src/surfaces/earth.js'

test('volcanic cell contrast fades by half a cell per pixel', () => {
  const { glsl } = getSurface('volcanic')
  for (const frequency of ['13.4', '19.']) {
    assert.ok(glsl.includes('smoothstep(.25,.5,gFp*' + frequency + ')'))
  }
})

test('earth profiles preserve footing, material and weather queries across quality changes', () => {
  for (const surface of earth) {
    const ground = createSurfaces({
      layers: [surface.name], size: [1, 1], quality: 'low',
      weather: { moisture: .25, sand: .05 },
    })
    try {
      const dry = ground.surfaceAt(.15, -.17)
      assert.equal(dry.height, ground.at(.15, -.17))
      assert.equal(dry.depth, surface.depth(.15, -.17))
      assert.equal(dry.kind, surface.step.kind)
      assert.equal(dry.material, surface.step.material)
      assert.equal(dry.hard, surface.step.hard)
      ground.setWetness(1)
      ground.setQuality('medium')
      const wet = ground.surfaceAt(.15, -.17)
      assert.ok(wet.wet > dry.wet, surface.name)
      assert.equal(wet.height, dry.height)
      assert.ok(wet.normal.every(Number.isFinite))
    } finally {
      ground.dispose()
    }
  }
})

test('plate rims stay on the plot and retain the ground shader', () => {
  let triangles = 0
  for (const quality of ['low', 'high']) {
    const g = createSurfaces({ layers: ['curledMud'], size: [2, 1], centre: [-3, 5], quality })
    const skin = g.group.children[1]
    assert.equal(skin.material.onBeforeCompile, g.mesh.material.onBeforeCompile)
    assert.equal(skin.castShadow, quality === 'high')
    const { position, groundState } = skin.geometry.attributes
    assert.equal(position.count, groundState.count)
    assert.ok(skin.geometry.index.count / 3 > triangles)
    triangles = skin.geometry.index.count / 3
    for (let i = 0; i < position.count; i++) {
      assert.ok(groundState.getX(i) < 0)
      assert.ok(Math.abs(position.getX(i) + 3) <= 1)
      assert.ok(Math.abs(position.getZ(i) - 5) <= .5)
      assert.ok(Number.isFinite(position.getY(i)))
    }
    g.dispose()
  }
})

test('heel pressure and contraction leave different relief from undisturbed centres', () => {
  const sand = getSurface('duneTrail')
  assert.ok(sand.depth(.105, .084) < sand.depth(.8, .084) - .015)
  const clay = getSurface('dryingPool')
  assert.equal(Math.abs(clay.depth(0, 0)), 0)
  assert.ok(Array.from({ length: 600 }, (_, i) => clay.depth(i / 600, 0)).some(d => d < -.02))
})

test('embedded slate, crust and wadi fragments stay inside offset plots at each quality', () => {
  for (const name of ['slateScree', 'windCrust', 'wadiGravel']) {
    for (const quality of ['low', 'medium', 'high']) {
      const g = createSurfaces({ layers: [name], size: [4, 3], centre: [-6, 5], quality })
      try {
        const fragments = g.group.children[1]
        const { position, groundState } = fragments.geometry.attributes
        assert.equal(position.count, groundState.count)
        assert.ok(position.count > 0)
        assert.equal(fragments.castShadow, quality !== 'low')
        for (const index of fragments.geometry.index.array) assert.ok(index < position.count)
        for (let i = 0; i < position.count; i++) {
          assert.ok(Math.abs(position.getX(i) + 6) <= 2)
          assert.ok(Math.abs(position.getZ(i) - 5) <= 1.5)
          assert.ok(Number.isFinite(position.getY(i)))
          assert.ok(groundState.getX(i) < 0)
        }
      } finally {
        g.dispose()
      }
    }
  }
})

test('compressed sole connects the forefoot to the heel through a narrower arch', () => {
  const sand = getSurface('duneTrail')
  for (let i = -10; i <= 10; i++) {
    const z = i * .01
    assert.ok(sand.depth(.105, z) < -.03)
  }
  assert.ok(sand.depth(.065, .04) > sand.depth(.065, -.06) + .01)
})

test('clay slips into a raised lip and runoff stays below the banks', () => {
  assert.ok(shear(0, 0) < 0)
  assert.ok(shear(0, .092) > .05)
  assert.equal(Math.abs(shear(0, 2)), 0)
  assert.ok(swale(0, 0) > .9)
  for (const x of [-2, 2]) {
    assert.equal(swale(x, 0), 0)
    assert.ok(floodplain(x, 0) > floodplain(0, 0))
  }
})

test('debris contact is bound to the bed and released with the ground', () => {
  const ground = createSurfaces({ layers: ['slateScree'], size: [4, 3], centre: [-6, 5], quality: 'high' })
  const shader = () => ({
    uniforms: {},
    vertexShader: '',
    fragmentShader: '#include <common>\n#include <normal_fragment_maps>',
  })
  let disposed = 0
  try {
    const bed = shader(), flakes = shader()
    ground.mesh.material.onBeforeCompile(bed)
    ground.group.children[1].material.onBeforeCompile(flakes)
    const map = bed.uniforms.earthContact.value
    map.addEventListener('dispose', () => disposed++)
    assert.equal(flakes.uniforms.earthContact, undefined)
    assert.match(bed.fragmentShader, /#define EARTH_CONTACT/)
    assert.equal(map.image.width / map.image.height, 4 / 3)
    assert.ok(map.image.data.some(value => value > 150))
    assert.ok(map.image.data.includes(0))
  } finally {
    ground.dispose()
  }
  assert.equal(disposed, 1)
})

test('iron mud holds a level pool below its more granular banks', () => {
  const bed = getSurface('ironMud')
  const pool = [], banks = []
  for (let i = -40; i <= 40; i++) for (let j = -40; j <= 40; j++) {
    const x = i / 20, z = j / 20, sample = bed.paint(x, z)
    assert.ok(sample.depth >= -bed.relief && sample.depth <= 0)
    if (basin(x, z) < .20) pool.push(sample)
    if (basin(x, z) > .66) banks.push(sample)
  }
  const span = a => Math.max(...a.map(v => v.depth)) - Math.min(...a.map(v => v.depth))
  const red = a => a.reduce((s, v) => s + (v.rgb >> 16) * v.gain, 0) / a.length
  assert.ok(pool.length > 200 && banks.length > 200)
  assert.ok(span(pool) < .0005 && span(banks) > .002)
  assert.ok(Math.max(...pool.map(v => v.depth)) + .009 < Math.min(...banks.map(v => v.depth)))
  assert.ok(red(pool) < red(banks))
})

test('embedded shingle intersects the bed without changing step kinds', () => {
  const beds = [
    ['saltPan', 'stone'], ['desert', 'gravel'], ['crackedClay', 'earth'], ['volcanic', 'gravel'], ['ashStripes', 'gravel'], ['washedSilt', 'mud'], ['hotEarth', 'earth'],
    ['lavaRafts', 'stone'], ['ironMud', 'mud'], ['clayRills', 'earth'], ['wadiGravel', 'gravel'],
  ]
  for (const [name, kind] of beds) {
    const ground = createSurfaces({ layers: [name], size: [6, 6], quality: 'high' })
    try {
      assert.equal(ground.surfaceAt(0, 0).kind, kind)
      const { position } = ground.group.children[1].geometry.attributes
      let below = 0, above = 0
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), z = position.getZ(i)
        assert.ok(Math.abs(x) <= 3 && Math.abs(z) <= 3)
        const h = position.getY(i) - ground.at(x, z)
        assert.ok(Number.isFinite(h))
        if (h < 0) below++
        if (h > 0) above++
      }
      assert.ok(below && above, name)
    } finally {
      ground.dispose()
    }
  }
})

test('washed clay loses its primary joints and sediment fronts stay local', () => {
  let clear = 0, cracked = 0, bars = 0, channels = 0
  for (let i = -40; i < 40; i++) {
    for (let j = -40; j < 40; j++) {
      const x = .13 * i, z = .17 * j
      const loss = stripping(x, z), cut = fissure(x, z)
      const gravel = surge(x, z), flow = runoff(x, z)
      for (const value of [loss, cut, gravel, flow]) assert.ok(value >= 0 && value <= 1)
      if (loss === 1) {
        assert.equal(cut, 0)
        clear++
      }
      if (cut > .5) cracked++
      if (gravel > .5) bars++
      if (flow > .5) channels++
    }
  }
  for (const count of [clear, cracked, bars, channels]) assert.ok(count > 10 && count < 3200)
})

test('condensate collects downstream and wind shelter stays bounded', () => {
  for (const [x, z, size] of vents) {
    let peak = 0
    for (let k = -30; k <= 30; k++) {
      const px = x + k * .02
      peak = Math.max(peak, condensate(px, z + size))
      const shelter = windRib(px, z)
      assert.ok(shelter >= 0 && shelter <= 1)
    }
    assert.ok(peak > .7 && peak <= 1)
  }
  assert.equal(condensate(0, -20), 0)
  assert.equal(condensate(0, 20), 0)
})

test('the clay shear front rolls above the bed only on intersecting plots', () => {
  const bed = createSurfaces({ layers: ['dryingPool'], size: [2, 2], quality: 'high' })
  try {
    const mesh = bed.group.children[1]
    assert.ok(mesh.castShadow && mesh.receiveShadow)
    const p = mesh.geometry.attributes.position
    let rise = 0
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i)
      assert.ok(Math.abs(x) <= 1 && Math.abs(z) <= 1)
      rise = Math.max(rise, p.getY(i) - bed.at(x, z))
    }
    assert.ok(rise > .025 && rise < .14)
    assert.equal(getSurface('dryingPool').dress([1, 1], [10, 10]), null)
  } finally {
    bed.dispose()
  }
})

test('rain feeders converge and road drains can plug independently', () => {
  let peaks = 0, inside = false, plugs = 0
  for (let i = -150; i <= 150; i++) {
    const x = i / 20
    const wet = swale(x, -5)
    assert.ok(wet >= 0 && wet <= 1)
    if (!inside && wet > .4) peaks++
    inside = wet > .4
    const centre = .29 * Math.sin(.53 * x) + .08 * Math.sin(1.84 * x)
    assert.equal(ditch(centre, x), 0)
    if (Math.abs(ditch(centre - 1.54, x) - ditch(centre + 1.54, x)) > .5) plugs++
  }
  assert.ok(peaks >= 3 && plugs > 10)
})

test('opposing banks cut sky access while an open incline stays lit', async () => {
  const { skyAccess } = await import('../examples/earth-light.js')
  const { PlaneGeometry } = await import('three')
  const plane = new PlaneGeometry(9, 9, 9, 9)
  const p = plane.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, p.getX(i) * .5)
  const open = skyAccess(plane, 9)
  assert.ok(open.image.data.every(v => v === 255))
  for (let i = 0; i < p.count; i++) p.setY(i, Math.abs(p.getX(i)))
  const cut = skyAccess(plane, 9)
  assert.ok(cut.image.data[40] < 160)
  open.dispose()
  cut.dispose()
  plane.dispose()
})

test('desert flood deposits remain inside the cut', async () => {
  const { washRelief } = await import('../src/surfaces/earth-reg.js')
  let deepest = 0
  for (let i = -90; i <= 90; i++) {
    const h = washRelief(i * .05, 0)
    assert.ok(h <= 0)
    deepest = Math.min(deepest, h)
  }
  assert.ok(deepest < -.32)
})

test('wadi fan spreads downstream and stays below the uncut bed', async () => {
  const { gravelFan, washRelief } = await import('../src/surfaces/earth-reg.js')
  assert.equal(gravelFan(2.56, -1), 0)
  assert.equal(gravelFan(3, -6), 0)
  assert.ok(gravelFan(3, -3.5) > .3)
  for (let z = -6; z < -1; z += .13)
    for (let x = 1; x < 5; x += .11)
      assert.ok(washRelief(x, z) <= 0)
})

test('silt flow splits around the bar and rejoins upstream', async () => {
  const { distributary } = await import('../src/surfaces/earth-beds.js')
  const runs = z => {
    let count = 0, inside = false
    for (let i = -300; i <= 300; i++) {
      const wet = distributary(i / 100, z) < .09
      if (wet && !inside) count++
      inside = wet
    }
    return count
  }
  assert.equal(runs(-7), 1)
  assert.equal(runs(0), 2)
  assert.equal(runs(5), 1)
})

test('earth dressing interpolates the actual grid at different resolutions', async () => {
  const { fieldHeight } = await import('../examples/earth-spoil.js')
  for (const n of [3, 17]) {
    const array = []
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * (n + 1) + i
      array.push(k, k + n + 1, k + n + 2, k, k + n + 2, k + 1)
    }
    const position = { getY: i => (i % (n + 1) - Math.floor(i / (n + 1))) * 40 / n }
    const at = fieldHeight({ geometry: { attributes: { position }, index: { array } } })
    for (const x of [-9.3, 5.4]) assert.ok(Math.abs(at(x, 2.4) - (x - 2.4)) < 1e-8)
  }
})

test('shrinking clay only builds indexed skins on exposed banks', () => {
  for (const dry of [0, 1]) {
    const mesh = bankSkin((x, z) => .02 * x - .03 * z, () => dry)
    const { attributes, index } = mesh.geometry
    const n = attributes.position.count
    assert.equal(n > 0, Boolean(dry))
    assert.equal(index.count > 0, Boolean(dry))
    assert.equal(index.count % 3, 0)
    assert.equal(attributes.groundState.count, n)
    assert.ok(index.array.every(i => i < n))
    for (const attribute of Object.values(attributes)) assert.ok(attribute.array.every(Number.isFinite))
    mesh.geometry.dispose()
    mesh.material.dispose()
  }
})

test('runoff dissolves live salt and slate load tapers outside the chute', () => {
  let dissolved = 0, peak = 0
  for (let i = -40; i <= 40; i++) {
    const x = i / 9
    for (let j = -40; j <= 40; j++) {
      const z = j / 9
      const dry = bloom(x, z, 0)
      const wash = saltWash(x, z)
      const wet = bloom(x, z)
      assert.ok(wet >= 0 && wet <= dry && dry <= 1)
      if (dry > .1 && wash === 1 && wet === 0) dissolved++
      peak = Math.max(peak, screeLoad(x, z))
    }
  }
  assert.ok(dissolved > 0)
  assert.ok(peak > .9 && peak <= 1)
  assert.ok(screeLoad(16, 0) < .1)
})

test('wadi deposits switch banks across an inflection and leave the centre clear', async () => {
  const { wadiBar } = await import('../src/surfaces/earth-beds.js')
  for (const z of [-1, 1]) {
    const axis = 1.42 * Math.sin(.36 * z) + .32 * Math.sin(.94 * z)
    assert.equal(wadiBar(axis, z), 0)
    assert.equal(wadiBar(axis + .6 * z, z), 0)
    assert.ok(wadiBar(axis - .6 * z, z) > .2)
  }
})

test('mud release stays beside the tyre and bank debris stays within the wash', async () => {
  const { tornLip } = await import('../src/surfaces/earth-beds.js')
  const { bankFall } = await import('../src/surfaces/earth-reg.js')
  let lifted = 0, fallen = 0
  for (let j = -60; j <= 60; j++) {
    const z = j * .1
    const centre = .29 * Math.sin(.53 * z) + .08 * Math.sin(1.84 * z)
    for (const side of [-1, 1]) {
      assert.equal(tornLip(centre + side * .74, z), 0)
      assert.equal(tornLip(centre + side * 1.19, z), 0)
      lifted += tornLip(centre + side * .95, z)
      assert.equal(bankFall(15 * side, z), 0)
    }
    for (let i = -40; i < 40; i++) {
      const debris = bankFall(i * .15, z)
      assert.ok(debris >= 0 && debris <= 1)
      fallen += debris
    }
  }
  assert.ok(lifted > 0 && fallen > 0)
})
