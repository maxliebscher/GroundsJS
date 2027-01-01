// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// An oak cask and the way it rolls. This file knows nothing about the page,
// the camera or the kind of ground: makeCask builds the model from packed
// meshes, rollCask moves it and reports the strips it presses into the bed.
import { Group, Mesh } from 'three'

const { PI, ceil, cos, exp, hypot, sin, sqrt } = Math
/** Metres. hoops are distances of the iron bands from the middle, proud is how far they stand out. */
export const cask = { radius: 0.35, offset: 0.17, head: 0.285, half: 0.475, hoops: [0.17, 0.35, 0.445], proud: 0.008, staves: 26 }
/** Radius of the cask at a distance from its middle, without the iron. */
export const bulge = x => cask.head + (cask.radius - cask.head) * (1 - (x / cask.half) ** 2)

/** data is the unpacked model with { meshes: [{ rig, mat, geometry }], pivots }, materials are found by name. */
export function makeCask(data, materials) {
  const root = new Group(), drum = new Group()
  root.name = 'cask'; drum.name = 'roll'
  drum.position.fromArray(data.pivots?.roll ?? [0, cask.radius, 0])
  root.add(drum)
  for (const { mat, geometry } of data.meshes) {
    const mesh = new Mesh(geometry, materials[mat])
    mesh.name = mat; mesh.castShadow = mesh.receiveShadow = true
    drum.add(mesh)
  }
  return { root, rigs: { fixed: root, roll: drum } }
}

// Mud wells up into the joint between two staves.
const pace = 2 * PI / cask.staves
export function joint(angle) {
  const a = angle / pace - 0.5, off = (a - Math.round(a)) * pace * cask.radius
  return 0.0075 * exp(-((off / 0.013) ** 2))
}

/**
 * Roll a cask towards -Z on a bed of any shape.
 * rest(x, z): height of the untouched bed. press(key, x, z, y, width, length):
 * push a flat strip down to height y; strips with the same key follow each other.
 * The lees have settled on one side. Once per turn this heavy side pulls the
 * cask down, speeds it up and rocks it on its curved belly, so the axis also
 * swings a little. All of it depends only on the distance, so a run repeats.
 */
export function rollCask({ root, rigs }, { rest, press = () => {}, sink = 0.046, grade = 0 }) {
  const slant = hypot(1, grade), long = cask.half ** 2 / (2 * (cask.radius - cask.head))
  const s = { x: 0, z: 0, side: 0, drift: 0, rock: 0, sink, travel: 0, turn: 0 }
  const ride = z => {
    const d = -z * slant, a = d / cask.radius
    return { side: 0.03 * sin(1.37 * d), drift: 0.03 * 1.37 * cos(1.37 * d) * slant,
      rock: 0.021 * sin(a + 0.7) + 0.012 * sin(0.43 * a + 2), sink: sink * (1 + 0.12 * sin(a - 0.9)) }
  }
  /** Speed factor of the heavy side at this place. */
  const surge = z => 1 + 0.13 * sin(-z * slant / cask.radius - 0.5)
  const slope = (x, z) => (rest(x + 0.3, z) - rest(x - 0.3, z)) / 0.6
  /** Press one cross section, lead metres ahead of the lowest line. */
  function line(key, z, r, turn, lead, offset, length, bands) {
    const lift = lead * lead / (2 * cask.radius), tilt = slope(r.side, z) + r.rock
    const low = rest(r.side, z) - r.sink + long * r.rock * r.rock / 2 + lift - grade * lead
    const gap = joint(PI - turn - lead / cask.radius), reach = sink * 1.12 + 0.02
    const strip = (name, u, up, width) => press(name, r.side + u, z + u * r.drift - lead + offset, low + tilt * u + grade * u * r.drift + up, width, length)
    for (let k = -8; k <= 8; k++) {
      const u = k * 0.05, up = cask.radius - bulge(u)
      if (up + lift < reach) strip(key + ':' + k, u, up + gap, 0.062)
    }
    // The iron stands proud of the staves and cuts its own unbroken line.
    if (bands) for (const [k, h] of cask.hoops.entries()) for (const sign of [-1, 1])
      strip(key + 'h' + sign * (k + 1), sign * h, cask.radius - bulge(h) - cask.proud - 0.008, 0.046)
  }
  /** Move to z. Pass fine for a bed close to the eye: it prints every stave. */
  function place(z, first = false, fine = true) {
    const r = ride(z), from = s.z, old = s.side, before = s.travel
    const step = first ? 0 : hypot(r.side - old, (z - from) * slant)
    s.travel = first ? 0 : before + step; s.turn = s.travel / cask.radius
    Object.assign(s, r, { z })
    const reach = sqrt(2 * cask.radius * sink)
    for (let i = 3; i >= 1; i--) line(i, z, r, s.turn, reach * i / 3, -0.02, 0.1, i === 1)
    const parts = first || !fine ? 1 : ceil(step / 0.012)
    for (let n = 1; n <= parts; n++) {
      const t = n / parts, at = first ? z : from + (z - from) * t
      line(0, at, ride(at), ((first ? 0 : before) + step * t) / cask.radius, 0, 0, fine ? 0.022 : 0.1, true)
    }
    const tilt = slope(r.side, z) + r.rock
    root.position.set(r.side, rest(r.side, z) - r.sink + long * r.rock * r.rock / 2, z)
    root.rotation.set(Math.atan(grade), PI - Math.atan(r.drift), -Math.atan(tilt), 'YXZ')
    rigs.roll.rotation.x = s.turn
  }
  return { state: s, place, surge }
}
