// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { createDeformation } from '../src/reactive/index.js'
import { unpack } from '../examples/reactive/pack.js'
import { makeLoad, models } from '../examples/reactive/workshop.js'
import { bulge, cask, makeTracks, fieldOptions, pieces, skid, tyre, wheelbase } from '../examples/reactive/tracks.js'
import { chaseCamera } from '../examples/reactive/camera.js'
import { hollows, laneHeight } from '../examples/reactive/lane.js'
import { makeSimulation } from './simulation.js'
import { makeVehicle } from './vehicle.js'

test('the public demo has no human model, rig loader or articulated walk cycle', () => {
  const dir = new URL('../examples/reactive/', import.meta.url)
  for (const file of readdirSync(dir, { recursive: true })) {
    assert(!/figure|mannequin/i.test(file))
    if (!/\.(js|html|css)$/.test(file)) continue
    const source = readFileSync(new URL(file, dir), 'utf8')
    assert(!/makeFigure|mannequin|figure\.js|ground-rig|GLTFLoader|AnimationMixer|Walk_Loop|followFeet|restFeet|ankleTarget|outsole|\bgait\b/i.test(source), file)
  }
})

const packed = new Map()
function load(piece) {
  for (const name of models[piece]) if (!packed.has(name)) {
    const { buffer, byteOffset, length } = readFileSync(new URL(`../examples/reactive/models/${name}.bin`, import.meta.url))
    packed.set(name, unpack(buffer.slice(byteOffset, byteOffset + length)))
  }
  return makeLoad(piece, Object.fromEntries(models[piece].map(name => [name, packed.get(name)])))
}
function start(spec, quality = 'medium') {
  const ground = createDeformation(fieldOptions(spec, 815, quality)), body = load(spec.id), sim = makeTracks(ground, body)
  sim.reset()
  return { ground, body, sim, s: sim.state }
}
// Lowest visible vertex of one finish in a band across the track, compared
// to the bed below it.
function clearance(group, finish, ground, from, to) {
  const v = new Vector3()
  let low = Infinity, gap = 0
  for (const mesh of group.children) {
    if (mesh.name !== finish) continue
    const p = mesh.geometry.attributes.position
    for (let i = 0; i < p.count; i++) {
      if (p.getX(i) < from || p.getX(i) > to) continue
      v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld)
      const d = v.y - ground.surfaceAt(v.x, v.z).undisturbed
      if (d < low) { low = d; gap = v.y - ground.at(v.x, v.z) }
    }
  }
  return gap
}

test('the packed loads are complete, finite and light enough to send', () => {
  let bytes = 0
  const dir = new URL('../examples/reactive/models/', import.meta.url)
  for (const file of readdirSync(dir)) {
    const { buffer, byteOffset, length } = readFileSync(new URL(file, dir)), { meshes } = unpack(buffer.slice(byteOffset, byteOffset + length))
    bytes += length
    for (const { geometry: g } of meshes) {
      const { position, normal, color } = g.attributes, n = position.count
      assert(g.index.array.every(i => i < n) && position.array.every(Number.isFinite), file)
      assert(color.array.every(c => c >= 0 && c < 20), file)
      const v = new Vector3()
      for (let i = 0; i < n; i += 97) assert(Math.abs(v.fromBufferAttribute(normal, i).length() - 1) < 0.03, file)
    }
  }
  assert(bytes < 9e6, `${bytes} bytes`)
})

for (const spec of pieces.filter(p => p.id === 'cart' || p.id === 'axle')) test(`${spec.id}: every wheel stands in its rut and rolls by arc length`, () => {
  const { ground, body, sim, s } = start(spec, 'high')
  const turn = c => spec.id === 'cart' ? body.rigs[c.row ? 'front' : 'rear'] : body.rigs[c.x < 0 ? 'left' : 'right']
  let air = 0, bite = 0, slip = 0
  const before = s.contacts.map(c => ({ angle: turn(c).rotation.x, at: c.position.clone() }))
  for (let t = 0; t < 240; t++) {
    sim.tick()
    for (const [i, c] of s.contacts.entries()) {
      const wheel = turn(c), b = before[i]
      slip = Math.max(slip, Math.abs((wheel.rotation.x - b.angle) * c.radius - c.position.distanceTo(b.at)))
      b.angle = wheel.rotation.x; b.at.copy(c.position)
      if (t % 12) continue
      const half = spec.id === 'cart' ? 0.012 : 0.1, x = spec.id === 'cart' ? c.x : 0
      const gap = clearance(wheel, spec.id === 'cart' ? 'iron' : 'rubber', ground, x - half, x + half)
      air = Math.max(air, gap); bite = Math.max(bite, -gap)
    }
  }
  // A ridge between two lugs can be narrower than a cell, so rubber may bite deeper than iron.
  assert(air < 0.004, `gap ${air} m`)
  assert(bite < (spec.id === 'cart' ? 0.006 : 0.012), `overlap ${bite} m`)
  assert(slip < 0.0002, `slip ${slip} m`)
  ground.dispose()
})

test('the narrow iron tyres leave four wheels in two ruts and nothing beside them', () => {
  const { ground, sim, s } = start(pieces[0], 'high')
  for (let t = 0; t < 200; t++) sim.tick()
  for (let d = 1.6; d < 3.6; d += 0.1) {
    for (const x of [-wheelbase.offset, wheelbase.offset]) {
      assert(ground.surfaceAt(x, s.z + d).sinkDepth > 0.045)
      for (const side of [-0.16, 0.16]) assert(ground.surfaceAt(x + side, s.z + d).sinkDepth < 0.004)
    }
    assert(ground.surfaceAt(0, s.z + d).sinkDepth < 0.002)
  }
  ground.dispose()
})

test('the cask presses the curve of its staves into the mud', () => {
  const { ground, body, sim, s } = start(pieces[1], 'high')
  const middle = () => s.contacts[0].position.clone().lerp(s.contacts[1].position, 0.5)
  let slip = 0, rock = [0, 0], swing = [0, 0], pace = [9, 0]
  for (let t = 0; t < 200; t++) {
    const angle = body.rigs.roll.rotation.x, at = middle()
    sim.tick()
    slip = Math.max(slip, Math.abs((body.rigs.roll.rotation.x - angle) * cask.radius - middle().distanceTo(at)))
    const step = middle().distanceTo(at)
    pace = [Math.min(pace[0], step), Math.max(pace[1], step)]
    rock = [Math.min(rock[0], s.roll), Math.max(rock[1], s.roll)]
    swing = [Math.min(swing[0], s.drift), Math.max(swing[1], s.drift)]
  }
  assert(slip < 0.0002, `slip ${slip} m`)
  // The heavy side rocks the axis by a few degrees and varies the speed.
  assert(rock[1] - rock[0] > 0.03 && rock[1] - rock[0] < 0.09 && swing[1] - swing[0] > 0.04)
  assert(pace[1] / pace[0] > 1.15 && pace[1] / pace[0] < 1.5)
  const mean = x => { let sum = 0; for (let k = 0; k < 20; k++) sum += ground.surfaceAt(x, s.z + 0.5 + k * 0.1).sinkDepth; return sum / 20 }
  assert(Math.abs(mean(0) - pieces[1].sink) < 0.006)
  assert(mean(0) > mean(0.27) + 0.012 && mean(0.17) > mean(0.27) + 0.008 && mean(0.44) < 0.009)
  assert(Math.abs(mean(0.27) - (pieces[1].sink - cask.radius + bulge(0.27))) < 0.007)
  // Mud rises at the joints of the staves, once for each stave that passed.
  const row = Array.from({ length: 200 }, (_, k) => ground.surfaceAt(0, s.z + 0.35 + k * 0.01).sinkDepth)
  const ribs = row.filter((h, k) => k > 3 && k < 196 && h < Math.min(...row.slice(k - 3, k), ...row.slice(k + 1, k + 4)) && Math.max(...row.slice(k - 4, k + 5)) - h > 0.0025).length
  assert(Math.abs(ribs - 2 / (2 * Math.PI * cask.radius / cask.staves)) < 6, `${ribs} ribs`)
  ground.dispose()
})

test('the old ruts hold level water and leave the path of the cask even', () => {
  const { grade } = pieces[1], height = laneHeight(grade, 815), pools = hollows(-60, 20, grade, 815)
  assert(pools.length > 30)
  for (let z = -60; z < 20; z += 0.37) for (let x = -0.55; x <= 0.55; x += 0.11) assert(height(x, z) === z * grade)
  for (const p of pools) {
    let wet = 0, leak = 0
    for (let i = -40; i <= 40; i++) for (let j = -40; j <= 40; j++) {
      const x = p.x + i / 26 * p.b, z = p.z + j / 26 * p.a, r = p.reach(x, z), deep = p.level - height(x, z)
      if (r < 0.7 && deep > 0) wet = Math.max(wet, deep)
      if (r > 1.35 && r < 1.7 && deep > 0) leak = Math.max(leak, deep)
    }
    assert(wet > 0.03, `dry hollow at ${p.z}`)
    assert(leak === 0, `water ${leak} m above the rim at ${p.x}, ${p.z}`)
  }
})

test('the sledge lies flat on both runners and its rope stays taut on the turning drum', () => {
  for (const quality of ['low', 'medium', 'high']) {
    const { ground, body, sim, s } = start(pieces[2], quality), p = new Vector3()
    const { radius } = body.windlass
    let worst = 0, drift = 0, last
    for (let t = 0; t < 900 && !s.done; t++) {
      sim.tick()
      for (const c of s.contacts) for (let j = 0; j <= 10; j++) {
        p.set(c.x, 0, skid.back + 0.08 + (skid.flat - skid.back - 0.08) * j / 10).applyMatrix4(body.root.matrixWorld)
        worst = Math.max(worst, Math.abs(p.y - ground.at(p.x, p.z)))
      }
      if (last) drift = Math.max(drift, Math.abs((s.turn - last.turn) * radius - (s.rope - last.rope)))
      last = { turn: s.turn, rope: s.rope }
    }
    assert(s.done && s.speed === 0 && s.turn < 2 * Math.PI * body.windlass.turns)
    assert(worst < 0.008, `${quality} runner error ${worst} m`)
    assert(drift < 1e-9)
    ground.dispose()
  }
})

test('the lugs print a zigzag at their own pitch into wet sand', () => {
  const { ground, sim, s } = start(pieces[3], 'high')
  for (let t = 0; t < 200; t++) sim.tick()
  // One lug passes every 1/32 of a turn. Correlate the print with that pitch.
  const pitch = 2 * Math.PI / 49.5
  const strength = length => {
    let a = 0, b = 0, mean = 0
    const values = Array.from({ length: 400 }, (_, k) => ground.surfaceAt(tyre.offset + 0.07, s.z + 0.5 + k * 0.005).sinkDepth)
    for (const v of values) mean += v / values.length
    values.forEach((v, k) => { const t = 2 * Math.PI * k * 0.005 / length; a += (v - mean) * Math.cos(t); b += (v - mean) * Math.sin(t) })
    return Math.hypot(a, b) / 200
  }
  assert(strength(pitch) > 0.003)
  assert(strength(pitch) > 3 * strength(pitch * 1.3) && strength(pitch) > 3 * strength(pitch * 0.77))
  ground.dispose()
})

test('truck tread reaches the track and turns by the distance each axle end travels', () => {
  const ground = createDeformation({ ...fieldOptions({ ...pieces[3], grade: 0, relief: 0.055, depth: 0.074 }, 815, 'medium') })
  const truck = makeVehicle(), sim = makeSimulation(ground, null, truck)
  sim.reset('drive')
  const v = new Vector3(), last = truck.wheels.map(w => w.position.clone())
  let worst = 0, slip = 0
  for (let t = 0; t < 180; t++) {
    sim.tick({ move: 0.28 })
    for (const [i, w] of truck.wheels.entries()) {
      const p = w.hub.geometry.attributes.position
      const angle = w.travel / w.radius
      const tangent = v.set(0, Math.sin(angle), Math.cos(angle)).transformDirection(w.hub.matrixWorld)
      assert(tangent.dot(w.forward) > 0.99999)
      const distance = Math.hypot(w.position.x - last[i].x, w.position.z - last[i].z)
      slip = Math.max(slip, Math.abs(w.angularSpeed * w.radius / 60 - distance))
      last[i].copy(w.position)
      if (t % 4) continue
      let low = Infinity
      for (let j = 0; j < p.count; j++) {
        v.fromBufferAttribute(p, j)
        if (Math.abs(v.x) > 0.001) continue
        v.applyMatrix4(w.hub.matrixWorld)
        if (v.y < w.position.y + 0.01) low = Math.min(low, v.y - ground.at(v.x, v.z))
      }
      worst = Math.max(worst, Math.abs(low))
    }
  }
  assert(worst < 0.005, `tyre height error ${worst} m`)
  assert(slip < 0.0001, `slip ${slip} m`)
  ground.dispose()
})

test('a push speeds every load up, wears off and keeps its track joined', () => {
  for (const spec of pieces) {
    const { ground, sim, s } = start(spec)
    for (let i = 0; i < 60; i++) sim.tick()
    const calm = s.speed
    for (let i = 0; i < 5; i++) sim.push()
    let top = 0, step = 0
    for (let i = 0; i < 60; i++) { const z = s.z; sim.tick(); top = Math.max(top, s.speed); step = Math.max(step, z - s.z) }
    assert(top > calm + 0.3 && top < 2.9, spec.id + ' top ' + top)
    assert(step < 0.05)
    const x = { cart: wheelbase.offset, barrel: 0, sledge: skid.offset, axle: tyre.offset }[spec.id]
    for (let k = 0; k < 12; k++) assert(ground.surfaceAt(x, s.z + 0.15 + k * 0.05).sinkDepth > 0.01, spec.id + ' gap ' + k)
    if (!spec.run) { for (let i = 0; i < 500; i++) sim.tick(); assert(Math.abs(s.speed - spec.speed) < 0.01) }
    ground.dispose()
  }
})

test('looking around stays above the ground, in bounds, and returns by itself', () => {
  for (const spec of pieces) {
    const { ground, s } = start(spec), rig = chaseCamera(), p = rig.camera.position
    rig.resize(1920, 1080); rig.update(s, ground)
    const home = p.clone()
    for (const [a, b] of [[9, 9], [9, -9], [-9, 9], [-9, -9]]) {
      rig.look(a, b)
      for (let i = 0; i < 60; i++) { rig.glide(1 / 60, true); rig.update(s, ground); assert(p.y > ground.surfaceAt(p.x, p.z).undisturbed + 0.2) }
      assert(p.distanceTo(home) > 0.3)
    }
    let ticks = 0
    while (rig.glide(1 / 60, false) || ticks < 200) assert(ticks++ < 900)
    rig.update(s, ground)
    assert(p.distanceTo(home) < 1e-6)
    ground.dispose()
  }
})
