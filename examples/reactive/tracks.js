// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Move each load by its weight and press its own shape into the ground.
// Every piece runs downhill, towards -Z. Pose the rigid body on the bed
// first, then cut the profile of the part that touches.
import { Vector3 } from 'three'
import { bulge, cask } from './cask.js'
import { laneHeight } from './lane.js'

export { bulge, cask }

const { PI, abs, cos, exp, hypot, max, min, sin, sqrt } = Math
export const wheelbase = { rear: { radius: 0.52, z: -0.95 }, front: { radius: 0.42, z: 0.95 }, offset: 0.7, width: 0.07 }
export const skid = { offset: 0.38, width: 0.11, back: -0.95, flat: 0.66, tip: 0.94 }
export const tyre = { radius: 32 / 49.5, width: 0.3, offset: 0.62 }
export const pieces = [
  { id: 'cart', material: 'snow', title: 'Log wagon', hint: 'It rolls down the lane on four thin iron tyres.', invite: 'Click to give it a push, drag to look around.', speed: 0.95, depth: 0.21, sink: 0.072, grade: 0.095, relief: 0.045, behind: 2.6 },
  { id: 'barrel', material: 'mud', title: 'Oak barrel', hint: 'Its belly presses a trough, its hoops draw lines.', invite: 'Click to give it a push, drag to look around.', speed: 1.05, depth: 0.125, sink: 0.046, grade: 0.085, relief: 0.03, behind: 2.9 },
  { id: 'sledge', material: 'sand', title: 'Stone sledge', hint: 'A rope lets the stone down the dune, turn by turn.', invite: 'Click to pay out more rope, drag to look around.', speed: 0.55, depth: 0.15, sink: 0.05, grade: 0.33, relief: 0.02, start: 3.3, run: 4.9, behind: 2.8 },
  { id: 'axle', material: 'wetSand', title: 'Tractor axle', hint: 'Every lug leaves its own bar in the wet sand.', invite: 'Click to give it a push, drag to look around.', speed: 1.0, depth: 0.082, sink: 0.04, grade: 0.12, relief: 0.03, behind: 3.4 }
]
export function fieldOptions(piece, seed = 815, quality = 'high') {
  const { material, depth, grade, relief } = piece
  const bed = piece.id === 'barrel' ? laneHeight(grade, seed) : (x, z) => z * grade
  return { material, depth, seed, quality, relief, size: piece.id === 'barrel' ? 10 : 12,
    ...quality === 'high' && { resolution: 608 },
    height(x, z) {
      const bank = max(0, min(1, (abs(x) - 3.4) / 9))
      return bed(x, z) + bank * bank * (2.1 + 0.82 * sin(0.47 * x + 0.22 * z) + 0.66 * cos(0.83 * x - 0.29 * z))
    } }
}

export function makeTracks(ground, load) {
  const { piece, root, rigs } = load, spec = pieces.find(p => p.id === piece)
  const { depth, sink, grade } = spec, slant = sqrt(1 + grade * grade), lean = Math.atan(grade)
  const rows = piece === 'cart' ? [wheelbase.rear, wheelbase.front] : [{ radius: piece === 'axle' ? tyre.radius : cask.radius, z: 0 }]
  const offset = { cart: wheelbase.offset, barrel: cask.offset, sledge: skid.offset, axle: tyre.offset }[piece]
  // The body faces -Z, so its own X axis points to -X of the ground.
  const contacts = piece === 'sledge' ? [-offset, offset].map(x => ({ x, z: 0, position: new Vector3(), travel: 0 }))
    : rows.flatMap((row, i) => [-offset, offset].map(x => ({ x, z: row.z, radius: row.radius, row: i, position: new Vector3(), travel: 0, sink })))
  const s = { piece, contacts, origin: new Vector3(), forward: new Vector3(0, 0, -1), right: new Vector3(1, 0, 0),
    heading: 0, pitch: lean, roll: 0, x: 0, z: 0, speed: 0, push: 0, time: 0, distance: 0, sink, done: false }
  const sample = { normal: [0, 1, 0] }, v = new Vector3(), end = new Vector3()
  const rest = (x, z) => ground.surfaceAt(x, z, sample).undisturbed
  const last = new Map()
  /** Press a flat piece of a profile to height y. A sweep joins it to its last place. */
  function cut(key, x, z, y, width, length) {
    const need = rest(x, z) - y, from = last.get(key)
    if (need > 0.0005) ground.stamp({ kind: 'sledge', x, z, fromX: from?.[0], fromZ: from?.[1], dx: 0, dz: -1, width, length,
      pressure: need / (0.49 * depth * (1 + 0.08 * sample.compaction)) })
    last.set(key, [x, z])
  }
  /** Cut the chord of a wheel, leading into the fresh ground. */
  function disc(key, x, z, y, radius, width) {
    const reach = sqrt(2 * radius * sink), steps = 4
    for (let i = steps; i >= 0; i--) {
      const lead = reach * i / steps
      cut(key + i, x, z - lead - 0.035, y + lead * lead / (2 * radius), width, 0.11)
    }
  }
  function settle(c, first) {
    const before = first ? null : c.position.clone()
    c.position.set(-c.x, 0, s.z - c.z)
    return before
  }
  function advance(c, before) { if (before) c.travel += c.position.distanceTo(before) }

  function wheels(first) {
    for (const [i, c] of contacts.entries()) {
      const before = settle(c, first), { position: p } = c
      if (piece === 'cart') {
        disc(i + ':', p.x, p.z, rest(p.x, p.z) - sink - (c.row ? 0 : 0.005), c.radius, wheelbase.width)
        p.y = ground.at(p.x, p.z)
      } else {
        // The bars carry the wheel. Read the bed under several of them and
        // let the heavy axle average the grooves between.
        const from = before ?? p
        ground.stamp({ kind: 'tyre', x: p.x, z: p.z, fromX: from.x, fromZ: from.z, dx: 0, dz: -1, width: tyre.width, length: 0.32,
          pressure: 0.84, travel: c.travel + (before ? hypot(p.z - before.z, grade * (p.z - before.z)) : 0) })
        let low = 0, n = 0
        for (let k = -4; k <= 4; k++) for (const u of [-0.07, 0.07]) { low = max(low, ground.surfaceAt(p.x + u, p.z + k * 0.014, sample).sinkDepth); n++ }
        c.sink = first ? low : c.sink + (low - c.sink) * 0.06
        p.y = rest(p.x, p.z) - c.sink
      }
      advance(c, before)
    }
    const [a, b, c, d] = contacts, roll = (l, r) => Math.atan2(r.position.y - l.position.y, 2 * offset * cos(lean))
    if (piece === 'cart') {
      const back = (a.position.y + b.position.y) / 2, front = (c.position.y + d.position.y) / 2
      s.pitch = Math.atan2(back - front, c.z - a.z); s.roll = roll(a, b)
      root.position.set(0, (back + front) / 2, s.z)
      root.rotation.set(s.pitch, PI, s.roll, 'YXZ')
      rigs.steer.rotation.z = roll(c, d) - s.roll
      rigs.rear.rotation.x = (a.travel + b.travel) / (2 * wheelbase.rear.radius)
      rigs.front.rotation.x = (c.travel + d.travel) / (2 * wheelbase.front.radius)
    } else {
      s.roll = roll(a, b)
      root.position.copy(a.position).lerp(b.position, 0.5)
      root.rotation.set(s.pitch, PI, s.roll, 'YXZ')
      rigs.left.rotation.x = a.travel / tyre.radius; rigs.right.rotation.x = b.travel / tyre.radius
    }
  }
  function belly(first) {
    const mid = rest(0, s.z) - sink, tilt = (rest(0.3, s.z) - rest(-0.3, s.z)) / 0.6, before = contacts.map(c => settle(c, first))
    const reach = sqrt(2 * cask.radius * sink)
    for (let i = 3; i >= 0; i--) {
      const lead = reach * i / 3, lift = lead * lead / (2 * cask.radius)
      for (let k = -8; k <= 8; k++) {
        const x = k * 0.05, up = cask.radius - bulge(x) + lift
        if (up < sink + 0.01) cut(i + ':' + k, x, s.z - lead - 0.02, mid + tilt * x + up - grade * lead, 0.062, 0.1)
      }
      // The iron stands proud of the staves and cuts its own line.
      if (i < 2) for (const [k, h] of cask.hoops.entries()) for (const sign of [-1, 1]) {
        const x = sign * h
        cut(i + 'h' + sign * (k + 1), x, s.z - lead - 0.02, mid + tilt * x + cask.radius - bulge(x) - cask.proud - 0.003 + lift - grade * lead, 0.046, 0.1)
      }
    }
    for (const c of contacts) { c.position.y = mid + tilt * c.position.x; advance(c, before[contacts.indexOf(c)]) }
    s.roll = -Math.atan(tilt)
    root.position.set(0, mid, s.z); root.rotation.set(s.pitch, PI, s.roll, 'YXZ')
    rigs.roll.rotation.x = (contacts[0].travel + contacts[1].travel) / (2 * cask.radius)
  }
  function runners(first) {
    // One plane through both runners, from the ground they lie on.
    let sum = 0, along = 0, across = 0, zz = 0, n = 0
    for (const x of [-offset, offset]) for (let k = 0; k <= 8; k++) {
      const z = skid.back + (skid.flat - skid.back) * k / 8, mid = z - (skid.back + skid.flat) / 2, y = rest(-x, s.z - z)
      sum += y; along += y * mid; across += y * Math.sign(x); zz += mid * mid; n++
    }
    const centre = sum / n - sink, slope = along / zz, tilt = across / n / offset, middle = (skid.back + skid.flat) / 2
    const plane = (x, z) => centre + slope * (z - middle) + tilt * x
    for (const c of contacts) {
      const before = settle(c, first), { position: p } = c
      for (let k = 0; k < 11; k++) {
        const z = skid.back + 0.06 + (skid.flat - skid.back - 0.06) * k / 10
        cut(c.x + ':' + k, p.x, s.z - z, plane(c.x, z), skid.width, 0.2)
      }
      // The rising nose takes up the load ahead of the flat.
      for (let k = 1; k <= 3; k++) { const z = skid.flat + 0.085 * k; cut(c.x + 'n' + k, p.x, s.z - z, plane(c.x, z) + 1.45 * (0.085 * k) ** 2, skid.width, 0.12) }
      p.y = plane(c.x, 0); advance(c, before)
    }
    s.pitch = -Math.atan(slope); s.roll = Math.atan(tilt)
    root.position.set(0, plane(0, 0), s.z); root.rotation.set(s.pitch, PI, s.roll, 'YXZ')
    root.updateMatrixWorld(true)
    lower()
  }
  /** Turn the drum by the rope it has paid out. */
  function lower() {
    const { station, windlass, rope, eye } = load, { radius, height, wrap, turns, coils } = windlass
    station.updateMatrixWorld(true)
    station.worldToLocal(end.fromArray(eye).applyMatrix4(root.matrixWorld))
    const dy = end.y - height, span = hypot(dy, end.z), paid = sqrt(span * span - radius * radius)
    // Tangent from the lower side of the drum to the shackle.
    const a = Math.atan2(dy, end.z) + Math.asin(radius / span)
    s.rope = paid; s.turn = (paid - s.first) / radius
    windlass.rigs.drum.rotation.x = -s.turn - a
    const left = 1 - s.turn / (2 * PI * turns), pitch = 0.56
    wrap.geometry.setDrawRange(0, max(0, Math.floor(coils * left / 3) * 3))
    v.set(-pitch * (1 - left), height - radius * cos(a), radius * sin(a))
    rope.stretch(end, v)
  }
  function pose(d, first) {
    s.distance = d; s.z = -d / slant
    // Most of the fine window lies behind the load, where the track is.
    ground.move(0, s.z + spec.behind)
    if (piece === 'sledge') runners(first)
    else if (piece === 'barrel') belly(first)
    else wheels(first)
    s.origin.copy(root.position)
    root.updateMatrixWorld(true)
  }
  function reset(mode, history = true) {
    ground.clear(); last.clear(); s.time = 0; s.done = false; s.push = 0; s.speed = spec.run ? 0 : spec.speed
    for (const c of contacts) { c.travel = 0; c.sink = sink }
    if (load.station) {
      // Stand the windlass on the crest line, leaning with the dune.
      load.station.position.set(0, rest(0, 0) - 0.06, 0); load.station.rotation.set(lean, PI, 0, 'YXZ')
      s.first = 0.9
    }
    // Lay the track as far back as the ground can show it, so it fades in
    // the distance. Beyond the fine window larger steps are enough.
    const start = spec.start ?? 0, back = history ? piece === 'sledge' ? start - 1.9 : 1.43 * ground.size + spec.behind + 0.3 : 0
    let d = start - back
    pose(d, true)
    while (d < start) { d = min(start, d + (start - d > 9.5 ? 0.25 : 0.1)); pose(d, false) }
  }
  function tick() {
    s.time += 1 / 60
    ground.step()
    // A shove wears off within a few seconds.
    s.push = s.push > 0.002 ? s.push * exp(-1 / 75) : 0
    if (spec.run) {
      // The brake opens gently and closes before the end of the run.
      const left = spec.start + spec.run - s.distance, want = min(spec.speed + s.push, sqrt(max(0, left) * 0.5))
      s.speed += (want - s.speed) * (1 - exp(-1 / 20))
      if (left < 0.004) { s.speed = 0; s.done = true; return }
    } else s.speed += (spec.speed + s.push - s.speed) * (1 - exp(-1 / 7))
    pose(s.distance + s.speed / 60, false)
  }
  /** Shove a rolling load, or release the brake of the windlass. */
  function push() { s.push = min(1.7, s.push + 1.1) }
  return { state: s, reset, tick, push, change: reset }
}
