// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { flakes } from './earth.js'
import { fissure, plateCracks, stripping } from './earth-clay.js'
import { reg } from './earth-reg.js'
import { scoriaFinish, scoriaBank, buriedGravel } from './earth-volcanic.js'
import { hash4 } from '../hash.js'
import { baked, cell, pick, pigment } from './bake.js'
import { clamp, smooth, swellNoise as noise } from './base.js'

const rubble = [
  ['ballast', 'Crushed ballast', 0.045, [0x68676b, 0x897d73, 0x4f4b4b, 0x746e6c]],
  ['pebbles', 'River pebbles', 0.133, [0x97856e, 0x6a6661, 0xaaa799, 0x7d817c, 0x886652, 0x534e49, 0x6d615a, 0x535553]],
  ['desert', 'Desert pavement', 0.11, [0x754133, 0x4e3432, 0x734939, 0x865446]],
]
// Fractured clinker with irregular vesicles. Broad swells carry the heath.
function scoria(x, z) {
  return (
    0.54 * noise(1.63 * x + 0.57 * z, 1.63 * z - 0.57 * x, 610) +
    0.32 * noise(5 * x, 5 * z, 609) +
    0.14 * noise(x * 21, z * 21, 608)
  )
}
const volcanic = baked(
  'volcanic',
  'Volcanic gravel',
  0.026,
  (x, z) => {
    const ridge = noise(12 * x + 3 * z, 12 * z - 3 * x, 621)
    const grain = noise(53 * x - 20 * z, 53 * z + 20 * x, 622)
    const pore = smooth(0.6, 0.81, grain)
    const glass = ridged(ridge) * (0.45 + 0.55 * grain)
    return pigment(
      ridge > 0.69 ? 0x503c32 : grain > 0.58 ? 0x302927 : 0x393638,
      (0.66 + 0.72 * grain + 0.51 * glass) * (1 - 0.68 * pore),
      -0.026 * clamp(0.24 + 0.63 * (1 - glass) + 0.29 * pore),
    )
  },
  {
    hard: false,
    material: 'earth',
    kind: 'gravel',
    pitch: 0.009,
    clods: {
      cell: 0.092,
      share: 0.71,
      radius: [0.005, 0.098],
      broken: true,
      sink: -0.16,
      buried: true,
      palette: [0x231f20, 0x544943, 0x302c2c, 0x3e3734],
      ...buriedGravel,
    },
    swell(x, z) {
      return 0.069 * (scoria(x, z) - 0.5) + 0.013 * (noise(28 * x, 28 * z, 610) - 0.5)
    },
    finish: `
    float pore=smoothstep(.57,.72,grit.g*.6+gTex(p*8.6,8.6).r*.4);
    s.colour*=1.-.72*pore;
    s.ao*=1.-.45*pore;
    s.slope+=(grit.rb-.5)*.49;
    ${scoriaFinish}
  `,
  },
)
volcanic.dress = scoriaBank

function ridged(v) {
  return 1 - Math.abs(2 * v - 1)
}
// Cache only a moving window of deterministic sites. Both the baked bed and
// close meshes use the same circles, including smaller stones in the voids.
// The site ring spans eight rows, wider than the packing neighbourhood.
// Reserve its numeric fields once, only for a patch with river pebbles.
let seeds, stonesByCell, columns
const oval = .47
const scratchPebble = [0, 0, 0, 0]
function prepareRiver() {
  const field = n => new Float64Array(n)
  function centres(n) {
    return { i: field(n).fill(NaN), j: field(n), x: field(n), z: field(n) }
  }
  seeds = { ...centres(4096), target: field(4096), run: field(4096) }
  stonesByCell = { ...centres(8192), ax: field(8192), az: field(8192), radius: field(8192) }
  // Nine primary cells and the four adjoining gaps.
  columns = Array.from({ length: 512 }, () => ({ i: NaN, j: NaN, sites: new Uint16Array(13), count: 0 }))
}
function gravelRun(i, j) {
  const turn = j * .38 + .144 * i + 1.8 * Math.sin(i * .22 + .09 * j)
  return smooth(.21, .79, .51 + .28 * Math.sin(turn) + .74 * (noise(i * .19, j * .31, 645) - .5))
}
function riverSeed(i, j) {
  const k = (i & 511) + 512 * (j & 7)
  if (seeds.i[k] === i && seeds.j[k] === j) return k
  const h = hash4(i, j, 239, scratchPebble), run = gravelRun(i, j)
  seeds.i[k] = i
  seeds.j[k] = j
  seeds.x[k] = i + .5 + .76 * (h[0] - .5) + .113 * Math.sin(j * .47 + i * .18)
  seeds.z[k] = j + .5 + .76 * (h[1] - .5) + .106 * Math.sin(i * .31 + .12 * j)
  seeds.target[k] = .157 + .206 * run + (.326 + .194 * run) * h[2] ** 1.38
  seeds.run[k] = run
  return k
}
// Wider stones sit on washed runs. Fine deposits bury the intervening
// sockets. Cache the untrimmed circles separately from the packed ones.
function packedStone(i, j, infill) {
  const c = stonesByCell
  const k = (i & 511) + 512 * (j & 7) + (infill ? 4096 : 0)
  if (c.i[k] === i && c.j[k] === j) return k
  // At most three cached columns can still refer to the outgoing site.
  // Retire them before reusing its coordinates and pigment.
  for (let u = -1; u <= 1; u++) {
    const column = columns[(i + u) & 511]
    if (Math.abs(column.j - c.j[k]) <= 1 && Math.abs(column.i - c.i[k]) <= 1) column.j = NaN
  }
  const main = riverSeed(i, j)
  const h = hash4(i, j, infill ? 323 : 239, scratchPebble)
  const x = infill ? i + .18 * (.5 - h[0]) : seeds.x[main]
  const z = infill ? j + .18 * (.5 - h[1]) : seeds.z[main]
  const angle = h[3] * 6.283
  const target = infill ? .304 + .085 * seeds.run[main] : seeds.target[main]
  let radius = target
  // The widest pair can touch across an intervening small cell.
  for (let du = -2; du <= 2; du++) for (let dv = -2; dv <= 2; dv++) {
    const u = i + du, v = j + dv
    if (infill) {
      const n = packedStone(u, v, false)
      const dx = x - c.x[n], dz = z - c.z[n], span = dx * dx + dz * dz
      if (span < (radius + c.radius[n]) ** 2) radius = Math.sqrt(span) - c.radius[n]
    } else if (u !== i || v !== j) {
      const n = riverSeed(u, v)
      const dx = x - seeds.x[n], dz = z - seeds.z[n], span = dx * dx + dz * dz
      if (span < (target + seeds.target[n]) ** 2)
        radius = Math.min(radius, .986 * target * Math.sqrt(span) / (target + seeds.target[n]))
    }
  }
  const e = hash4(i, j, infill ? 129 : 128, scratchPebble)
  // Match the flat mesh and the narrower axis after instance scaling.
  const aspect = .83 * .96 * (1.02 + .115 * e[3]) * (1 - oval * e[0] ** 2)
  const scale = Math.sqrt(1 / (aspect * aspect) - 1)
  c.i[k] = i
  c.j[k] = j
  c.x[k] = x
  c.z[k] = z
  c.ax[k] = Math.sin(angle) * scale
  c.az[k] = Math.cos(angle) * scale
  c.radius[k] = radius < .127 || (seeds.run[main] < .035 && radius < .184) ? 0 : radius
  return k
}
// The scatter pass keeps its own site until it has selected a shape.
function riverSite(i, j, infill = false, out = {}) {
  if (!columns) prepareRiver()
  const k = packedStone(i, j, infill), c = stonesByCell
  out.x = c.x[k]
  out.z = c.z[k]
  out.radius = c.radius[k]
  out.h = hash4(i, j, infill ? 323 : 239, out.h)
  return out
}
// A bake visits many texels per cell. Fit the neighbourhood once and
// reuse the list for adjacent rows of texels.
function nearbyRiverSites(i, j) {
  const window = columns[i & 511]
  if (window.i !== i || window.j !== j) {
    const sites = window.sites
    let count = 0
    for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) {
      const u = i + du, v = j + dv
      const primary = packedStone(u, v, false)
      if (stonesByCell.radius[primary]) sites[count++] = primary
      if (u >= i && v >= j) {
        const small = packedStone(u, v, true)
        if (stonesByCell.radius[small]) sites[count++] = small
      }
    }
    window.i = i
    window.j = j
    window.count = count
  }
  return window
}
function riverBed(x, z, pitch, out) {
  if (!columns) prepareRiver()
  x /= pitch
  z /= pitch
  const i = Math.floor(x), j = Math.floor(z), c = stonesByCell
  let dist = Infinity, site = -1
  const { sites, count } = nearbyRiverSites(i, j)
  for (let n = 0; n < count; n++) {
    const k = sites[n], dx = x - c.x[k], dz = z - c.z[k]
    const r = (dx * dx + dz * dz + (dx * c.ax[k] + dz * c.az[k]) ** 2) / (c.radius[k] * c.radius[k])
    if (r < dist) {
      dist = r
      site = k
    }
  }
  out.site = site
  out.lift = Math.sqrt(Math.max(0, 1 - dist / .91))
  return out
}
function stones([name, title, pitch, palette]) {
  const bed = {}, grain = {}, piece = {}
  const round = name === 'pebbles',
    desert = name === 'desert'
  function crown({ r, h, edge }) {
    const dome = 1 - smooth(0.05, 0.22 + 0.55 * h[2] ** 2, r)
    const facet = Math.max(0.1, 0.93 - 0.69 * r - 0.38 * Math.abs(r - h[0]))
    const lift = desert ? 0.49 * dome * smooth(0.28, 0.92, h[0]) : facet
    return smooth(0, 0.006, edge) * lift
  }
  const surface = baked(
    name,
    title,
    0.019,
    (x, z, footprint, out) => {
      if (round) {
        const { site, lift } = riverBed(x, z, pitch, bed)
        const flow=noise(x*1.04+z*.75,z*2.7,646)
        if(lift<.084){
          const c=cell(1.34*x-.61*z,z,.027,.96,grain)
          const shingle=c.r<.19+.23*c.h[2] && c.edge>.00076 && c.h[1]>flow*.86
          const colour=shingle ? pick(palette,c.h[3]) : flow>.68 ? 0x9e886f : 0x75624e
          const grit=shingle ? .76+.38*c.h[0] : .67+.69*noise(x*21,z*26,251)
          const rise=shingle ? .0031*(1.-c.r*1.4) : .0006
          return pigment(colour,grit*(.68+.46*flow),-.019+rise,out)
        }
        const h = hash4(stonesByCell.i[site], stonesByCell.j[site], site >= 4096 ? 323 : 239, scratchPebble)
        const band=x*39+z*28+1.63*Math.sin(x*13+z*6)+h[2]*40
        const stripe=1-smooth(.047,.16,Math.abs(Math.sin(band)))
        const gain=(.59+.42*lift+.117*h[2])*(.84+.24*flow)
        return pigment(pick(palette,h[3]), gain*(1+.36*stripe*h[1]),.019*(lift-1),out)
      }
      const c = cell(x, z, pitch, .86, piece),
        lift = crown(c)
      const grit = cell(x, z, pitch * 0.23, .86, grain)
      const rgb = lift < 0.12 ? (desert ? 0x875340 : pick(palette, grit.h[2])) : pick(palette, c.h[3])
      return pigment(
        rgb,
        (0.68 + 0.46 * c.h[2]) *
          (0.61 + 0.45 * lift + 0.25 * grit.h[3]) *
          (0.62 + 0.63 * grit.h[1] + 0.31 * noise(x * 7, z * 2, 53)),
        0.019 * (lift - 1) + (1 - lift) * 0.003 * smooth(0, 0.004, grit.edge), out,
      )
    },
    {
      material: 'earth',
      kind: 'gravel',
      hard: false,
      pitch: 0.0028,
      clods: {
        cell: round ? pitch : desert ? 0.136 : 0.068,
        oval: round ? oval : 0,
        height: round ? 0.58 : 1,
        share: round ? 1 : desert ? 0.32 : 0.61,
        radius: round ? [0.026, 0.148] : [0.006, 0.022],
        round,
        site: round ? riverSite : null,
        angular: !round,
        palette,
      },
      finish: round
        ? `// Separate washed crowns from the small grit in their sockets.
      // Keep height continuous so shallow water still finds a low edge.
      float lift=1.-bakedPixel.a;
      float socket=0.;
#if LEVEL > 0
      socket=1.-smoothstep(.71,2.1,gDist);
#endif
      float crown=smoothstep(.13+.21*socket,.49+.23*socket,lift);
      float rim=1.-smoothstep(.0,.24+.17*socket,abs(lift-.24-.17*socket));
      float wash=smoothstep(.23,.71,stain.r+.39*(stain.b-.5));
      s.colour*=.86+.25*wash+.16*crown;
      // Hide the painted lip under a raised clast. Before its mesh
      // thins out, blend the full dome back into the bed.
      float buried=socket*rim;
      s.colour=mix(s.colour,vec3(.103,.078,.056)*(.52+.81*grit.b),.76*buried);
      s.slope*=1.-.84*buried;
      s.ao=.72+.26*crown-.23*rim;
      s.lit=.85+.15*crown-.19*rim;
      s.rough=.95-.35*crown+.07*(grit.r-.5);
      s.pores=.86-.53*crown;
      vec4 fines=textureGrad(gMineral,p*.43+.035*stain.rg,gDx*.43,gDy*.43);
      float fill=(1.-crown)*(1.-smoothstep(.008,.04,gFp));
      s.colour*=1.+(fines.r-.5)*.81*fill;
      s.slope+=.61*(fines.gb-.5)*fill;
#if defined(RIVERBED) && defined(GROWTH)
      // Recover the slope of the filtered dome without the forward
      // texel offset. Blend out when a pixel spans the whole stone.
      float det=gDx.x*gDy.y-gDx.y*gDy.x;
      vec2 grad=.019*vec2(dFdx(bakedPixel.a),dFdy(bakedPixel.a));
      vec2 dome=vec2(grad.x*gDy.y-grad.y*gDx.y,grad.y*gDx.x-grad.x*gDy.x)
                *sign(det)/max(1.e-10,abs(det));
      float shoulder=smoothstep(.02,.26,bakedPixel.a)*(1.-smoothstep(.51,.89,bakedPixel.a));
      float resolved=1.-smoothstep(.008,.047,gFp);
      s.slope=mix(s.slope,clamp(dome,vec2(-.92),vec2(.92)),resolved*.83);
      float lee=smoothstep(-.06,.43,-dot(s.slope,gSunL.xz));
      s.lit*=1.-.53*lee*shoulder*resolved;
      s.rough-=.12*crown*shoulder*resolved;
#endif
      float lichen=smoothstep(.72,.86,grit.g*.7+stain.r*.3);
      s.colour=mix(s.colour,vec3(.31,.34,.21),lichen*.72);`
        : '',
      rough: round ? 0.74 : 0.96,
      swell: (x, z) =>
        (round ? 0.004 * riverBed(x, z, pitch, bed).lift : 0.016 * crown(cell(x, z, pitch, .86, piece))) +
        0.012 * (noise(3 * x, 3 * z, 33) - 0.5),
    },
  )
  if (desert) return reg(surface)
  if (round) {
    surface.bakeLimit = 1152
    // Reserve room on both sides for the packing and infill neighbours.
    surface.bakeStrip = (512 - 12) * pitch
  }
  return surface
}
const clods = {
  cell: 0.071,
  share: 0.91,
  radius: [0.005, 0.125],
  broken: true,
  soil: true,
  sink: -0.18,
  height: 0.87,
  palette: [0x65554d, 0x51433c, 0x756861],
}
function field(sown) {
  const pitch = sown ? 0.16 : 0.34
  const ridge = (x, z) => {
    const wave = Math.cos(((x + (sown ? 0.015 : 0.15) * noise(x * 5, 3 * z, 81)) * Math.PI * 2) / pitch)
    return sown ? wave : wave * (0.31 + 0.69 * smooth(0.16, 0.71, noise(x * 2, z * 3, 84)))
  }
  return baked(
    sown ? 'sown' : 'ploughed',
    sown ? 'Seed drills' : 'Ploughed field',
    0.012,
    (x, z) => {
      const a = noise(34 * x, 34 * z, 21),
        r = ridge(x, z)
      const seed = sown && r < -0.92 && noise(x * 60, z * 60, 27) > 0.72
      const chunk = cell(x, z, sown ? 0.027 : 0.093)
      const peak = smooth(0, 0.021, chunk.edge) * chunk.h[0]
      return pigment(
        seed ? 0x8c8553 : sown ? 0x433833 : 0x76685f,
        (0.37 + 0.77 * a + 0.35 * peak) * (1 + r * (sown ? 0.17 : 0.26)),
        -0.012 * (1 - a * peak),
      )
    },
    {
      material: 'earth',
      kind: 'soil',
      hard: false,
      clods: sown ? { cell: 0.09, share: 0.28, radius: [0.004, 0.012] } : clods,
      swell: (x, z) => (sown ? 0.006 : 0.027) * ridge(x, z) + (sown ? 0.013 : 0.044) * (noise(x * 12, z * 9, 13) - 0.5),
    },
  )
}

function offset(x, z) {
  return Math.abs(x + 0.046 * Math.sin(z * 1.7) + 0.043 * (noise(x * 3, z * 3, 45) - 0.5)) - 0.69
}
function lanes(x, z, across) {
  if (Math.abs(across) > 0.314) return 0
  return 1 - smooth(0.067, 0.195 + 0.118 * noise(x * 2, z * 3, 87), Math.abs(across))
}
// Signed distance to the broad centre of the frozen track, shared by
// the bake, the supporting terrain and the loose fragments.
function iceMargin(x, z) {
  return (
    Math.abs(x + 0.052 * Math.sin(z * 1.73)) -
    0.39 +
    0.24 * (noise(x * 5, z * 5, 103) - 0.5) +
    0.086 * (noise(17 * x, 19 * z, 107) - 0.5)
  )
}
// Low drifts break up the snow beyond the broken ice margin.
function snowDrift(x, z) {
  const drift = noise(x * 2.7, z * 2.3, 210)
  const bump = noise(8 * x + 3 * z + drift, 8 * z - 3 * x, 211)
  return smooth(0.37, 0.84, 0.38 * drift + 0.62 * bump)
}
function trail(name, title) {
  const frozen = name === 'ruttedIce' || name === 'slush',
    track = name !== 'forestFloor',
    ice = name === 'ruttedIce'
  const surface = baked(
    name,
    title,
    0.011,
    (x, z, footprint, out) => {
      const fleck = noise(89 * x + 46 * z, 89 * z - 46 * x, 15),
        patch = noise(4 * x, 4 * z, 16)
      if (ice) {
        const d = iceMargin(x, z) + 0.043 * (fleck - 0.5)
        const dirt = noise(x * 22 + z * 13, z * 22 - x * 13, 219)
        const bank = smooth(-0.09, 0.07, d)
        const crumb = smooth(0.19, 0.89, 0.53 * fleck + 0.47 * dirt)
        const drift = snowDrift(x, z)
        const smear = noise(13 * x + 0.75 * patch, 4 * z + 2 * x, 214)
        const dirty =
          smooth(0.56, 0.81, 0.56 * smear + 0.25 * dirt + 0.19 * patch) *
          (1 - 0.69 * drift) *
          (1 - 0.87 * smooth(0.17, 0.61, d))
        const shade = 0.61 + 0.12 * patch + 0.14 * crumb + 0.14 * drift - 0.39 * dirty
        return { ...pigment(0xe9decd, shade, -0.01 * bank * crumb), coverage: 0.5 + 3 * d }
      }
      if (!track) {
        // Humus grades into dry fragments. Thresholding either field leaves
        // bright islands still visible after the litter has faded to pigment.
        const fibre = noise(53 * x - 31 * z + patch, 8 * x + 14 * z, 80)
        const drift = noise(8 * x + 6 * z + fibre * .27, 9 * z - 7 * x, 82)
        const dry = .46 * patch + .34 * drift + .2 * fibre
        const flake = smooth(.57, .88, .46 * fleck + .54 * fibre)
        const gain = .29 + .59 * dry + .35 * fleck + .44 * flake
        return pigment(0x544235, gain, -.0009 - .0029 * fleck + .0008 * flake, out)
      }
      const across = offset(x, z)
      const rut = lanes(x, z, across)
      const scratch = !rut && !frozen ? 0 : noise(61 * across + patch * 0.85, 5 * z, 80)
      if (frozen) {
        const tread =
          rut *
          smooth(0.32, 0.68, patch) *
          smooth(0.19, 0.62, scratch) *
          smooth(
            0.08,
            0.71,
            Math.sin(z * 54 + Math.abs(across) * 39 + patch * 3 + fleck * 1.35 + (across > 0 ? 1.8 : 0)),
          )

        const c = cell(x + fleck * 0.006, z, 0.038)
        const rim = smooth(0.03, 0.13, Math.abs(across)) * (1 - smooth(0.16, 0.33, Math.abs(across)))
        const shard = smooth(0, 0.006, c.edge) * rim * c.h[1]
        const crust = clamp(0.24 + 0.54 * patch + 0.39 * fleck - 0.37 * rut + 0.19 * scratch)
        const snow = 0xe2dfd9
        const brightness = 0.24 + 0.49 * crust + 0.25 * shard + 0.27 * scratch - 0.12 * tread
        return pigment(snow, brightness, -0.003 * fleck - 0.006 * (rim - shard) - 0.002 * tread)
      }
      const mark = clamp(rut + 0.38 * (patch - 0.5) + 0.19 * (fleck - 0.5))
      const sod = (1 - smooth(0.21, 0.64, mark)) * smooth(0.32, 0.68, patch)
      const earth = 0.76 + 0.59 * fleck + 0.22 * patch + 0.31 * (scratch - 0.5) * rut
      // Blend soil and grass coverage before the track bake is mipmapped.
      const cover = smooth(0.44, 0.98, sod)
      const base =
        (Math.round(128 - 28 * cover) << 16) | (Math.round(110 - 12 * cover) << 8) | Math.round(94 - 32 * cover)
      return pigment(base, earth * (1 - 0.18 * mark), -0.002 * fleck - 0.002 * scratch * rut)
    },
    {
      material: frozen ? 'snow' : track ? 'mud' : 'leaves',
      hard: ice,
      clods: ice
        ? {
            cell: 0.031,
            shard: true,
            height: 0.71,
            sink: -0.22,
            share: 0.83,
            radius: [0.004, 0.055],
            broken: true,
            accept: (x, z) => {
              const d = iceMargin(x, z)
              return (
                Math.abs(x) > 0.21 &&
                d > -0.064 &&
                d < 0.77 &&
                noise(x * 6, z * 6, 105) > 0.18 + smooth(0.02, 0.43, d) * 0.38
              )
            },
            palette: [0xbab4aa, 0xb6aea1, 0xc5bfb3, 0xb6aea4],
          }
        : track && !frozen
          ? {
              soil: true,
              broken: true,
              cell: 0.043,
              share: 0.74,
              radius: [0.009, 0.046],
              height: 0.83,
              sink: -0.09,
              palette: [0x655545, 0x776451, 0x584d44, 0x796c61],
              accept: (x, z) => {
                const d = Math.abs(offset(x, z))
                return d > 0.096 && d < 0.28 && noise(6 * x, 9 * z, 109) > 0.31
              },
            }
          : undefined,
      finish: ice
        ? `
        // A signed margin keeps the packed bank continuous across coarse texels.
        float edge=bakedPixel.a-.5+.26*(grit.r-.5)+.12*(grit.g-.5);
        float bank=smoothstep(-.105,.075,edge);
        float chips=smoothstep(.1,.45,edge);
        vec2 below=p-.023*gV.xz;
        vec3 silt=gTex(below*.39,.39);
        // Refract two oblique scales through the unique snow and dirt field.
        // The dirt mask uses the original red channel as a noise offset.
        vec2 shift=vec2(sqrt(bakedPixel.r),stain.b);
        vec3 gritBed=gTex(mat2(.8,.6,-.6,.8)*below*5.91+.64*silt.gb+.46*shift,5.91);
        vec3 dust=gTex(mat2(.3846,-.9231,.9231,.3846)*below*11.37+.4*shift,11.37);
        float trapped=smoothstep(.58,.8,silt.r*.26+gritBed.b*.43+dust.g*.31+.17*bank-.045);
        vec3 under=mix(vec3(.31,.306,.287),vec3(.69,.7,.67),silt.g);
        under=mix(under,vec3(.185,.127,.074),trapped);
        vec2 q=below*48.;
        vec4 seed=hash4(ivec2(floor(q)),735u);
        float r=length(fract(q)-.5+.56*(seed.xy-.5));
        float bubble=gSeam(abs(r-.099*seed.z),.029)*step(.78,seed.w)*(1.-smoothstep(.002,.006,gFp));
        vec3 score=gTex(vec2(22.*p.x-1.42*p.y+.17*stain.r,.77*p.y),1.2);
        float scratch=smoothstep(.64,.86,score.g)*smoothstep(.46,.79,grit.b);
        vec3 ice=mix(under,vec3(.94,.95,.94),min(1.,.31*grit.b+.8*bubble+.39*scratch));
        vec3 snow=bakedPixel.rgb*(.88+.1*dust.g);
        s.colour=mix(ice,snow,bank);
        s.rough=mix(.104+.17*scratch+.113*silt.b,.68,bank);
        s.slope=(grit.gb-.5)*(.084+.32*bank)+(silt.rb-.5)*.084;
        s.ao=1.-.17*bank*(1.-chips)-.1*bank*dust.r;
        s.depth=-.003*bank; s.lit=1.;
#ifdef LIVING_WET
        s.wets=0.;
#endif
      `
        : frozen
          ? `
        // Changed slush to retain translucent grains over saturated fines.
        float melt=smoothstep(.29,.64,bakedPixel.a+.16*(grit.g-.5));
        float thawed=smoothstep(.45,.77,bakedPixel.a+.12*(stain.b-.5));
        vec3 fines=vec3(.083,.059,.044)*(.54+.83*grit.r);
        s.colour=mix(s.colour*mix(vec3(1.),vec3(.49,.65,.79),melt),fines,thawed);
        s.slope*=1.-.83*thawed;
        s.rough=mix(.78,.17,melt);
        s.pores*=1.-.75*melt;
#ifdef LIVING_WET
        s.wets=1.-melt;
#endif
      `
          : track
          ? `
        float side=abs(p.x+.046*sin(p.y*1.7))-.69;
        float lane=abs(side);
        // Slippage stretches runs of impressions. Individual blocks can
        // disappear under the loose fines already baked into the wheel bed.
        float along=p.y+.21*lane+.063*step(0.,side)+.026*sign(p.x)+.043*(stain.g-.5);
        vec4 block=hash4(ivec2(sign(p.x)*2.+sign(side),floor(along/.146)),107u);
        float smear=smoothstep(.35,.91,block.w);
        vec2 local=vec2(lane-.074,mod(along,.146)-.073)+.023*(block.xy-.5);
        local.y+=smear*(.025*(grit.r-.5)+.19*local.x);
        vec2 edge=abs(local)-vec2(.049+.009*block.x,.022+.016*smear);
        float sd=max(edge.x,edge.y)+.015*(grit.r-.5);
        float fill=smoothstep(.16,.29,bakedPixel.a+.07*(grit.b-.5));
        float retained=smoothstep(.18,.45,block.z)*(1.-.94*fill)
          *smoothstep(.21,.57,.53*grit.b+.47*stain.r)*(1.-.41*smear);
        float aa=.0015+gFp*.64+.008*smear;
        float lug=(1.-smoothstep(-aa,aa,sd))*retained;
        float lip=(1.-smoothstep(.001,.007+aa,abs(sd)))*retained;
        float dx=sign(side*p.x);
        vec2 wall=edge.x>edge.y?vec2(dx*sign(local.x),0.):vec2((.21+.19*smear)*dx,1.)*sign(local.y);
        float trough=1.-smoothstep(.078,.204,lane+.06*(grit.b-.5));
        s.depth-=.007*lug;
        s.slope-=wall*lip*.86;
        s.rough=mix(.95,.68+.23*grit.b,trough);
        s.colour*=(1.24+.58*(grit.r-.5)-.34*trough-.18*4.*trough*(1.-trough))*(1.-.26*lug+.22*lip);
        s.pores=.49;s.ao=mix(s.ao,1.,.58)*(1.-.21*lip*lug); s.lit=mix(s.lit,1.,.44);
      `
          : `
        // Decomposed litter remains between the crowns. The same loose
        // fines that raise the substrate drink first along the lower edge.
        float peat=clamp(.19+.71*gI.r+.21*stain.g-.16*gWear,0.,1.);
        float cuticle=smoothstep(.48,.78,grit.g+.14*(stain.b-.5))*(1.-peat);
        s.colour=mix(s.colour,vec3(.104,.072,.045)*(.39+grit.r),.52*cuticle);
        s.colour*=vec3(1.,1.05,1.04)*(1.-.39*peat+.21*gWear);
#if LEVEL > 0
        // Tiny fragments share a partly buried edge. A tear crosses the
        // vein, a bud scale wraps it, and bark splinters follow the shaft.
        if(gFp<.005){
          const mat2 turn=mat2(.8,.6,-.6,.8);
          vec2 chip=turn*p*29.+.17*stain.rg;
          vec4 h=hash4(ivec2(floor(chip)),841u);
          vec2 axis=normalize(vec2(.08+h.z,2.*h.w-1.));
          vec2 side=vec2(-axis.y,axis.x);
          vec2 delta=fract(chip)-.5-.46*(h.xy-.5);
          float u=dot(delta,axis),v=dot(delta,side)+u*u*(h.y-.5)+.023*(grit.b-.5);
          float kind=fract(h.x*3.13+h.z);
          float span=.097+.114*h.x;
          float width=.072+.034*fract(h.y*6.79);
          float q=u/span;
          float ridge=0.;
          float sd=0.;
          vec3 tone=vec3(1.);
          if(kind<.32){
            // A ragged half blade. A notch interrupts one margin.
            width*=max(.06,1.-q*q*.82);
            float bite=.052-length(vec2(u+.028,v-.072));
            sd=max(max(abs(v)-width,max(u-span,-u-.41*span-.46*v)),bite);
            ridge=1.-smoothstep(.0,.02,abs(v+.013));
            tone=vec3(1.59,1.05,.63)*(.72+.42*h.w+.24*ridge);
          }else if(kind<.57){
            width*=.55;
            sd=length(vec2(q*width,v*(1.+.33*clamp(q,-1.,1.))))-width;
            ridge=smoothstep(.01,.041,abs(v));
            tone=vec3(1.13,.77,.55)*(.71+.65*ridge);
          }else if(kind<.79){
            width*=.18+.16*h.y;
            sd=max(abs(v)-width,abs(u+.44*v)-span);
            ridge=1.-smoothstep(.012,.065,span-abs(u));
            tone=vec3(1.21,.95,.71)*(.87+.44*ridge);
          }else{
            // A clump of fines, just proud of the damp earth.
            sd=min(length(vec2(.74*u,v))-.071,length(vec2(u-.07,v+.044))-.04);
            tone=vec3(.54,.55,.57);
          }
          float gritEdge=grit.r-.5;
          sd+=gritEdge*(kind<.32?.069:.035);
          float aa=.008+17.*gFp;
          float held=smoothstep(.19,.62,.58*stain.g+.45*h.y+.23*peat-.16*gWear)
            *(1.-smoothstep(.0012,.005,gFp));
          float skin=(1.-smoothstep(-aa,aa,sd))*held;
          float shade=(1.-smoothstep(.0,.048+aa,sd))*held;
          float face=clamp(v/max(.009,width),-1.,1.);
          vec3 flake=(s.colour*.73+vec3(.018,.012,.007))*tone*(.78+.49*grit.g+.18*face);
          s.colour=mix(s.colour*(1.-.33*shade),flake,skin);
          s.slope+=.35*(side*turn)*face*skin;
        }
#endif
        s.slope*=1.-.54*gWear;
        s.rough=.95-.16*gWear;
        s.pores=.49+.46*peat;
#ifdef FOREST_ROOTS
        // The signed transverse coordinate follows each fork through
        // the same height field, including when a depth page is baked.
        float across=rootProfile.x;
        float lift=rootProfile.y;
        // The signed coordinate returns to zero at the last bark texel.
        // Fade the grain and its normal before that boundary.
        float amount=smoothstep(.002,.012,lift+.003*(grit.g-.5));
        float groove=rootProfile.z*.011;
        vec3 grain=gTex(p*14.37,14.37), knot=gTex(p*1.18,1.18);
        float band=across*326.+8.*knot.g+44.*lift;
        float barkRelief=smoothstep(.006,.018,lift);
        float crack=smoothstep(.33,.86,sin(band)+.44*sin(2.49*band))*(1.-smoothstep(.002,.011,gFp))*barkRelief;
        float polish=smoothstep(.021,.068,lift)*(.21+.74*gWear);
        float worn=smoothstep(.41,.69,polish+.37*(knot.r-.5)+.19*(grain.r-.5));
        vec3 bark=mix(vec3(.101,.044,.023),vec3(.245,.159,.087),knot.b);
        bark=mix(bark,vec3(.374,.213,.098),worn);
        bark*=(.48+grain.g)*(1.-.54*crack)*(1.+clamp(groove*168.,-.27,.24));
        s.colour=mix(s.colour,bark,amount);
        s.ao=mix(s.ao,.59+.41*smoothstep(.0,.043,lift),amount);
        s.lit=mix(s.lit,1.,amount);
        s.slope=mix(s.slope,((grain.rb-.5)*.49+bakedSlope*(1.-smoothstep(2.,6.,gDist))*barkRelief)*(1.-.65*worn),amount);
        s.wets=mix(s.wets,.68,amount);
        s.pores=mix(s.pores,.73-.46*worn,amount);
        s.rough=mix(s.rough,.88-.48*worn,amount);
        s.depth*=1.-amount;
#endif
      `,
      rough: ice ? 0.4 : frozen ? 0.69 : 0.96,
      swell(x, z) {
        if (ice) {
          const d = iceMargin(x, z)
          return (
            -0.014 +
            smooth(-0.094, 0.088, d) *
              (0.014 +
                0.018 * noise(x * 14, z * 14, 71) +
                smooth(0.03, 0.24, d) * 0.03 * snowDrift(x, z) +
                0.025 * (1 - smooth(0.03, 0.24, d)))
          )
        }
        const across = track ? offset(x, z) : 0
        const rut = track ? lanes(x, z, across) : 0
        const shoulder = 4 * rut * (1 - rut)
        if (track && !frozen) {
          if (!rut) return 0.014 * (noise(x * 11, z * 13, 15) - 0.5)
          const press = noise(x * 2, z * 1.5, 39)
          const rake = noise(across * 58, z * 4, 80)
          return clamp(
            0.014 * (noise(x * 11, z * 13, 15) - 0.5) * (1 - rut) +
              0.008 * (rake - 0.5) * rut +
              0.047 * shoulder * (0.38 + 0.73 * noise(x * 9, z * 10, 54) + 0.47 * noise(24 * x, 24 * z, 81)) -
              (0.032 + 0.013 * press) * rut,
            -0.049,
            0.049,
          )
        }
        return (
          0.012 * (noise(9 * x, 11 * z, 15) - 0.5) +
          0.009 -
          (0.036 + 0.016 * noise(2 * x, z, 39)) * rut +
          0.033 * shoulder * (0.49 + noise(11 * x, 14 * z, 54))
        )
      },
    },
  )
  if (ice) surface.coverage = true
  if (!track) surface.settle = (wear, fines) => .024 * fines - .012 * wear
  if (!frozen) surface.bakeLimit = track ? 970 : 800
  if (track && !frozen) {
    surface.blades = true
    surface.turf = (x, z) =>
      smooth(0.212, 0.34, Math.abs(offset(x, z))) *
      smooth(0.33, 0.69, noise(4 * x, 4 * z, 16) + 0.31 * noise(28 * x, 28 * z, 78))
  }
  return surface
}
const plateCell = {}, splitCell = {}
function plate(x, z) {
  const u = x + 0.154 * noise(2.6 * x, 2.1 * z, 9) + 0.018 * noise(17 * x, 17 * z, 13)
  const v = z + 0.123 * noise(2.3 * x, 2.9 * z, 10) + 0.014 * noise(15 * x, 15 * z, 14)
  return cell(u, v, 0.247, 0.99, plateCell)
}
// Secondary splits only cross the driest patches. Plate interiors stay flat.
function lipHeight(c) {
  return .009 * c.h[1] ** 2 * smooth(.001, .009, c.edge) * (1 - smooth(.009, .032, c.edge))
}
const clay = baked(
  'crackedClay',
  'Cracked clay',
  0.018,
  (x, z, footprint, out) => {
    const c = plate(x, z)
    const dryness = noise(x * 1.72, z * 1.54, 78)
    const dust = smooth(0.42, 0.82, noise(x * 3.1, z * 2.7, 85))
    let edge = c,
      width = 0.00045 + 0.0069 * smooth(0.21, 0.93, noise(x * 3, z * 4, 79)) ** 1.5
    if (dryness > 0.61) {
      const split = cell(x + 0.017 * noise(17 * x, 19 * z, 33), z + 0.009 * c.h[2], 0.109, .86, splitCell)
      if (split.edge < c.edge - 0.014) {
        edge = split
        width = 0.0022 * smooth(0.61, 0.8, dryness)
      }
    }
    // Opposite signs on adjacent plates keep even sub-texel fissures sharp.
    // Alpha holds the unsigned distance to reject false crossings at ridges.
    const d = clamp(edge.edge / 0.028)
    const signed = 128 + Math.round((edge.h[3] > edge.runner[3] ? 127 : -127) * d)
    const tone = Math.round(155 + 37 * c.h[2] + 38 * noise(0.51 * x, 0.46 * z, 83))
    const depth = (1 - smooth(0.25 * width, width + 0.0001, edge.edge)) * (1 - 0.79 * dust)
    const pixel = pigment((signed << 16) | (Math.round(width * 32000) << 8) | tone, 1, -0.015 * depth, out)
    pixel.coverage = d
    return pixel
  },
  {
    dataMap: true, material: 'earth',
    finish: `
    float aa=clamp(.65*gFp,.00045,.009);
    float d=max(abs(bakedPixel.r-.502)*.0562,.028*bakedPixel.a-.0033);
    float width=.00797*bakedPixel.g;
    float gate=1.-smoothstep(.007,.013+aa,.028*bakedPixel.a);
    vec3 veinDust=gTex(p*.44,.44);
    float dust=smoothstep(.39,.69,veinDust.b);
    vec3 scaleGrain=gTex(p*8.74+.051*grit.gr,8.74);
    float tooth=.0014*(scaleGrain.r-.5)+.0023*(grit.b-.5);
    float e=d-width+tooth;
    float seam=(1.-smoothstep(-aa,aa,e))*gate*smoothstep(0.,aa,width);
    float lip=(1.-smoothstep(.0008,.004+aa,abs(e-.001)))*gate*smoothstep(0.,.002,width);
    float loose=clamp(.17+.71*gI.r+.21*(grit.b-.5),0.,1.);
    float openSeam=seam*(1.-.65*dust)*(1.-.32*loose);
    s.depth=-.015*openSeam;
    s.ao=1.-.37*openSeam;
    float clayOpening=openSeam, oldShade=1.-.18*openSeam;
    s.lit=1.;
    float iron=smoothstep(.19,.77,.57*stain.r+.29*grit.b+.27*loose);
    s.colour=mix(vec3(.489,.317,.194),vec3(.319,.131,.069),iron)*bakedPixel.b;
    s.colour*=1.-.64*openSeam+.38*lip;
    s.slope=-bakedSlope*1.52*lip*(1.-.74*dust);
    ${plateCracks}
    // Efflorescence terminates at the last wet edge. Under a curled
    // section the red, compact interior stays visible in the shade.
    float crest=gState.x<0. ? clamp(gState.z,0.,1.) : 0.;
    float rim=max(.73*bank,lip)*(1.-loss);
    vec3 du=dFdx(gWp), dv=dFdy(gWp);
    vec3 facet=cross(du,dv);
    float wall=gState.x<0. ? 1.-smoothstep(.25,.79,abs(facet.y)/max(1e-12,length(facet))) : 0.;
    float crust=smoothstep(.39,.73,.36*grit.r+.32*crumbs.b+.31*stain.b+.27*rim+.17*crest-.21*loose);
    float travel=gWear*(1.-openSeam)*(1.-wall);
    vec3 lime=vec3(.617,.403,.223)*(.68+.56*crumbs.r);
    s.colour=mix(s.colour,lime,.41*crust*(1.-clayOpening)*(1.-.71*travel));
    s.colour*=1.-.17*travel-.23*bank+.09*crest;
    // On the scarp use vertical coordinates. A top-down sample would
    // stretch a single platelet down the entire cross section.
    if(wall>.001){
      vec2 section=abs(facet.x)>abs(facet.z) ? gWp.zy : gWp.xy;
      vec2 tx=abs(facet.x)>abs(facet.z) ? du.zy : du.xy;
      vec2 ty=abs(facet.x)>abs(facet.z) ? dv.zy : dv.xy;
      vec3 bands=textureGrad(gNoise,section*vec2(4.,15.),tx*vec2(4.,15.),ty*vec2(4.,15.)).rgb;
      vec4 chip=textureGrad(gMineral,section*2.7,tx*2.7,ty*2.7);
      float stratum=smoothstep(.42,.69,.61*bands.r+.39*chip.r);
      vec3 side=mix(vec3(.091,.036,.018),vec3(.312,.144,.069),stratum);
      s.colour=mix(s.colour,side*(.42+.79*chip.r+.36*bands.g),wall);
      s.slope=mix(s.slope,(chip.gb-.5)*.84,wall);
    }
#if LEVEL > 0
    float closeLayer=1.-smoothstep(.002,.011,gFp);
    if(closeLayer>.001){
      // Fine splinters gather along the receding tide mark. Their
      // exposed edges dry to a bright line above a narrow ochre pit.
      vec4 flint=textureGrad(gMineral,p*1.19+.016*grit.rb,gDx*1.19,gDy*1.19);
      float tide=1.-smoothstep(.017,.117,abs(loss-.45+.24*(crumbs.r-.5)));
      float gritPatch=smoothstep(.28,.64,.28*grit.r+.46*crumbs.g+.23*loss+.19*rim);
      float puncture=1.-smoothstep(.22,.38,.54*flint.r+.46*scaleGrain.g);
      float grain=smoothstep(.57,.74,.72*flint.r+.28*scaleGrain.g);
      float chips=closeLayer*(1.-wall)*gritPatch;
      s.colour*=1.+chips*(.69*grain-.71*puncture)+.23*tide;
      s.slope+=chips*(flint.gb-.5)*1.21;
      float notch=(1.-smoothstep(.0,.0026+aa,abs(e)))*gate*(1.-.8*dust);
      s.slope-=notch*bakedSlope*(.69+.38*flint.r);
      s.colour*=1.-.36*notch;
    }
#endif
    s.pores=clamp(.55+.23*loose+.23*rim+.18*wall-.19*travel,0.,1.);
    s.rough=.95-.29*travel+.04*(crumbs.b-.5);
    s.slope*=1.-.26*travel;
    `,
    swell(x, z) {
      const c = plate(x, z)
      return (lipHeight(c) - .005 * (1 - smooth(0, .009, c.edge))) * (1 - .76 * stripping(x, z))
    },
  },
)
clay.coverage = true
clay.runoff = stripping
clay.settle = (wear, fines) => -.009 * wear - .012 * fines
clay.clods = {
  cell: .039, radius: [.002, .022], height: .29, soil: true, share: .64, broken: true, angular: true,
  palette: [0xb08053, 0x986247, 0x70442f], accept: (x, z) => stripping(x, z) > .34
}
clay.dress = (size, centre, at, overview, grid, quality, material, bed) =>
  flakes(size, centre, at, overview, grid, quality, material, undefined, true, bed)
const clayDepth = clay.depth
clay.depth = (x, z) => Math.min(clayDepth(x, z), -.018 * fissure(x, z))
export const country = [
  ...rubble.map(stones),
  volcanic,
  trail('forestFloor', 'Forest floor'),
  trail('forestTrack', 'Forest track'),
  field(false),
  field(true),
  clay,
  trail('slush', 'Slush'),
  trail('ruttedIce', 'Rutted ice'),
]
