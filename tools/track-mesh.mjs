// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Mesh helpers of tools/bake-tracks.mjs: joinery, edge splitting, sky
// visibility and the packed file. Every part is { rig, mat, geometry } with
// position, normal, uv and linear colour. UVs count tiles of the finish.
import {
  BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, LatheGeometry,
  Matrix4, Quaternion, Vector2, Vector3
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { noise as flat } from '../src/reactive/terrain.js'

export const tau = Math.PI * 2
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const mix = (a, b, t) => a + (b - a) * t
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
/** Value noise in three dimensions from three planes, about -0.5 to 0.5. */
export const noise = (x, y, z, seed = 1) => (flat(x + 17.3, y + z * 0.37, seed) + flat(y + 4.1, z + x * 0.41, seed + 5) + flat(z + 9.7, x + y * 0.43, seed + 11)) * 0.62
export function random(seed) {
  let s = seed >>> 0
  return () => {
    s = s + 0x6d2b79f5 | 0
    let t = Math.imul(s ^ s >>> 15, 1 | s)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}
const up = new Vector3(0, 1, 0)

export function paint(g, colour) {
  const c = new Color(colour), n = g.attributes.position.count, data = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) c.toArray(data, i * 3)
  g.setAttribute('color', new Float32BufferAttribute(data, 3))
  return g
}
/** Squared timber or bar from a to b, grain along U. */
export function beam(a, b, w, d, { tile = 0.64, cut = 0.006, side } = {}) {
  const start = new Vector3(...a), axis = new Vector3(...b).sub(start), length = axis.length()
  const g = new RoundedBoxGeometry(w, length, d, 2, Math.min(cut, w / 3, d / 3))
  const { position: p, normal: n, uv } = g.attributes, off = (a[0] * 3.1 + a[1] * 7.7 + b[2] * 5.3 + w * 31) % 1
  for (let i = 0; i < p.count; i++) {
    const face = Math.abs(n.getX(i)) > Math.abs(n.getZ(i)) ? p.getZ(i) + w : p.getX(i)
    if (Math.abs(n.getY(i)) > 0.8) uv.setXY(i, p.getX(i) / tile * 0.3 + off, p.getZ(i) / tile)
    else uv.setXY(i, p.getY(i) / tile + off, face / tile + off * 3)
  }
  const y = axis.clone().normalize(), q = new Quaternion().setFromUnitVectors(up, y)
  if (side) {
    const z = new Vector3().crossVectors(new Vector3(...side), y).normalize(), x = new Vector3().crossVectors(y, z)
    q.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
  }
  return g.applyQuaternion(q).translate(...start.addScaledVector(axis, 0.5))
}
export function rod(a, b, r, { n = 14, tile = 0.64, r2 = r } = {}) {
  const start = new Vector3(...a), axis = new Vector3(...b).sub(start), l = axis.length()
  const g = new CylinderGeometry(r2, r, l, n, Math.max(1, Math.round(l / 0.15))), uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * l / tile, uv.getX(i) * tau * r / tile)
  return g.applyQuaternion(new Quaternion().setFromUnitVectors(up, axis.normalize())).translate(...start.lerp(new Vector3(...b), 0.5))
}
/** Turned part about local X. The profile lists [x, radius] and keeps corners sharper than `crease`. */
export function turned(profile, { n = 64, tile = 0.64, crease = 0.5 } = {}) {
  const rows = []
  for (const [i, p] of profile.entries()) {
    rows.push(p)
    const a = profile[i - 1], b = profile[i + 1]
    if (!a || !b) continue
    const t = Math.atan2(p[1] - a[1], p[0] - a[0]) - Math.atan2(b[1] - p[1], b[0] - p[0])
    if (Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) > crease) rows.push(null, p)
  }
  const pieces = []
  let run = [], along = 0
  const flush = () => {
    if (run.length > 1) {
      const g = new LatheGeometry(run.map(([x, r]) => new Vector2(r, x)), n), uv = g.attributes.uv
      const R = Math.max(...run.map(q => q[1])), s = [0]
      for (let i = 1; i < run.length; i++) s.push(s[i - 1] + Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]))
      const around = Math.max(1, Math.round(tau * R / tile))
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * around, (along + s[i % run.length]) / tile)
      along += s.at(-1)
      pieces.push(g.rotateZ(-Math.PI / 2))
    }
    run = []
  }
  for (const r of rows) { if (r) run.push(r); else flush() }
  flush()
  return pieces
}
/** Smooth surface over a grid. at(u, v) returns x, y, z and optionally texture coordinates. */
export function grid(nu, nv, at, { flip = false, wrap = false } = {}) {
  const p = [], uv = [], ix = [], s = nu + 1
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const q = at(i / nu, j / nv); p.push(q[0], q[1], q[2]); uv.push(q[3] ?? i / nu, q[4] ?? j / nv)
    if (i && j) { const c = j * s + i; ix.push(...flip ? [c - s - 1, c - 1, c - s, c - s, c - 1, c] : [c - s - 1, c - s, c - 1, c - s, c, c - 1]) }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(p, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setIndex(ix); g.computeVertexNormals()
  if (wrap) {
    const n = g.attributes.normal
    for (let j = 0; j <= nv; j++) {
      const a = j * s, b = a + nu, v = new Vector3().fromBufferAttribute(n, a).add(new Vector3().fromBufferAttribute(n, b)).normalize()
      n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z)
    }
  }
  return g
}
/** Clod pressed onto a surface. */
export function lump(at, normal, size, seed) {
  const g = mergeVertices(new IcosahedronGeometry(1, 1).deleteAttribute('normal').deleteAttribute('uv')), p = g.attributes.position, v = new Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    v.multiplyScalar(1 + 0.75 * noise(v.x * 1.9 + seed, v.y * 1.9, v.z * 1.9, 7)).multiply(new Vector3(size[0], size[1], size[2] ?? size[0]))
    p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()
  g.applyQuaternion(new Quaternion().setFromUnitVectors(up, new Vector3(...normal).normalize())).translate(...at)
  return boxUv(g, 0.5)
}
/** Project a finish from the nearest axis. Vertices split where the axis changes, shading stays smooth. */
export function boxUv(g, tile) {
  const a = g.index ? g.toNonIndexed() : g, { position: p, normal: n } = a.attributes, uv = new Float32Array(p.count * 2), f = new Vector3(), b = new Vector3(), c = new Vector3()
  for (let i = 0; i < p.count; i += 3) {
    f.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(f); c.fromBufferAttribute(p, i + 2).sub(f); b.cross(c)
    const x = Math.abs(b.x), y = Math.abs(b.y) * 1.1, z = Math.abs(b.z), k = y > x && y > z ? 1 : x > z ? 0 : 2
    for (let j = i; j < i + 3; j++) {
      uv[j * 2] = (k === 0 ? p.getZ(j) : p.getX(j)) / tile; uv[j * 2 + 1] = (k === 1 ? p.getZ(j) : p.getY(j)) / tile + k * 0.37
    }
  }
  a.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  return mergeVertices(a, 1e-5)
}
/** Split edges longer than the limit. Shared edges split alike, so no cracks open. */
export function split(g, limit, rounds = 6) {
  const names = Object.keys(g.attributes), size = names.map(k => g.attributes[k].itemSize), data = names.map(k => Array.from(g.attributes[k].array))
  let index = g.index ? Array.from(g.index.array) : Array.from({ length: g.attributes.position.count }, (_, i) => i)
  const P = data[names.indexOf('position')]
  for (let round = 0; round < rounds; round++) {
    const mid = new Map(), next = []
    let cut = false
    const half = (a, b) => {
      const d = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2])
      if (d <= limit) return -1
      const key = a < b ? a * 1e7 + b : b * 1e7 + a
      if (!mid.has(key)) {
        mid.set(key, P.length / 3)
        names.forEach((_, k) => { for (let j = 0; j < size[k]; j++) data[k].push((data[k][a * size[k] + j] + data[k][b * size[k] + j]) / 2) })
      }
      cut = true
      return mid.get(key)
    }
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i], index[i + 1], index[i + 2]], x = half(a, b), y = half(b, c), z = half(c, a)
      const poly = [a, x, b, y, c, z].filter(v => v >= 0)
      if (poly.length === 3) next.push(a, b, c)
      else if (poly.length === 6) next.push(a, x, z, x, b, y, z, y, c, x, y, z)
      else if (poly.length === 4) {
        if (x >= 0) next.push(a, x, c, x, b, c)
        else if (y >= 0) next.push(a, b, y, a, y, c)
        else next.push(a, b, z, b, c, z)
      } else if (x < 0) next.push(y, c, z, a, b, y, a, y, z)
      else if (y < 0) next.push(a, x, z, x, b, c, x, c, z)
      else next.push(x, b, y, a, x, y, a, y, c)
    }
    index = next
    if (!cut) break
  }
  // Drop slivers without area and the vertices only they used.
  const A = new Vector3(), B = new Vector3(), C = new Vector3(), place = new Map(), kept = [], order = []
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]]
    A.fromArray(P, a * 3); B.fromArray(P, b * 3).sub(A); C.fromArray(P, c * 3).sub(A)
    if (B.cross(C).length() < 1e-9) continue
    for (const v of [a, b, c]) { if (!place.has(v)) { place.set(v, order.length); order.push(v) } kept.push(place.get(v)) }
  }
  const out = new BufferGeometry()
  names.forEach((k, i) => out.setAttribute(k, new Float32BufferAttribute(order.flatMap(v => data[i].slice(v * size[i], (v + 1) * size[i])), size[i])))
  out.setIndex(kept)
  const n = out.attributes.normal, v = new Vector3()
  for (let i = 0; i < n.count; i++) { v.fromBufferAttribute(n, i).normalize(); n.setXYZ(i, v.x, v.y, v.z) }
  return out
}

/** Share of the sky each vertex sees, from depth pictures along many directions. */
export function skyView(parts, blockers = parts, { dirs = 144, size = 420, below = 0.42, lift = 0.008 } = {}) {
  const tri = []
  for (const { geometry: g } of blockers) {
    const p = g.attributes.position.array, ix = g.index.array
    for (let i = 0; i < ix.length; i++) tri.push(p[ix[i] * 3], p[ix[i] * 3 + 1], p[ix[i] * 3 + 2])
  }
  const T = Float32Array.from(tri), Q = new Float32Array(T.length)
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (let i = 0; i < T.length; i += 3) for (let k = 0; k < 3; k++) { box[k] = Math.min(box[k], T[i + k]); box[k + 3] = Math.max(box[k + 3], T[i + k]) }
  const mid = [0, 1, 2].map(k => (box[k] + box[k + 3]) / 2), R = Math.hypot(...[0, 1, 2].map(k => box[k + 3] - box[k])) / 2 + 0.03
  const seen = parts.map(({ geometry: g }) => new Float32Array(g.attributes.position.count)), all = seen.map(a => new Float32Array(a.length))
  const z = new Float32Array(size * size), d = new Vector3(), a = new Vector3(), b = new Vector3(), s = (size - 2) / (2 * R)
  for (let k = 0; k < dirs; k++) {
    const y = 1 - 2 * (k + 0.5) / dirs, r = Math.sqrt(1 - y * y), t = k * 2.399963
    d.set(r * Math.cos(t), y, r * Math.sin(t)); a.set(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(); b.crossVectors(d, a)
    const weight = y > 0 ? 1 : below
    z.fill(-Infinity)
    const px = (x, y, w) => ((x - mid[0]) * a.x + (y - mid[1]) * a.y + (w - mid[2]) * a.z + R) * s + 1
    const py = (x, y, w) => ((x - mid[0]) * b.x + (y - mid[1]) * b.y + (w - mid[2]) * b.z + R) * s + 1
    const pz = (x, y, w) => x * d.x + y * d.y + w * d.z
    for (let i = 0; i < T.length; i += 3) { Q[i] = px(T[i], T[i + 1], T[i + 2]); Q[i + 1] = py(T[i], T[i + 1], T[i + 2]); Q[i + 2] = pz(T[i], T[i + 1], T[i + 2]) }
    for (let i = 0; i < Q.length; i += 9) {
      const x0 = Q[i], y0 = Q[i + 1], x1 = Q[i + 3], y1 = Q[i + 4], x2 = Q[i + 6], y2 = Q[i + 7], det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
      if (Math.abs(det) < 1e-6) continue
      for (let v = Math.ceil(Math.min(y0, y1, y2)), e = Math.max(y0, y1, y2); v <= e; v++) for (let u = Math.ceil(Math.min(x0, x1, x2)), f = Math.max(x0, x1, x2); u <= f; u++) {
        const p = ((u - x0) * (y2 - y0) - (x2 - x0) * (v - y0)) / det, q = ((x1 - x0) * (v - y0) - (u - x0) * (y1 - y0)) / det
        if (p < 0 || q < 0 || p + q > 1) continue
        const h = Q[i + 2] + p * (Q[i + 5] - Q[i + 2]) + q * (Q[i + 8] - Q[i + 2]), c = v * size + u
        if (h > z[c]) z[c] = h
      }
    }
    parts.forEach(({ geometry: g }, m) => {
      const P = g.attributes.position.array, N = g.attributes.normal.array
      for (let i = 0, j = 0; i < P.length; i += 3, j++) {
        const c = N[i] * d.x + N[i + 1] * d.y + N[i + 2] * d.z
        if (c <= 0.02) continue
        const x = P[i] + N[i] * lift, y = P[i + 1] + N[i + 1] * lift, w = P[i + 2] + N[i + 2] * lift
        const u = px(x, y, w), v = py(x, y, w)
        all[m][j] += c * weight
        // Four neighbours soften the steps of the depth picture.
        let open = 0
        for (let e = 0; e < 4; e++) {
          const q = (Math.floor(v) + (e >> 1)) * size + Math.floor(u) + (e & 1), h = z[q]
          if (!(h > pz(x, y, w) + 0.012)) open += 0.25
        }
        seen[m][j] += c * weight * open
      }
    })
  }
  return seen.map((a, m) => a.map((v, i) => all[m][i] > 0 ? v / all[m][i] : 1))
}

/** Merge parts by rig and finish and write one little-endian file. */
export function pack(parts, extra = {}) {
  const batches = new Map()
  for (const part of parts) {
    const key = part.rig + '/' + part.mat
    if (!batches.has(key)) batches.set(key, { rig: part.rig, mat: part.mat, p: [], n: [], u: [], c: [], ix: [] })
    const b = batches.get(key), g = part.geometry, base = b.p.length / 3, { position, normal, uv, color } = g.attributes
    for (const v of position.array) b.p.push(v)
    for (const v of normal.array) b.n.push(v)
    for (const v of uv.array) b.u.push(v)
    for (const v of color.array) b.c.push(v)
    for (const i of g.index.array) b.ix.push(base + i)
  }
  const meshes = [], blocks = []
  let offset = 0
  const put = a => { const at = offset, buf = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = -buf.length & 3; blocks.push(buf, Buffer.alloc(pad)); offset += buf.length + pad; return at }
  const fit = (a, k) => Array.from({ length: k }, (_, c) => { let lo = Infinity, hi = -Infinity; for (let i = c; i < a.length; i += k) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]) } return [lo, Math.max(1e-9, hi - lo)] })
  const words = (a, k, f) => Uint16Array.from(a, (v, i) => Math.round((v - f[i % k][0]) / f[i % k][1] * 65535))
  for (const b of batches.values()) {
    const count = b.p.length / 3, pf = fit(b.p, 3), uf = fit(b.u, 2)
    let peak = 0
    for (const v of b.c) peak = Math.max(peak, v)
    meshes.push({ rig: b.rig, mat: b.mat, count, indices: b.ix.length, position: [put(words(b.p, 3, pf)), pf], uv: [put(words(b.u, 2, uf)), uf],
      normal: put(Int8Array.from(b.n, v => Math.round(clamp(v, -1) * 127))), color: [put(Uint8Array.from(b.c, v => Math.round(Math.sqrt(Math.max(0, v) / peak) * 255))), peak],
      index: put(count > 65535 ? Uint32Array.from(b.ix) : Uint16Array.from(b.ix)) })
  }
  let head = JSON.stringify({ ...extra, meshes }, (k, v) => typeof v === 'number' ? +v.toPrecision(7) : v)
  head += ' '.repeat(-(head.length + 4) & 3)
  const size = Buffer.alloc(4)
  size.writeUInt32LE(head.length)
  return Buffer.concat([size, Buffer.from(head), ...blocks])
}
