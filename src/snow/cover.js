// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { Color, Matrix4, Vector2, Vector3, Vector4 } from 'three'
import { grainTexture, habits, untracked } from './habits.js'
import { irradiance } from './irradiance.js'

export function cover({
  resolution = 256, pitch = .005, centre = [0, 0], seed = 719, facets = 3400, footprint,
  sunlight = [.36, .31, -.88], tint = [1, .9, .76], state = false,
} = {}, finish) {
  const sun = new Vector3().fromArray(sunlight), colour = new Color().fromArray(tint)
  const origin = new Vector2().fromArray(centre)
  if (!(sun.y > 0 && sun.lengthSq() > 0) || !Number.isFinite(sun.lengthSq() + origin.lengthSq() + seed + colour.r + colour.g + colour.b) ||
      !Number.isInteger(facets) || facets < 0 || facets > 48000)
    throw RangeError('Expected a finite surface, sun above the horizon and 0 to 48000 facets')
  sun.normalize()
  if (footprint !== undefined && typeof footprint !== 'function') throw TypeError('Expected a projected footprint function')
  const view = new Matrix4(), projection = new Matrix4()
  const stats = { samples: 0, rays: 0, shaded: 0, facets: 0, uploadBytes: 0, mapBytes: 0, facetBytes: 0 }
  const light = irradiance(resolution, pitch, origin, sun, colour, stats)
  const grain = grainTexture(seed)
  stats.mapBytes += grain.image.data.byteLength
  // Keep the solar lookup, texture phases and lattice in an eye-local
  // chart. Its origin is an exact integer and follows the lens in steps.
  const pivot = new Vector2(), texturePhase = new Vector4(), chartPhase = new Vector4(), localAxes = new Vector4()
  const shared = { sun, colour, grain, light, state, pivot, texturePhase, chartPhase, localAxes }
  const material = finish(shared, false)
  // Return light entering the exposed sides of small pieces only while
  // the solar source is present. Neither material emits its own light.
  const clumpMaterial = finish({ ...shared, state: false, loose: true, lifted: state, bounce: [.145, .165, .211] }, false)
  const crystal = finish({ ...shared, bounce: [.037, .049, .065] }, true)
  const near = habits(seed, facets, crystal, stats, footprint, pivot)
  const last = new Vector3(Infinity, Infinity, Infinity), eye = new Vector3(), next = new Vector3()
  let disposed = false, changed = true
  function invalidate(x, z, end, lastZ, cell = 0) {
    if (!Number.isFinite(x + z + end + lastZ + cell) || x > end || z > lastZ || cell < 0)
      throw RangeError('Expected finite ordered snow bounds and a non-negative cell size')
    light.invalidate(x, z, end, lastZ, cell)
    near.invalidate(x, z, end, lastZ, cell)
    changed = true
  }
  function update(camera, surfaceAt, renderer) {
    if (disposed) return false
    camera.getWorldPosition(eye)
    if (!changed && eye.equals(last) && (!footprint ||
        view.equals(camera.matrixWorld) && projection.equals(camera.projectionMatrix))) {
      stats.samples = stats.rays = stats.shaded = stats.facets = stats.uploadBytes = 0
      return light.attach(renderer)
    }
    if (footprint) {
      view.copy(camera.matrixWorld)
      projection.copy(camera.projectionMatrix)
    }
    const x = Math.round(eye.x / 8) * 8, z = Math.round(eye.z / 8) * 8
    if (pivot.x !== x || pivot.y !== z) {
      pivot.set(x, z)
      texturePhase.set(x * 26.93 % 1, z * 26.93 % 1, x * 10.77 % 1, z * 10.77 % 1)
      // The coarsest lattice spans 64 fine cells and the atlas repeats
      // every 256 sites. Retain the integer residue across all levels.
      chartPhase.set(x * 3.64 % 1, z * 3.64 % 1, (x * 627) & 16383, (z * 627) & 16383)
    }
    const a = light.axes, dx = x - origin.x, dz = z - origin.y
    localAxes.set(a.x, a.y, .5 + dx * a.x + dz * a.y, .5 + dz * a.x - dx * a.y)
    const visible = near.group.visible
    try {
      const work = light.update(surfaceAt, renderer)
      near.update(eye, surfaceAt)
      last.copy(eye)
      changed = false
      return work || stats.facets > 0 || visible !== near.group.visible
    } catch (error) {
      // An interrupted query or transfer can leave a partly scanned row.
      // Retry from a clean window, retaining the existing GPU resources.
      changed = true
      light.reorient()
      near.reset()
      throw error
    }
  }
  function setSun(x, y, z) {
    const square = next.set(x, y, z).lengthSq()
    if (!(y > 0 && square > 0 && Number.isFinite(square))) throw RangeError('Expected a finite sun above the horizon')
    if (sun.equals(next.normalize())) return
    sun.copy(next)
    light.reorient()
    changed = true
  }
  function setCentre(x, z) {
    if (!Number.isFinite(x + z)) throw RangeError('Expected a finite map centre')
    if (x === origin.x && z === origin.y) return
    origin.set(x, z)
    light.reorient()
    changed = true
  }
  function dispose() {
    if (disposed) return
    disposed = true
    light.dispose()
    near.dispose()
    grain.dispose()
    material.dispose()
    clumpMaterial.dispose()
  }
  return { material, clumpMaterial, height: untracked(seed), group: near.group, map: light.map, stats, update, invalidate, setSun, setCentre, dispose }
}
