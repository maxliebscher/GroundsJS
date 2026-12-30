// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { BufferAttribute, Matrix4 } from 'three'

// Generate features in the same frame as the surface recipe. Sample the
// actual bed in group metres, then return heights in recipe metres so a
// single transform scales the feature without scaling its support twice.
export function dressLayer(layer, size, centre, at, overview, grid, quality, material, site) {
  const { surface, angle, scale, cos, sin } = layer
  if (!surface.dress) return null
  // Clay fits individual plates using the local stress and wear fields.
  if ((!angle && scale === 1) || surface.name === 'crackedClay')
    return surface.dress(size, centre, at, overview, grid, quality, material, site)

  const [width, depth] = size, [cx, cz] = centre
  const c = Math.abs(cos), s = Math.abs(sin)
  const padding = 2 * (surface.dressMargin ?? 0)
  const span = [(width*c + depth*s)/scale + padding, (width*s + depth*c)/scale + padding]
  const origin = [(cx*cos + cz*sin)/scale, (cz*cos - cx*sin)/scale]
  const frame = {
    width, depth, cos, sin, scale,
    x: (u,v) => scale*(u*cos - v*sin) - cx,
    z: (u,v) => scale*(u*sin + v*cos) - cz,
    inside(u,v,r) {
      return Math.abs(this.x(u,v)) + scale*r <= width/2 && Math.abs(this.z(u,v)) + scale*r <= depth/2
    }
  }
  function sample(u, v) {
    const x = frame.x(u,v), z = frame.z(u,v)
    if (Math.abs(x) <= width/2 && Math.abs(z) <= depth/2) return at(cx+x, cz+z) / scale
    // Continue the slope through a cut. Clamping the outer end of a
    // strip to the last sample would leave its interpolated edge floating.
    const ex = Math.max(-width/2, Math.min(width/2, x))
    const ez = Math.max(-depth/2, Math.min(depth/2, z))
    return (2*at(cx+ex, cz+ez) - at(cx+2*ex-x, cz+2*ez-z)) / scale
  }
  const mesh = surface.dress(span, origin, sample, overview, grid, quality, material, site, frame)
  if (!mesh) return null
  const toBed = new Matrix4().makeRotationY(-angle).scale({x:scale,y:scale,z:scale})
  if (mesh.isInstancedMesh) {
    const m = new Matrix4()
    let count = 0
    for (let i=0; i<mesh.count; i++) {
      mesh.getMatrixAt(i, m)
      if (!frame.inside(m.elements[12], m.elements[14], m.getMaxScaleOnAxis())) continue
      mesh.setMatrixAt(count, m.premultiply(toBed))
      mesh.instanceColor?.copyAt(count, mesh.instanceColor, i)
      count++
    }
    mesh.count = count
  } else {
    mesh.geometry.applyMatrix4(toBed)
    if (sin || padding) trim(mesh.geometry, width, depth, cx, cz)
  }
  return mesh
}

// Keep triangles that cross the boundary. Dropping whole triangles leaves
// a sawtooth gap at rail ends and folded banks. Interpolate the complete
// vertex so the cut retains its normals, pigment, UV and ground state.
function trim(geometry, width, depth, cx, cz) {
  const p = geometry.attributes.position
  const x0 = cx - width/2, z0 = cz - depth/2, x1 = cx + width/2, z1 = cz + depth/2
  function outside(i) {
    const x = p.getX(i), z = p.getZ(i)
    return (x < x0-1e-6 ? 1 : x > x1+1e-6 ? 2 : 0) | (z < z0-1e-6 ? 4 : z > z1+1e-6 ? 8 : 0)
  }
  let first = 0
  while (first < p.count && !outside(first)) first++
  if (first === p.count) return
  const index = geometry.index?.array, count = index?.length ?? p.count
  const lookup = new Int32Array(p.count), triangles = [], cuts = []
  const { position, ...other } = geometry.attributes
  const attributes = [['position', position], ...Object.entries(other)]
  const corner = i => {
    const point = []
    for (const [, attr] of attributes) {
      for (let k=0; k<attr.itemSize; k++) point.push(attr.array[i*attr.itemSize+k])
    }
    return point
  }
  let kept = 0
  for (let i=0; i<p.count; i++) {
    const side = i < first ? 0 : outside(i)
    lookup[i] = side ? -side : kept++
  }
  for (let i=0; i<count; i+=3) {
    const a=index?.[i] ?? i, b=index?.[i+1] ?? i+1, c=index?.[i+2] ?? i+2
    const u=lookup[a], v=lookup[b], w=lookup[c]
    if (u>=0 && v>=0 && w>=0) {
      triangles.push(u,v,w)
      continue
    }
    if (u<0 && v<0 && w<0 && (-u & -v & -w)) continue
    let poly = [corner(a), corner(b), corner(c)]
    poly = clip(clip(poly, 0, x0, 1), 0, x1, -1)
    poly = clip(clip(poly, 2, z0, 1), 2, z1, -1)
    if (poly.length < 3) continue
    const base = kept + cuts.length
    cuts.push(...poly)
    for (let k=2; k<poly.length; k++) triangles.push(base,base+k-1,base+k)
  }
  let offset = 0
  for (const [name, attr] of attributes) {
    const n = attr.itemSize
    const array = new attr.array.constructor((kept + cuts.length) * n)
    const result = new BufferAttribute(array, n, attr.normalized)
    for (let i=0; i<p.count; i++) if (lookup[i]>=0) result.copyAt(lookup[i],attr,i)
    for (let i=0; i<cuts.length; i++) {
      for (let k=0; k<n; k++) array[(kept+i)*n+k] = cuts[i][offset+k]
    }
    geometry.setAttribute(name,result)
    offset += n
  }
  geometry.setIndex(triangles)
}

function clip(poly, axis, bound, sign) {
  const output = []
  let a = poly.at(-1)
  for (const b of poly) {
    const da = sign*(a[axis]-bound), db = sign*(b[axis]-bound)
    if (da*db < 0) {
      const t = da/(da-db)
      output.push(a.map((value, k) => value + t*(b[k]-value)))
    }
    if (db >= 0) output.push(b)
    a = b
  }
  return output
}
