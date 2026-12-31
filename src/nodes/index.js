// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated first-frame matrix synchronization for packed forest shoots.
// Modified to select the hand-set cobble bed for node moss.
// Share the wear map with moss when the host supplies a custom climate.
import { createSurfaces as surfaces } from '../surfaces.js'
import { createGround as baseGround } from '../ground.js'
import { prepareBlade } from '../blades.js'
import { createSurfaceMaterial as surfaceMaterial, mossLayer } from '../material.js'
import { mossProfile, prepareMoss } from '../moss-bed.js'
import { looseCobbles } from '../surfaces/masonry.js'
import { getSurface } from '../surfaces/index.js'
import { prepareFurrows, installFurrows } from '../furrows.js'
import { copyHost } from '../ownership.js'
import { nodeMaterial, prepareGeometry, refresh, sourceOf, validateHost } from './material.js'
import { MeshStandardMaterial } from 'three'
import { createPaving as pave, createPavingMaterial as pavingMaterial } from '../paving.js'
import { buildPath as path, layRoad as lay } from '../paths/index.js'
import { createStoneField as stones } from '../stone-field.js'
import { createLitter as litter } from '../litter/index.js'
import { syncMatrices } from './snow.js'

export { getSurface, registerSurface, surfaceNames } from '../surfaces/index.js'
export { reliefGLSL } from '../surfaces/base.js'
export { readField } from '../material.js'
export { loadTextures } from '../textures.js'
export { QUALITY } from '../quality.js'
export { createGrounds } from '../height.js'
export { createSnowSurface } from './snow.js'
export { createGroundDepth } from './depth.js'
export { bakeContacts } from './contacts.js'
export { createDeformation } from '../reactive/field.js'
export { createReactiveGround } from './reactive.js'
export { createFlow } from '../flow/index.js'
export { createFlowView } from './flow.js'
export { groundPresets, campGround } from '../index.js'
export { growthModes } from '../moss.js'
export { pavingKinds } from '../paving.js'
export { pathKinds, roadOnBridge, createDrainCut, drainAlongRoad } from '../paths/index.js'
export { ellipse, polygon, corridor, union, maskOf, transition, splash, createWays } from '../index.js'

function convert(object) {
  if (object.isMesh) {
    prepareGeometry(object.geometry)
    object.material = Array.isArray(object.material)
      ? object.material.map(m => nodeMaterial(m)) : nodeMaterial(object.material)
    if (object.isInstancedMesh && (object.parent?.name === 'grounds-crystals' || object.geometry.hasAttribute('mossRank')))
      syncMatrices(object.material)
  }
  if (object.name === 'grounds-blades') object[prepareBlade] = convert
}
function convertChild({ child }) { child.traverse(convert) }

// Choose the layout before evaluating either the mesh or the atlas.
// Keep custom surfaces, blended beds and the classic catalogue intact.
function selectCobbles(options, defaults) {
  if (options.layers?.length !== 1) return
  const layer = options.layers[0]
  const entry = typeof layer === 'string' ? { surface:layer } : layer
  const surface = entry?.surface
  const wild = surface === 'wildCobbles' || surface === getSurface('wildCobbles')
  if (!wild && surface !== 'cobbles' && surface !== getSurface('cobbles')) return
  if (wild && defaults && options.weather === undefined)
    options.weather = { moss:.87, shade:.64, moisture:.65, age:.91, wear:options.wear ?? .18, sand:.16 }
  if (!mossProfile(wild ? 'wildCobbles' : 'cobbles',options.weather)) return
  // The coarse climate already reads wear. Use it at the finer scale of
  // each gap and shoot as well, unless the climate has its own wear map.
  if (options.wear != null && options.weather.wear == null)
    options.weather = { ...options.weather, wear:options.wear }
  if (wild) options.layers = [{ ...entry, surface:looseCobbles() }]
}

// Never pass a public node material into a factory that installs a classic
// shader hook. Let it describe the ground on a private standard material.
function withHost(factory, options) {
  if (options?.living !== false && options?.living?.moss !== false) {
    options = { ...options, [mossLayer]: prepareMoss }
    if (factory === surfaces || factory === surfaceMaterial) selectCobbles(options, factory === surfaces)
  }
  const host = options?.material
  if (!host) return factory(options)
  validateHost(host)
  const result = factory({ ...options, [copyHost]: true })
  if (host.isNodeMaterial) nodeMaterial(result.mesh?.material ?? result.material, host, true)
  return result
}

function ground(result) {
  result.group.traverse(convert)
  for (const method of ['setQuality', 'setCover']) {
    const apply = result[method]
    result[method] = value => {
      const previous = result.quality
      const children = new Set(result.group.children)
      apply(value)
      if (method === 'setQuality' && result.quality === previous) return
      for (const child of result.group.children) if (!children.has(child)) child.traverse(convert)
      convert(result.mesh)
    }
  }
  return result
}

export function createSurfaces(options) {
  return ground(withHost(surfaces, options))
}

export function createGround(options) {
  return ground(baseGround(options))
}

export function createPavingMaterial(options) {
  return nodeMaterial(pavingMaterial(options))
}

function paving(result) {
  result.group.traverse(convert)
  result.material = nodeMaterial(result.material)
  return result
}

export function createPaving(options) {
  return paving(pave(options))
}

export function buildPath(kind, points, options, terrain) {
  const result = path(kind, points, options, terrain)
  result.group.traverse(convert)
  return result
}

export function layRoad(road, options) {
  return paving(lay(road, options))
}

export function createStoneField(options) {
  const result = ground(withHost(stones, options))
  const wet = result.setWetness
  result.setWetness = value => {
    // Pools can enter the scene for the first time after construction.
    result.group.addEventListener('childadded', convertChild)
    try { wet(value) }
    finally { result.group.removeEventListener('childadded', convertChild) }
  }
  return result
}

export function createLitter(options) {
  return ground(withHost(litter, options))
}

export function createSurfaceMaterial(options) {
  const result = withHost(surfaceMaterial, options)
  result.material = nodeMaterial(result.material)
  return result
}

export function ploughMaterial(material, options) {
  validateHost(material)
  const uniforms = prepareFurrows(options)
  const source = sourceOf(material)
  if (source !== material) {
    installFurrows(source, uniforms)
    refresh(material)
    return material
  }
  const raw = new MeshStandardMaterial().copy(material)
  if (!material.isNodeMaterial) raw.onBeforeCompile = material.onBeforeCompile
  installFurrows(raw, uniforms)
  return nodeMaterial(raw, material.isNodeMaterial ? material : undefined, !!material.isNodeMaterial)
}
