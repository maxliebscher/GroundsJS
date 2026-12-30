// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {
  BufferGeometry, DataTexture, Float32BufferAttribute, Group, InstancedMesh, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Quaternion, RepeatWrapping, StreamDrawUsage, Vector3,
} from 'three'

// Coordinates stay on the ground when the camera moves. Generate a fresh
// patch only when it enters the lens neighbourhood or loses its support.
function noise(i, j, key) {
  let s = Math.imul(i, 747796405) ^ Math.imul(j, 2891336453) ^ Math.imul(key, 19349663)
  s = Math.imul(s ^ s >>> 14, 2246822519)
  s = Math.imul(s ^ s >>> 12, 3266489917)
  return ((s ^ s >>> 16) >>> 0) * 2 ** -32
}

// A host may replace out.normal with a retained array. Always return our
// own writable vector on the next query, including after a failed sample.
export function snowProbe() {
  const normal = [0, 1, 0], out = { height: 0, normal, pressure: 0, debris: 0 }
  return () => {
    normal[0] = normal[2] = out.height = out.pressure = out.debris = 0
    normal[1] = 1
    out.normal = normal
    return out
  }
}

// Rest relief in metres. Reject octaves smaller than the receiving grid.
export function untracked(seed) {
  function field(x, z, salt) {
    const i = Math.floor(x), j = Math.floor(z)
    const a = x - i, b = z - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b)
    return (1 - v) * ((1 - u) * noise(i, j, salt) + u * noise(i + 1, j, salt)) +
      v * ((1 - u) * noise(i, j + 1, salt) + u * noise(i + 1, j + 1, salt)) - .5
  }
  return function height(x, z, step = 0) {
    const drift = field(2.84 * x + 1.73 * z, 5.38 * z - 1.29 * x, seed)
    const fold = field(9.43 * x - 5.87 * z + 1.6 * drift, 18.77 * z + 8.64 * x, seed + 5)
    let h = .018 * drift + .0061 * fold * Math.max(0, 1 - step * 18)
    if (step < .014) h += .00246 * field(x * 49 + fold, z * 64, seed + 11) * (1 - step / .014)
    if (step < .005) h += .00123 * field(x * 194, z * 182, seed + 15) * (1 - step / .005)
    return h
  }
}

export function grainTexture(seed = 719) {
  const size = 256, data = new Uint8Array(size * size * 4)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = (j * size + i) * 4
    const a = noise(i, j, seed) * 2 * Math.PI
    const r = Math.sqrt(noise(i, j, seed + 1))
    data[k] = Math.round(127.5 + 127 * r * Math.cos(a))
    data[k + 1] = Math.round(127.5 + 127 * r * Math.sin(a))
    data[k + 2] = 255 * (.72 * noise(i, j, seed + 2) + .28 * noise(i >> 2, j >> 2, seed + 3))
    data[k + 3] = 255 * noise(i, j, seed + 4)
  }
  const map = new DataTexture(data, size, size)
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.wrapS = map.wrapT = RepeatWrapping
  map.needsUpdate = true
  return map
}

// Closed, faceted solids. A broad hexagonal top catches the solar image,
// columnar hoar has a pointed crown, re-frozen grains have chipped faces.
function habit(kind) {
  const count = kind === 2 ? 5 : 6
  const p = [], a = [], b = [], c = []
  const crown = [0, kind === 1 ? 1.33 : 1, 0], base = [0, -1, 0]
  for (let i = 0; i < count; i++) {
    const angle = 2 * Math.PI * i / count, r = kind === 2 ? .6 + .5 * noise(i, 5, 41) : 1
    const x = r * Math.cos(angle), z = r * Math.sin(angle)
    a.push([x * .79, kind === 2 ? .32 + .44 * noise(i, 0, 7) : 1, z * .79])
    b.push([x, kind === 0 ? .42 : .17, z])
    c.push([x * .81 - .1, -.76, z * .84])
  }
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count
    p.push(...crown, ...a[j], ...a[i], ...base, ...c[i], ...c[j])
    p.push(...a[i], ...a[j], ...b[i], ...b[i], ...a[j], ...b[j])
    p.push(...b[i], ...b[j], ...c[i], ...c[i], ...b[j], ...c[j])
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(p, 3))
  geo.computeVertexNormals()
  return geo
}

export function habits(seed, size, material, stats, footprint, pivot, span = .091) {
  const group = new Group()
  const side = 9, slots = side * side
  const changed = new Uint8Array(slots), up = new Vector3(0, 1, 0)
  const bounds = new Float64Array(4 * slots)
  const level = new Uint8Array(slots)
  stats.facetBytes += bounds.byteLength + changed.byteLength + level.byteLength
  const probe = snowProbe()
  const axis = new Vector3(), origin = new Vector3()
  const rotation = new Quaternion(), twist = new Quaternion(), scale = new Vector3(), transform = new Matrix4()
  const mod = v => (v % side + side) % side
  let left = Infinity, bottom = Infinity, dirty = true
  const parts = []
  for (let kind = 0; kind < 3 && size; kind++) {
    const count = Math.ceil(size * (kind === 1 ? .113 : kind === 2 ? .42 : .164) / slots)
    const capacity = count * slots
    const mesh = new InstancedMesh(habit(kind), material, Math.max(1025, capacity))
    mesh.count = footprint ? 0 : capacity
    mesh.name = ['Rime plates', 'Columnar hoar', 'Ice granules'][kind]
    mesh.instanceMatrix.setUsage(StreamDrawUsage)
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    mesh.onAfterRender = () => mesh.instanceMatrix.clearUpdateRanges()
    group.add(mesh)
    const pool = Array.from({ length: slots }, () => ({ start: 0, count: 0 }))
    const sites = footprint ? new Int32Array(capacity).fill(-1) : null
    const order = footprint ? new Uint16Array(capacity) : null
    parts.push({ mesh, count, pool, pending: new Uint8Array(slots), sites, order })
    stats.facetBytes += (footprint ? capacity * 6 : 0) + mesh.instanceMatrix.array.byteLength + slots +
      mesh.geometry.attributes.position.array.byteLength + mesh.geometry.attributes.normal.array.byteLength
  }
  function invalidate(x, z, end, last, cell = 0) {
    if (!size || !Number.isFinite(left)) return
    const minX = Math.max(left, Math.floor((x - cell) / span))
    const maxX = Math.min(left + side - 1, Math.floor((end + cell) / span))
    const minZ = Math.max(bottom, Math.floor((z - cell) / span))
    const maxZ = Math.min(bottom + side - 1, Math.floor((last + cell) / span))
    for (let j = minZ; j <= maxZ; j++) for (let i = minX; i <= maxX; i++) {
      // Only a corner of the patch may have moved. Remember the union
      // of the published edits plus the normal sampling footprint.
      const id = mod(j) * side + mod(i), k = 4 * id
      bounds[k] = changed[id] ? Math.min(bounds[k], x - cell) : x - cell
      bounds[k + 1] = changed[id] ? Math.min(bounds[k + 1], z - cell) : z - cell
      bounds[k + 2] = changed[id] ? Math.max(bounds[k + 2], end + cell) : end + cell
      bounds[k + 3] = changed[id] ? Math.max(bounds[k + 3], last + cell) : last + cell
      changed[id] = 1
      dirty = true
    }
  }

  // Preserve world identities while keeping the draw range dense. Removing a
  // patch moves at most one live transform per lost crystal. All other
  // transforms stay resident, including when a camera reverses direction.
  function remove(part, id) {
    const { sites, order, mesh, count, pending } = part
    const index = sites[id]
    if (index < 0) return
    const last = --mesh.count
    sites[id] = -1
    if (index !== last) {
      const moved = order[last]
      order[index] = moved
      sites[moved] = index
      mesh.instanceMatrix.array.copyWithin(index * 16, last * 16, last * 16 + 16)
      pending[Math.floor(index / count)] = 1
    }
    stats.facets++
  }

  function build(kind, slot, i, j, surfaceAt, retained, cutoff) {
    const part = parts[kind], { mesh, count, pending, sites, order } = part
    const region = 4 * slot, matrix = mesh.instanceMatrix.array
    for (let k = 0; k < count; k++) {
      const id = slot * count + k
      if (cutoff === 255) {
        remove(part, id)
        continue
      }
      const key = seed + kind * 7151 + k * 23
      const x = span * (i + noise(i, j, key)), z = span * (j + noise(i, j, key + 1))
      if (retained && (x < bounds[region] || x > bounds[region + 2] ||
        z < bounds[region + 1] || z > bounds[region + 3])) continue
      const radius = (.000186 + .000684 * noise(i, j, key + 2) ** 2) * (kind ? 1 : .83)
      // Compaction can only shrink a grain. A site below the threshold
      // in undisturbed snow needs no terrain query or matrix.
      if (sites && radius < cutoff * .00001) { remove(part, id); continue }
      const q = surfaceAt(x, z, probe())
      const r = radius * (q ? 1 - .9 * Math.max(0, Math.min(1, q.pressure ?? 0)) : .00001)
      let index = id
      if (sites) {
        if (!q || r < cutoff * .00001) {
          remove(part, id)
          continue
        }
        index = sites[id]
        if (index === -1) {
          index = sites[id] = mesh.count++
          order[index] = id
        }
      }
      const sx = noise(i, j, key + 3) - .5, sz = noise(i, j, key + 4) - .5
      const nx = q?.normal[0] ?? 0, ny = q?.normal[1] ?? 1, nz = q?.normal[2] ?? 0
      if (kind === 1) {
        // Most columns are tipped over, caught in the porous surface.
        axis.set(nz * sx - ny * sz + .142 * nx, nx * sz - nz * sx + .142 * ny,
          ny * sx - nx * sz + .142 * nz).normalize()
      } else axis.set(nx + sx * .72, ny, nz + sz * .72).normalize()
      rotation.setFromUnitVectors(up, axis)
      twist.setFromAxisAngle(up, noise(i, j, key + 5) * Math.PI * 2)
      rotation.multiply(twist)
      if (kind === 0) scale.set(1.08 * r, .28 * r, .81 * r)
      else if (kind === 1) scale.set(.142 * r, .94 * r, .153 * r)
      else scale.set(.71 * r, .55 * r, .68 * r)
      origin.set(x - pivot.x, (q?.height ?? -100) - .24 * scale.y, z - pivot.y)
      transform.compose(origin, rotation, scale)
      if (retained) {
        let c = 0
        while (c < 16 && matrix[16 * index + c] === Math.fround(transform.elements[c])) c++
        if (c === 16) continue
      }
      mesh.setMatrixAt(index, transform)
      pending[Math.floor(index / count)] = 1
      stats.facets++
    }
  }

  function update(eye, surfaceAt) {
    stats.facets = 0
    if (!size) return
    if (!footprint) {
      const q = surfaceAt(eye.x, eye.z, probe())
      group.visible = !!q && Math.abs(eye.y - q.height) < .84
      if (!group.visible) return
    }
    if (group.position.x !== pivot.x || group.position.z !== pivot.y) {
      group.position.set(pivot.x, 0, pivot.y)
      left = bottom = Infinity
    }
    const x = Math.floor(eye.x / span) - 4, z = Math.floor(eye.z / span) - 4
    if (!footprint && left === x && bottom === z && !dirty) return
    for (let u = 0; u < parts.length; u++) {
      const { mesh, pending } = parts[u]
      if (!mesh.instanceMatrix.updateRanges.length) pending.fill(0)
    }
    for (let j = z; j < z + side; j++) for (let i = x; i < x + side; i++) {
      const slot = mod(j) * side + mod(i)
      const px = footprint ? footprint((i + .5) * span, (j + .5) * span, span * .5) : Infinity
      // Quantize the cut in small radius bands below half a projected pixel.
      // Keep subpixel roughness in the filtered ground material at every LOD.
      const band = px > 0 ? Math.floor(1400 / px) * 8 : 255
      const cutoff = band > 105 ? 255 : band
      const retained = level[slot] === cutoff && i >= left && j >= bottom && i < left + side && j < bottom + side
      if (retained && (!changed[slot] || cutoff === 255)) continue
      level[slot] = cutoff
      for (let u = 0; u < parts.length; u++) build(u, slot, i, j, surfaceAt, retained, cutoff)
    }
    left = x
    bottom = z
    changed.fill(0)
    dirty = false
    if (footprint) group.visible = parts[0].mesh.count + parts[1].mesh.count + parts[2].mesh.count > 0
    if (!stats.facets) return
    for (let u = 0; u < parts.length; u++) {
      const { mesh, count, pool, pending } = parts[u]
      const attr = mesh.instanceMatrix
      attr.clearUpdateRanges()
      for (let k = 0; k < slots;) {
        if (!pending[k]) { k++; continue }
        const start = k, range = pool[attr.updateRanges.length]
        do k++; while (k < slots && pending[k])
        range.start = start * count * 16
        range.count = (k - start) * count * 16
        attr.updateRanges.push(range)
        stats.uploadBytes += range.count * 4
      }
      if (attr.updateRanges.length) attr.needsUpdate = true
    }
  }
  function dispose() {
    group.removeFromParent()
    for (const { mesh } of parts) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
    material.dispose()
  }
  function reset() { left = bottom = Infinity; dirty = true }
  return { group, update, invalidate, reset, dispose }
}
