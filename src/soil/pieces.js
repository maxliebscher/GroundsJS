// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Keep cut tips beyond the first two metres and fit each instance buffer to its visible batch.
// Compact the visible pieces into one draw per shared shape. The pose
// includes a shear, so it travels in one interleaved buffer and the node
// material applies the corresponding inverse transpose to the normals.
import {
  Box3, InstancedBufferGeometry, InstancedInterleavedBuffer,
  InterleavedBufferAttribute, Mesh, Sphere, Vector3
} from 'three'
import { triangleLimit } from '../quality.js'
import { placeTile } from './scatter.js'

export const foldRange = [.43,.66]
export const archRange = [.63,.84]
// Directional diffuse light transmitted through a thin, uncut blade.
export const bladeTransmission = [.166,.158,.066]
export const pieceRange = [1.86,2.78]
export const driftRange = [7.25,12.5]
// Hand the short hidden pieces to the projection first. This leaves
// room under the same triangle ceiling for more distant upright tips.
export const thatchRange = [.86,1.31]
export const bladeRange = [1.32,2.16]
export const standingRange = [2.26,3.18]
export const tillerRise = [.81,1.51]
export const tillerRange = [3.18,4.55]
export const flagRange = [5.06,7.44]
export const headRange = [4.23,6.32]
export const isStand = kind=>kind==='tillers' || kind==='panicle'
// The first two metres keep all the rooted blades. Fold to a triangle
// per cut early, then carry alternating tips through the oblique fade.
export const tipRange = [1.33,1.73]
export const cutBladeRange = [3.27,4.60]
export const cutSpread = .76
export const cutStandingRange = [5.12,7.44]
export const fineRange = [.72,1.30]
export const supportRange = [.83,1.36]
export const isFine = kind => kind==='crumb' || kind==='moss' || kind==='cushion' || kind==='scrap' || kind==='root'
const stride = 20
const maximum = 320000

function batch(source,material,sparse=false,tips=false) {
  let geo = new InstancedBufferGeometry()
  if (tips) {
    const index = [], {position,soil_upright} = source.attributes
    for (let i=0; i<position.count; i+=6)
      if (!sparse || soil_upright.getX(i)) index.push(i,i+5,i+4)
    geo.setIndex(index)
  } else if (sparse) {
    const index = source.index.array.filter(i=>source.attributes.soil_upright.getX(i))
    geo.setIndex(Array.from(index))
  } else geo.setIndex(source.index)
  const shared = ['position','normal','color','uv','fold','foldShade','soil_upright']
    .filter(name=>source.attributes[name])
  const cost = geo.index.count/3
  // Three uploads the complete allocation on first use. Reserve a
  // little headroom for turns, not the entire bed budget in every draw.
  function allocate(count) {
    const capacity = Math.min(Math.floor(maximum/cost),Math.max(16,2**Math.ceil(Math.log2(count*1.25))))
    const data = new InstancedInterleavedBuffer(new Float32Array(stride*capacity),stride)
    for (const name of shared) geo.setAttribute(name,source.attributes[name])
    for (const [i,name] of ['axis','seat','pigment','life','support'].entries())
      geo.setAttribute('soil_'+name,new InterleavedBufferAttribute(data,4,i*4))
    return data
  }
  let data = allocate(1)
  const mesh = new Mesh(geo,material)
  mesh.name = 'soil '+source.name+(tips ? ' tips' : '')+(sparse ? ' sparse' : '')
  // Test the folded upper skins before the pressed mat below them.
  if (source.userData.sheet && source.attributes.fold) mesh.renderOrder = -1
  mesh.visible = false
  mesh.frustumCulled = false
  geo.instanceCount = 0
  const previous = []
  let count = 0, first = Infinity, last = 0
  function push(p) {
    if (previous[count]!==p) {
      previous[count] = p
      first = Math.min(first,count)
      last = count+1
    }
    count++
  }
  function finish() {
    previous.length = count
    if (count>data.count) {
      // An uploaded attribute cannot be resized. Only dispose of the
      // instance stream. Sibling draws still use the same blade vertices.
      const old = geo
      geo = new InstancedBufferGeometry()
      geo.setIndex(old.index)
      data = allocate(count)
      mesh.geometry = geo
      old.setIndex(null)
      for (const name of shared) old.deleteAttribute(name)
      old.dispose()
      first = 0
      last = count
    }
    if (first<last) {
      const a = data.array
      for (let i=first; i<last; i++) {
        const p = previous[i], k = i*stride
        a[k] = p.dx; a[k+1] = p.dz; a[k+2] = p.cx; a[k+3] = p.cz
        a.set(p.pose,k+4)
        a.set(p.rgb,k+8)
        a[k+11] = p.breadth/p.length
        a[k+12] = p.age; a[k+13] = p.phase
        a[k+14] = p.y; a[k+15] = p.lay ?? p.band
        a.set(p.support,k+16)
      }
      // More than one camera update can precede a draw. Keep the
      // union of pending ranges instead of accumulating one per move.
      const pending = data.updateRanges[0]
      if (pending) {
        first = Math.min(first,pending.start/stride)
        last = Math.max(last,(pending.start+pending.count)/stride)
        data.clearUpdateRanges()
      }
      data.addUpdateRange(first*stride,(last-first)*stride)
      data.needsUpdate = true
    }
    geo.instanceCount = count
    mesh.visible = count>0
    count = last = 0
    first = Infinity
  }
  return { mesh,cost,push,finish }
}

// Cull the part of the loose bed outside the photograph. The radius
// used for the budget is deliberately generous. Transform a tighter box
// for pieces crossing the frustum, after choosing the common fade radius.
// The box contains the folded form, both seating planes, and the final
// collapse point below the soil. Every intermediate pose is inside it.
function visible(frustum,p,box,point) {
  point.set(p.cx,p.pose[3],p.cz)
  if (frustum.containsPoint(point)) return true
  const {x,y,z} = p.model.span
  const u = Math.abs(p.dx), v = Math.abs(p.dz), across = z*p.breadth/p.length
  const sx = u*x+v*across, sz = v*x+u*across
  const a = p.pose, b = p.support
  const ha = Math.abs(a[0])*x+a[1]*y+Math.abs(a[2])*z
  const hb = Math.abs(b[0])*x+b[1]*y+Math.abs(b[2])*z
  box.min.set(p.cx-sx,Math.min(a[3]-ha,b[3]-hb,p.y-.042),p.cz-sz)
  box.max.set(p.cx+sx,Math.max(a[3]+ha,b[3]+hb,p.y-.042),p.cz+sz)
  return frustum.intersectsBox(box)
}

export function soilPieces(group,site,forms,scan,material,contact) {
  const batches = [], tiles = new Map(), candidates = []
  const full = site.long ? bladeRange : cutBladeRange
  const stand = site.long ? standingRange : cutStandingRange
  const sphere = new Sphere(), box = new Box3(), lastFocus = new Vector3(Infinity,Infinity,Infinity)
  let lastRevision, lastCost, lastExtent
  function make(g,kind,close,sparse=false,tips=false) {
    const draw = batch(g,material(kind,close),sparse,tips)
    batches.push(draw)
    group.add(draw.mesh)
    return draw
  }
  for (const model of forms) {
    // Keep the forked twig intact down to its printed silhouette. Its
    // cheaper proxy is only used for bearing, never as a visible switch.
    box.copy(model.shape.boundingBox)
    if (model.fine) box.union(model.fine.boundingBox)
    model.span = box.min.clone().negate().max(box.max)
    const morph = model.fine?.attributes.fold
    model.middle = make(morph ? model.shape : model.fine ?? model.shape,model.kind,false)
    if (morph) model.close = make(model.fine,model.kind,true)
    const cut = model.kind==='grass' && !site.long
    if (cut) model.tips = make(model.shape,model.kind,false,false,true)
    if (model.shape.attributes.soil_upright) model.sparse = make(model.shape,model.kind,false,true,cut)
    model.foldEnd = site.long && model.kind==='grass' ? archRange[1] : foldRange[1]
    model.small = isFine(model.kind)
    model.stand = isStand(model.kind)
    model.reach = model.small ? fineRange[1] : site.wood ? pieceRange[1] :
      model.stand ? (model.sparse ? flagRange[1] : headRange[1]) :
      model.sparse ? stand[1] : thatchRange[1]
  }

  function update(focus,view,terrainCost) {
    const frustum = view?.frustum
    if (lastRevision===view?.revision && lastCost===terrainCost && lastFocus.equals(focus)) return lastExtent
    const limit = Math.min(maximum,triangleLimit-terrainCost)
    const reach = site.wood ? pieceRange[1] : site.long ? flagRange[1] : stand[1]
    let cost = 0, extentSquared = reach*reach
    candidates.length = 0
    const radius = Math.sqrt(Math.max(0,reach*reach-focus.y*focus.y))
    for (const [key,tile] of tiles)
      if (radius===0 || Math.abs(tile.x-focus.x)>radius+.83 || Math.abs(tile.z-focus.z)>radius+.83)
        tiles.delete(key)
    if (radius>0) {
      const left = Math.floor(2*Math.max(site.x0,focus.x-radius))
      const top = Math.floor(2*Math.max(site.z0,focus.z-radius))
      const right = Math.ceil(2*Math.min(site.x1,focus.x+radius))
      const bottom = Math.ceil(2*Math.min(site.z1,focus.z+radius))
      for (let j=top; j<bottom; j++) for (let i=left; i<right; i++) {
        const x = .5*i+.25, z = .5*j+.25
        if ((x-focus.x)**2+(z-focus.z)**2>(radius+.36)**2) continue
        if (frustum) {
          sphere.center.set(x,site.read(x,z),z)
          sphere.radius = site.long ? .76 : .69
          if (!frustum.intersectsSphere(sphere)) continue
        }
        const key = i+','+j
        let tile = tiles.get(key)
        const distance2 = Math.max(0,Math.abs(x-focus.x)-.25)**2+
          Math.max(0,Math.abs(z-focus.z)-.25)**2+focus.y*focus.y
        const near = distance2<supportRange[1]**2
        const grassOnly = !site.wood && distance2>=thatchRange[1]**2
        if (!tile || (!grassOnly && tile.grassOnly) || (near && (!tile.near || (contact && !contact.has(i,j))))) {
          tile = { x,z,near,grassOnly,items:placeTile(site,scan,i,j,near,near ? contact : null,grassOnly) }
          tiles.set(key,tile)
        }
        for (const p of tile.items) {
          const d2 = (p.cx-focus.x)**2+(p.cz-focus.z)**2+focus.y*focus.y
          if (d2>=p.model.reach**2 || (p.model.stand && d2<=tillerRise[0]**2)) continue
          if (frustum) {
            sphere.center.set(p.cx,p.pose[3],p.cz)
            sphere.radius = p.length*(p.model.stand ? 1.48 : 1.14)+Math.abs(p.pose[3]-p.support[3])
            if (!frustum.intersectsSphere(sphere)) continue
          }
          // Tall arches and narrow cut tips have generous cull spheres.
          // Count only stems whose tighter box reaches the camera.
          if (!site.wood && frustum && !visible(frustum,p,box,sphere.center)) continue
          p.distance2 = d2
          const pressed = !site.autumn && p.kind==='beech' && p.layer<3
          // Different tillers reach the printed layer at different
          // distances. Drop the hidden indices only after their fade.
          const end = p.model.stand ? tillerRange[1] : site.long ? full[1] : full[1]-cutSpread*(1-p.phase)
          p.draw = p.model.sparse && d2>=end*end ? p.model.sparse :
            p.model.tips && d2>=tipRange[1]**2 ? p.model.tips :
            !pressed && p.model.close && d2<p.model.foldEnd**2 ? p.model.close : p.model.middle
          cost+=p.draw.cost
          candidates.push(p)
        }
      }
    }
    if (cost>limit) {
      // Shorten the actual morph, including the projected layer below.
      // No triangle or leaf is cut in half by a fixed draw count.
      candidates.sort((a,b)=>a.distance2-b.distance2)
      cost = 0
      for (const p of candidates) {
        if (cost+p.draw.cost>limit) { extentSquared = p.distance2; break }
        cost+=p.draw.cost
      }
    }
    for (const p of candidates) {
      // The material has already collapsed these instances to a point.
      if (p.distance2 >= extentSquared*(.90+.10*p.phase)**2) continue
      if (!site.wood || !frustum || visible(frustum,p,box,sphere.center)) p.draw.push(p)
    }
    for (const b of batches) b.finish()
    lastFocus.copy(focus)
    lastRevision = view?.revision
    lastCost = terrainCost
    lastExtent = Math.sqrt(extentSquared)
    return lastExtent
  }
  function dispose() {
    tiles.clear()
    candidates.length = 0
    for (const b of batches) {
      b.mesh.geometry.dispose()
      b.mesh.removeFromParent()
    }
  }
  return { update,dispose }
}
