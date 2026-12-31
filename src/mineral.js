// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to let the node bed skip buried mineral samples.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three'
import { step } from './prepared.js'
import { hash4 } from './hash.js'

// One texel represents 0.39 mm of grit or 0.78 mm of washed gravel.
// Pack pigment, two signed slopes and roughness (gravel uses the last byte for height).
const cache = []
export function mineralMap(gravel = false, fineSoil = false) {
  const N = fineSoil ? 192 : 512,
    count = N * N
  const at = fineSoil ? (x, z) => ((x + N) % N) + N * ((z + N) % N) : (x, z) => (x & 511) + N * (z & 511)
  function bake() {
    const height = new Float32Array(count),
      bytes = new Uint8ClampedArray(count * 4)
    for (let i = 0; i < count; i++) {
      const [a, b, c] = hash4(i, 0, 317)
      height[i] = gravel ? 0.23 * a : 0.52 * a
      bytes[4 * i] = gravel ? 75 + 44 * b : 47 + 162 * b
      bytes[4 * i + 3] = gravel ? 0 : 70 + 120 * c
    }
    // Place large grains first, then fill the exposed cement with smaller chips.
    for (let i = 0; i < (fineSoil ? 6100 : gravel ? 26000 : 45000); i++) {
      const [a, b, c, d] = hash4(i, 1, 318)
      const x = a * N,
        z = b * N,
        r = gravel ? 3.2 + 9.6 * c * Math.exp(-i / 2100) : 0.6 + 3.3 * c ** 4
      if (gravel && height[at(Math.floor(x), Math.floor(z))] > 0.25) continue
      const [e, f, g] = hash4(i, 2, 319)
      const cos = Math.cos(e * 6.28),
        sin = Math.sin(e * 6.28),
        ratio = 1 + 0.64 * f
      for (let j = Math.floor(z - r); j <= z + r; j++)
        for (let k = Math.floor(x - r); k <= x + r; k++) {
          const u = (k - x) * cos + (j - z) * sin,
            v = ((j - z) * cos - (k - x) * sin) * ratio
          const l = 1 - (u * u + v * v) / (r * r)
          if (l <= 0) continue
          const h = Math.sqrt(l) * (gravel ? 0.6 + r * 0.32 : 0.28 + 0.64 * g)
          const p = at(k, j)
          if (h <= height[p]) continue
          height[p] = h
          bytes[p * 4] = gravel ? (51 + 163 * d ** 1.5) * (0.71 + 0.29 * l) : 18 + 218 * d
          bytes[p * 4 + 3] = gravel ? 57 * h : 190 - 128 * d
        }
    }
    for (let z = 0; z < N; z++)
      for (let x = 0; x < N; x++) {
        const p = 4 * at(x, z),
          k = gravel ? 57 : 104
        bytes[p + 1] = 128 + k * (height[at(x - 1, z)] - height[at(x + 1, z)])
        bytes[p + 2] = 128 + k * (height[at(x, z - 1)] - height[at(x, z + 1)])
      }
    return new Uint8Array(bytes.buffer)
  }
  const t = new DataTexture((cache[fineSoil ? 2 : +gravel] ??= step('mineral,' + (fineSoil ? 2 : +gravel), bake).slice()), N, N)
  t.wrapS = t.wrapT = RepeatWrapping
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

export const mineralGLSL = `
#ifdef WOOD_GRAIN
float gTimber=0.;
#endif
#ifdef MIXED_SNOW
float gSnowShare=0.;
#endif
void sampleMineral(vec2 p, vec2 dx, vec2 dy, inout Surface s){
#if defined(IMPRINTS) || defined(GROWTH)
  // Take derivatives across the whole quad, even at a moss boundary.
  vec3 du=dFdx(gWp), dv=dFdy(gWp);
#endif
#ifdef NODE_MOSS
  if(mossHidden()) return;
#endif
  const mat2 turn=mat2(.8,.6,-.6,.8);
#ifdef CAMP_SOIL
  p*=2.666667; dx*=2.666667; dy*=2.666667;
#endif
#ifdef IMPRINTS
  vec4 a=soilSample(gMineral,p*5.,dx*5.,dy*5.)-.5;
  vec4 b=soilSample(gMineral,turn*p*2.813,turn*dx*2.813,turn*dy*2.813)-.5;
#else
  vec4 a=textureGrad(gMineral,p*5.,dx*5.,dy*5.)-.5;
  vec4 b=textureGrad(gMineral,turn*p*2.813,turn*dx*2.813,turn*dy*2.813)-.5;
#endif
  // At eye height one pixel spans several fine grains. A third, coarser
  // band supplies millimetre detail while the first two mip towards grey.
  const mat2 skew=mat2(.384615,.923077,-.923077,.384615);
#ifdef IMPRINTS
  vec4 c=soilSample(gMineral,skew*p*.643,skew*dx*.643,skew*dy*.643)-.5;
#else
  vec4 c=textureGrad(gMineral,skew*p*.643,skew*dx*.643,skew*dy*.643)-.5;
#endif
#if defined(IMPRINTS) || defined(GROWTH)
  // Reproject grain onto the two wall planes. Derivatives include the
  // actual vertical displacement, so the wall gets the same grain pitch.
  vec3 face=gFace(du,dv);
  if(face.y<.96){
    float pitch=1.23*512./float(textureSize(gMineral,0).x);
    vec4 wall=mix(textureGrad(gMineral,gWp.xy*pitch,du.xy*pitch,dv.xy*pitch),
      textureGrad(gMineral,gWp.zy*pitch,du.zy*pitch,dv.zy*pitch),
      smoothstep(-.2,.2,face.x-face.z))-.5;
    float bank=1.-smoothstep(.59,.96,face.y);
    c=mix(c,wall,bank);
    a*=1.-bank;
    b*=1.-bank;
  }
#endif
  float footprint=max(length(dx),length(dy));
  float mid=smoothstep(.0007,.003,footprint);
  float strength=smoothstep(.22,.85,s.rough)*(1.-s.metal*.7);
#ifdef NODE_MOSS
  strength=mossMineral(strength);
#endif
#ifdef MIXED_SNOW
  strength*=1.-gSnowShare;
#endif
#ifdef WOOD_GRAIN
  strength*=1.-.605*gTimber;
#endif
  s.colour*=max(.24,1.+strength*(a.r*1.14+b.r*.86+c.r*(.42+.86*mid)));
  s.slope+=strength*(a.gb+.74*b.gb*turn+(.42+.64*mid)*c.gb*skew);
  s.rough+=strength*(a.a*.34+b.a*.19+.22*c.a);
}
#ifdef SAND_GRAIN
float gSand=0.;
#endif
void mineral(vec2 p, vec2 dx, vec2 dy, inout Surface s){
#ifdef SAND_GRAIN
  // The smaller projection belongs to the deposit. Never change its
  // pitch while blending. Keep the two slope variances independent.
  Surface fine=s;
  if(gSand>0.){
    sampleMineral(p*3.35,dx*3.35,dy*3.35,fine);
    fine.slope=mix(s.slope,fine.slope,.44);
    fine.colour=mix(s.colour,fine.colour,.61);
  }
  if(gSand<1.)sampleMineral(p,dx,dy,s);
  s.slope=mix(s.slope,fine.slope,gSand);
  s.colour=mix(s.colour,fine.colour,gSand);
  s.rough=mix(s.rough,fine.rough,gSand);
#else
  sampleMineral(p,dx,dy,s);
#endif
}`

// A compressed lower layer of pine needles. Later strokes cover the shadows
// of earlier ones. Wrapping the strokes themselves keeps every mip seamless.
let fibres, fallen, sprays
export function needleMap(leaves = false, forest = false) {
  const n = 512
  if (!forest && !fibres) {
    fibres = new Uint8Array(n * n * 4)
    for (let i = 0; i < 5800; i++) {
      const [x, z, r, u] = hash4(i, 4, 284),
        [a, b, c] = hash4(i, 5, 285)
      const len = 26 + 68 * r,
        angle = u * 6.283
      const dx = Math.cos(angle),
        dz = Math.sin(angle)
      for (let j = 0; j < len; j++) {
        const f = j / len,
          bend = f * (1 - f) * (a - 0.5) * 24
        for (let w = -4; w <= 4; w++) {
          const px = Math.floor(x * n + dx * j - dz * (w + bend))
          const pz = Math.floor(z * n + dz * j + dx * (w + bend))
          const k = 4 * ((px & 511) + n * (pz & 511))
          if (Math.abs(w) > 1 + b - f) {
            fibres[k] *= 0.79
            continue
          }
          fibres[k] = (71 + 148 * c) * (0.91 + 0.09 * w)
          fibres[k + 1] = 128 - 69 * w * dz
          fibres[k + 2] = 128 + 69 * w * dx
          fibres[k + 3] = 255
        }
      }
    }
  }
  const bytes = forest ? (sprays ??= pineBed(n)) : leaves ? (fallen ??= leafBed(fibres.slice(), n)) : fibres
  const t = new DataTexture(bytes, n, n)
  t.wrapS = t.wrapT = RepeatWrapping
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}
// Each texel spans one millimetre. A spray of fallen needles shares a
// direction, but each blade bends and tapers separately. R and the slopes
// are coverage weighted so thin strands also read in the mip levels.
function pineBed(n) {
  const bed = new Uint8Array(n * n * 4), mask = n - 1
  for (let k = 0; k < bed.length; k += 4) bed[k + 1] = bed[k + 2] = 128
  for (let i = 0; i < 318; i++) {
    const [x, z, turn, count] = hash4(i, 2, 286)
    for (let j = 0; j < 2 + Math.floor(5 * count); j++) {
      const [a, b, d, r] = hash4(i, j, 287)
      const [bend, hue, size] = hash4(i, j, 288)
      const angle = 6.283 * turn + 1.64 * (d - .5)
      const u = Math.cos(angle), v = Math.sin(angle)
      const length = 32 + 47 * r, width = .63 + .36 * size
      const start = x * n + 69 * (a - .5), base = z * n + 69 * (b - .5)
      for (let k = 0; k <= length; k++) {
        const t = k / length, bow = (bend - .5) * 29 * t * (1 - t)
        const px = start + u * k - v * bow, pz = base + v * k + u * bow
        const cx = Math.round(px), cz = Math.round(pz)
        for (let l = -2; l <= 2; l++) for (let m = -2; m <= 2; m++) {
          const ix = cx + m, iz = cz + l
          const along = u * (ix - px) + v * (iz - pz)
          if (Math.abs(along) > .5) continue
          const side = u * (iz - pz) - v * (ix - px)
          const cover = Math.min(1, width * (1 - .73 * t * t) + .5 - Math.abs(side))
          if (cover <= 0) continue
          const at = 4 * ((ix & mask) + n * (iz & mask)), rest = 1 - cover
          bed[at] = rest * bed[at] + cover * (54 + 157 * hue) * (1 - .16 * t + .18 * side)
          bed[at + 1] = rest * bed[at + 1] + cover * (128 - 82 * side * v)
          bed[at + 2] = rest * bed[at + 2] + cover * (128 + 82 * side * u)
          bed[at + 3] = rest * bed[at + 3] + cover * 255
        }
      }
    }
  }
  return bed
}
// Dark fallen leaves under the curled geometry. Each carries a rib, side
// veins, scalloped edges and a short shadow on the layer below.
function leafBed(bytes, n) {
  for (let i = 0; i < 380; i++) {
    const [x, z, r, u] = hash4(i, 6, 286),
      [a, b, c] = hash4(i, 7, 287)
    const length = 16 + 23 * r,
      width = length * (0.31 + 0.46 * a),
      dx = Math.cos(6.283 * u),
      dz = Math.sin(6.283 * u)
    const reach = length + 4
    for (let j = -Math.ceil(reach); j <= reach; j++)
      for (let k = -Math.ceil(reach); k <= reach; k++) {
        const along = (j * dx + k * dz) / length,
          across = (k * dx - j * dz) / width
        const side = across + 0.17 * Math.sin(along * 4 + b * 5)
        const lobe = 1 + 0.13 * Math.cos(along * 14 + side * 2)
        const d = along * along + side * side * lobe
        if (d > 1.24) continue
        const index = 4 * (((Math.floor(x * n) + j) & 511) + n * ((Math.floor(z * n) + k) & 511))
        if (d > 1) {
          bytes[index] *= 0.52
          continue
        }
        const rib = Math.abs(side) < 0.047 || Math.cos(20 * along - 9 * Math.abs(side)) > 0.96
        const light = 0.93 + 0.26 * side - 0.29 * d + 0.13 * Math.cos(8 * along + side * 6) + (rib ? 0.22 : 0)
        bytes[index] = Math.min(255, (83 + 136 * c) * light)
        const slope = 56 * Math.sign(side) + 27 * Math.sin(13 * along)
        bytes[index + 1] = 128 - slope * dz
        bytes[index + 2] = 128 + slope * dx
        bytes[index + 3] = 255
      }
  }
  return bytes
}
