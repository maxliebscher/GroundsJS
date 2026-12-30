// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { DataTexture, LinearFilter, Vector4 } from 'three'
import { snowProbe } from './habits.js'
import { transfer } from './transfer.js'

const unit = x => Math.max(0, Math.min(1, x))
const encode = x => Math.round(unit(x) * 255)

// The u-axis points up-sun. A height minus the rise along the solar ray
// is an intercept on a common plane. Keep decreasing intercepts in a deque.
// Every blocker enters and leaves at most once per scan, even at sunset.
export function irradiance(n, pitch, centre, sun, colour, stats) {
  const block = n <= 256 ? 2 : 4
  if (!Number.isInteger(n) || n < 64 || n > 1024 || n % 8 || !(pitch > 0) || !Number.isFinite(pitch))
    throw RangeError('Expected 64 to 1024 samples in multiples of eight and a positive pitch')
  const count = n * n, h = new Float32Array(count), energy = new Float32Array(count)
  const lit = new Float32Array(count), pressure = new Float32Array(count)
  const shadeMask = new Uint8Array(count)
  const queue = new Uint16Array(n), y = new Float64Array(n)
  const width = n / block, flags = new Uint8Array(width * width)
  // Probe at texel precision. Keep one row span for each stage, with
  // block bits for gaps between unrelated contacts on the same row.
  const probes = new Uint8Array(count)
  const rows = () => ({ first: width, end: 0,
    left: new Uint16Array(width).fill(width), right: new Uint16Array(width) })
  const sampleRows = rows(), sunRows = rows(), colourRows = rows()
  const bytes = new Uint8Array(count * 4)
  const map = new DataTexture(bytes, n, n)
  map.magFilter = map.minFilter = LinearFilter
  const writer = transfer(map), axes = new Vector4(), clear = new Vector4()
  const probe = snowProbe()
  const short = Math.max(1, Math.round(.006 / pitch))
  const far = Math.max(short + 1, Math.round(.024 / pitch))
  const middle = (n - 1) / 2
  let ux, uz, rise, reach, full = false
  function reorient() {
    const horizontal = Math.hypot(sun.x, sun.z)
    ux = horizontal ? sun.x / horizontal : 1
    uz = horizontal ? sun.z / horizontal : 0
    rise = pitch * sun.y / Math.max(horizontal, .0001)
    reach = Math.min(n - 1, Math.ceil(Math.min(.27 / pitch, .21 / rise)))
    const inv = 1 / (n * pitch)
    axes.set(ux * inv, uz * inv, .5 - (ux * centre.x + uz * centre.y) * inv,
      .5 - (ux * centre.y - uz * centre.x) * inv)
    clear.set(colour.r * sun.y * .28, colour.g * sun.y * .28, colour.b * sun.y * .28, 1)
    full = false
    flag(0, 0, n - 1, n - 1, 1)
    flag(0, 0, n - 1, n - 1, 2)
    flag(0, 0, n - 1, n - 1, 4)
    full = true
  }
  reorient()
  function flag(x, z, end, last, bit) {
    const l = Math.max(0, Math.floor(x / block)), r = Math.min(width - 1, Math.floor(end / block))
    const b = Math.max(0, Math.floor(z / block)), t = Math.min(width - 1, Math.floor(last / block))
    if (r < l || t < b) return
    const span = bit === 1 ? sampleRows : bit === 2 ? sunRows : colourRows
    span.first = Math.min(span.first, b)
    span.end = Math.max(span.end, t + 1)
    for (let j = b; j <= t; j++) {
      span.left[j] = Math.min(span.left[j], l)
      span.right[j] = Math.max(span.right[j], r + 1)
      for (let k = j * width + l, k1 = j * width + r; k <= k1; k++) flags[k] |= bit
    }
    if (bit === 1) {
      const i = Math.max(0, Math.ceil(x)), limit = Math.min(n, Math.floor(end) + 1)
      if (limit > i) for (let j = Math.max(0, Math.ceil(z)); j <= Math.min(n - 1, last); j++)
        probes.fill(1, j * n + i, j * n + limit)
    }
  }
  function release(span) {
    for (let j = span.first; j < span.end; j++) {
      const first = j * width
      flags.fill(0, first + span.left[j], first + span.right[j])
      span.left[j] = width
      span.right[j] = 0
    }
    span.first = width
    span.end = 0
  }
  function invalidate(x, z, end, last, cell = 0) {
    if (full) return
    const dx = (x + end) / 2 - centre.x, dz = (z + last) / 2 - centre.y
    const a = (end - x) / 2 + cell, b = (last - z) / 2 + cell
    const u = middle + (ux * dx + uz * dz) / pitch, v = middle + (ux * dz - uz * dx) / pitch
    const du = (Math.abs(ux) * a + Math.abs(uz) * b) / pitch + .5
    const dv = (Math.abs(uz) * a + Math.abs(ux) * b) / pitch + .5
    flag(u - du, v - dv, u + du, v + dv, 1)
  }

  let startLit, endLit
  function scan(row, left, right) {
    const start = row * n, edge = Math.min(n - 1, right + reach)
    let front = 0, back = 0
    for (let i = edge; i >= left; i--) {
      const k = start + i
      y[i] = h[k] - rise * i
      while (back > front && queue[front] > i + reach) front++
      if (i <= right) {
        const blocker = queue[front]
        const penumbra = pitch * (.173 + .083 * (blocker - i))
        const f = back === front ? 1 : unit(.5 + .5 * (y[i] - y[blocker]) / penumbra)
        const visible = f * f * (3 - 2 * f)
        const up = h[i === n - 1 ? k : k + 1] - h[i ? k - 1 : k]
        const side = h[row === n - 1 ? k : k + n] - h[row ? k - n : k]
        const cosine = (sun.y * 2 * pitch - up * (sun.x * ux + sun.z * uz)) /
          Math.sqrt(4 * pitch * pitch + up * up + side * side)
        const incoming = Math.fround(visible * Math.max(0, cosine)), exposed = Math.fround(visible)
        if (lit[k] !== exposed || energy[k] !== incoming) {
          lit[k] = exposed
          energy[k] = incoming
          startLit = Math.min(startLit, i)
          endLit = Math.max(endLit, i)
        }
      }
      while (back > front && y[queue[back - 1]] <= y[i]) back--
      queue[back++] = i
    }
  }

  // Two lateral path lengths. The long return favours blue. A thin ridge
  // can receive flux through its lit face even on the opposite slope.
  function shade(i, j) {
    const k = j * n + i, a = k - Math.min(short, i), b = k + Math.min(short, n - i - 1)
    const c = k - Math.min(short, j) * n, d = k + Math.min(short, n - j - 1) * n
    const l = k - Math.min(far, i), r = k + Math.min(far, n - i - 1)
    const s = k - Math.min(far, j) * n, t = k + Math.min(far, n - j - 1) * n
    const ring = k > n && k + n + 1 < count && i && i < n - 1
    const shortFlux = ring ? .2 * (energy[k] + energy[k - 1] + energy[k + 1] + energy[k - n] + energy[k + n]) : energy[k]
    const litRing = ring ? .25 * (lit[k - 1] + lit[k + 1] + lit[k - n] + lit[k + n]) : lit[k]
    const face = unit((Math.abs(h[a] - h[b]) + Math.abs(h[c] - h[d])) / (short * pitch * 4))
    const direct = (1 - .63 * face) * lit[k] + .63 * face * litRing
    const near = shortFlux * .48 + (energy[a] + energy[b] + energy[c] + energy[d]) * .13
    const wide = .12 * (energy[l] + energy[s] + energy[t]) + .24 * energy[r] +
      .1 * (energy[l + s - k] + energy[l + t - k] + energy[r + s - k] + energy[r + t - k])
    const lip = unit((4 * h[k] - h[l] - h[r] - h[s] - h[t]) / (pitch * far * 2.4))
    const pit = unit((Math.max(0, h[l] - h[k]) + Math.max(0, h[r] - h[k]) +
      Math.max(0, h[s] - h[k]) + Math.max(0, h[t] - h[k])) / (pitch * far * 3.1))
    const contact = 1 - .216 * (shadeMask[k] / 255)
    const openness = (1 - .51 * pit) * contact
    const glow = (1 - .72 * pressure[k]) * lip * (.23 + .66 * energy[b] + .31 * energy[r])
    const deep = unit(.39 * pit + (1 - direct) * .63 + pressure[k] * .36)
    const hollow = unit((h[a] + h[b] + h[c] + h[d] - 4 * h[k]) / (pitch * short * 2.4))
    const ridge = unit((4 * h[k] - h[a] - h[b] - h[c] - h[d]) / (pitch * short * 1.73))
    // Sky can reach the tops of ribs on an otherwise shadowed floor.
    // Use visibility of the hemisphere at two radii to keep the narrow
    // creases dark while the light returned by a ridge stays broad.
    const sky = (1 - direct) * (.46 + .54 * pressure[k]) * (1 - .64 * face) *
      (.044 + .108 * ridge) * (1 - .91 * hollow) * (1 - .72 * pit)
    const warm = near * (.19 + .131 * face) + glow * .52
    const long = wide * (.09 + .043 * face)
    const o = 4 * k
    bytes[o] = encode(colour.r * (warm * (1 - .58 * deep) + long * (1 - .8 * deep)) + deep * .021 * openness + sky * .57)
    bytes[o + 1] = encode(colour.g * (warm * (1 - .24 * deep) + long) + deep * .079 * openness + sky * .88)
    bytes[o + 2] = encode(colour.b * (warm + long * (1 + deep)) + deep * .168 * openness + sky * 1.41)
    bytes[o + 3] = encode(direct * openness * (1 - .42 * face))
  }

  function attach(renderer) {
    if (!writer.attach(renderer)) return false
    stats.uploadBytes = bytes.length
    return true
  }
  function update(surfaceAt, renderer) {
    stats.samples = stats.rays = stats.shaded = stats.uploadBytes = 0
    if (!sampleRows.end) return attach(renderer)
    for (let pass = 1; pass <= 4; pass *= 2) {
      const rows = pass === 1 ? sampleRows : pass === 2 ? sunRows : colourRows
      for (let row = rows.first; row < rows.end; row++) {
        const z = row * block, first = row * width, stop = rows.right[row]
        for (let col = rows.left[row]; col < stop;) {
          if (!(flags[first + col] & pass)) { col++; continue }
          const x = col * block
          do col++; while (col < stop && flags[first + col] & pass)
          const right = col * block - 1, top = z + block - 1
          const cells = (right + 1 - x) * block
          if (pass === 1) {
            let from = n, to = -1, lo = n, hi = -1
            for (let j = z; j <= top; j++) for (let i = x; i <= right; i++) {
              const k = j * n + i
              if (!probes[k]) continue
              probes[k] = 0
              stats.samples++
              const u = (i - middle) * pitch, v = (j - middle) * pitch
              const p = surfaceAt(centre.x + ux * u - uz * v, centre.y + uz * u + ux * v, probe())
              const height = Math.fround(p?.height ?? 0), stress = Math.fround(unit(p?.pressure ?? 0))
              const mask = encode(p?.debris ?? 0)
              if (height === h[k] && stress === pressure[k] && mask === shadeMask[k]) continue
              if (height !== h[k]) {
                h[k] = height
                from = Math.min(from, i)
                lo = Math.min(lo, j)
                to = Math.max(to, i)
                hi = Math.max(hi, j)
              } else if (!full) flag(i, j, i, j, 4)
              pressure[k] = stress
              shadeMask[k] = mask
            }
            if (!full && from <= to) {
              // Curvature and sky access depend directly on local height.
              flag(from - far, lo - far, to + far, hi + far, 4)
              flag(from - reach, lo - 1, to + 1, hi + 1, 2)
            }
          } else if (pass === 2) {
            // A blocker can affect an entire strip but often moves inside
            // an existing shadow. Limit the return filter to changed flux.
            startLit = n
            endLit = -1
            for (let j = z; j <= top; j++) scan(j, x, right)
            stats.rays += cells
            if (!full && startLit <= endLit) flag(startLit - far, z - far, endLit + far, top + far, 4)
          } else {
            for (let j = z; j <= top; j++) for (let i = x; i <= right; i++) shade(i, j)
            stats.shaded += cells
          }
        }
      }
    }
    full = false
    if (!stats.shaded) {
      release(sampleRows)
      release(sunRows)
      return attach(renderer)
    }
    let written = 0
    const partial = writer.begin(renderer)
    if (partial) {
      try {
        for (let z = colourRows.first; z < colourRows.end; z++) {
          const first = z * width, stop = colourRows.right[z]
          for (let x = colourRows.left[z]; x < stop;) {
            if (!(flags[first + x] & 4)) { x++; continue }
            const left = x
            do x++; while (x < stop && flags[first + x] & 4)
            // Coalesce overlapping runs within the local filtering
            // halo. The padded rectangle is at most 20% larger than
            // its dirty cells. Do not span gaps between remote stamps.
            let low = left, high = x, used = high - low, bottom = z + 1
            while (bottom < colourRows.end) {
              const next = bottom * width
              let a = low
              while (a < high && !(flags[next + a] & 4)) a++
              if (a === high) break
              let b = a + 1
              while (a && flags[next + a - 1] & 4) a--
              while (b < width && flags[next + b] & 4) b++
              const l = Math.min(low, a), r = Math.max(high, b), sum = used + b - a
              if (5 * (r - l) * (bottom + 1 - z) > 6 * sum ||
                  Math.abs(a - low) > 2 || Math.abs(b - high) > 2) break
              for (let col = a; col < b; col++) flags[next + col] &= ~4
              used = sum
              low = l
              high = r
              bottom++
            }
            written += (high - low) * (bottom - z) * block * block
            writer.send(low * block, z * block, (high - low) * block, (bottom - z) * block)
          }
        }
      } finally { writer.end() }
    } else writer.upload(renderer)
    stats.uploadBytes = partial ? written * 4 : bytes.length
    release(sampleRows)
    release(sunRows)
    release(colourRows)
    return true
  }
  stats.mapBytes = h.byteLength + pressure.byteLength + lit.byteLength + energy.byteLength +
    shadeMask.byteLength + queue.byteLength + y.byteLength + flags.byteLength + bytes.byteLength +
    probes.byteLength + 3 * (sampleRows.left.byteLength + sampleRows.right.byteLength)
  return { map, axes, clear, update, attach, reorient, invalidate, dispose() { map.dispose(); writer.dispose() } }
}
