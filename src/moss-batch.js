// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to compact only live, in-view shoots and carry their local moisture.
import { Box3, InstancedBufferAttribute, InstancedMesh, Matrix4, Sphere } from 'three'
import { triangleLimit } from './quality.js'

export const shootShare = .48

// A tile owns its immutable stand and its distance rank. Draw all the
// visible prefixes with one instance buffer per shape. Each record stores
// the transform, linear tint and local wetness. Preserve the original rank
// through compaction so both the colour and shadow passes fade identically.
export function shootBatch(geometry) {
  const tiles = []
  const matrix = new Matrix4(), box = new Box3(), sphere = new Sphere()
  const bounds = new Box3(), envelope = new Sphere()
  const triangles = (geometry.index?.count ?? geometry.attributes.position.count)/3
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  let size = 0, initial = 0, mesh, ranks, keys

  function add(records, count) {
    const data = new Float32Array(count*20)
    const tile = { data, first: size, fullCount: count, box: new Box3(), sphere: new Sphere() }
    for (let i = 0; i < count; i++) {
      data.set(records[i], i*20)
      matrix.fromArray(records[i])
      tile.box.union(box.copy(geometry.boundingBox).applyMatrix4(matrix))
      tile.sphere.union(sphere.copy(geometry.boundingSphere).applyMatrix4(matrix))
    }
    bounds.union(tile.box)
    envelope.union(tile.sphere)
    tiles.push(tile)
    size += count
    initial += Math.min(16,count)
  }

  function build(material) {
    // Even with shadows off the draw cannot exceed its budget share.
    const slots = Math.min(size, Math.ceil(triangleLimit*shootShare/triangles))
    keys = new Uint32Array(slots)
    ranks = new InstancedBufferAttribute(new Float32Array(slots*2), 2)
    geometry.setAttribute('mossRank', ranks)
    mesh = new InstancedMesh(geometry, material, slots)
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(3*slots), 3)
    mesh.boundingBox = bounds
    mesh.boundingSphere = envelope
    mesh.name = 'grounds-moss'
    mesh.userData.form = geometry.name
    mesh.castShadow = mesh.receiveShadow = true
    mesh.userData.fullCount = slots
    // Distribute the initial draw over the whole bed even on plots with
    // more tiles than slots. The first camera update selects a local set.
    const share = Math.min(1, slots/initial)
    let remaining = 0
    for (const tile of tiles) {
      remaining += Math.min(16,tile.fullCount)*share
      tile.count = Math.floor(remaining)
      remaining -= tile.count
    }
    pack()
    return mesh
  }

  const matrices = { start: 0, count: 0 }, colours = { start: 0, count: 0 }, starts = { start: 0, count: 0 }
  function upload(attribute, range, first, last) {
    // Include any edits still pending if the host updates twice before
    // drawing. Reuse the range objects when the renderer consumes them.
    const lo = first*attribute.itemSize, hi = last*attribute.itemSize
    const pending = attribute.updateRanges.length > 0
    const end = pending ? Math.max(hi,range.start+range.count) : hi
    range.start = pending ? Math.min(lo,range.start) : lo
    range.count = end-range.start
    attribute.updateRanges[0] = range
    attribute.needsUpdate = true
  }

  function pack(eye, limit, frustum) {
    const transforms = mesh.instanceMatrix.array, tints = mesh.instanceColor.array
    let count = 0, first = keys.length, last = 0
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i], data = tile.data
      for (let rank = 0; rank < tile.count && count < keys.length; rank++) {
        const k = rank*20
        if (eye) {
          // A bound can reach much closer than an individual tip. Omit
          // only fully collapsed geometry, allowing for GPU rounding.
          const x = data[k+12]-eye.x, y = data[k+13]-eye.y, z = data[k+14]-eye.z
          const live = 1-Math.sqrt(x*x+y*y+z*z)*eye.w
          if (live <= 0 || limit*live*live*live + .0001 < rank) continue
          // The tile sphere contains many stems outside the picture at
          // eye height. Allow for lean, the frond reach and nearby shade.
          if (frustum) {
            sphere.center.fromArray(data,k+12)
            sphere.radius = .11
            if (!frustum.intersectsSphere(sphere)) continue
          }
        }
        const key = tile.first+rank+1
        if (keys[count] !== key) {
          first = Math.min(first,count)
          last = count+1
          keys[count] = key
          ranks.setXY(count, rank, data[k+19])
          for (let c = 0; c < 16; c++) transforms[16*count+c] = data[k+c]
          for (let c = 0; c < 3; c++) tints[3*count+c] = data[k+16+c]
        }
        count++
      }
    }
    mesh.count = count
    mesh.visible = count > 0
    if (last > first) {
      upload(mesh.instanceMatrix, matrices, first, last)
      upload(mesh.instanceColor, colours, first, last)
      upload(ranks, starts, first, last)
    }
  }

  return { add, build, tiles, pack, triangles }
}
