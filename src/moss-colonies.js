// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Share colony growth between moss beds and renderer-free soil workers.
import { hash4 } from './hash.js'
import { clamp, smooth, swellNoise } from './surfaces/base.js'

// A colony has an older central dome and one or two off-centre lobes.
// The largest lobe including its offset fits inside 1.13 cell widths,
// so the nine neighbours give the same envelope on either side of a cell.
export function woodlandColonies(seed = 0) {
  const pitch = .287
  const cache = [], nearby = [], primary = [], shape = []
  let lastX, lastZ
  function family(i, j) {
    // Reuse a few rows as the deposit is built, even on very large plots.
    const slot = (j & 3) * 128 + (i & 127)
    const previous = cache[slot]
    if (previous?.i === i && previous.j === j) return previous.lobes
    const lobes = []
    const [a,b,c,d] = hash4(i, j, seed + 4101, primary)
    const [turn,growth,side,lean] = hash4(i, j, seed + 4102, shape)
    const x = (i + .13 + .74*a) * pitch, z = (j + .13 + .74*b) * pitch
    const radius = .061 + .170*c**1.38, height = .025 + .033*growth + .028*c
    const vigour = smooth(.12,.94,growth-.2*c+.29*lean)
    const u = Math.cos(6.283*turn), v = Math.sin(6.283*turn)
    function add(x, z, major, minor, top, dx, dz) {
      lobes.push({ x, z, ux: dx/major, uz: dz/major, vx: -dz/minor, vz: dx/minor, top, vigour })
    }
    add(x, z, radius, radius*(.41+.51*d), height, u, v)
    const arm = (side > .5 ? 1 : -1) * radius * (.32+.19*lean)
    const r = radius * (.47+.235*d)
    add(x+arm*u-.48*r*v, z+arm*v+.48*r*u, r, r*(.68+.26*lean), height*(.65+.24*side), v, -u)
    if (lean > .26) add(x-.74*arm*u+.56*radius*v, z-.74*arm*v-.56*radius*u, .86*r, .79*r, height*.72, u, v)
    cache[slot] = { i, j, lobes }
    return lobes
  }

  return (x, z, growth, damp, patch, tuft, grit, out) => {
    const habitat = smooth(.115, .585, growth + .097*(grit-.5))
    if (habitat === 0) { out[0] = out[1] = 0; return }
    // Bend families as a whole around the local drains and exposed soil.
    const u = .8*x - .6*z + .127*patch + .023*tuft + .013*grit + .086*(damp-.5)
    const v = .6*x + .8*z + .098*swellNoise(3*x, 4*z, 787) + .019*grit
    const i = Math.floor(u/pitch), j = Math.floor(v/pitch)
    if (i !== lastX || j !== lastZ) {
      nearby.length = 0
      for (let a = i-1; a <= i+1; a++) for (let b = j-1; b <= j+1; b++) nearby.push(...family(a, b))
      lastX = i
      lastZ = j
    }
    // Damp hollows carry a connected mat. Dry shoulders keep individual
    // mounds. Follow the same drainage and shelter that decide occupancy.
    const bank = swellNoise(1.37*x-.82*z, 2.19*z+1.15*x, 619)
    const spread = smooth(.47,.81,.62*bank + .20*damp + .18*patch)
    const seam = .010 + .018*spread
    let dome = 0, vigour = .55
    for (let k = 0; k < nearby.length; k++) {
      const s = nearby[k], dx = u-s.x, dz = v-s.z
      const m = dx*s.ux + dz*s.uz, n = dx*s.vx + dz*s.vz
      const q = 1 - m*m - n*n
      if (q <= 0) continue
      const h = s.top*q*(1.49-.49*q)
      vigour += (s.vigour-vigour)*smooth(-.007,.007,h-dome)
      // Only blend overlapping shoulders. Preserve the open cuts between them.
      const shoulder = Math.max(0, 1-Math.abs(dome-h)/seam)
      dome = Math.max(dome, h) + .38*Math.min(seam, dome, h)*shoulder*shoulder
    }
    const mat = spread*spread*spread*(.018 + .011*patch + .014*tuft)
    const shoulder = Math.max(0, 1-Math.abs(dome-mat)/.031)
    dome = Math.max(dome, mat) + .44*Math.min(.031,dome,mat)*shoulder*shoulder
    // A closed canopy lifts the crown above its sparse fringe.
    dome *= .47 + .75*smooth(.004,.036,dome) - .18*smooth(.041,.080,dome)
    const feather = smooth(.19, .49, .45*tuft + .33*patch + .17*bank + .12*grit)
    const cover = habitat * (.08 + .92*Math.max(smooth(0, .023, dome), feather))
    // Let stems run out ahead of the raised bank. The last fragments
    // have pigment but almost no rise, even on an abrupt stone boundary.
    const rooted = smooth(.06,.68,cover)
    const skirt = .003 + .005*patch + .005*tuft + .007*grit
    const density = 1 - smooth(0,.026,dome)*(.33-.32*vigour)
    out[0] = clamp(cover * (.8+.24*growth)*density)
    out[1] = cover*skirt*(.17+.83*rooted) + rooted*habitat*dome*(.49+.29*damp+.16*spread+.175*tuft+.20*(grit-.5))
  }
}
