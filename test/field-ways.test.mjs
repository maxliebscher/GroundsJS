// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera } from 'three'
import { createGrounds, createSurfaces, groundPresets } from '../src/index.js'

const tractor = { points: [[0, -8], [0, 8]], tread: 'tractor', gauge: 1.55 }
const car = { points: [[-8, .74], [8, .74]], tread: 'car', gauge: 1.48 }

test('listing the preset names leaves terrain construction until first access', () => {
  const names = Object.keys(groundPresets)
  for (const name of ['tractorTrack', 'rutPools', 'fieldRoad', 'leafMud', 'meadowTrack', 'campGround']) {
    assert.ok(names.includes(name))
    assert.equal(typeof Object.getOwnPropertyDescriptor(groundPresets, name).get, 'function', name)
    const first = groundPresets[name]
    assert.equal(groundPresets[name], first)
    assert.ok(first.grounds && Array.isArray(first.layers))
  }
  assert.deepEqual(Object.keys(groundPresets), names)
  assert.equal({ ...groundPresets }.campGround, groundPresets.campGround)
})

test('each wheel has two opposed lug wings, interrupted deep cuts and raised banks', () => {
  const field = createGrounds({ paths: [tractor] })
  for (const side of [-1, 1]) {
    let deep = 0, worn = 0, peak = 0
    for (let i = 0; i < 1000; i++) {
      const z = i * .01 - 5
      const p = field.sample(side * .775, z)
      assert(p.y >= -.058 && p.lug >= 0 && p.lug <= 1)
      if (p.y < -.04) deep++
      if (p.y > -.012) worn++
      peak = Math.max(peak, field.at(side * 1.055, z))
    }
    assert(deep > 60 && worn > 150 && peak > .017)
    // At 5 cm farther from the tyre centre, the same lug arrives later
    // on either wing. A one-way diagonal would fail on one of them.
    for (const wing of [-1, 1]) {
      let forward = 0, backward = 0
      for (let i = 0; i < 500; i++) {
        const z = i * .016 - 4
        const inner = field.sample(side * (.775 + wing * .11), z).lug
        const x = side * (.775 + wing * .16)
        forward += inner * field.sample(x, z + .034).lug
        backward += inner * field.sample(x, z - .034).lug
      }
      assert(forward > backward * 3 && forward > 10)
    }
  }
  const dry = createGrounds({ paths: [tractor], soilMoisture: () => 0 })
  assert.equal(dry.at(.775, 0), 0)
  assert.equal(dry.at(1.055, 0), 0)
  assert.throws(() => createGrounds({ paths: [{ ...tractor, tread: 'unknown' }] }), /tread/)
})

test('the last narrow pass overwrites the tread and compresses the old ridge only under its tyres', () => {
  const across = order => createGrounds({ paths: [tractor, { ...car, order }] })
  const before = across(-1), after = across(1)
  const narrow = createGrounds({ paths: [{ ...tractor, strength: 0 }, car] })
  let filled = 0
  for (let i = 0; i < 180; i++) {
    const x = .58 + i * .002
    assert.equal(after.sample(x, 0).lug, narrow.sample(x, 0).lug)
    assert.equal(before.at(x, .18), after.at(x, .18))
    if (after.at(x, 0) > before.at(x, 0) + .015) filled++
  }
  assert(filled > 5)
  assert(narrow.at(.8, 0) >= -.017 && narrow.at(.8, 0) < -.005)
  assert.equal(narrow.at(.8, .18), 0)
})

test('wet clay carries a compacted gravel strip, broken crumbs and a few flooded bars', () => {
  const g = createSurfaces({ ...groundPresets.tractorTrack, size: [3, 2.4] })
  try {
    const grid = g.grid, atlas = g.uniforms.gBake0.value.image
    const bits = g.group.getObjectByName('grounds-clods')
    assert(bits.children.some(m => m.count > 0))
    assert(grid.puddleLevel.some(Number.isFinite))
    let gravel = 0, wet = 0
    for (let j = 0; j < atlas.height; j += 3)
      for (let i = 0; i < atlas.width; i += 3) {
        const k = 4 * (j * atlas.width + i)
        if (atlas.data[k + 2] > 80) {
          gravel++
          assert(Math.abs(i / atlas.width - .5) < .23)
        }
        if (atlas.data[k] > 210) wet++
      }
    assert(gravel > 80 && wet > 80)
    assert.equal(g.surfaceAt(0, 0).kind, 'mud')
    assert(g.surfaceAt(-.775, 0).wet > g.surfaceAt(0, 0).wet)
    const camera = new PerspectiveCamera()
    camera.position.set(0, .48, 1)
    for (const quality of ['high', 'low', 'medium']) {
      g.setQuality(quality)
      g.update(camera)
      assert.equal(bits.visible, quality !== 'low')
      assert.equal(g.at(.775, 0), grid.query(.775, 0).y)
    }
  } finally { g.dispose() }
})

test('rut pools clip a horizontal surface through the raised bars and soak the bank', () => {
  const g = createSurfaces(groundPresets.rutPools)
  try {
    const { grid } = g
    const { columns, dx, dz, x0, z0, puddleLevel: levels, height, shore, wetness, rut } = grid
    const water = g.group.getObjectByName('grounds-water')
    const { position, clearance } = water.geometry.attributes
    const hit = {}
    for (let i = 0; i < position.count; i += 3) {
      const y = position.getY(i)
      assert.equal(position.getY(i + 1), y)
      assert.equal(position.getY(i + 2), y)
      const bottom = grid.query(position.getX(i), position.getZ(i), hit).y
      assert(Math.abs(y - bottom - clearance.getX(i)) < 1e-5)
    }
    let rim = 0, fringe = 0, dry = 0, bowl = 0, islands = 0
    const run = new Set()
    for (let k = 0; k < levels.length; k++) {
      const x = x0 + (k % columns) * dx
      const row = Math.floor(k / columns)
      if (Number.isFinite(levels[k])) {
        assert(levels[k] > height[k])
        assert.equal(wetness[k], 1)
        if (x < -.56 && x > -.98) run.add(row)
        if (Math.abs(x) < .31 && z0 + row * dz < 0 && !rut[k]) bowl++
      } else {
        if (shore[k] > .8 && wetness[k] > .72) rim++
        if (shore[k] > .15 && shore[k] < .6) fringe++
        if (!shore[k] && wetness[k] < .08) dry++
        const a = levels[k - 5 * columns], b = levels[k + 5 * columns]
        if (Number.isFinite(a) && a === b && height[k] > a + .002) islands++
      }
    }
    assert(run.size * dz > 2.2 && bowl > 100 && islands > 10)
    assert(rim > 100 && fringe > 100 && dry > 100)
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' }
    water.material.onBeforeCompile(shader)
    assert.equal(shader.uniforms.pondSilt.value, .82)
  } finally { g.dispose() }
})

test('turbidity leaves a basin and its outlet unchanged', () => {
  const bowl = createGrounds({ height: (x, z) => .04 * (x * x + z * z) })
  const bake = turbidity => bowl.bake({ size: [2, 2], resolution: [31, 31], puddles: { turbidity } })
  const clear = bake(0), turbid = bake(1)
  assert.deepEqual(turbid.puddleLevel, clear.puddleLevel)
  assert.deepEqual(turbid.waterTriangles(), clear.waterTriangles())
  for (const bad of [NaN, -.1, 1.1]) assert.throws(() => bake(bad), /turbidity/)
})

test('a hard concrete lip gives way to two lower dirt lanes and a grass median', () => {
  const road = groundPresets.fieldRoad
  const g = createSurfaces(road)
  try {
    for (const x of [-.72, 0, .72]) {
      const hit = g.surfaceAt(x, 1.1)
      assert.equal(hit.kind, 'stone')
      assert(hit.hard && hit.height > 0)
      assert.equal(g.surfaceAt(x, .5).kind, 'earth')
    }
    for (const z of [-.7, -1.5, -2.3]) {
      const median = g.surfaceAt(0, z)
      assert.equal(median.kind, 'grass')
      for (const x of [-.72, .72]) {
        const lane = g.surfaceAt(x, z)
        assert.equal(lane.kind, 'earth')
        assert(!lane.hard && lane.height < median.height - .014)
      }
    }
    const camera = new PerspectiveCamera()
    camera.position.set(-1.35, .49, 2.1)
    g.update(camera)
    // Sample both banks away from the transverse joint. The bank hides
    // much of the lip in places but most of the edge stands clear.
    let exposed = 0, washed = 0
    const earth = road.layers[1].mask
    for (const side of [-1, 1]) for (let j = 0; j < 60; j++) {
      const z = 1.65 + j * .02
      let x = 1.65
      while (x > 0 && earth(side * x, z) > .5) x -= .004
      const rise = g.surfaceAt(side * (x - .076), z).height - g.surfaceAt(side * (x + .076), z).height
      if (rise >= .04 && rise <= .08) exposed++
      if (rise < .032) washed++
    }
    assert(exposed > 75 && washed > 2)
    // The corner is missing on one side of the joint only. The slab
    // turns back under the exposed face, leaving room above the soil.
    assert.equal(g.surfaceAt(.72, 1.30).kind, 'stone')
    assert.equal(g.surfaceAt(-.72, 1.30).kind, 'earth')
    assert.equal(g.surfaceAt(-.97, 1.31).kind, 'grass')
    const edge = g.group.getObjectByName('grounds-slab-edge')
    const { position } = edge.geometry.attributes
    let gap = 0
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), z = position.getZ(i)
      if (position.getY(i) - g.surfaceAt(x, z).height > .035) gap++
    }
    assert(gap > 50 && edge.castShadow)
    let blades = 0, overhang = 0, joint = 0, corner = 0
    for (const part of g.group.getObjectByName('grounds-blades').children) {
      const { root, form } = part.geometry.attributes
      for (let i = 0; i < root.count; i++) {
        const x = root.getX(i), z = root.getZ(i)
        assert(earth(x, z) > .499)
        if (x * form.getZ(i) < -.5) overhang++
        if (x > -1.09 && x < -.60 && z > 1.22 && z < 1.31) corner++
        if (x > -.44 && x < 1 && z > 1) {
          assert(Math.abs(z - 1.46 - .088 * x) < .035)
          joint++
        }
        blades++
      }
    }
    assert(blades > overhang && overhang > 100 && joint > 10 && corner > 10)
    assert(g.uniforms.gWashed.value.isTexture)
    let chips = 0
    for (const part of g.group.getObjectByName('grounds-clods').children) {
      const m = part.instanceMatrix.array
      for (let i = 0; i < m.length; i += 16) {
        if (Math.abs(m[i + 12]) < 1 && m[i + 14] < .63 && Math.hypot(m[i], m[i+1], m[i+2]) > .015) chips++
      }
    }
    assert(chips > 2)
  } finally { g.dispose() }
})

test('road wheels darken the paste and carry silt in from the dirt end', () => {
  const [{ surface: { paint } }, { mask }] = groundPresets.fieldRoad.layers
  const tone = (x, z) => (paint(x, z).rgb >> 16) / 510
  let base = 0, wheels = 0, skin = 0, exposed = 0, cracks = 0
  for (let i = 0; i < 100; i++) {
    const z = .84 + i * .019
    base += tone(-.12, z)
    wheels += (tone(-.72, z) + tone(.72, z)) / 2
    for (let j = 0; j < 100; j++) {
      const x = j * .02 - 1
      if (mask.distance(x, z) <= 0) continue
      const { rgb, depth } = paint(x, z)
      assert((rgb >> 16) >= Math.round(.28 * 510) && (rgb >> 16) <= Math.round(.36 * 510))
      if ((rgb & 255) < 8) skin++
      if ((rgb & 255) > 66) exposed++
      if (Math.abs(z - 1.46) > .15 && depth < -.003 && (rgb >> 8 & 255) > 180) cracks++
    }
  }
  assert(base > 30 && base < 36 && wheels < base - 4)
  assert(skin > 4000 && exposed > 500 && cracks > 12)
  const silt = (x, z) => {
    let sum = 0
    for (let i = -5; i < 5; i++) for (let j = 0; j < 20; j++) {
      sum += (paint(x + .02 * i, z + .02 * j).rgb >> 8) & 255
    }
    return sum / (200 * 255)
  }
  for (const x of [-.72, .72]) {
    assert(silt(x, .70) > silt(x, 2.30) + .15)
    assert(silt(x, 2.30) > silt(0, 2.30) + .20)
  }
})

test('soil reaches over both broken edges as scattered thick and thin deposits', () => {
  const [{ surface }, { mask }] = groundPresets.fieldRoad.layers
  for (const side of [-1, 1]) {
    const widths = []
    let thin = 0, thick = 0, bare = 0, pits = 0
    for (let j = 0; j < 100; j++) {
      const z = .94 + j * .02
      for (let i = 0; i < 160; i++) {
        const x = side * i * .01, distance = mask.distance(x, z)
        if (distance < 0) { widths.push(Math.abs(x)); break }
        const { rgb, depth } = surface.paint(x, z)
        assert(depth >= -.004 && depth <= 0)
        if (depth < -.001 && distance > .10) pits++
        if (distance < .12 || distance > .45) continue
        const coat = (rgb >> 8) & 255
        if (coat < 12) bare++
        if (coat > 24 && coat < 90) thin++
        if (coat > 100) thick++
      }
    }
    assert(Math.max(...widths) - Math.min(...widths) > .12)
    assert(bare > 100 && thin > 100 && thick > 100 && pits > 5)
  }
})

test('three boot prints have a loaded heel, tread bars, a squeezed rim and a slipping toe', () => {
  const ground = groundPresets.leafMud.grounds
  assert.equal(ground.soles.length, 3)
  for (const p of ground.soles) {
    const at = (a, b = 0) => ground.sample(p.x + p.u * a - p.v * b, p.z + p.v * a + p.u * b)
    const heel = at(-.098), shank = at(-.042), forefoot = at(.035)
    assert(heel.lift < shank.lift - .004 && forefoot.lift < shank.lift - .004)
    assert(shank.footprint > .3 && at(.067, .064 * p.side).lift > .003)
    let first, last, bars = 0, down = false
    for (let mm = -180; mm <= 180; mm++) {
      const { footprint } = at(mm * .001)
      if (footprint > .30) { first ??= mm; last = mm }
      if (mm > 0 && !down && footprint > .8) bars++
      down = footprint > .8
    }
    assert(last - first >= 280 && last - first <= 310 && bars >= 3)
    assert(last > 500 * p.length && at(.164).lift > .003)
  }
  assert.throws(() => createGrounds({ walks: [{ points: [[0, 0], [1, 0]], tread: 'car' }] }), /tread/)
})

test('the shallow pool beside the boots bends and tapers at both ends', () => {
  const g = createSurfaces(groundPresets.leafMud)
  try {
    const { columns, rows, dx, x0, height, footprint, puddleLevel: water } = g.grid
    const levels = new Set(), widths = [], banks = []
    let deepest = 0, previous
    for (let j = 0; j < rows; j++) {
      const row = water.subarray(j * columns, (j + 1) * columns)
      const left = row.findIndex(Number.isFinite), right = row.findLastIndex(Number.isFinite)
      if (left < 0) continue
      if (previous) assert(previous.row === j - 1 && left <= previous.right && right >= previous.left)
      previous = { row: j, left, right }
      banks.push(x0 + left * dx)
      widths.push((right - left + 1) * dx)
      for (let i = left; i <= right; i++) {
        const k = j * columns + i
        assert(Number.isFinite(water[k]) && !footprint[k])
        deepest = Math.max(deepest, water[k] - height[k])
        levels.add(water[k])
      }
    }
    assert.equal(levels.size, 1)
    assert(deepest > .015 && deepest < .035)
    assert(Math.min(...banks) > .3 && Math.max(...banks) - Math.min(...banks) > .10)
    assert(Math.max(widths[0], widths.at(-1)) < .55 * Math.max(...widths))
  } finally { g.dispose() }
})

test('broad leaves emerge through wet soil while curled blades stay on the verge', () => {
  const g = createSurfaces(groundPresets.leafMud)
  try {
    let exposed = 0, buried = 0, curls = 0
    const kinds = new Set()
    const hit = {}
    g.group.traverse(mesh => {
      if (mesh.name !== 'grounds-litter') return
      const { position: p, leafState } = mesh.geometry.attributes
      assert.equal(leafState.count, p.count)
      for (let i = 0; i < p.count; i += 5) {
        const blade = leafState.getY(i)
        if (blade < 1 || blade > 3.5) continue
        kinds.add(Math.floor(blade))
        const x = p.getX(i), z = p.getZ(i)
        if (!g.grid.query(x, z, hit)) continue
        const height = p.getY(i) - hit.y
        if (Math.abs(x) < 1) {
          assert(leafState.getX(i) > .85)
          assert(height > -.006 && height < .007)
          if (height < -.0005) buried++
          if (height > .001) exposed++
        }
        if (height > .016) { assert(Math.abs(x) > 1.08); curls++ }
      }
    })
    assert(kinds.size >= 2 && buried > 100 && exposed > 100 && curls > 100)
    const mud = g.surfaceAt(0, 0), verge = g.surfaceAt(-1.85, 0)
    assert.equal(mud.kind, 'mud')
    assert.equal(verge.kind, 'grass')
    assert(mud.wet > verge.wet)
    assert(g.uniforms.gSoles.value.isTexture)
    let steps = 0, wetSteps = 0, rest = 0
    const { footprint, wetness } = g.grid
    for (let i = 0; i < footprint.length; i++) {
      if (footprint[i] > .4) { steps++; wetSteps += wetness[i] }
      else rest += wetness[i]
    }
    const pressedArea = steps * g.grid.dx * g.grid.dz
    assert(pressedArea > .05 && pressedArea < .10)
    assert(wetSteps / steps > rest / (footprint.length - steps) + .1)
  } finally { g.dispose() }
})

test('leaf drifts retain whole coloured blades when a camera limits the triangle count', () => {
  const g = createSurfaces(groundPresets.leafMud)
  try {
    const camera = new PerspectiveCamera()
    camera.position.set(.26, .49, 1.4)
    g.update(camera)
    const hues = new Set(), lengths = [], bins = new Uint16Array(8 * 12)
    let reduced = 0, pressed = 0
    const sole = groundPresets.leafMud.grounds.soles[1], hit = {}
    g.group.traverse(({ name, geometry }) => {
      if (name !== 'grounds-litter') return
      const { pieceEnds } = geometry.userData
      const { position: p, leafState, uv, color } = geometry.attributes
      const ids = geometry.index.array
      assert.equal(pieceEnds.at(-1), ids.length)
      // Check the visible leaf in the middle heel against the same
      // depressed triangles that support the walking surface.
      for (let i = 0; i < Math.min(ids.length, geometry.drawRange.count); i += 3) {
        const k = ids[i], x = p.getX(k), z = p.getZ(k)
        if (Math.hypot(x - sole.x + .10 * sole.u, z - sole.z + .10 * sole.v) > .035) continue
        if (leafState.getX(k) > .85 && leafState.getY(k) >= 1 &&
          Math.abs(p.getY(k) - g.grid.query(x, z, hit).y) < .003) pressed++
      }
      if (geometry.drawRange.count < ids.length) {
        assert(!geometry.drawRange.count || pieceEnds.includes(geometry.drawRange.count))
        reduced++
      }
      let start = 0
      for (const end of pieceEnds) {
        const id = ids[start], first = start
        start = end
        if (leafState.getY(id) < 1 || leafState.getY(id) > 3.5) continue
        // Normalise out the brightness variation on each folded sheet.
        hues.add(Math.round(100 * color.getY(id) / color.getX(id)))
        const x = Math.floor((p.getX(id) + 2) * 2), z = Math.floor((p.getZ(id) + 3) * 2)
        if (x >= 0 && x < 8 && z >= 0 && z < 12) bins[x + z * 8]++
        if (leafState.getY(id) !== 1) continue
        let heel, tip
        for (let j = first; j < end; j++) {
          if (uv.getX(ids[j]) === -.5) heel = ids[j]
          if (uv.getX(ids[j]) === .5) tip = ids[j]
        }
        lengths.push(Math.hypot(p.getX(tip) - p.getX(heel), p.getZ(tip) - p.getZ(heel)))
      }
    })
    assert(reduced > 0 && pressed > 5 && hues.size === 4)
    assert(Math.min(...bins) < 3 && Math.max(...bins) > 25)
    const ratio = Math.max(...lengths) / Math.min(...lengths)
    assert(ratio > 2.3 && ratio < 2.6)
  } finally { g.dispose() }
})

test('leaf pressure settles the same litter without moving the footing', () => {
  const samples = leafPressure => {
    const g = createSurfaces({
      layers: ['rammedEarth'], size: [1, 1],
      weather: { leafPressure, litter: .9, litterBed: 1, litterMix: [0, 0, 0, 1] },
    })
    try {
      const p = g.group.getObjectByName('grounds-litter').geometry.attributes.position
      let rise = 0
      const layout = []
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i), floor = g.at(x, z)
        layout.push(x, z, floor)
        if (floor != null) rise = Math.max(rise, p.getY(i) - floor)
      }
      return { layout, rise }
    } finally { g.dispose() }
  }
  const curled = samples(0), flat = samples(1)
  assert.deepEqual(flat.layout, curled.layout)
  assert(curled.rise > .012 && flat.rise < .008)
})

test('a changing grass strip sits above both worn meadow wheel beds', () => {
  const preset = groundPresets.meadowTrack
  const g = createSurfaces(preset)
  try {
    const turf = preset.layers[1].mask
    let median = 0, left = 0, right = 0
    const widths = []
    for (let j = 0; j < 100; j++) {
      const z = .054 * j - 2.7
      const middle = g.surfaceAt(0, z)
      if (middle.kind === 'grass') median++
      const a = g.surfaceAt(-.765, z), b = g.surfaceAt(.765, z)
      if (a.kind === 'earth' && a.height < middle.height - .014) left++
      if (b.kind === 'earth' && b.height < middle.height - .014) right++
      let width = 0
      for (let i = -30; i < 30; i++) if (turf(.02 * i, z) > .5) width += .02
      widths.push(width)
    }
    assert(median > 80 && left > 75 && right > 75)
    assert(Math.max(...widths) - Math.min(...widths) > .28)
    assert(g.uniforms.gThatch.value.isTexture)

    // Locate the centres from actual wheel pressure as the lane bends.
    const { x0, z0, columns, rows, dx, dz, rut } = g.grid
    for (let j = 4; j < rows - 4; j += 2) for (const sign of [-1, 1]) {
      const z = z0 + j * dz
      let sum = 0, weight = 0
      for (let i = 0; i < columns; i++) {
        const x = x0 + i * dx
        if (sign * x < 0) continue
        const pressure = rut[j * columns + i]
        sum += x * pressure
        weight += pressure
      }
      assert(weight > 0)
      const x = sum / weight, bed = g.surfaceAt(x, z)
      const shoulder = (g.surfaceAt(x - .37, z).height + g.surfaceAt(x + .37, z).height) / 2
      assert(bed.kind === 'earth' && bed.wet < .32)
      assert(shoulder - bed.height >= .05 && shoulder - bed.height <= .09)
    }
  } finally { g.dispose() }
})

test('chopped stems settle across bare ground and thin by quality', () => {
  const preset = groundPresets.meadowTrack
  const g = createSurfaces(preset)
  try {
    const camera = new PerspectiveCamera()
    camera.position.set(-.6, .49, 1.5)
    const cover = g.group.getObjectByName('grounds-soil-cover').geometry
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <aomap_fragment>' }
    g.mesh.material.onBeforeCompile(shader)
    const contacts = shader.uniforms.gritContact.value
    const high = contacts.image.data, shadows = []
    const ranges = ['low', 'medium', 'high'].map(level => {
      g.setQuality(level)
      g.update(camera)
      shadows.push(contacts.image.data.reduce((sum, value) => sum + value, 0))
      let triangles = 0
      g.group.traverseVisible(m => {
        if (!m.isMesh) return
        const geo = m.geometry
        const n = Math.min(geo.drawRange.count, geo.index?.count ?? geo.attributes.position.count)
        triangles += n / 3 * (geo.instanceCount ?? 1) * (m.castShadow ? 2 : 1)
      })
      assert(triangles <= 495000)
      return cover.drawRange.count
    })
    assert(shadows[0] < shadows[1] && shadows[1] < shadows[2])
    assert.equal(contacts.image.data, high)
    const p = cover.attributes.position
    const colour = cover.attributes.color
    assert(ranges[0] < ranges[1] && ranges[1] < ranges[2] && ranges[2] === p.count)
    let total = 0, bare = 0, along = 0, across = 0
    const hit = {}
    for (let i = ranges[0]; i < p.count; i += 21) {
      const x = p.getX(i), z = p.getZ(i)
      if (!g.grid.query(x, z, hit)) continue
      const rise = p.getY(i) - hit.y
      assert(rise > -.002 && rise < .021)
      assert(colour.getX(i) > 1.25 * colour.getY(i) && colour.getY(i) > 1.5 * colour.getZ(i))
      total++
      if (preset.layers[1].mask(x, z) < .5) bare++
      const dx = Math.abs(p.getX(i + 2) - x), dz = Math.abs(p.getZ(i + 2) - z)
      if (Math.max(dx, dz) > .021) {
        if (dx > dz) across++
        else along++
      }
    }
    assert(bare > total * .57 && across > 1.5 * along && along > 50)
  } finally { g.dispose() }
})

test('panel cuts meet at different angles and hold a continuous recess across the road', () => {
  const { layers, weather } = groundPresets.fieldPanels
  const { surface } = layers[0]
  function crossCuts(x) {
    const cuts = []
    let inGap = false
    for (let i = -600; i <= 1400; i++) {
      const z = i * .002
      const seam = weather.edge(x, z) < .002
      if (seam && !inGap) {
        assert(surface.depth(x, z) < -.015)
        cuts.push(z)
      }
      inGap = seam
    }
    return cuts
  }
  const a = crossCuts(-1.4), b = crossCuts(-.5), c = crossCuts(1), d = crossCuts(1.8)
  for (const cuts of [a, b, c, d]) assert.equal(cuts.length, 2)
  assert(b[0] > a[0] + .25 && d[0] < c[0] - .25)
  assert(a[1] - a[0] > b[1] - b[0] + .5)

  // Follow the long joint through the staggered ends, including T junctions.
  for (let i = -30; i <= 30; i++) {
    const z = i / 10
    let deepest = 0
    for (let j = -6; j <= 6; j++) {
      const x = .27 + .245 * z + j * .003
      deepest = Math.min(deepest, surface.depth(x, z))
    }
    assert(deepest < -.015)
  }
})

test('a fractured corner is lower underfoot and the joint beds retain moss and fines', () => {
  const preset = groundPresets.fieldPanels
  const g = createSurfaces(preset)
  try {
    const corner = g.surfaceAt(.90, 2.10), intact = g.surfaceAt(.90, 1.80)
    assert(corner.hard && corner.kind === 'stone' && corner.depth > -.002)
    assert(intact.height - corner.height > .018)
    assert(g.surfaceAt(.978, 2.10).depth < -.008)
    const { data, width, height } = g.uniforms.gDeposit.value.image
    let moss = 0, soil = 0, open = 0, outside = 0
    for (let j = 0; j < height; j += 4) {
      for (let i = 0; i < width; i += 4) {
        const k = 4 * (j * width + i)
        const x = ((i + .5) / width - .5) * preset.size[0]
        const z = ((j + .5) / height - .5) * preset.size[1]
        const d = preset.weather.edge(x, z)
        const growth = data[k]
        if (d < .018) {
          if (growth > .28) moss++
          if (data[k + 1] > .22) soil++
          if (growth < .1) open++
        } else if (d > .20 && growth > .20) outside++
      }
    }
    assert(moss > 100 && soil > 100 && open > 20 && outside < 10)
    assert(g.group.getObjectByName('grounds-moss').count > 0)
    assert(g.uniforms.gWashed.value.isTexture)
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <common>' }
    g.mesh.material.onBeforeCompile(shader)
    assert.match(shader.fragmentShader, /#define ROUND_LICHEN/)
    assert.match(shader.fragmentShader, /#define MOSS_JOINTS/)
  } finally { g.dispose() }
})
