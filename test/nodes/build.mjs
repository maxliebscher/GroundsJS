// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Exercise Three's real code generators in Node. No canvas context, driver,
// device request, render loop or browser is needed for either backend.
import {
  DataTexture, DirectionalLight, HemisphereLight, LinearFilter, PerspectiveCamera, Scene,
  WebGPURenderer, WGSLNodeBuilder, GLSLNodeBuilder,
} from 'three/webgpu'
import { lights } from 'three/tsl'

// Exercise the real render-state APIs. Tests substitute only draw calls
// and readback. The renderer never requests a device or a GL context.
export function rendererFor(backend = 'webgpu', { float32Filterable = true } = {}) {
  const renderer = new WebGPURenderer({ canvas: { width: 96, height: 96 }, forceWebGL: backend === 'webgl' })
  renderer._initialized = true
  renderer.hasFeature = name => float32Filterable && name === 'float32-filterable'
  renderer.backend.extensions = { has: () => true }
  renderer.backend.setScissorTest = () => {}
  renderer.render = () => { throw new Error('Unexpected draw') }
  return renderer
}

export function maps() {
  const tile = () => {
    const texture = new DataTexture(new Uint8Array([128, 138, 148, 180]), 1, 1)
    texture.minFilter = texture.magFilter = LinearFilter
    return texture
  }
  return { gravel: tile(), gravelNormal: tile(), lawn: tile() }
}

export function build(mesh, backend = 'webgpu', target = null, shadows = false, fog = null, { float32Filterable = true, sceneLights } = {}) {
  const gl = backend === 'webgl'
  const renderer = new WebGPURenderer({ canvas: { width: 96, height: 96 }, forceWebGL: gl })
  renderer.hasFeature = name => float32Filterable && name === 'float32-filterable'
  renderer.hasCompatibility = () => true
  renderer._bindings = { getSharedBindGroup: group => group }
  renderer.backend.capabilities = { getUniformBufferLimit: () => 65536 }
  renderer.backend.extensions = { has: () => false, get: () => null }
  renderer.getRenderTarget = () => target
  const Builder = gl ? GLSLNodeBuilder : WGSLNodeBuilder
  const builder = new Builder(mesh, renderer)
  builder.camera = new PerspectiveCamera(45, 1, 0.1, 100)
  builder.scene = new Scene()
  builder.fogNode = fog
  const sun = new DirectionalLight()
  sun.castShadow = renderer.shadowMap.enabled = shadows
  builder.lightsNode = lights(sceneLights ?? [new HemisphereLight(), sun])
  builder.build()
  return { vertex: builder.vertexShader, fragment: builder.fragmentShader, builder }
}
