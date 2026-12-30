// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { createReactiveGround as reactive } from '../reactive/index.js'
import { fragment, vertex } from '../reactive/shaders.js'
import { radianceMaterial } from './radiance.js'

// The stock node vertex stage projects vAt and passes it to shadow and fog
// nodes. The preceding statements read the same near/far and crust records.
const displacement = vertex.slice(0, vertex.indexOf('vec3 transformedNormal')) + '}'

export function createReactiveGround(options) {
  const result = reactive(options)
  const sync = result.mesh.onBeforeRender
  let active, adapter
  function upload(renderer, scene, camera) {
    if (!renderer) return sync(renderer, scene, camera)
    if (active !== renderer) {
      active = renderer
      // WebGPURenderer copies between resident textures. The source view
      // used by WebGLRenderer exists on the CPU only. Coalesce all dirty
      // rectangles into one upload of the existing packed bed per revision.
      adapter = {
        domElement: renderer.domElement,
        copyTextureToTexture(source, bed) {
          if (!adapter.dirty) bed.needsUpdate = true
          adapter.dirty = true
        },
      }
    }
    adapter.dirty = false
    sync(adapter, scene, camera)
  }
  for (const mesh of result.group.children) {
    mesh.material = radianceMaterial(mesh.material, displacement, fragment, !!mesh.isInstancedMesh, 'vAt', 'vNormalGround')
    mesh.onBeforeRender = upload
  }
  return result
}
