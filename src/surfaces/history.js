// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { clamp, smooth, swellNoise as noise } from './base.js'

// Long-lived conditions in the bed, sampled once in the layer frame.
// A route bends around the higher bank. Draining fines collect downslope
// and in the shade, where a worn path interrupts their continuity.
function passage(x, z) {
  const centre = .31 * x + .47 * Math.sin(.89 * x) + .13 * Math.sin(2.46 * x + .61)
  const drift = noise(2.1 * x, 3.2 * z, 1561)
  const edge = Math.abs(z - centre + .18 * (drift - .5))
  const width = .27 + .48 * noise(.67 * x, .71 * z, 1562)
  const trail = 1 - smooth(.15 * width, width, edge)
  return .045 + .86 * trail * (.74 + .26 * drift) + .083 * noise(7 * x, 9 * z, 1563)
}

function snowWay(x, z) {
  // A soft edge on a packed path, with no marks from individual steps.
  const centre = .31 * x + .44 * Math.sin(.82 * x) + .105 * Math.sin(2.17 * x + .55)
  const roll = noise(2.1 * x, 3.2 * z, 1561), grit = noise(8.7 * x, 9.3 * z, 1563)
  const edge = Math.abs(z - centre + .142 * (roll - .5) + .038 * (grit - .5))
  const width = .29 + .38 * noise(.67 * x, .71 * z, 1562) + .052 * (roll - .5)
  return (1 - smooth(.3 * width, 1.18 * width, edge)) * (.682 + .176 * roll + .142 * grit)
}

function shade(x, z) {
  return smooth(.18, .83, .68 * noise(.64 * x - .24 * z, .72 * z, 1564) +
    .32 * noise(2 * x, 3 * z, 1565) + .13)
}
function wash(x, z) {
  const thalweg = z + .37 * x + .64 * Math.sin(1.13 * x - .87) + .19 * Math.sin(3.1 * x)
  return 1 - smooth(.025, .57, Math.abs(thalweg + .24 * (noise(3 * x, 4 * z, 1566) - .5)))
}
const read = (field, x, z) => clamp(typeof field === 'function' ? field(x, z) : field)

// Only single finishes supply a site of their own. A stack shares the
// host's world-space fields. R and A of the existing map already carry
// loose material and wear. Neither channel stores current water coverage.
export function siteFields(layers, size, wear, loose, weather) {
  const l = layers[0]
  if (!size || layers.length !== 1 || typeof l.surface.settle !== 'function') return null
  // An authored forest climate already determines its own cushion
  // heights and clearings. A second prepared bed would move its support.
  if (l.surface.name === 'forestFloor' && weather) return null
  const local = fn => (x, z) => fn((x * l.cos + z * l.sin) / l.scale, (z * l.cos - x * l.sin) / l.scale)
  const route = local(l.surface.name === 'snow' ? snowWay : passage)
  const shelter = local(shade), runoff = local(l.surface.runoff ?? wash)
  const traffic = wear ?? weather?.wear ?? route
  const cover = weather?.shade ?? shelter
  const drainage = weather?.drainage
  const fines = loose ?? ((x, z) => {
    const catchment = drainage == null ? runoff(x, z) : 1 - read(drainage, x, z)
    return clamp(.13 + .55 * catchment + .38 * read(cover, x, z) - .24 * read(traffic, x, z))
  })
  let info
  const wearAt = (x, z) => info && typeof traffic === 'function' ? info.sample(x, z, 3) : read(traffic, x, z)
  const looseAt = (x, z) => info ? info.sample(x, z, 0) : read(fines, x, z)
  return {
    layer: l,
    wear: traffic, looseness: fines, shade: cover,
    // Before the material exists the weather pass needs the analytic
    // bed. Thereafter use one frozen map for vertices and point queries.
    bind(map) { info = map },
    stress: (x, z) => 1 - .51 * wearAt(x, z) - .32 * looseAt(x, z),
    settle: (x, z) => l.scale * l.surface.settle(wearAt(x, z), looseAt(x, z)),
  }
}
