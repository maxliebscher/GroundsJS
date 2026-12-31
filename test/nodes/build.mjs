// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to check the actual WebGPU vertex layouts and binding visibility.
// Exercise Three's real code generators in Node. No canvas context, driver,
// device request, render loop or browser is needed for either backend.
import {
  DataTexture, DirectionalLight, HemisphereLight, LinearFilter, PerspectiveCamera, Scene,
  WebGPURenderer, WGSLNodeBuilder, GLSLNodeBuilder,
} from 'three/webgpu'
import { lights, cubeTexture } from 'three/tsl'
import assert from 'node:assert/strict'
import RenderObject from 'three/src/renderers/common/RenderObject.js'
import { GPUShaderStage } from 'three/src/renderers/webgpu/utils/WebGPUConstants.js'

// Use the same geometry and node attributes, underlying buffers and merged
// bind groups as the render pipeline. A texture can be visible in both stages.
export function checkWebGPU(builder, label, bufferLimit = 8) {
  const check = (resource,count,limit) =>
    assert.ok(count<=limit,`${label}: ${count} ${resource}, limit ${limit}`)
  if (!builder.computeShader) {
    const object = builder.object
    const nodeAttributes = builder.getAttributesArray()
    const attributes = RenderObject.prototype.getAttributes.call({
      object, geometry:object.geometry, attributes:null, getNodeBuilderState:()=>({ nodeAttributes }),
    })
    assert.equal(attributes.length,nodeAttributes.length,label+' has an unbound attribute')
    const layout = builder.renderer.backend.attributeUtils.getVertexBufferLayout({ getAttributes:()=>attributes })
    check('vertex buffers',layout.length,bufferLimit)
    check('vertex attributes',layout.reduce((n,buffer)=>n+buffer.attributes.length,0),16)
  }
  const bindings = builder.getBindings().flatMap(group=>group.bindings)
  for (const [stage,bit] of Object.entries(GPUShaderStage)) {
    const used = bindings.filter(binding=>binding.visibility & bit)
    check(stage+' sampled textures',used.filter(b=>b.isSampledTexture && !b.store).length,16)
    // SampledTexture inherits Sampler. Each binding occupies just one slot.
    check(stage+' samplers',used.filter(b=>b.isSampler && !b.isSampledTexture).length,16)
    check(stage+' uniform buffers',used.filter(b=>b.isUniformBuffer).length,12)
    check(stage+' storage buffers',used.filter(b=>b.isStorageBuffer).length,8)
  }
}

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

export function build(mesh, backend = 'webgpu', target = null, shadows = false, fog = null,
  { float32Filterable = true, sceneLights, scene, camera, material = mesh.material, label, bufferLimit } = {}) {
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
  builder.context.material = builder.material = material
  builder.camera = camera ?? new PerspectiveCamera(45, 1, 0.1, 100)
  builder.scene = scene ?? new Scene()
  builder.fogNode = fog
  if (scene?.environment?.isCubeTexture) builder.environmentNode = cubeTexture(scene.environment)
  const sun = new DirectionalLight()
  sun.castShadow = renderer.shadowMap.enabled = shadows
  builder.lightsNode = lights(sceneLights ?? [new HemisphereLight(), sun])
  builder.build()
  if (!gl) checkWebGPU(builder,label ?? [mesh.name || mesh.type,material.type].join(' '),bufferLimit)
  return { vertex: builder.vertexShader, fragment: builder.fragmentShader, builder }
}

// Visit all litter levels and collapsed stands too. Meshes can share
// one material while supplying different vertex buffers.
export function checkScene(scene,camera,seen,site,target = null) {
  const sceneLights = scene.children.filter(m=>m.isLight)
  const shadows = sceneLights.some(m=>m.castShadow)
  scene.traverse(mesh => {
    if (!(mesh.isMesh || mesh.isLine || mesh.isPoints)) return
    for (const material of [scene.overrideMaterial ?? mesh.material].flat()) {
      const key = [mesh.id,mesh.geometry.id,material.id,material.version,target?.texture.id].join('/')
      if (seen.has(key)) continue
      seen.add(key)
      const label = [site,mesh.name || mesh.parent?.name,material.type].join(' ')
      const bufferLimit = mesh.name==='Oak buttresses' ? 7 : 8
      build(mesh,'webgpu',target,shadows,null,{ scene, camera, sceneLights, material, label, bufferLimit })
    }
  })
}
