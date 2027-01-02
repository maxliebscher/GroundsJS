// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Reject whole pages outside their fade before projecting any pieces.
// Two toroidal windows. A metre of the print occupies one array layer
// with an exact one-texel guard. Refresh only the layers that move.
import { Box3, DataArrayTexture, LinearFilter } from 'three'
import { press, restoreDetail } from './print.js'

export const windows = [
  { span:6, cell:1, density:320, start:1.97, end:2.39 },
  { span:12, cell:1, density:192, start:4.06, end:5.27 }
]

export function soilPages(site,stamps,scan,window) {
  const { span,cell,density,end } = window
  const step = cell*density, count = span/cell
  // On a narrow bed one or both axes can be fixed. Preserve the integer
  // phase, including for crops that straddle zero or a negative cell.
  const left = Math.floor((site.x0-.05)/cell), top = Math.floor((site.z0-.05)/cell)
  const right = Math.ceil((site.x1+.05)/cell), bottom = Math.ceil((site.z1+.05)/cell)
  const nx = Math.min(count,right-left), nz = Math.min(count,bottom-top)
  const side = step+2
  const ink = new Uint8ClampedArray(side*side*nx*nz*4)
  const relief = new Uint8ClampedArray(ink.length)
  // The projection is already area filtered. The shader blends to the
  // next scale by both distance and footprint before this layer aliases.
  function layers(name,bytes) {
    const map = new DataArrayTexture(new Uint8Array(bytes.buffer),side,side,nx*nz)
    map.name = name+span+' m'
    map.minFilter = map.magFilter = LinearFilter
    map.needsUpdate = true
    return map
  }
  const color = layers('Litter ',ink), shape = layers('Litter contact ',relief)
  const slots = new Array(nx*nz)
  const pad = Math.ceil(density*.013), stride = step+2*pad
  const reach = site.wood ? .23 : .16
  const fine = window===windows[0]
  const b = Math.max(1,Math.round(.007*density))
  const tileBox = new Box3()
  let ix = Infinity, iz = Infinity, revision, writes = 0

  function paint(i,j,key) {
    const x = i*cell-pad/density, z = j*cell-pad/density
    const tray = press(stamps,stride,stride,x,z,density,density,true)
    scan(x-reach,z-reach,x+stride/density+reach,z+stride/density+reach,tray.stamp,
      // Exposed roots and crumbs sit beneath the closed sward. They
      // retain their actual geometry and contact at close range.
      { fines:fine && site.wood, shoots:false })
    const { color:rgb, slope } = tray
    if (!fine) restoreDetail(site,rgb,stride,stride)
    const at = b*stride*4
    for (let v=-1; v<=step; v++) for (let u=-1; u<=step; u++) {
      const k = (v+pad)*stride+u+pad, a = k*4+3
      const t = 4*((key*side+v+1)*side+u+1)
      // Distinct contact on each side of the silhouette. Narrow dark
      // occlusions are retained when the three-dimensional pieces recede.
      const cover = rgb[a]/255, h = slope[3*k+2]
      const surround = (rgb[a-4*b]+rgb[a+4*b]+rgb[a-at]+rgb[a+at])/(4*255)
      const crease = Math.max(0,
        (slope[3*k-1]+slope[3*k+5]+slope[3*(k-stride)+2]+slope[3*(k+stride)+2])*.25-h)
      // In a closed lawn the visible tops already occlude the blades
      // below. The climate field carries most of that loss of sky.
      const shadow = 1-Math.min(.46,(site.wood || site.long ? 1.35 : .49)*crease)
      ink[t] = rgb[a-3]*shadow
      ink[t+1] = rgb[a-2]*shadow
      ink[t+2] = rgb[a-1]*shadow
      ink[t+3] = rgb[a]
      relief[t] = 128+98*slope[3*k]
      relief[t+1] = 128+98*slope[3*k+1]
      relief[t+2] = 255*(.46*cover+.51*surround+1.13*crease)
      relief[t+3] = 255*h
    }
    color.addLayerUpdate(key)
    shape.addLayerUpdate(key)
    writes++
  }

  function update(eye,view,bounds) {
    if (eye.y>=end || eye.x<site.x0-end || eye.x>site.x1+end ||
        eye.z<site.z0-end || eye.z>site.z1+end) return
    const a = nx===right-left ? left : Math.round(eye.x/cell)-nx/2
    const b = nz===bottom-top ? top : Math.round(eye.z/cell)-nz/2
    if (ix===a && iz===b && revision===view?.revision) return
    ix = a; iz = b
    revision = view?.revision
    const first = writes
    for (let j=Math.max(b,top); j<Math.min(b+nz,bottom); j++) for (let i=Math.max(a,left); i<Math.min(a+nx,right); i++) {
      const col = (i%nx+nx)%nx, row = (j%nz+nz)%nz
      const key = row*nx+col
      const tile = slots[key]
      if (tile && tile.i===i && tile.j===j) continue
      // The projection is seen only on terrain. Include its entire height
      // range, so camera rotation and a raised shoulder cannot expose a gap.
      if (view?.frustum) {
        const dx = Math.max(0,i*cell-eye.x,eye.x-(i+1)*cell)
        const dz = Math.max(0,j*cell-eye.z,eye.z-(j+1)*cell)
        if (dx*dx+dz*dz+eye.y*eye.y>(end+.02)**2) continue
        tileBox.min.set(i*cell-.02,bounds.min.y-.02,j*cell-.02)
        tileBox.max.set((i+1)*cell+.02,bounds.max.y+.02,(j+1)*cell+.02)
        if (!view.frustum.intersectsBox(tileBox)) continue
      }
      slots[key] = {i,j}
      paint(i,j,key)
    }
    if (first!==writes) color.needsUpdate = shape.needsUpdate = true
  }
  return { color,shape,nx,nz,cell,step,update,get writes(){ return writes } }
}
