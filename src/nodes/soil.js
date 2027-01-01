// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Split out construction for the studies and their optional stage reporting.
import { Group, Mesh, Vector3, Vector4 } from 'three'
import { uniform } from 'three/tsl'
import { shootMap } from '../moss-shoots.js'
import { soilTissue, tissueSide } from '../soil/beech.js'
import { clamp } from '../surfaces/base.js'
import { finite } from '../validation.js'
import { soilForms } from '../soil/forms.js'
import { contactField } from '../soil/contact.js'
import { aggregateMap, coverMap, decayMap, fractureMap } from '../soil/grain.js'
import { soilPages, windows } from '../soil/pages.js'
import { soilPieces, pieceRange } from '../soil/pieces.js'
import { printForms, soilTexture, surveyTextures } from '../soil/print.js'
import { prepareSoil } from '../soil/prepare.js'
import { crackExposure, poreWater } from '../soil/site.js'
import { soilMesh, soilView } from '../soil/terrain.js'
import { pieceMaterial, terrainMaterial } from './soil-material.js'

// Shapes and close textures depend only on the kind and seed. The
// asynchronous study can make these while the field is being built.
export function soilKit(kind,options,trace) {
  const wood = kind==='beech'
  const style = {wood,autumn:wood && (options.season ?? 'autumn')==='autumn',
    long:!wood && options.cut==='long'}
  trace?.begin('forms')
  const forms = soilForms(style), stamps = printForms(forms)
  trace?.end('forms')
  return {
    forms,stamps,
    dispose() {
      for (const m of forms) { m.shape.dispose(); m.fine?.dispose() }
      for (const texture of Object.values(this.textures ?? {})) texture.dispose()
      stamps.clear()
    }
  }
}

export function grainMaps(kind,options,trace) {
  const seed = options.seed ?? 41
  trace?.begin('detail maps')
  const maps = { grain:aggregateMap(seed),moss:shootMap(true) }
  if (kind!=='beech' || options.season==='summer') maps.cover = coverMap(seed)
  if (kind==='beech') {
    maps.tissue = soilTexture('Beech and bark',soilTissue(),tissueSide,tissueSide)
    maps.tissue.anisotropy = 4
    maps.decay = decayMap(seed)
  } else if (options.drought===true) maps.cracks = fractureMap(seed)
  trace?.end('detail maps')
  return maps
}

export function floor(kind,options,trace,kit) {
  const wetness = clamp(finite(options.wetness ?? 0,'Wetness'))
  if (!kit) trace?.begin('build')
  const assets = kit ?? soilKit(kind,options,trace)
  const { forms,stamps } = assets
  const { site,scan,data } = prepareSoil({kind,options,stamps,window:kit?.window},trace,forms)
  const name = site.wood ? 'beechFloor' : 'meadowSoil'
  const overhead = site.window?.view==='far'
  const fine = !overhead && (kit?.textures ?? grainMaps(kind,options,trace))
  trace?.begin('textures')
  const maps = surveyTextures(site,data)
  if (fine) Object.assign(maps,fine)
  maps.pages = overhead ? [] : windows.map(w=>soilPages(site,stamps,scan,w))
  trace?.end('textures')
  trace?.begin('meshes')
  const terrain = soilMesh(site,data.canopy), group = new Group(), view = soilView(group)
  const x = (site.x0+site.x1)/2, z = (site.z0+site.z1)/2
  const eye = new Vector3(x,site.read(x,z)+30,z)
  const contact = overhead ? null : contactField(site,stamps,site.read(x,z))
  if (contact) maps.contact = contact.map
  if (!kit) terrain.update(eye)
  const state = {
    focus:uniform(terrain.focus), rain:uniform(wetness), extent:uniform(pieceRange[1]),
    gain:uniform(new Vector3(...maps.gain)),
    meanClimate:uniform(new Vector4(...maps.meanClimate)),
    bias:uniform(new Vector3(...maps.mean.map((v,c)=>v*(1-maps.gain[c])))),
    meanY:uniform(.2126*maps.mean[0]+.7152*maps.mean[1]+.0722*maps.mean[2]),
    contact:contact?.map, offset:uniform(contact?.offset ?? 0)
  }
  const mesh = new Mesh(terrain.geometry,terrainMaterial(site,maps,state))
  group.name = 'grounds-'+name
  mesh.name = 'grounds-soil'
  mesh.receiveShadow = true
  mesh.renderOrder = 1
  group.add(mesh)
  const materials = new Map()
  const loose = overhead ? null : soilPieces(group,site,forms,scan,(kind,close)=>{
    if (kind==='skeleton') kind = 'beech'
    const key = kind+(close ? '-close':'')
    if (!materials.has(key)) materials.set(key,pieceMaterial(kind,close,site,maps,state))
    return materials.get(key)
  },contact)
  for (const child of group.children) child.receiveShadow = true
  trace?.end('meshes')
  trace?.end('build')
  let disposed = false
  function update(camera) {
    if (!camera || disposed) return
    if (camera.getWorldPosition) camera.getWorldPosition(eye)
    else eye.copy(camera.position)
    group.worldToLocal(eye)
    if (trace?.active===false) trace = undefined
    trace?.begin('instances')
    view.update(camera)
    terrain.update(eye,view)
    if (loose) state.extent.value = loose.update(terrain.focus,view,mesh.geometry.drawRange.count/3)
    if (trace) {
      let bytes = 0, used = 0
      for (const child of group.children) {
        if (!child.visible || child===mesh) continue
        const batch = child.geometry.attributes.soil_axis.data
        bytes+=batch.array.byteLength
        used+=child.geometry.instanceCount*batch.stride*batch.array.BYTES_PER_ELEMENT
      }
      trace.count('instance bytes',bytes)
      trace.count('used instance bytes',used)
      trace.end('instances')
    }
    trace?.begin('pages')
    for (const map of maps.pages) {
      const previous = map.writes
      map.update(terrain.focus,view,terrain.pageBounds)
      trace?.count('page pixels',(map.writes-previous)*map.step*map.step)
    }
    trace?.end('pages')
  }
  const at = (x,z) => site.inside(x,z) ? site.read(x,z) : null
  const p = {}
  function surfaceAt(x,z,out={}) {
    if (!site.inside(x,z)) return null
    site.read(x,z,p)
    const { dx,dz,read } = site
    const a = (read(x-dx,z)-read(x+dx,z))/(2*dx)
    const b = (read(x,z-dz)-read(x,z+dz))/(2*dz)
    const len = Math.hypot(a,1,b)
    out.height = p.y
    out.normal = [a/len,1/len,b/len]
    out.name = name
    out.kind = out.material = p.rock>.6 ? 'stone' : p.root>.6 ? 'wood' : site.wood ? 'leaves' : 'earth'
    out.hard = p.rock>.6 || p.root>.6
    out.depth = 0
    out.wet = poreWater(p.damp,state.rain.value)
    out.moss = p.moss
    out.sun = p.sun
    out.drift = p.drift
    out.crackExposure = site.drought ? crackExposure(p.sun,out.wet,p.moss)*(1-Math.max(p.root,p.rock)) : 0
    return out
  }
  function dispose() {
    if (disposed) return
    disposed = true
    group.removeFromParent()
    loose?.dispose()
    group.clear()
    mesh.geometry.dispose()
    mesh.material.dispose()
    for (const m of materials.values()) m.dispose()
    for (const [name,map] of Object.entries(maps))
      if (map?.isTexture && map!==kit?.textures?.[name]) map.dispose()
    for (const page of maps.pages) { page.color.dispose(); page.shape.dispose() }
    if (!kit) assets.dispose()
  }
  return {
    group, mesh, update, at, surfaceAt, dispose, meanReflectance:maps.mean.slice(),
    setWetness(value) { state.rain.value = clamp(finite(value,'Wetness')) }
  }
}

export function createBeechFloor(options={}) { return floor('beech',options) }
export function createMeadowSoil(options={}) { return floor('meadow',options) }
