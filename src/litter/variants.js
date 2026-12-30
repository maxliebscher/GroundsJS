// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Variants with similar connectivity can share one instanced draw.
// Each vertex reads its original position, normal, pigment and UV once.
// Neither the support solver nor the fragment material needs a simplified leaf.
import { BufferAttribute, DataTexture, FloatType, RGBAFormat } from 'three'

const stride = 512

function sameIndex(a, b) {
  const x = a.index.array, y = b.index.array
  if (x.length !== y.length || a.attributes.position.count !== b.attributes.position.count) return false
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
  return true
}

// Keep an index whenever corners coincide in every variant. Where an oak
// has an extra lobe or a twig has an extra fork, the shorter forms map all
// three corners to vertex zero. No drawable face is added or omitted.
function layout(rows, level) {
  const indices = []
  for (const row of rows) {
    const shape = row.shapes[level]
    let id = indices.findIndex(g => sameIndex(g, shape))
    if (id < 0) id = indices.push(shape) - 1
    row.layout = id
  }
  if (indices.length === 1) return null
  const indicesByType = indices.map(g => g.index.array)
  const lookup = indices.map(() => [])
  const length = Math.max(...indicesByType.map(a => a.length))
  const shared = [], slots = new Map()
  for (let i = 0; i < length; i++) {
    const ids = indicesByType.map(a => a[i] ?? 0)
    const key = ids.join('/')
    let vertex = slots.get(key)
    if (vertex === undefined) {
      vertex = slots.size
      slots.set(key, vertex)
      for (let k = 0; k < ids.length; k++) lookup[k].push(ids[k])
    }
    shared.push(vertex)
  }
  for (const row of rows) row.sources[level] = lookup[row.layout]
  return shared
}

function family(kind) {
  // Match the exact index grids at the two busiest distances. The fine
  // leaves need extra corners only in the innermost band.
  if (kind === 'poplar' || kind === 'birch' || kind === 'hornbeam') return 'beech'
  if (kind === 'pebble') return 'stone'
  return kind
}

export function forestBatches(tiles) {
  const groups = new Map(), templates = new Map(), families = new Map()
  let count = 0
  for (const tile of tiles.values()) {
    // All tiles refer to the same small set of forms. Do not copy the
    // vertex table per tile, or mix the independent support transforms.
    const { tx, tz, shapes, kind, variant } = tile
    // Fine crumbs and strips use their own grain shader and vertex colours.
    if (shapes[0].attributes.blade.getX(0) < 6) {
      groups.set(tile, tile)
      continue
    }
    const id = kind + variant, type = family(kind)
    if (!families.has(type)) families.set(type, { rows: [] })
    const familyData = families.get(type)
    let row = templates.get(id)
    if (!row) {
      row = { shapes, offsets: [], sources: [] }
      familyData.rows.push(row)
      templates.set(id, row)
    }
    const key = tx + '/' + tz + '/' + type
    let group = groups.get(key)
    if (!group) {
      group = { tx, tz, kind, shapes, familyData, row, items: [] }
      groups.set(key, group)
    }
    for (const item of tile.items) {
      item.offsets = row.offsets
      group.items.push(item)
    }
  }
  if (groups.size === tiles.size) return null

  for (const family of families.values()) family.indices = [0, 1, 2].map(level => layout(family.rows, level))
  for (const row of templates.values()) for (let level = 0; level < 3; level++) {
    row.offsets.push(count)
    count += row.sources[level]?.length ?? row.shapes[level].attributes.position.count
  }
  // 3 adjacent texels per vertex. A base vertex per instance selects the
  // form without uploading vertex data when the set of visible pieces changes.
  const height = Math.ceil(count / stride)
  const data = new Float32Array(stride * height * 12)
  let k = 0
  for (const row of templates.values()) for (let level = 0; level < 3; level++) {
    const { position, normal, color, uv, blade } = row.shapes[level].attributes
    const sources = row.sources[level]
    const n = sources?.length ?? position.count
    for (let j = 0; j < n; j++) {
      const i = sources ? sources[j] : j
      data[k++] = position.getX(i)
      data[k++] = position.getY(i)
      data[k++] = position.getZ(i)
      data[k++] = blade.getX(i)
      data[k++] = normal.getX(i)
      data[k++] = normal.getY(i)
      data[k++] = normal.getZ(i)
      data[k++] = uv.getX(i)
      data[k++] = color.getX(i)
      data[k++] = color.getY(i)
      data[k++] = color.getZ(i)
      data[k++] = uv.getY(i)
    }
  }
  // Three can reference the instance buffers directly when their count,
  // including previous positions, stays under the WebGPU limit of eight.
  // Position and normal still provide bounds and enable standard lighting.
  for (const { shapes, familyData, row } of groups.values()) {
    if (!row) continue
    for (let level = 0; level < 3; level++) {
      const shape = shapes[level], source = row.sources[level]
      if (source) {
        shape.setIndex(familyData.indices[level])
        for (const name of ['position','normal','blade']) {
          const { itemSize, array } = shape.attributes[name]
          const expanded = new Float32Array(source.length * itemSize)
          for (let i = 0; i < source.length; i++) for (let j = 0; j < itemSize; j++)
            expanded[itemSize*i+j] = array[itemSize*source[i]+j]
          shape.setAttribute(name, new BufferAttribute(expanded, itemSize))
        }
      }
      shape.deleteAttribute('color')
      shape.deleteAttribute('uv')
    }
  }
  const map = new DataTexture(data, 3 * stride, height, RGBAFormat, FloatType)
  map.needsUpdate = true
  return { groups, map }
}

export const variantVertex = `
  float formVertex=litterForm+float(gl_VertexID);
  ivec2 at=ivec2(3.*mod(formVertex,${stride}.),floor(formVertex/${stride}.));
  vec4 leafPoint=texelFetch(litterForms,at,0);
  vec4 leafNormal=texelFetch(litterForms,at+ivec2(1,0),0);
  vec4 leafColour=texelFetch(litterForms,at+ivec2(2,0),0);
  vec3 objectNormal=leafNormal.xyz;
  vLitterColour=leafColour.xyz;
`
