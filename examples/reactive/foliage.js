// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Plants for the middle and far distance: needle pictures that keep their
// density when they shrink, and tufts that share the colour of the meadow.
import { BufferAttribute, BufferGeometry, Color, CustomBlending, DataTexture, Group, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, OneFactor, Quaternion, Vector3, ZeroFactor } from 'three'
import { grain, noise, smooth } from '../../src/reactive/terrain.js'

const { PI, ceil, cos, floor, sin } = Math
/** Alpha at which a spray of needles is cut out. */
export const spray = { cut: 0.45 }
/**
 * Cut a material out along its picture with soft edges. The alpha of a pixel
 * only says how much of it is covered. Keep it out of the frame, because the
 * final pass would darken every edge by it.
 */
export function cutOut(material) {
  material.alphaTest = spray.cut; material.alphaToCoverage = true
  material.blending = CustomBlending
  material.blendSrc = OneFactor; material.blendDst = ZeroFactor
  material.blendSrcAlpha = ZeroFactor; material.blendDstAlpha = OneFactor
  return material
}

/**
 * Halve RGBA pixels again and again. Every level scales its alpha until as
 * many texels pass the cut as in the full picture. Colours are weighted by
 * alpha, so no dark rim creeps in from the empty part.
 */
export function coverageMips(data, size, cut = spray.cut) {
  const levels = [{ data, size }], limit = cut * 255
  const share = (a, k) => { let n = 0; for (let i = 3; i < a.length; i += 4) if (a[i] * k > limit) n++; return 4 * n / a.length }
  const want = share(data, 1)
  // Average the true values. The scaled ones are only for the picture.
  let from = Float32Array.from(data)
  for (let n = size >> 1; n >= 1; n >>= 1) {
    const to = new Float32Array(4 * n * n), out = new Uint8ClampedArray(4 * n * n)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const k = 4 * (y * n + x)
      let weight = 0
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const s = 4 * ((2 * y + v) * 2 * n + 2 * x + u), a = from[s + 3] + 0.01
        weight += a; to[k + 3] += from[s + 3] / 4
        for (let c = 0; c < 3; c++) to[k + c] += from[s + c] * a
      }
      for (let c = 0; c < 3; c++) to[k + c] /= weight
    }
    let low = 0.25, high = 16
    for (let i = 0; i < 14; i++) { const mid = (low + high) / 2; if (share(to, mid) < want) low = mid; else high = mid }
    const scale = want - share(to, low) < share(to, high) - want ? low : high
    for (let i = 0; i < out.length; i++) out[i] = i % 4 === 3 ? to[i] * scale : to[i]
    levels.push({ data: out, size: n }); from = to
  }
  return levels
}
/** The same for a loaded square picture, as canvases for both renderers. */
export function mipsOfSpray(image) {
  const canvas = size => Object.assign(document.createElement('canvas'), { width: size, height: size }), first = canvas(image.width)
  const pen = first.getContext('2d', { willReadFrequently: true })
  pen.drawImage(image, 0, 0)
  return coverageMips(pen.getImageData(0, 0, image.width, image.width).data, image.width).map(({ data, size }, i) => {
    if (!i) return first
    const c = canvas(size)
    c.getContext('2d').putImageData(new ImageData(data, size, size), 0, 0)
    return c
  })
}

/**
 * Light blades like the meadow they stand in: bend their normals upwards and
 * give each triangle a back with the same normals. A double sided material
 * would flip them and darken every second blade.
 */
export function faceUp(source, lift) {
  const g = source.clone(), n = g.attributes.normal, v = new Vector3(), ix = source.index.array, both = new (ix.constructor)(ix.length * 2)
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i)
    if (v.y < 0) v.negate()
    v.multiplyScalar(1 - lift); v.y += lift; v.normalize()
    n.setXYZ(i, v.x, v.y, v.z)
  }
  for (let i = 0; i < ix.length; i += 3) { both.set([ix[i], ix[i + 1], ix[i + 2], ix[i], ix[i + 2], ix[i + 1]], 2 * i) }
  g.setIndex(new BufferAttribute(both, 1))
  return g
}

/** A tuft of bent blades, one unit high. Roots carry the shade of the sod, tips the light. */
function tuft(blades, seed, wide, thick) {
  const p = [], n = [], c = [], index = []
  for (let b = 0; b < blades; b++) {
    const r = k => grain(b, k, seed), a = r(1) * 2 * PI, out = wide * Math.sqrt(r(2)), lean = 0.25 + 0.7 * r(3), h = 0.55 + 0.45 * r(4), turn = a + (r(5) - 0.5) * 2.4
    const x = cos(a) * out, z = sin(a) * out, dx = cos(turn) * lean, dz = sin(turn) * lean, wx = -sin(turn + r(6)) * thick, wz = cos(turn + r(6)) * thick
    const straw = r(7) < 0.2 ? 1 : 0, t = 0.8 + 0.4 * r(8), at = p.length / 3
    for (const [v, w] of [[0, 1], [0.55, 0.8], [1, 0]]) for (const side of w ? [-1, 1] : [0]) {
      p.push(x + dx * v * v * h + side * w * wx, v * h * (1 - 0.18 * lean * v), z + dz * v * v * h + side * w * wz)
      n.push(dx * 0.3, 1, dz * 0.3)
      const light = t * (0.55 + 0.8 * v)
      c.push(light * (1 + 0.75 * straw * v), light * (1 + 0.25 * straw * v), light * (1 + 0.5 * straw * v))
    }
    index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3, at + 2, at + 3, at + 4)
  }
  return faceUp(geometry({ position: p, normal: n, color: c }, index), 0.5)
}

function geometry(parts, index) {
  const g = new BufferGeometry()
  for (const name in parts) g.setAttribute(name, new BufferAttribute(new Float32Array(parts[name]), name === 'uv' ? 2 : 3))
  g.setIndex(new BufferAttribute(new Uint16Array(index), 1))
  return g
}

/** A solid spruce of ragged skirts, to stand inside the needles of a far tree. */
export function spruceCore(high, seed, snow) {
  const p = [], c = [], index = [], tiers = 24, boughs = 13
  const dark = snow ? [0.2, 0.25, 0.3] : [0.016, 0.027, 0.015], light = snow ? [0.74, 0.79, 0.86] : [0.05, 0.078, 0.036]
  const put = (x, y, z, k) => { p.push(x, y, z); for (let i = 0; i < 3; i++) c.push(dark[i] + (light[i] - dark[i]) * k); return p.length / 3 - 1 }
  for (let t = 0; t < tiers; t++) {
    const turn = 2 * PI * grain(t, 3, seed + 4), u = Math.max(0, t + 0.7 * (grain(t, 5, seed + 4) - 0.5)) / tiers, y = high * (0.07 + 0.93 * u ** 0.92), r = high * 0.175 * (1 - u) ** 0.86 * (0.82 + 0.34 * grain(t, 7, seed + 4)) + 0.05, drop = 0.34 * r + high * 0.018
    const top = put(0, y + high * 0.05 * (1 - 0.5 * u), 0, 0.1), rim = []
    for (let i = 0; i < 2 * boughs; i++) {
      const out = i % 2 === 0, v = grain(i, t, seed), a = (i + 0.7 * grain(i, t, seed + 1)) / boughs * PI + turn
      const far = r * (out ? 0.78 + 0.4 * v : 0.4 + 0.14 * v)
      rim.push(put(cos(a) * far, y - drop * (out ? 0.7 + 0.5 * v : 0.35), sin(a) * far, out ? 0.55 + 0.45 * v : 0.12))
    }
    for (let i = 0; i < rim.length; i++) index.push(top, rim[(i + 1) % rim.length], rim[i])
  }
  const foot = put(0, 0, 0, 0), a = put(0.16, high * 0.2, 0, 0), b = put(-0.08, high * 0.2, 0.14, 0), d = put(-0.08, high * 0.2, -0.14, 0)
  index.push(foot, a, b, foot, b, d, foot, d, a)
  const g = geometry({ position: p, color: c }, index)
  g.computeVertexNormals()
  return g
}

/** A picture of short blades on an empty ground, drawn once at the start. */
function swardPicture(seed) {
  const n = 256, data = new Uint8ClampedArray(4 * n * n)
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 170
  for (let b = 0; b < 96; b++) {
    // The tuft is highest in its middle and runs out at both sides.
    const r = k => grain(b, k, seed), place = 0.06 + 0.88 * (r(2) + r(9)) / 2, high = n * (0.16 + 0.3 * r(1) + 0.52 * r(1) ** 2) * (1 - 1.9 * Math.abs(place - 0.5)) + 6, foot = n * place, bend = n * 0.34 * (r(3) - 0.5), wide = 1.7 + 2.2 * r(4), straw = r(5) < 0.16, t = 0.7 + 0.5 * r(6)
    for (let y = 0; y < high; y++) {
      const v = y / high, x = foot + bend * v * v, w = wide * (1 - v * v), shade = 200 * t * (0.6 + 0.5 * v)
      for (let i = Math.max(1, floor(x - w - 1)); i <= Math.min(n - 2, x + w + 1); i++) {
        const a = Math.min(1, w + 0.5 - Math.abs(i - x)), k = 4 * (y * n + i)
        if (a * 255 <= data[k + 3]) continue
        data[k] = shade * (straw ? 1.25 : 1); data[k + 1] = shade * (straw ? 1.05 : 1); data[k + 2] = shade * (straw ? 1.2 : 1); data[k + 3] = 255 * a
      }
    }
  }
  const map = new DataTexture(data, n, n)
  map.mipmaps = coverageMips(data, n).map(({ data: pixels, size }) => ({ data: new Uint8Array(pixels.buffer), width: size, height: size }))
  map.magFilter = LinearFilter; map.minFilter = LinearMipmapLinearFilter; map.generateMipmaps = false; map.anisotropy = 4; map.needsUpdate = true
  return map
}
/** Three crossed cards, one unit wide and high. */
function cards() {
  const p = [], n = [], c = [], uv = [], index = []
  for (let i = 0; i < 3; i++) {
    const a = i * PI / 3 + 0.2, x = cos(a) / 2, z = sin(a) / 2, k = p.length / 3, off = 0.08 * (i - 1)
    for (const [s, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      p.push(x * s - z * off, y, z * s + x * off); n.push(0, 1, 0); uv.push((s + 1) / 2, y)
      const light = 0.85 + 0.45 * y; c.push(light, light, light)
    }
    index.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  return faceUp(geometry({ position: p, normal: n, color: c, uv }, index), 1)
}

// from and to are metres from the edge of the lane, behind and ahead the
// strip along it. The eye looks back over the track.
const rings = [
  { pace: 0.14, from: -0.1, to: 1.9, ahead: 6, behind: 18, high: 0.075, blades: 8, wide: 0.9, thick: 0.045 },
  { pace: 0.21, from: 0, to: 3.4, ahead: 6, behind: 26, high: 0.13, across: 0.4 },
  { pace: 0.32, from: 2.9, to: 9.5, ahead: 10, behind: 42, high: 0.22, across: 0.66 },
  { pace: 0.43, from: 8.5, to: 27, ahead: 14, behind: 46, high: 0.3, across: 0.88, last: true }
]
const strip = 4

// Near tufts are real blades. Everything wider is a picture of them on crossed
// cards, in the colour of the sod below.
/** Tufts along both sides of the lane in strips that are filled one per frame. */
export function makeSward({ seed, lean, material, border, floor: bed, hue }) {
  const group = new Group(), matrix = new Matrix4(), at = new Vector3(), q = new Quaternion(), size = new Vector3(), up = new Vector3(0, 1, 0), slope = new Vector3(), tip = new Quaternion(), tone = new Color()
  const none = new Matrix4().makeScale(0, 0, 0), base = new Color(0.125, 0.134, 0.05), bright = 1.42
  const picture = swardPicture(seed), flat = material.clone()
  flat.map = picture; cutOut(flat)
  const sets = rings.map((ring, k) => {
    const pace = ring.pace * (lean ? 1.35 : 1), slots = ceil((ring.ahead + ring.behind) / strip) + 1, room = 2 * ceil(strip / pace + 1) * ceil((ring.to - ring.from + 0.8) / pace)
    const mesh = new InstancedMesh(ring.blades ? tuft(ring.blades, seed + k, ring.wide, ring.thick) : cards(), ring.blades ? material : flat, slots * room)
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.setColorAt(0, tone.setScalar(1)); group.add(mesh)
    for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, none)
    return { ...ring, pace, slots, room, mesh, held: new Array(slots).fill(null) }
  })
  function fill(set, k) {
    const { pace, from, to, room, mesh, slots, high, across: span, last } = set, slot = ((k % slots) + slots) % slots
    let n = slot * room
    const end = n + room
    for (let j = floor(k * strip / pace); j * pace < (k + 1) * strip; j++) {
      if (j * pace < k * strip) continue
      for (const side of [-1, 1]) for (let i = floor(1.1 / pace); n < end; i++) {
        const r = s => grain(i * side, j, seed + 50 + s), x = (i + r(1)) * pace, z = (j + r(2)) * pace, d = x - border(side, z)
        if (x > to + 2.6) break
        // Thin out towards the far edge and leave worn gaps near the lane.
        const gap = smooth(-0.2, 0.3, noise(side * x * 1.3, z * 1.3, seed + 7)), keep = (0.55 + 0.45 * gap) * (last ? 1 - 0.8 * smooth(0.6 * to, to, d) : 1) * smooth(from - 0.05, from + 0.3, d)
        if (d < from || d > to || r(3) > keep) continue
        const v = r(4), h = high * (0.55 + 0.9 * v) * (0.7 + 0.5 * gap)
        hue(side * x, z, d, tone).multiply(base).multiplyScalar((span ? bright : 1) * (0.85 + 0.35 * r(5)))
        // A few dry stalks between the green.
        if (r(6) < 0.13) { tone.r *= 1.3; tone.g *= 1.1; tone.b *= 1.35 }
        const foot = bed(side * x, z, d)
        at.set(side * x, foot - (span ? 0.12 * h : 0.006), z); q.setFromAxisAngle(up, v * 60)
        // On the hill a tuft leans with the slope. So it is as bright as the sod
        // around it and does not glow on the side away from the sun.
        if (d > 2.4) q.premultiply(tip.setFromUnitVectors(up, slope.set((foot - bed(side * (x + 0.6), z, d + 0.6)) * side / 0.6, 1, (foot - bed(side * x, z + 0.6, d)) / 0.6).normalize()))
        const across = span ? span * (0.8 + 0.4 * r(7)) : pace * (0.55 + 0.35 * r(7))
        mesh.setMatrixAt(n, matrix.compose(at, q, size.set(across, h, across))); mesh.setColorAt(n++, tone)
      }
    }
    for (; n < end; n++) mesh.setMatrixAt(n, none)
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true
    set.held[slot] = k
  }
  return {
    group,
    update(z, all) {
      for (const set of sets) for (let k = floor((z - set.ahead) / strip); k * strip < z + set.behind; k++) {
        if (set.held[((k % set.slots) + set.slots) % set.slots] === k) continue
        fill(set, k)
        if (!all) return
      }
    },
    dispose() { for (const { mesh } of sets) mesh.dispose(); picture.dispose(); flat.dispose() }
  }
}
