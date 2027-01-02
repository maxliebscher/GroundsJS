// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { Vector3 } from 'three'

const dt = 1 / 60, up = new Vector3(0, 1, 0)
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const mix = (a, b, t) => a + (b - a) * t
const sample = () => ({ normal: [0, 1, 0] })
// Changed: the retained point-load API is numerical only. No articulated
// model, animation cycle or limb trajectories are needed to sample a bed.
function contact(side) {
  return { side, pos: new Vector3(), anchor: new Vector3(), planted: true, sink: 0 }
}
function project(hit, mark) {
  mark.x = hit.position.x; mark.z = hit.position.z
  mark.dx = hit.forward.x; mark.dz = hit.forward.z
  if (hit.from) { mark.fromX = hit.from.x; mark.fromZ = hit.from.z }
}
function place(hit, surface) { hit.position.y = surface.height }

export function makeSimulation(ground, probe, vehicle, contacts, effects, play = () => {}) {
  const port = contacts?.createGroundContacts({ ground, project, place })
  const s = {
    x: 0, z: 0, speed: 0, steer: 0, heading: 0, forward: new Vector3(0, 0, -1), right: new Vector3(1, 0, 0),
    feet: [contact(-1), contact(1)], origin: new Vector3(), motion: 'idle', posture: 'stand', drive: false,
    time: 0, phase: 0, ik: true, pitch: 0, air: 0, landing: 0, sink: 0, grip: 0, distance: 0,
    steps: 0, light: 1, maxError: 0, maxDrift: 0, maxSink: 0, roll: 0, driftSamples: 0
  }
  const hit = {
    id: 0, kind: 'foot', side: 1, speed: 0, time: 0, age: 0, landing: false, impact: 0, hard: false, submerged: false,
    tyre: false, drag: false, changed: false, pressure: 1, width: 0, length: 0, slip: 0, travel: 0,
    position: new Vector3(), up, right: new Vector3(), forward: new Vector3(), from: null
  }
  const mark = {}, point = sample(), here = sample(), lastBody = new Vector3(), tmp = new Vector3()
  const slopeAt = sample()
  const chassisNormal = new Vector3(), alongRoad = new Vector3(), crossRoad = new Vector3()
  const dune = ground.material === 'sand' || ground.material === 'wetSand'
  let serial = 0, down = false, spin = false, previous = false, interval = 0
  const wheels = contacts?.tyreStream({
    capacity: 4, sample: port.sample,
    onRoll(roll) {
      // The contact frame follows the slope. Gravity still points down.
      roll.up.copy(up); roll.forward.projectOnPlane(up).normalize()
      roll.right.crossVectors(roll.forward, up)
      effects.wheel(roll, s.light, dt)
      if (roll.id === 3) play(roll)
    }
  })

  function press(kind, pos, forward, from, width, length, pressure, impact, side, drag, slip = 0, travel = 0) {
    hit.id = ++serial; hit.kind = kind; hit.tyre = kind === 'tyre'; hit.side = side; hit.drag = drag
    hit.width = width; hit.length = length; hit.time = s.time; hit.speed = Math.abs(s.speed)
    hit.impact = impact; hit.landing = impact >= 1; hit.travel = travel; hit.slip = slip
    hit.position.copy(pos); hit.forward.copy(forward); hit.right.crossVectors(forward, up); hit.from = from
    hit.pressure = pressure
    if (port) {
      port.sample(hit)
      hit.changed = port.press(hit)
    } else {
      mark.fromX = mark.fromZ = undefined
      project(hit, mark)
      mark.kind = kind; mark.width = width; mark.length = length; mark.side = side
      mark.drag = drag; mark.pressure = pressure; mark.impact = impact; mark.slip = slip; mark.travel = travel
      hit.changed = ground.stamp(mark)
      ground.surfaceAt(pos.x, pos.z, point)
      hit.position.y = point.height; hit.sinkDepth = point.sinkDepth
    }
    return hit
  }
  function axes() {
    const x = Math.sin(s.heading), z = -Math.cos(s.heading)
    s.forward.set(x, 0, z); s.right.set(-z, 0, x)
  }
  function locate(p, side, lead) {
    return p.set(s.x, 0, s.z).addScaledVector(s.right, side).addScaledVector(s.forward, lead)
  }
  function incline(p, v, r, tolerance) {
    const x = v.x * r, z = v.z * r
    const a = ground.surfaceAt(p.x - x, p.z - z, slopeAt)
    const raw = a.undisturbed, height = a.height
    const b = ground.surfaceAt(p.x + x, p.z + z, slopeAt)
    const slope = (raw - b.undisturbed) / (2 * r)
    return clamp((height - b.height) / (2 * r), slope - tolerance, slope + tolerance)
  }
  // The original headless modes still accept discrete pressure samples,
  // broad swept contacts, and a no-contact interval followed by an impact.
  function stamp(c, lead, impact) {
    locate(c.pos, c.side * 0.113, lead)
    if (ground.surfaceAt(c.pos.x, c.pos.z, point).compaction > 0.12) locate(c.pos, c.side * 0.074, lead)
    c.anchor.copy(c.pos); c.planted = true
    press('foot', c.pos, s.forward, null, 0.158, 0.319, 1, impact, c.side, false)
  }
  function samplePair(reset, angular = 0) {
    const moving = Math.abs(s.speed) > 0.02 || Math.abs(angular) > 0.0001
    if (reset) {
      stamp(s.feet[0], 0.118, 0.35); stamp(s.feet[1], -0.114, 0.35); interval = 0
    } else if (s.landing <= 0 && moving) {
      interval += Math.max(Math.abs(s.speed) * dt, Math.abs(angular) * 0.6)
      if (interval >= 0.29) {
        interval -= 0.29
        stamp(s.feet[s.steps++ % 2], 0.18 * Math.sign(s.speed), 0.52)
      }
    }
    s.ik = true; s.grip = s.sink = 0
    for (const c of s.feet) {
      const p = c.pos
      ground.surfaceAt(p.x, p.z, point)
      p.y = point.height; c.sink = point.sinkDepth
      s.sink += c.sink / 2; s.grip += point.grip / 2
      s.maxDrift = Math.max(s.maxDrift, Math.hypot(p.x - c.anchor.x, p.z - c.anchor.z))
      s.driftSamples++
    }
    s.maxSink = Math.max(s.maxSink, s.sink)
    s.origin.set(s.x, (s.feet[0].pos.y + s.feet[1].pos.y) / 2, s.z)
    s.motion = s.landing > 0 ? 'land' : s.posture === 'crouch' ? (moving ? 'sneak' : 'crouch') : moving ? (Math.abs(s.speed) > 2 ? 'run' : 'walk') : 'idle'
    s.landing = Math.max(0, s.landing - dt)
  }
  function sweep(slide) {
    locate(tmp, 0, slide ? 0.135 : -0.24)
    press('body', tmp, s.forward, previous ? lastBody : null, slide ? 0.52 : 0.68, slide ? 1.43 : 1.98, 0.94, 0.29, 1, false)
    lastBody.copy(tmp); previous = true
    ground.surfaceAt(s.x, s.z, point)
    s.sink = point.sinkDepth; s.grip = point.grip; s.maxSink = Math.max(s.maxSink, s.sink)
    s.origin.set(s.x, point.height, s.z); s.ik = false
    s.motion = slide ? 'slide' : Math.abs(s.speed) > 0.015 ? 'crawl' : 'prone'
  }
  function drive(snap) {
    let sink = 0, grip = 0
    // Project the wheelbase onto the grade instead of stretching it
    // horizontally. The tyre on the inside of a turn travels less.
    tmp.set(s.x, 0, s.z)
    const pitch = incline(tmp, s.forward, 1.025, 0), roll = incline(tmp, s.right, 0.784, 0)
    chassisNormal.copy(up).addScaledVector(s.forward, pitch).addScaledVector(s.right, roll).normalize()
    alongRoad.copy(s.forward).addScaledVector(up, -pitch).normalize()
    crossRoad.crossVectors(alongRoad, chassisNormal).normalize()
    for (let i = 0; i < 4; i++) {
      const w = vehicle.wheels[i], tangent = Math.tan(s.steer)
      const angle = s.heading + (w.front ? Math.atan2(2.05 * tangent, 2.05 - w.side * tangent) : 0)
      w.forward.set(Math.sin(angle), 0, -Math.cos(angle)); w.axle.crossVectors(w.forward, up)
      const p = w.position, oldX = p.x, oldZ = p.z
      p.copy(tmp).addScaledVector(crossRoad, w.side).addScaledVector(alongRoad, w.longitudinal)
      const grade = incline(p, w.forward, 0.34, 0), bank = incline(p, w.axle, 0.23, 0)
      w.up.copy(up).addScaledVector(w.forward, grade).addScaledVector(w.axle, bank).normalize()
      w.forward.addScaledVector(up, -grade).normalize(); w.axle.crossVectors(w.forward, w.up).normalize()
      const x = p.x - oldX, z = p.z - oldZ, y = -(w.up.x * x + w.up.z * z) / w.up.y
      const path = snap ? 0 : Math.sign(s.speed) * Math.hypot(x, y, z)
      const rolling = spin && !w.front ? 7.9 * dt : path
      w.angularSpeed = rolling / (w.radius * dt)
      w.travel += rolling
      const slip = Math.abs(rolling - path)
      const distance = Math.hypot(p.x - w.stamp.x, p.z - w.stamp.z)
      if (snap || distance > 0.033 || slip > 0.001) {
        press('tyre', p, w.forward, snap ? null : w.stamp, w.width, 0.275, 0.91, 0.07, 1, false, slip, w.travel)
        w.stamp.copy(p)
      }
      ground.surfaceAt(p.x, p.z, point)
      p.y = point.height; w.center.copy(p).addScaledVector(w.up, w.radius)
      sink += point.sinkDepth; grip += point.grip
    }
    wheels?.update(vehicle, s, dt, s.time)
    s.sink = sink / 4; s.grip = grip / 4; s.maxSink = Math.max(s.maxSink, s.sink)
    vehicle.pose(s, ground); s.ik = false; s.motion = 'drive'; s.phase = (s.time / 1.667) % 1
  }
  function change(posture, snap = false) {
    if (s.air > 0 || !['stand', 'crouch', 'prone', 'slide', 'drive'].includes(posture)) return
    if (posture === 'slide' && !dune) posture = 'prone'
    if (s.drive !== (posture === 'drive')) { s.speed = 0; s.steer = 0; wheels?.reset() }
    s.posture = posture; s.drive = vehicle.root.visible = posture === 'drive'
    s.landing = s.pitch = s.roll = 0; previous = false
    if (s.drive) { for (const w of vehicle.wheels) w.travel = 0; drive(true) }
    else if (posture === 'prone' || posture === 'slide') { s.speed = posture === 'slide' ? 1.2 : 0; sweep(posture === 'slide') }
    else samplePair(true)
    probe?.pose?.(s, dt, snap)
  }
  function reset(posture = 'stand', history = true) {
    ground.clear(); ground.move(0, 0); effects?.clear(); wheels?.reset()
    s.x = s.z = s.speed = s.steer = s.heading = s.time = s.distance = s.air = s.landing = 0
    s.steps = s.maxError = s.maxDrift = s.maxSink = s.driftSamples = serial = 0
    s.drive = spin = down = false; axes()
    if (history && posture !== 'drive') {
      for (let i = 10; i > 0; i--) ground.stamp({ x: i % 2 ? -0.115 : 0.115, z: i * 0.48 })
    }
    change(['stand', 'crouch', 'prone', 'slide', 'drive'].includes(posture) ? posture : 'stand', true)
  }

  function tick(input = {}) {
    s.time += dt
    const turn = clamp(input.turn ?? 0, -1, 1), throttle = clamp(input.move ?? 0, -1, 1)
    const prone = s.posture === 'prone', slide = s.posture === 'slide', crouch = s.posture === 'crouch'
    const run = !!input.run && !prone && !crouch && !s.drive
    ground.surfaceAt(s.x, s.z, here)
    const resistance = here.resistance
    spin = s.drive && !!input.spin && throttle > 0
    const top = s.drive ? 10.4 : prone ? 0.62 : crouch ? 1.04 : run ? 3.65 : 1.67
    const target = spin ? 0 : top * throttle * (1 - resistance * (s.drive ? 0.21 : 0.32))
    if (slide) {
      const gradient = (ground.at(s.x - s.forward.x * 0.83, s.z - s.forward.z * 0.83) -
        ground.at(s.x + s.forward.x * 0.83, s.z + s.forward.z * 0.83)) / 1.66
      s.speed = clamp(s.speed + dt * (9.81 * (gradient - s.grip * 0.33) - 0.079 * s.speed * s.speed + throttle), 0, 6.4)
    } else if (s.air <= 0) {
      const accel = s.drive ? (spin || throttle === 0 ? 9.5 : 5.9) : 11
      const velocity = s.landing > 0.21 ? 0 : target
      s.speed += clamp(velocity - s.speed, -accel * dt, accel * dt)
    }
    s.steer = mix(s.steer, turn * 0.48, 0.14)
    const steering = s.drive ? Math.atan(0.5 * Math.tan(s.steer)) : 0
    const angular = s.drive ? 2 * Math.sin(steering) * s.speed * dt / 2.05 : turn * dt * (slide ? 0.9 : 2.24)
    s.heading += angular; axes()
    const heading = s.heading + steering - (s.drive ? angular * 0.5 : 0)
    s.x += Math.sin(heading) * s.speed * dt; s.z -= Math.cos(heading) * s.speed * dt
    s.distance += Math.abs(s.speed) * dt
    ground.move(s.x, s.z); ground.step(dt)
    s.ik = true; s.pitch = 0
    if (s.drive) drive(false)
    else if (prone || slide) sweep(slide)
    else {
      if (input.jump && !down && !s.air && !s.landing) {
        s.air = 0.74
        for (const c of s.feet) c.planted = false
      }
      if (s.air > 0) {
        s.air -= dt; s.sink = s.grip = 0; s.ik = false
        s.motion = s.air > 0.42 ? 'jump' : 'air'
        s.origin.set(s.x, here.undisturbed + 4.905 * s.air * (0.74 - s.air), s.z)
        if (s.air <= 0) {
          s.air = 0; s.landing = 0.34; s.steps += 2; s.speed *= 0.3
          samplePair(true)
        }
      } else samplePair(false, angular)
    }
    down = !!input.jump
    effects?.update(dt); probe?.pose?.(s, dt, false)
    s.maxError = Math.max(s.maxError, probe?.metrics?.error ?? 0)
  }
  return { state: s, tick, change, reset }
}
