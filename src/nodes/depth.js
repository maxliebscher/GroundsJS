// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to compose the node shoot taper with the depth displacement.
import { Float32BufferAttribute } from 'three'
import { attachDepth } from '../depth/index.js'
import { ownerOf } from '../ownership.js'
import { casterPosition, nodeMaterial, prepareGeometry, refresh, sourceOf } from './material.js'
import { gridCamera, gridPass, offscreen, requireRenderer } from './pass.js'

function pageMesh(quad) {
  if (quad.material.isShaderMaterial) quad.material = gridPass(quad.material)
  return quad
}

function pages(renderer, camera) {
  requireRenderer(renderer)
  if (renderer.logarithmicDepthBuffer)
    throw new Error('GroundsJS nodes: ground depth requires a non-logarithmic depth buffer')
  if (renderer.backend.isWebGLBackend) {
    const ext = renderer.backend.extensions
    if (!ext.has('EXT_color_buffer_float') && !ext.has('EXT_color_buffer_half_float'))
      throw new Error('GroundsJS nodes: ground depth needs half-float colour targets')
  }
  const state = {}
  return {
    get autoClear() { return renderer.autoClear },
    set autoClear(value) { renderer.autoClear = value },
    getRenderTarget: () => renderer.getRenderTarget(),
    getActiveCubeFace: () => renderer.getActiveCubeFace(),
    getActiveMipmapLevel: () => renderer.getActiveMipmapLevel(),
    setRenderTarget: (...args) => renderer.setRenderTarget(...args),
    render: quad => offscreen(renderer, () => {
      renderer.autoClear = false
      renderer.render(pageMesh(quad), camera)
    }, state),
  }
}

export function createGroundDepth(ground, options) {
  if (sourceOf(ground.mesh.material) === ground.mesh.material)
    throw new TypeError('GroundsJS nodes: createGroundDepth needs a ground from groundsjs/nodes')

  // Follow each source material, including batches created by setQuality.
  const casters = new Map()
  const api = attachDepth(ground, options, sourceOf, (source, caster) => {
    const material = nodeMaterial(source)
    const owner = ownerOf(material)
    // Litter shares the depth override but has no per-instance moss ranks.
    const key = owner.shoots ?? caster
    if (caster && !casters.has(key)) casters.set(key, casterPosition(caster, owner.shoots))
    material.castShadowPositionNode = caster ? casters.get(key) : owner.caster
    refresh(material)
  }, prepareGeometry)

  const sprigs = ground.group.getObjectByName('grounds-joint-sprigs')
  if (sprigs) {
    const count = sprigs.geometry.attributes.position.count
    const normal = new Float32Array(count * 3)
    for (let i = 1; i < normal.length; i += 3) normal[i] = 1
    sprigs.geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3))
    sprigs.material = nodeMaterial(sprigs.material)
    sprigs.material.castShadowPositionNode = casterPosition(sprigs.customDepthMaterial)
  }
  const projection = gridCamera()
  let active, adapter
  function forRenderer(renderer) {
    if (renderer !== active || !renderer?.initialized) {
      adapter = pages(renderer, projection)
      if (active) api.invalidate()
      active = renderer
    }
    return adapter
  }
  return {
    setEnabled: api.setEnabled,
    invalidate: api.invalidate,
    prepare(renderer, view) {
      if (view !== undefined && (!view?.scene?.isScene || !view?.camera?.isCamera))
        throw new TypeError('GroundsJS nodes: relief preparation needs both a scene and camera')
      const adapter = forRenderer(renderer)
      const prepared = offscreen(renderer, () => {
        let ready
        adapter.compile = quad => { ready = renderer.compileAsync(pageMesh(quad), projection) }
        try { api.prepare(adapter) }
        finally { delete adapter.compile }
        return Promise.resolve(ready)
      })
      if (!view) return prepared
      // Wait until the page compilation has restored the output target.
      // Populate the active levels and fit the sprigs before Three tests
      // visibility. The group can remain outside the scene until ready.
      const { scene, camera } = view
      return prepared.then(async () => {
        api.update(adapter, camera)
        await renderer.compileAsync(ground.group, camera, scene)
      })
    },
    update(renderer, camera) { return api.update(forRenderer(renderer), camera) },
    dispose: api.dispose,
  }
}
