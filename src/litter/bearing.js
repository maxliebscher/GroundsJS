// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// A vertical ray can be tested in template space because settling only
// shears the height. Index the projected triangles once for all instances.
function section(geo) {
  const pos = geo.attributes.position.array, ix = geo.index.array
  geo.computeBoundingBox()
  const { min, max } = geo.boundingBox
  const w = Math.max(.001, max.x - min.x), h = Math.max(.001, max.z - min.z)
  const cols = Math.max(4, Math.ceil(Math.sqrt(ix.length / 3)))
  const rows = Math.max(4, Math.ceil(cols * Math.min(1, h/w)))
  const cells = new Array(cols*rows)
  const col = x => Math.min(cols-1, Math.floor(cols*(x-min.x)/w))
  const row = z => Math.min(rows-1, Math.floor(rows*(z-min.z)/h))
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i]*3, b = ix[i+1]*3, c = ix[i+2]*3
    const l = col(Math.min(pos[a],pos[b],pos[c])), r = col(Math.max(pos[a],pos[b],pos[c]))
    const t = row(Math.min(pos[a+2],pos[b+2],pos[c+2])), end = row(Math.max(pos[a+2],pos[b+2],pos[c+2]))
    for (let j = t; j <= end; j++) for (let k = l; k <= r; k++) (cells[j*cols+k] ??= []).push(i)
  }
  function hit(x, z, sign = 1) {
    if (x < min.x || x > max.x || z < min.z || z > max.z) return -Infinity
    const cell = cells[row(z)*cols+col(x)]
    let y = -Infinity
    if (cell) for (let k = 0; k < cell.length; k++) {
      const i = cell[k], a = ix[i]*3, b = ix[i+1]*3, c = ix[i+2]*3
      const bx = pos[b]-pos[a], bz = pos[b+2]-pos[a+2]
      const cx = pos[c]-pos[a], cz = pos[c+2]-pos[a+2]
      const det = bx*cz - bz*cx
      if (Math.abs(det) < 1e-12) continue
      const u = ((x-pos[a])*cz - (z-pos[a+2])*cx) / det
      const v = ((z-pos[a+2])*bx - (x-pos[a])*bz) / det
      if (u >= -1e-6 && v >= -1e-6 && u+v <= 1.000001)
        y = Math.max(y, sign * (pos[a+1]*(1-u-v) + pos[b+1]*u + pos[c+1]*v))
    }
    return y
  }
  return { min, max, pos, hit }
}

// For a given transverse slope, the lowest non-intersecting height is
// max(h[i] - pitch * x[i]). Pivot about the two points which support the
// centre of mass. A straight shaft can bridge a dip instead of following it.
function pivot(h, x, z, count, roll, limit, centre = 0) {
  let pitch = 0
  for (let k = 0; k < 10; k++) {
    let a = -Infinity, b = -Infinity, l = 0, r = 0
    for (let i = 0; i < count; i++) {
      const y = h[i] - z[i] * roll - x[i] * pitch
      if (x[i] < centre) {
        if (y > a) { a = y; l = x[i] }
      } else if (y > b) { b = y; r = x[i] }
    }
    if (r <= l || !Number.isFinite(a + b) || Math.abs(b - a) < .000005) break
    const next = Math.max(-limit, Math.min(limit, pitch + (b - a) / (r - l)))
    if (next === pitch) break
    pitch = next
  }
  return pitch
}

function clearance(h, u, v, n, pitch, roll) {
  let y = -Infinity
  for (let i = 0; i < n; i++) y = Math.max(y, h[i] - pitch*u[i] - roll*v[i])
  return y
}

function span(h, u, v, n, pitch, roll, y) {
  let left = Infinity, right = -Infinity
  for (let i = 0; i < n; i++) {
    if (y + pitch*u[i] + roll*v[i] - h[i] > .00028) continue
    left = Math.min(left, u[i])
    right = Math.max(right, u[i])
  }
  return right - left
}

function fit(h, u, v, n, scale, item) {
  const { length, breadth } = item
  const p = pivot(h, u, v, n, 0, .94 * length)
  let roll = pivot(h, v, u, n, p, .82 * breadth)
  let pitch = pivot(h, u, v, n, roll, .94 * length)
  let y = clearance(h, u, v, n, pitch, roll)
  if (item.kind === 'wood' && span(h,u,v,n,pitch,roll,y) < .06) {
    // When the shaft balances on a single crown, try rolling it onto
    // another face first. A tapered twig can also tip towards its butt.
    // Recheck every support before accepting the lowest stable pose.
    let best = Infinity
    for (let pass = 0; pass < 3 && best === Infinity; pass++) {
      const centre = pass === 0 ? 0 : pass === 1 ? -.09 : -.19
      for (let i = -4; i <= 4; i++) {
        const r = i * .2 * breadth
        const a = pivot(h, u, v, n, r, .94 * length, centre)
        const b = clearance(h, u, v, n, a, r)
        if (b >= best || span(h,u,v,n,a,r,b) < .09) continue
        best = y = b
        pitch = a
        roll = r
      }
    }
  }
  // Only fines embed in the top fraction of a millimetre.
  const gap = item.kind === 'crumb' ? -Math.min(.00062, .014*length) : .00014
  return [pitch, scale, roll, y + gap]
}

function elevation(m, x, z, y) {
  return m[3] + m[0]*x + m[2]*z + m[1]*y
}

// The spatial index is temporary. Neither its triangle bins nor the pile
// below an individual piece are needed by an update or a moisture change.
export function bearing(floor) {
  const models = new Map(), cells = new Map()
  let u, v, dry, damp, wet, capacity = 0, stamp = 0
  function reserve(n) {
    if (capacity >= n) return
    capacity = n
    u = new Float64Array(n); v = new Float64Array(n)
    dry = new Float64Array(n); damp = new Float64Array(n); wet = new Float64Array(n)
  }
  return function place(geo, item) {
    let model = models.get(geo)
    if (!model) models.set(geo, model = section(geo))
    const { cx, cz, dx, dz, length, breadth } = item
    const ratio = breadth / length, invX = 1/(length*length), invZ = 1/(length*breadth)
    const { min, max, pos } = model
    const rx = Math.max(Math.abs(min.x), Math.abs(max.x))
    const rz = ratio*Math.max(Math.abs(min.z), Math.abs(max.z))
    const hx = Math.abs(dx)*rx + Math.abs(dz)*rz, hz = Math.abs(dz)*rx + Math.abs(dx)*rz
    const left = Math.floor((cx-hx)*8), right = Math.floor((cx+hx)*8)
    const top = Math.floor((cz-hz)*8), bottom = Math.floor((cz+hz)*8)
    const nearby = []
    let n = pos.length/3, extra = 0
    const entry = { model, cx, cz, hx, hz, dx, dz, invX, invZ, stamp: ++stamp }
    for (let j=top; j<=bottom; j++) for (let i=left; i<=right; i++) {
      const key = i + j * 1048576
      let bin = cells.get(key)
      if (!bin) cells.set(key, bin = [])
      for (let k=0; k<bin.length; k++) {
        const p = bin[k]
        if (p.stamp === stamp) continue
        p.stamp = stamp
        if (Math.abs(p.cx-cx) > hx+p.hx || Math.abs(p.cz-cz) > hz+p.hz) continue
        nearby.push(p)
        extra += p.model.pos.length/3
      }
      bin.push(entry)
    }
    reserve(n + extra)
    const a = length * item.curl, c = length * item.flat, b = .5*(a+c)
    for (let i=0; i<n; i++) {
      const x = u[i] = pos[3*i], z = v[i] = pos[3*i+2], y = pos[3*i+1]
      const wx = cx + dx*x - dz*ratio*z, wz = cz + dz*x + dx*ratio*z
      let h0 = floor(wx, wz), h1 = h0, h2 = h0
      for (let j=0; j<nearby.length; j++) {
        const p = nearby[j], X = wx-p.cx, Z = wz-p.cz
        if (Math.abs(X)>p.hx || Math.abs(Z)>p.hz) continue
        const l = (X*p.dx + Z*p.dz)*p.invX, r = (Z*p.dx - X*p.dz)*p.invZ
        const y = p.model.hit(l,r)
        if (y === -Infinity) continue
        h0 = Math.max(h0, elevation(p.dry,l,r,y))
        h1 = Math.max(h1, elevation(p.damp,l,r,y))
        h2 = Math.max(h2, elevation(p.wet,l,r,y))
      }
      dry[i] = h0 - y*a
      damp[i] = h1 - y*b
      wet[i] = h2 - y*c
    }
    // A small pebble or a thin branch may fit between two vertices of
    // a low-resolution leaf. Test the other direction as well.
    for (const p of nearby) {
      const vertices = p.model.pos
      for (let j=0; j<vertices.length; j+=3) {
        const x = vertices[j], y = vertices[j+1], z = vertices[j+2]
        const X = p.cx-cx + p.dx*x - p.dz*z*(p.invX/p.invZ)
        const Z = p.cz-cz + p.dz*x + p.dx*z*(p.invX/p.invZ)
        if (Math.abs(X)>hx || Math.abs(Z)>hz) continue
        const l = (X*dx + Z*dz)*invX, r = (Z*dx - X*dz)*invZ
        const neg = model.hit(l,r,-1)
        if (neg === -Infinity) continue
        u[n] = l
        v[n] = r
        dry[n] = elevation(p.dry,x,z,y) + neg*a
        damp[n] = elevation(p.damp,x,z,y) + neg*b
        wet[n] = elevation(p.wet,x,z,y) + neg*c
        n++
      }
    }
    entry.dry = fit(dry, u, v, n, a, item)
    entry.damp = fit(damp, u, v, n, b, item)
    entry.wet = fit(wet, u, v, n, c, item)
    return { dry: entry.dry, damp: entry.damp, wet: entry.wet }
  }
}
