// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// A top surface in bed metres, resolved while the nearby half-metre
// trays are fitted. It is independent of the light and of screen resolution.
// A grazing view can see light below an edge, so this is deliberately short
// range and only approximates visibility under the curled part of a leaf.
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat, RepeatWrapping } from 'three'
import { raster } from '../litter/support.js'

export const contactSpan = 4
const density = 384, width = density*contactSpan, side = density/2
const cells = width/side

// Settle a summer mat without testing every blade against all the buried
// triangles. At 160 samples/m a typical blade covers about 50 contacts.
// The temporary grid has a quarter metre of support outside the tray.
export function pressedBed(read,x,z) {
  const n = 160, x0 = x-.25, z0 = z-.25
  const top = new Float32Array(n*n)
  for (let j=0,k=0; j<n; j++) for (let i=0; i<n; i++,k++)
    top[k] = read(x0+(i+.5)/n,z0+(j+.5)/n)
  let u = new Float32Array(128), v = new Float32Array(128)
  const cells = new Uint16Array(512), along = new Float32Array(512), across = new Float32Array(512)
  const thin = new Float32Array(512), height = new Float32Array(512)
  return item=>{
    const {cx,cz,dx,dz,length,breadth,support} = item
    const geo = item.model.support ?? item.model.shape, pos = geo.attributes.position.array
    if (pos.length>u.length*3) {
      u = new Float32Array(pos.length/3)
      v = new Float32Array(pos.length/3)
    }
    const ratio = breadth/length
    for (let i=0; i<pos.length/3; i++) {
      u[i] = (cx-x0+pos[3*i]*dx-pos[3*i+2]*dz*ratio)*n-.5
      v[i] = (cz-z0+pos[3*i]*dz+pos[3*i+2]*dx*ratio)*n-.5
    }
    let m = 0
    const scale = support[1]
    raster(geo,n,n,u,v,(k,i,j,a,b,c,f,g)=>{
      if (m>=cells.length) return
      cells[m] = k
      const t = 1-f-g
      along[m] = t*pos[3*a]+f*pos[3*b]+g*pos[3*c]
      across[m] = t*pos[3*a+2]+f*pos[3*b+2]+g*pos[3*c+2]
      thin[m] = scale*(t*pos[3*a+1]+f*pos[3*b+1]+g*pos[3*c+1])
      height[m] = top[k]-thin[m]
      m++
    })
    if (m<3) return support
    let pitch = support[0], roll = support[2], seat = -Infinity
    // Let the plane tip towards the lower half, then rest on the highest
    // remaining support. Keep the centre above the common soil mesh.
    for (let pass=0; pass<3; pass++) {
      let left = -Infinity, right = -Infinity, front = -Infinity, back = -Infinity
      for (let i=0; i<m; i++) {
        const h = height[i]-along[i]*pitch-across[i]*roll
        if (along[i]<0) left = Math.max(left,h)
        else right = Math.max(right,h)
        if (across[i]<0) back = Math.max(back,h)
        else front = Math.max(front,h)
      }
      if (pass===2) seat = Math.max(left,right)
      else {
        if (Number.isFinite(left+right)) pitch+=.86*(right-left)
        if (Number.isFinite(back+front)) roll+=1.35*(front-back)
      }
    }
    seat = Math.max(item.y,seat)+.00031
    if (item.kind==='beech') for (let i=0; i<m; i++) {
      const k = cells[i]
      // The dry edges bend under the next blade. They still keep their
      // full curl in the visible mesh and in the final contact texture.
      const h = seat+pitch*along[i]+roll*across[i]+.65*thin[i]
      top[k] = Math.max(top[k],h)
    }
    return [pitch,scale,roll,seat]
  }
}

export function contactField(site,stamps,offset) {
  const values = new Uint16Array(width*width)
  const map = new DataTexture(values,width,width,RedFormat,HalfFloatType)
  map.name = 'Fitted soil height'
  map.wrapS = map.wrapT = RepeatWrapping
  map.magFilter = map.minFilter = LinearFilter
  map.needsUpdate = true
  const tile = new Float32Array(side*side), owners = []
  const slot = i => (i%cells+cells)%cells
  const key = (i,j) => slot(j)*cells+slot(i)
  let x0,z0

  function start(i,j) {
    x0 = i*.5
    z0 = j*.5
    for (let v=0,k=0; v<side; v++) for (let u=0; u<side; u++,k++)
      tile[k] = site.read(x0+(u+.5)/density,z0+(v+.5)/density)
  }
  function add(p) {
    const heights = stamps.get(p.model)?.heights
    if (!heights) return
    const { cx,cz,length,breadth,dx,dz,pose } = p
    const u = (cx-x0)*density-.5, v = (cz-z0)*density-.5
    const radius = density*Math.max(.74*length,.62*breadth)
    const left = Math.max(0,Math.ceil(u-radius)), right = Math.min(side-1,Math.floor(u+radius))
    const top = Math.max(0,Math.ceil(v-radius)), bottom = Math.min(side-1,Math.floor(v+radius))
    const a = 1/(length*length*density), b = 1/(length*breadth*density)
    for (let j=top; j<=bottom; j++) for (let i=left; i<=right; i++) {
      const x = ((i-u)*dx+(j-v)*dz)*a, z = ((j-v)*dx-(i-u)*dz)*b
      const l = Math.floor(x*128+96), r = Math.floor(z*128+96)
      if (l<0 || l>=192 || r<0 || r>=192) continue
      const h = heights[r*192+l]
      if (h===-Infinity) continue
      const k = j*side+i
      tile[k] = Math.max(tile[k],pose[3]+pose[0]*x+pose[2]*z+pose[1]*h)
    }
  }
  function finish(i,j) {
    const corner = side*(slot(j)*width+slot(i))
    for (let v=0,k=0; v<side; v++) for (let u=0; u<side; u++,k++)
      values[corner+v*width+u] = DataUtils.toHalfFloat(tile[k]-offset)
    owners[key(i,j)] = { i,j }
    map.needsUpdate = true
  }
  function has(i,j) {
    const active = owners[key(i,j)]
    return active?.i===i && active.j===j
  }
  // The mat grows first. Do not draw a new shoot through an intact leaf
  // that subsequently settled on this exact patch of moss.
  function covered(x,z) {
    const i = Math.floor((x-x0)*density), j = Math.floor((z-z0)*density)
    return tile[j*side+i]>readBase(i,j)+.00015
  }
  function readBase(i,j) {
    return site.read(x0+(i+.5)/density,z0+(j+.5)/density)
  }
  return { map,offset,start,add,finish,has,covered }
}
