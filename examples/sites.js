// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { corridor, createGrounds, ellipse, getSurface, maskOf, polygon, splash, surfaceNames, union } from '../src/index.js'

const outside = shape => (x, z) => -shape(x, z)
const walk = [[-1, -8], [-0.4, -3], [0.6, 2], [0.2, 8]]
const centreline = corridor(walk, 0)
/** Each entry returns options for createGround and optional props. */
export const SITES = {
  'Park path': () => ({
    size: [16, 16], lawn: outside(corridor(walk, 3.2)), looseness: 0.42, wetness: 0.15,
    edge: { ragged: .047, spill: .095 }, patches: .68,
    grounds: createGrounds({ height: (x, z) => { const d = centreline(x, z); return d < 1.6 ? 0.05 * (1 - (d / 1.6) ** 2) ** 2 : 0 } })
  }),
  'Cart track': () => ({
    size: [14, 14], tint: 0xd8c2a0, looseness: 0.3, wetness: 0.62,
    grounds: createGrounds({ paths: [{ points: [[-1, -9], [0.5, -2], [-0.4, 9]], width: 3.7, strength: 1.2 }] }), camera: [1.9, 1.5, 5.4, -0.2, 0, 0.6]
  }),
  'Flower beds': () => {
    const bed = union(ellipse(-3, 0, 1.7, 1.1), ellipse(3.1, -1.2, 1.3, 1.8))
    return { size: [16, 16], lawn: union(ellipse(-3, 0, 3.4, 2.7), ellipse(3.2, -1.2, 2.6, 3.4)), bed, looseness: 0.5, wetness: 0.2, camera: [-0.5, 1.5, 5.2, -1.6, 0.1, 0] }
  },
  'Old lawn': () => ({
    size: [30, 30], cell: 0.1, lawn: outside(corridor([[-2.6, -16], [-1.4, -4], [0.4, 3], [1, 16]], 2.8)), edge: { ragged: 0.05, spill: 0.16 }, patches: 1, looseness: 0.45, wetness: 0.15,
    grounds: createGrounds({ height: (x, z) => 0.5 * Math.sin(x * 0.24 + 1.2) * Math.cos(z * 0.2) }), camera: [.61, 2, 6.1, -.68, .38, .3]
  }),
  // The colour of a planting that is not drawn here. A plant library supplies such an object with its plants
  'Planting from afar': () => {
    const rows = [[0.34, 0.03, 0.03], [0.42, 0.16, 0.18], [0.05, 0.10, 0.03]], shape = x => Math.abs(x) - 1.1
    return { size: [16, 30], cell: 0.1, lawn: x => Math.abs(x) - 3, bed: shape, bedColours: null, edge: { ragged: 0.03, spill: 0.12 }, patches: 0.6, wetness: 0.15,
      cover: { near: 2.5, far: 9, colour(x, z, out) { const d = -shape(x); if (d < 0.08) return; const c = rows[Math.max(0, Math.min(2, Math.floor((d + 0.07 * Math.sin(z * 2.1) + 0.05 * Math.sin(z * 5.3 + x)) / 0.36)))]; out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; out[3] = 0.92 } }, camera: [2.4, 1.7, 7, 0, 0, -2] }
  },
  // A whole landscape sheet, not a fine ground: ploughMaterial() on a plain material
  'Open field': () => ({ layers: ['tilth'], size: [6, 6], field: { bearing: 0.3, width: 9, ploughed: i => i % 3 !== 1, far: 110, mask: maskOf(outside(ellipse(3, -14, 4, 2.5)), 0.6) }, camera: [0.5, 1.7, 7, 0.5, 0.5, 0] }),
  'Court with pit': () => {
    const posts = [[-2, -1.5], [2, -1.5], [-2, 2], [2, 2]], hole = polygon([[-0.9, -1], [0.9, -1], [0.9, 1], [-0.9, 1]])
    return { size: [12, 12], hole, looseness: 0.55, damp: (x, z) => 0.62 * Math.exp(-((Math.max(0, hole(x, z)) / 0.5) ** 2)), contacts: [...posts.map(([x, z]) => polygon([[x - 0.2, z - 0.2], [x + 0.2, z - 0.2], [x + 0.2, z + 0.2], [x - 0.2, z + 0.2]]))], posts, camera: [2.9, 1.7, 4.9, 0, 0, 0.3] }
  }
}

const LAYER = { parquet: { angle: Math.PI / 4 }, floorboards: { angle: Math.PI / 2 }, planks: { angle: Math.PI / 2 } }
/** One entry for every registered surface. These return options for createSurfaces. */
export const SURFACES = Object.fromEntries(surfaceNames().map(name => [getSurface(name).title, () => ({
  layers: [{ surface: name, ...LAYER[name] }], size: ['zebraCrossing', 'tramJunction'].includes(name) ? [12, 14] : [9, 12],
  wetness: name === 'cartTrack' ? 0.6 : 0, wear: 0.4,
  ...(name === 'cartTrack' ? { grounds: getSurface(name).profile([[-1, -9], [0.5, -2], [-0.4, 9]]) } : {})
})]))
export const BLENDS = {
  'Blend: kitchen garden': () => {
    const beds = (x, z) => 0.55 - Math.abs(x) + 0.03 * Math.sin(z * 9) + 0.02 * Math.sin(z * 23 + x * 7)
    return { layers: ['rammedEarth', { surface: 'tilth', mask: maskOf(beds, 0.08) }], size: [12, 14], wear: 0.6, camera: [0.9, 1.6, 3.4, 0, 0, 0.4] }
  },
  'Blend: courtyard': () => { const lane = corridor([[-1.2, -9], [0, -1], [0.8, 9]], 2.6); return { layers: ['cobbles', { surface: 'rammedEarth', mask: maskOf((x, z) => -lane(x, z), 1.6) }, { surface: 'lawn', mask: maskOf((x, z) => 2.4 - lane(x, z), 0.9) }], size: [16, 16], wear: (x, z) => 0.8 * Math.exp(-((lane(x, z) + 1.3) ** 2)) } },
  'Village lane': () => {
    const points = [[-1.4, -9], [-0.3, -3], [0.2, 2], [-0.2, 9]], lane = corridor(points, 3.7), tracks = [{ points, width: 3.7 }], grounds = createGrounds({ paths: [{ points, width: 3.7, strength: 0.45 }], height: () => 0 })
    return { layers: [{ surface: 'rammedEarth', tint: [1.5, 1.55, 1.6] }, { surface: 'lawn', mask: maskOf((x, z) => 0.5 - lane(x, z), 0.9) }], grounds, tracks, size: [16, 18], wear: 0.6, damp: (x, z) => 0.5 * maskOf((u, v) => 0.1 - lane(u, v), 0.8)(x, z) }
  },
  'Village green': () => {
    const points = [[-2.4, -9], [-1.3, -3], [-1.1, 2], [-1.9, 9]], lane = corridor(points, 3.4), green = [[1.2, -7], [6.5, -7], [6.5, 4], [1.6, 3.4]], rise = polygon(green)
    const grounds = createGrounds({ paths: [{ points, width: 3.4, strength: 1.1, sink: 0.1 }], areas: [{ points: green, lift: 0.16, soft: 0.45 }], uneven: 0.05 })
    return { layers: [{ surface: 'rammedEarth', tint: [1.5, 1.55, 1.6] }, { surface: 'lawn', mask: maskOf((x, z) => Math.min(0.35 - lane(x, z), rise(x, z)), 0.7) }], grounds, tracks: [{ points, width: 3.4 }], size: [16, 18], wear: 0.6, camera: [-2.4, 1.6, 6.4, 0.6, 0, 0] }
  },
  'Fountain rim': () => {
    const jet = splash([[-1.5, -0.6, 2.1]], { wind: [0.9, 0.35] })
    return { layers: ['slabs'], size: [16, 16], wear: 0.35, damp: (x, z) => 0.95 * jet(x, z), drops: 0.8, contacts: [ellipse(-1.5, -0.6, 0.5, 0.5)], camera: [1.2, 1.5, 3.6, -0.4, 0, -0.2] }
  },
  'Hall with lanes': () => {
    const lanes = union(corridor([[0, -9], [0, 9]], 1), corridor([[-9, 0], [9, 0]], 1)), field = maskOf((x, z) => Math.max(1.4 - Math.abs(x), 1.4 - Math.abs(z)), 0.02)
    return { layers: [{ surface: 'floorboards', angle: Math.PI / 2 }, { surface: 'parquet', angle: Math.PI / 4, mask: field }], size: [16, 16], wear: (x, z) => 0.15 + 0.85 * maskOf(lanes, 1.4)(x, z), dust: (x, z) => Math.max(0, Math.min(1, (z + 1) / 6)), camera: [1.8, 2.4, 5.2, 1.05, 0, .55] }
  },
  'Loaded models': () => ({ layers: ['slabs'], size: [12, 12], wear: 0.3, models: 1, camera: [1.6, 1.9, 4.6, -0.2, 0.1, -0.6] }),
  'Blend: beach walk': () => ({ layers: [{ surface: 'planks', angle: 0 }, { surface: 'sand', mask: maskOf((x, z) => 1.3 - Math.abs(x + 0.25 * Math.sin(z * 1.1)), 1.1) }], size: [16, 16], wear: 0.6 }),
  'Blend: terrace': () => { const drift = ellipse(1.6, 0.4, 2.2, 1.4, 0.5); return { layers: ['slabs', { surface: 'gravel', mask: maskOf(drift, 1.4) }], size: [16, 16], wear: 0.35, damp: (x, z) => 0.75 * Math.exp(-((Math.hypot(x + 1.7, z - 1.2) / 1.1) ** 2)) } }
}
