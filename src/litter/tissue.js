// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// A small, mip-filtered field per kind. There is no illumination in these
// channels. Orientation and light response come from each deformed surface.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter } from 'three'
import { species, ribPairs, widthAt } from './leaves.js'

const side = 256, stride = side * 3, border = 4, span = side - 1 - 2 * border
const clamp = x => Math.max(0, Math.min(1, x))
let fields

function grow() {
  const values = new Uint8Array(stride * stride * 4)
  const random = new Float32Array(65536)
  let key = 697
  for (let i = 0; i < random.length; i++) random[i] = (key = Math.imul(key, 1664525) + 1013904223 >>> 0) / 4294967296
  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y), k = i + 257 * j
    const a = x - i, b = y - j
    return (1 - b) * (random[k & 65535] * (1 - a) + random[k + 1 & 65535] * a)
      + b * (random[k + 257 & 65535] * (1 - a) + random[k + 258 & 65535] * a)
  }
  // Fine irregular cells and the distance to the nearest seed. The former
  // connect small veins. The latter locate spots and mineral pores.
  let cell, point
  function cells(x, y) {
    let a = 5, b = 5
    const ix = Math.floor(x), iy = Math.floor(y)
    for (let j = iy - 1; j <= iy + 1; j++) for (let i = ix - 1; i <= ix + 1; i++) {
      const k = i + 257 * j
      const u = x - i - random[k & 65535], v = y - j - random[k + 571 & 65535]
      const d = u * u + v * v
      if (d < a) { b = a; a = d }
      else if (d < b) b = d
    }
    point = Math.sqrt(a)
    cell = Math.sqrt(b) - point
  }
  const ridge = new Float32Array(side * side)
  function stroke(x, y, u, v, r, w, strength) {
    x = x * span + border
    y = y * span + border
    u = u * span + border
    v = v * span + border
    const dx = u - x, dy = v - y, inv = 1 / Math.max(1e-8, dx * dx + dy * dy)
    const gap = Math.max(r, w) + 1
    const right = Math.min(side - 1, Math.max(x, u) + gap)
    const bottom = Math.min(side - 1, Math.max(y, v) + gap)
    for (let j = Math.max(0, Math.ceil(Math.min(y, v) - gap)); j <= bottom; j++) {
      for (let i = Math.max(0, Math.ceil(Math.min(x, u) - gap)); i <= right; i++) {
        const t = clamp(((i - x) * dx + (j - y) * dy) * inv)
        const a = x + t * dx - i, b = y + t * dy - j
        const value = strength * clamp(.78 + r + (w - r) * t - Math.sqrt(a * a + b * b))
        const k = i + j * side
        ridge[k] = Math.max(ridge[k], value)
      }
    }
  }
  function branch(x, y, dx, dy, main) {
    const count = main ? 14 : 8
    let a = x, b = y
    for (let i = 1; i <= count; i++) {
      const t = i / count, bend = t * (1 - t) * (main ? .042 : .25)
      const u = x + dx * t - Math.abs(dy) * bend, v = y + dy * (t + bend)
      const w = main ? 1.65 - 1.28 * t : .61 - .46 * t
      stroke(a, b, u, v, w + .07, w, main ? 1 : .86)
      if (i > 1 && i < count) {
        const sign = i % 2 ? 1 : -1
        const len = (1 - t * .58) * (main ? .28 : .23)
        const ex = (dx * .52 - dy * sign) * len, ey = (dy * .52 + dx * sign) * len
        stroke(u, v, u + ex, v + ey, main ? .62 : .34, .18, main ? .84 : .65)
        if (main) stroke(u + .63 * ex, v + .63 * ey, u + .93 * ex + dx * .09,
          v + .93 * ey + dy * .09, .26, .07, .58)
      }
      a = u
      b = v
    }
  }

  for (let page = 0; page < 9; page++) {
    ridge.fill(0)
    if (page === 2) {
      // The lobes and the five ribs share the axes of the maple fan.
      for (const i of [-20, -11, 0, 11, 20]) {
        const theta = i * Math.PI / 30
        const r = i === 0 ? .7 : Math.abs(i) < 15 ? .56 : .41
        branch(.35, .5, r * Math.cos(theta), r * Math.sin(theta), true)
      }
    } else if (page < 6) {
      stroke(0, .5, 1, .5, 2.1, .32, 1)
      ribPairs(species[page], (root, tip, reach) => branch(root, .5, tip - root, reach, false))
    }
    const start = page % 3 * side + Math.floor(page / 3) * side * stride
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
      const u = clamp((i - border) / span), v = clamp((j - border) / span)
      const x = u + page * 2, y = v + 3.1 * page
      const cloud = noise(x * 5, y * 5)
      const patch = noise(x * 19, y * 19)
      const grit = noise(x * 117, y * 117)
      const p = random[i + j * side]
      let pigment, relief, stain, tissue
      if (page < 6) {
        const rib = ridge[i + j * side]
        cells(39 * x + .92 * patch, 32 * y + .84 * noise(x * 15, y * 15))
        const net = clamp(1.05 - 4.9 * cell)
        const edge = page === 2 ? Math.hypot(u - .35, v - .5) * 1.94 :
          Math.abs(v - .5) / Math.max(.03, widthAt(species[page], u, Math.sign(v - .5)))
        const margin = clamp((edge - .7) * 3.2)
        const speck = clamp(5 * (.3 - point)) * clamp(6 * (patch - .53))
        const spot = clamp((.48 * patch + .31 * cloud + .21 * grit - .64) * 7.6)
        stain = clamp(.24 * patch + .16 * cloud + .47 * spot + .39 * speck + margin * (.16 + .26 * grit))
        pigment = .246 + .236 * cloud + .17 * patch + .102 * (p - .5) + .108 * net + .05 * rib - .066 * margin
        relief = .19 + .104 * net + .12 * grit + .61 * rib - .14 * speck
        tissue = Math.max(rib, (.43 + .19 * patch) * net)
      } else if (page === 6) {
        const warp = y + .042 * cloud + .009 * patch
        const strand = noise(8 * x, 58 * warp)
        const split = clamp((.39 - .64 * strand - .36 * noise(4 * x, 43 * warp)) * 9)
        const chip = clamp((noise(6 * x, 25 * warp) + .18 * strand - .83) * 8)
        pigment = .031 + .59 * strand + .21 * cloud + .155 * p
        relief = .19 + .45 * strand + .14 * p + .18 * chip - .24 * split
        stain = split
        tissue = chip
      } else {
        const rough = page === 7
        cells(48 * x + .9 * cloud, 56 * y)
        const pit = clamp((.23 - point) * 8) * clamp((patch - .47) * 6)
        const seam = Math.abs(v - .49 + u * (rough ? .55 : -.3) + .13 * cloud + .032 * patch + .009 * grit)
        pigment = .185 + .31 * cloud + .22 * patch + .16 * p
        relief = .31 + .21 * grit + .17 * p - pit * (rough ? .38 : .16)
        stain = pit * (rough ? 1 : .41)
        tissue = clamp((.009 - seam) * 175)
      }
      const k = 4 * (start + i + j * stride)
      values[k] = clamp(pigment) * 255
      values[k + 1] = clamp(relief) * 255
      values[k + 2] = clamp(stain) * 255
      values[k + 3] = clamp(tissue) * 255
    }
  }
  return values
}

// The buried layer samples the same tissue without allocating a GPU texture.
export function tissueData() {
  return fields ??= grow()
}

// Prefilter the six sheets before compressing them into the coarser bed.
// Keep thin veins by retaining some of the strongest fibre in each block.
let pressed
export function pressedTissue() {
  if (pressed) return pressed
  const raw = tissueData()
  pressed = new Uint8Array(6 * 64 * 64 * 4)
  let k = 0
  for (let page=0; page<6; page++) {
    const start = 4 * (page%3 + Math.floor(page/3)*stride) * side
    for (let z=0; z<64; z++) for (let x=0; x<64; x++) {
      let colour=0, height=0, decay=0, rib=0
      for (let j=0; j<4; j++) for (let i=0; i<4; i++) {
        const a = start + 4*(x*4+i+(z*4+j)*stride)
        colour+=raw[a]; height+=raw[a+1]; decay+=raw[a+2]
        rib=Math.max(rib,raw[a+3])
      }
      pressed[k++] = colour/16
      pressed[k++] = height/16
      pressed[k++] = decay/16
      pressed[k++] = rib
    }
  }
  return pressed
}

export function tissueTexture() {
  const map = new DataTexture(tissueData(), stride, stride)
  map.generateMipmaps = true
  map.anisotropy = 4
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.needsUpdate = true
  return map
}
