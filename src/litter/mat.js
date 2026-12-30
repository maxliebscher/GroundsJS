// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Project fallen leaves into the ground frame. Each patch has a unique
// footprint, with overlapping laminae, torn edges and their own relief.
// Only the colour, coverage and two components of slope reach the GPU.
import { clamp, smooth } from '../surfaces/base.js'
import { species } from './leaves.js'
import { raster } from './support.js'
import { pressedTissue, tissueData } from './tissue.js'

export function leafMat(tiles, setup, quality, options) {
  const { size, centre, floor, catchment, fields } = setup
  const { seed, season, density, bedType } = options
  const blades = []
  for (const tile of tiles.values()) if (species.includes(tile.kind)) blades.push(tile)
  if (!blades.length) return null
  const low = quality === 'low'
  const scale = Math.min(low ? 150 : 420, (low ? 1024 : 2304) / Math.max(...size))
  const width = Math.ceil(size[0] * scale), height = Math.ceil(size[1] * scale)
  const rx = width/size[0], rz = height/size[1], x0 = centre[0]-size[0]*.5, z0 = centre[1]-size[1]*.5
  // Keep the settled pieces on their original random stream.
  let state = seed ^ 0x4ab79
  const roll = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296
  const coarse = canvas(blades, roll, season, width, height, rx, rz, false)

  // Draw old windrows round the very same snags that stopped the fresh
  // layer. Reject the crest itself. Scraps stay on the sheltered side.
  const seasonScale = season === 'summer' ? .43 : season === 'spring' ? .68 : 1
  const rate = (bedType === 'forest' ? 44 : 26) * seasonScale * Math.min(1, 64/density)
  for (const tile of tiles.values()) for (const piece of tile.items) {
    const hard = piece.kind === 'stone' || piece.kind === 'pebble' || piece.kind === 'wood'
    const count = rate * (.6+.8*roll())
    for (let i=0; i<count; i++) {
      const angle = 2*Math.PI*roll(), r = Math.sqrt(roll())*(hard ? .103 : .32)
      const cx = piece.cx + r*Math.cos(angle), cz = piece.cz + r*Math.sin(angle)
      if (cx<x0 || cx>x0+size[0] || cz<z0 || cz>z0+size[1]) continue
      const contact = fields.sample(cx,cz,2), path = fields.sample(cx,cz,3)
      const moss = catchment?.sample(cx,cz,0) ?? 0
      const bed = catchment?.sample(cx,cz,2) ?? fields.sample(cx,cz,0)
      const h = floor(cx,cz), d = .079
      const dip = floor(cx+d,cz)+floor(cx-d,cz)+floor(cx,cz+d)+floor(cx,cz-d)-4*h
      const keep = clamp(.58 + .53*bed + 11*dip + (hard ? .23 : 0)) *
        (1-.94*path) * (1-.87*moss) * (1-contact)
      if (roll() > keep) continue

      coarse.stamp(cx-x0, cz-z0, piece.age)
    }
  }
  const mat = coarse.finish()
  if (quality === 'high' && scale < 400) {
    // At arm's length the large field resolves the groups but loses the
    // smallest scraps. Keep a second scale in the space below the needles.
    const fine = canvas(blades, roll, season, 512, 512, 960, 960, true)
    for (let i=0; i<203; i++) fine.stamp(roll()*512/960, roll()*512/960, .58)
    mat.detail = fine.finish()
  }
  return mat
}

function canvas(blades, roll, season, width, height, rx, rz, fine) {
  const data = new Uint8ClampedArray(width * height * 4)
  const rise = new Uint16Array(width * height)
  const fieldsUV = fine ? tissueData() : pressedTissue()
  const pitch = fine ? 768 : 64, spanUV = fine ? 247 : 61
  // Use the distant outlines when a whole leaf spans only a few texels.
  const level = fine ? 0 : Math.min(rx, rz) < 80 ? 2 : 1
  const n = Math.max(...blades.map(b => b.shapes[level].attributes.position.count))
  const x = new Float32Array(n), z = new Float32Array(n)
  let uv, start, stain, tear, tint, turn, order = 0
  const surface = new Uint32Array(width * height)
  function deposit(k, i, j, a, b, c, f, g, light) {
    const u = uv[2*a]*(1-f-g) + uv[2*b]*f + uv[2*c]*g
    const v = uv[2*a+1]*(1-f-g) + uv[2*b+1]*f + uv[2*c+1]*g
    const at = start + 4*(Math.round(spanUV*clamp(u)) + pitch*Math.round(spanUV*clamp(v)))
    const pigment = fieldsUV[at]/255, rib = smooth(.5, .99, fieldsUV[at+3]/255)
    const damage = fieldsUV[at+2]/255 + stain
    // Keep the central vein after the brittle margins start falling apart.
    const gap = Math.max(0, tear - u - turn*(v-.5)) * 3.6
    const remaining = clamp(1.97 - 1.77*damage + .62*rib - gap)
    if (!remaining) return
    const fold = Math.abs(v-.5)
    const value = tint*light*(.39 + 1.14*pigment + .41*rib)*(1.27-.77*damage-.38*fold)
    const p = k * 4
    data[p] = data[p]*(1-remaining) + value*remaining
    data[p+3] += (255-data[p+3])*remaining
    rise[k] += remaining*(8 + 14*fold + 6*rib)
    if (remaining > .51) surface[k] = order
  }

  function stamp(cx, cz, age) {
    const shape = blades[Math.floor(roll()*blades.length)].shapes[level]
    const { position, blade } = shape.attributes
    uv = shape.attributes.uv.array
    const page = blade.getX(0)-7
    start = fine ? 4*((page%3)*256+4 + pitch*(Math.floor(page/3)*256+4)) : 4*(page*64*64+65)
    order++
    const sizeRoll = roll(), t = (roll()-.5)*5.3
    const span = (fine ? .035+.053*sizeRoll : .063+.071*sizeRoll)*(page===2 ? 1.07 : page===3 ? .83 : 1)
    const dx = span*Math.cos(t), dz = span*Math.sin(t), ratio = .82+.51*roll()
    stain = .055 + .26*roll() + .13*age
    tear = roll() < (fine ? .63 : .38) ? .32+.52*roll() : -.3
    turn = 1.26*roll()-.63
    tint = (37 + 214*roll()**1.32) * (season==='winter' ? .73 : 1)
    for (let j=0; j<position.count; j++) {
      const a = position.getX(j), b = position.getZ(j)*ratio
      x[j] = (cx + dx*a - dz*b)*rx-.5
      z[j] = (cz + dz*a + dx*b)*rz-.5
    }
    raster(shape, width, height, x, z, deposit)
    if (!fine) return
    const sx = cx*rx < 96 ? width : cx*rx > width-96 ? -width : 0
    const sz = cz*rz < 96 ? height : cz*rz > height-96 ? -height : 0
    if (sx) {
      for (let j=0; j<position.count; j++) x[j]+=sx
      raster(shape, width, height, x, z, deposit)
    }
    if (sz) {
      for (let j=0; j<position.count; j++) z[j]+=sz
      raster(shape, width, height, x, z, deposit)
      if (sx) {
        for (let j=0; j<position.count; j++) x[j]-=sx
        raster(shape, width, height, x, z, deposit)
      }
    }
  }

  function finish() {
    // Compressed leaves contribute progressively less height below the top
    // layer. Short steps shade the lower edge instead of outlining each leaf.
    for (let k=0; k<rise.length; k++) rise[k] = Math.round(68 * rise[k] / (48 + rise[k]))
    for (let k=0; k<rise.length; k++) {
      const left = k%width ? k-1 : fine ? k+width-1 : k
      const right = (k+1)%width ? k+1 : fine ? k-width+1 : k
      const l = rise[left], r = rise[right]
      const back = k>=width ? k-width : fine ? k-width+rise.length : k
      const next = k+width<rise.length ? k+width : fine ? k+width-rise.length : k
      const b = rise[back], t = rise[next]
      const top = surface[k]
      const layers = (surface[left]>top) + (surface[right]>top) + (surface[back]>top) + (surface[next]>top)
      const shade = clamp((l+r+b+t-4*rise[k])*.008 + .29*layers)
      const p = k*4
      data[p] *= 1-.76*shade
      data[p+1] = 128 + (l-r)*rx*.008
      data[p+2] = 128 + (b-t)*rz*.008
      data[p+3] += (255-data[p+3])*.65*shade
    }
    return { data, width, height }
  }
  return { stamp, finish }
}
