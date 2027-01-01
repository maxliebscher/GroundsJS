// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Blend canopy height, slope and mower lay with the same parent edge.
// Adaptive binary triangles. Both sides of a shared edge consult the
// very same midpoint. The last split reproduces soilSite.read's diagonals.
import { Box3, BufferAttribute, BufferGeometry, Frustum, Matrix4, Sphere, Vector3 } from 'three'

const reach = 25
const edge = 32
const snap = .25
const guard = snap*.88 // farthest corner of a snapped three-dimensional cell

// One bed-space frustum for the surface, its print and all loose pieces.
export function soilView(group) {
  const projection = new Matrix4(), previous = new Matrix4(), frustum = new Frustum()
  let system, reversed, active
  return {
    frustum:null, revision:0,
    update(camera) {
      const cull = !!(camera?.projectionMatrix && camera.matrixWorldInverse)
      if (cull) projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(group.matrixWorld)
      if (active===cull && (!cull || (system===camera.coordinateSystem &&
          reversed===camera.reversedDepth && previous.equals(projection)))) return
      active = cull
      system = camera?.coordinateSystem
      reversed = camera?.reversedDepth
      previous.copy(projection)
      this.frustum = cull ? frustum.setFromProjectionMatrix(projection,system,reversed) : null
      this.revision++
    }
  }
}

export function soilMesh(site,canopy) {
  const { w,h,dx,dz,x0,z0,x1,z1,heights } = site
  const geometry = new BufferGeometry()
  // At each halving there are two lattices of axis midpoints and one
  // diagonal lattice. Bound each disk by its radius plus a cell diagonal.
  const coarse = (1+(w-1)/edge)*(1+(h-1)/edge)
  const radius = reach+guard*16+2
  const capacity = Math.min(w*h,coarse+Math.ceil(5*4*Math.PI*radius*radius))
  const attribute = (size,ArrayType=Float32Array,n=capacity) =>
    new BufferAttribute(new ArrayType(n*size),size)
  const mown = !site.wood && !site.long
  const position = attribute(3), slope = attribute(2), parent = attribute(4)
  const crown = canopy && attribute(4)
  // Two signed slopes, with current and parent lay in the cut meadow.
  // A 22 cm canopy fits the signed range over a 25 cm difference stencil.
  // Fractional plots can have a smaller spacing and slopes above one.
  const packed = Math.min(dx,dz)>=1/32
  const blend = canopy && attribute(mown ? 4 : 2,packed ? Int16Array : Float32Array)
  const nx = (w-1)/4+1, nz = (h-1)/4+1
  const index = attribute(1,capacity>65535 ? Uint32Array : Uint16Array,capacity*6)
  const full = new index.array.constructor(index.count)
  const columns = (w-1)/edge, rows = (h-1)/edge
  const offsets = new Uint32Array(columns*rows+1), visible = new Uint8Array(columns*rows)
  const box = new Box3()
  let revision
  geometry.setAttribute('position',position)
  geometry.setAttribute('soilSlope',slope)
  geometry.setAttribute('soilParent',parent)
  if (crown) {
    blend.normalized = packed
    geometry.setAttribute('soilCanopy',crown)
    geometry.setAttribute('soilCanopyParent',blend)
  }
  geometry.setIndex(index)
  let min = Infinity, max = -Infinity
  for (let k=0; k<heights.length; k++) {
    min = Math.min(min,heights[k])
    max = Math.max(max,heights[k])
  }
  if (site.window?.meter) [min,max] = site.window.meter.range
  const soilMax = max
  if (canopy) for (const mm of canopy) max = Math.max(max,soilMax+.001*mm)
  geometry.boundingBox = new Box3(new Vector3(x0,min,z0),new Vector3(x1,max,z1))
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new Sphere())
  geometry.setDrawRange(0,0)
  const ids = new Map(), centre = new Vector3(Infinity,Infinity,Infinity)
  const focus = new Vector3()
  let cursor = 0

  function vertex(i,j,a,b,range) {
    const k = i+j*w
    const id = ids.get(k)
    if (id!==undefined) return id
    const n = ids.size
    ids.set(k,n)
    const l = i>0 ? 1:0, r = i+1<w ? 1:0, d = j>0 ? w:0, u = j+1<h ? w:0
    const sx = (heights[k-l]-heights[k+r])/((l+r)*dx)
    const sz = (heights[k-d]-heights[k+u])/((d+u)*dz/w)
    position.setXYZ(n,x0+i*dx,heights[k],z0+j*dz)
    slope.setXY(n,sx,sz)
    // At canopy distances the terrain vertices are at least four cells
    // apart. Match their parent height during each triangle split.
    if (crown) {
      const x = Math.round(i/4), z = Math.round(j/4), p = z*nx+x
      const y = canopy[p]*.001
      const py = range ? (crown.getX(a)+crown.getX(b))*.5 : y
      const u = x>0 && x+1<nx ? (canopy[p-1]-canopy[p+1])*.001/(8*dx) : 0
      const v = z>0 && z+1<nz ? (canopy[p-nx]-canopy[p+nx])*.001/(8*dz) : 0
      crown.setXYZW(n,y,py,u,v)
      const pu = range ? (crown.getZ(a)+crown.getZ(b))*.5 : u
      const pv = range ? (crown.getW(a)+crown.getW(b))*.5 : v
      if (mown) {
        const lay = (site.habitat[3*k+2]-128)/127
        blend.setXYZW(n,pu,pv,lay,range ? .5*(blend.getZ(a)+blend.getZ(b)) : lay)
      } else blend.setXY(n,pu,pv)
    }
    if (!range) parent.setXYZW(n,heights[k],0,sx,sz)
    else parent.setXYZW(n,(position.getY(a)+position.getY(b))*.5,1/range,
      (slope.getX(a)+slope.getX(b))*.5,(slope.getY(a)+slope.getY(b))*.5)
    return n
  }

  function triangle(a,b,c,ax,az,bx,bz,cx,cz,range) {
    if (range>reach*Math.SQRT2/32+.001) {
      const i = (ax+bx)/2, j = (az+bz)/2
      const x = x0+i*dx-centre.x, z = z0+j*dz-centre.z
      if (x*x+z*z+centre.y*centre.y < (range+guard)**2) {
        const mid = vertex(i,j,a,b,range), r = range*Math.SQRT1_2
        triangle(c,a,mid,cx,cz,ax,az,i,j,r)
        triangle(b,c,mid,bx,bz,cx,cz,i,j,r)
        return
      }
    }
    full[cursor++] = a
    full[cursor++] = b
    full[cursor++] = c
  }

  function upload(buffer,count) {
    buffer.clearUpdateRanges()
    buffer.addUpdateRange(0,count*buffer.itemSize)
    buffer.needsUpdate = true
  }
  // Keep the entire conservative envelope on the CPU. Rotating changes
  // only index runs, without cutting a shared edge or rebuilding a vertex.
  function draw(view,changed) {
    if (!changed && revision===view?.revision) return
    revision = view?.revision
    const frustum = view?.frustum
    box.min.y = min-.002
    box.max.y = max+.002
    for (let j=0,k=0; j<rows; j++) for (let i=0; i<columns; i++,k++) {
      box.min.x = x0+i*edge*dx-.002
      box.min.z = z0+j*edge*dz-.002
      box.max.x = box.min.x+edge*dx+.004
      box.max.z = box.min.z+edge*dz+.004
      const show = !frustum || frustum.intersectsBox(box) ? 1 : 0
      if (visible[k]!==show) changed = true
      visible[k] = show
    }
    if (!changed) return
    let count = 0
    for (let i=0; i<visible.length;) {
      if (!visible[i]) { i++; continue }
      const start = offsets[i]
      while (visible[i]) i++
      index.array.set(full.subarray(start,offsets[i]),count)
      count+=offsets[i]-start
    }
    geometry.setDrawRange(0,count)
    if (count) upload(index,count)
  }
  function update(eye,view) {
    // The true eye drives continuous vertex morphing. Rebuild only the
    // conservative index envelope when the eye enters a new 25 cm cell.
    focus.set(eye.x,Math.abs(eye.y-site.read(eye.x,eye.z))*.50,eye.z)
    const x = Math.round(focus.x/snap)*snap, z = Math.round(focus.z/snap)*snap
    const y = Math.round(focus.y/snap)*snap
    if (centre.x===x && centre.y===y && centre.z===z) return draw(view,false)
    centre.set(x,y,z)
    ids.clear()
    cursor = 0
    let tile = 0
    for (let j=0; j<h-1; j+=edge) for (let i=0; i<w-1; i+=edge) {
      const a = vertex(i,j), b = vertex(i+edge,j+edge)
      const r = reach*Math.SQRT2
      triangle(a,b,vertex(i+edge,j),i,j,i+edge,j+edge,i+edge,j,r)
      triangle(b,a,vertex(i,j+edge),i+edge,j+edge,i,j,i,j+edge,r)
      offsets[++tile] = cursor
    }
    if (ids.size>capacity || cursor>index.count) throw new RangeError('Soil mesh capacity exceeded')
    upload(position,ids.size)
    upload(parent,ids.size)
    upload(slope,ids.size)
    if (crown) {
      upload(crown,ids.size)
      upload(blend,ids.size)
    }
    draw(view,true)
  }
  // Printed pages lie on the soil below the displaced canopy.
  const pageBounds = geometry.boundingBox.clone()
  pageBounds.max.y = soilMax
  return { geometry, focus, update, pageBounds }
}
