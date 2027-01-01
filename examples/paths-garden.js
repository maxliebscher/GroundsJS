// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { smooth, swellNoise as noise } from '../src/surfaces/base.js'
import { bankGeometry, TIERS } from './study-scene.js'

// Survey the undisturbed strip first. Build the banks after laying the road
// so the turf can roll up to its shoulder without filling the gutter.
export function pathBank(layout, quality) {
  const scale = layout.court ? 1.4 : 1
  const grid = Math.round(TIERS[quality].grid * scale)
  function elevation(x, z) {
    const d = layout.verge(x, z)
    const toe = layout.court ? .007 + .015 * smooth(4.5, 5.3, x) : -.008
    const fold = noise(x * .44, z * .44, 50)
    const grit = noise(x * 2.6, z * 2.6, 51)
    return toe + smooth(.08, 1.55, d) * (.055 + .23 * fold + .064 * grit)
      + smooth(1.7, 11.5, d) * (.5 + 2.4 * noise(x * .13, z * .13, 74))
  }
  return bankGeometry(12 * scale, grid, elevation, [0x495426, 0x879048])
}

function fence(layout, bank, put) {
  // Choose the same physical side on the two oppositely surveyed approaches.
  const [south, , north] = layout.paths
  const run = (road, side) => road.plan.road.sections.filter((row, i) => i % 11 === 0)
    .map(({ center: c, across: n }) => [c.x + side * n.x * 3.28, c.z + side * n.z * 3.28])
  const posts = [...run(south, 1).reverse(), [-3.28, 1.9], [-3.28, 0], [-3.28, -1.9], ...run(north, -1)]
  let last
  for (const [x, z] of posts) {
    const y = bank.height(x, z)
    put(0, x, y + .41, z, .112, 1.16, .11, 0x65523b, .09 * Math.sin(z * 3), .034 * Math.sin(x + z))
    if (last) {
      const [a, b, h] = last
      const len = Math.hypot(x - a, z - b)
      for (const rail of [.37, .82]) {
        put(0, (a + x) / 2, (h + y) / 2 + rail, (b + z) / 2, Math.hypot(len, y - h) + .035, .093, .065,
          0x8c7151, Math.atan2(b - z, x - a), Math.atan2(y - h, len))
      }
    }
    last = [x, z, y]
  }
}

function enclose({ at, length, width, yaw, y }, put, shrub, random) {
  function block(x, z, h, w, rise, d, colour, lean = 0) {
    const [u, v] = at(x, z)
    put(0, u, y + h, v, w, rise, d, colour, yaw, lean)
  }
  const stones = [0x968675, 0xb4a38d, 0x786c5e, 0xb9ac94]
  const tone = () => stones[Math.floor(random() * stones.length)]
  // Stagger the joints, recess the bedding and tie the corners with piers.
  for (const sign of [-1, 1]) {
    const z = sign * (width / 2 + .14)
    block(length / 2, z, .09, length, .61, .21, 0x655b49)
    for (let row = 0; row < 5; row++) {
      const n = row === 4 ? 9 : 11 + row % 2, step = length / n
      for (let i = 0; i < n; i++) block((i + .5) * step, z, -.084 + row * .14,
        step - .009, .134, row === 4 ? .35 : .268 + .025 * random(), tone())
    }
    for (const x of [0, length]) {
      block(x, z, .31, .414, 1.02, .414, 0xab9d85)
      block(x, z, .85, .49, .10, .49, 0xc3b39a)
      block(x, z, .925, .38, .06, .38, 0x897d6a)
    }
    for (let j = 0; j < 11; j++) shrub(...at(.3 + j * .52, z + sign * .43), .62 + .4 * random())
  }
  for (let j = 0; j < 14; j++) shrub(...at(length + .58, -2.63 + j * .4), .85 + .66 * random())
  // A 1.8 metre timber bench on iron runners at the far end of the medallion.
  const seat = length - .58
  for (const side of [-.69, .69]) {
    for (const x of [-.18, .18]) block(seat + x, side, .205, .054, .41, .059, 0x363a36)
    block(seat, side, .393, .54, .06, .056, 0x353934)
    block(seat + .28, side, .63, .055, .51, .046, 0x313735, -.18)
  }
  for (let j = 0; j < 5; j++) block(seat - .19 + .094 * j, 0, .45, .083, .046, 1.86, 0x926438)
  for (let j = 0; j < 3; j++) block(seat + .224 + .025 * j, 0, .591 + j * .122, .036, .107, 1.86, 0xa97743, -.18)
}

export function gardens(layout, quality, plant) {
  const bank = pathBank(layout, quality)
  const { put, shrub, grove, finish, random } = plant({ bank, quality, seed: 1951 })
  const { density } = TIERS[quality]
  if (layout.court) {
    fence(layout, bank, put)
    enclose(layout.court, put, shrub, random)
    for (const side of [-1, 1]) for (let i = 1; i < layout.garden.length; i += 2) {
      const { center: c, across: n } = layout.garden[i]
      const x = c.x + n.x * side * 1.51, z = c.z + n.z * side * 1.51
      if (random() > .25) shrub(x, z, .44 + random() * .58)
      // Loose drifts of pale flower heads along the flagstones.
      const tone = i % 3 ? 0xeee2b8 : 0xa29ac4
      for (let j = 0; j < 9 * density; j++) {
        const u = x + (random() - .5) * .5, v = z - .36 * side + (random() - .5) * .26
        if (layout.verge(u, v) < .04) continue
        const base = bank.height(u, v), h = .14 + .26 * random()
        put(3, u, base, v, .082, h, .09, 0x566628, j)
        put(1, u, base + h / 2, v, .0027, h, .0027, 0x677436)
        put(2, u, base + h, v, .023, .017, .024, tone, h * 42)
      }
    }
  }
  const planted = []
  function plantTree(x, z, size) {
    if (layout.verge(x, z) < .48 || planted.some(([u, v]) => Math.hypot(x - u, z - v) < 2.3)) return
    grove(x, z, size)
    planted.push([x, z])
    for (let i = 0; i < 4; i++) {
      const u = x + .62 * Math.cos(i * 2), v = z + .59 * Math.sin(i * 2)
      if (layout.verge(u, v) > .34) shrub(u, v, .55 + random() * .64)
    }
  }
  for (const [x, z] of [[-4.1, 5.3], [-3.87, .4], [3.7, -4.7], [5.54, 6.8], [-1.25, 12.4],
    [6.8, -4.3], [10.8, 3.35], [15.3, -5.27], [18.68, 1.87], [-4.6, -7.3]]) plantTree(x, z, .96 + random() * .5)
  for (let j = 0; j < 41 * density; j++) {
    plantTree(34 * random() - 13, random() * 36 - 18, .79 + .87 * random())
  }
  // Grow only on the land side of each surveyed footprint.
  for (let j = 0; j < 10800 * density; j++) {
    const x = 30 * random() - 10, z = random() * 32 - 16, d = layout.verge(x, z)
    if (d < .024 || d > 3.3) continue
    const patch = noise(x * .97, z * .97, 427)
    const y = bank.height(x, z), r = random()
    if (r > .94 && d > .62 && patch > .54) shrub(x, z, .42 + .79 * random())
    if (r < .095) {
      const w = .016 + .122 * random() ** 3
      put(2, x, y, z, w, w * .51, w * .83, 0x817359, z * 3)
    } else {
      const h = (.058 + random() ** 2 * .31) * (.47 + patch)
      put(3, x, y, z, .69 * h, h, .69 * h, patch > .56 ? 0x798442 : 0x9e9953, 10 * r)
    }
  }
  return finish()
}
