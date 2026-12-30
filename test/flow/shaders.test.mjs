// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { createReactiveGround } from 'groundsjs'
import { createFlow, createFlowView } from 'groundsjs/flow'
import { rendererFor } from '../nodes/build.mjs'
import { debrisMaterial, followSurface } from '../../src/flow/debris.js'
import { createBlades } from '../../src/blades.js'
import { patchBankGrassShader } from '../../examples/flow/banks.js'
import { fragment as flow, vertex as skin } from '../../src/flow/skin.js'
import { fragment as reactive } from '../../src/reactive/shaders.js'

test('the local camera uses the inverse uniform scale in both radiance shaders', () => {
  const m = new T.Matrix4().makeRotationY(.43).scale(new T.Vector3(2,2,2))
  const eye = new T.Vector3(.5, 2, 4)
  const linear = new T.Matrix3().setFromMatrix4(m)
  const t = eye.clone().applyMatrix3(linear).negate()
  const s2 = new T.Vector3().setFromMatrixColumn(m, 0).lengthSq()
  for (const shader of [flow, reactive]) {
    const squared = shader.includes('dot(modelViewMatrix[0].xyz,modelViewMatrix[0].xyz)')
    const local = t.clone().negate().applyMatrix3(linear.clone().transpose()).divideScalar(squared ? s2 : 1)
    assert.ok(local.distanceTo(eye) < 1e-6, 'scale must cancel in the local eye')
  }
})

test('the flow skin follows its model transform in the colour and shadow passes', () => {
  assert.ok(skin.includes('worldPosition=modelMatrix*vec4(world,1.)'))
  assert.ok(skin.includes('mvPosition=modelViewMatrix*vec4(world,1.)'))
  assert.ok(!flow.includes('cameraPosition-world'))
  assert.ok(flow.includes('mat3(modelViewMatrix)'))
})

test('flow and reactive ground preserve the published daylight without scene lights', () => {
  assert.match(flow, /vec3\(\.13,\.116,\.099\)/)
  assert.match(flow, /\.61\+visibility\*\.53/)
  assert.match(reactive, /vec3\(\.63,\s*\.73,\s*\.8\)/)
  assert.match(reactive, /vec3\(\.65,\s*\.76,\s*\.9\)/)
  for (const [factory, direct, sky] of [
    [() => createReactiveGround({ resolution: 128 }), [1.13, 1.04, .91], [.26, .39, .58]],
    [() => flowView(32), [1.12, 1.05, .95], [.58, .65, .79]],
  ]) {
    const view = factory()
    try {
      const mesh = view.group.children[0]
      const scene = new T.Scene().add(view.group, new T.DirectionalLight(0xff0000, 10))
      mesh.onBeforeRender(null, scene, new T.PerspectiveCamera())
      const u = mesh.material.uniforms
      assert.deepEqual(u.sunlight.value.toArray(), direct)
      assert.deepEqual(u.skylight.value.toArray(), sky)
      assert.equal(u.sceneActive.value, false)
    } finally { view.dispose() }
  }
})

test('the flow vertex defines an up normal even without shadow code', () => {
  const main = skin.slice(skin.indexOf('void main'))
  const plain = main.replace(/#ifdef USE_SHADOWMAP[\s\S]*?#endif/, '')
  assert.match(plain, /flowNormal\s*=\s*vec3\(0\.,\s*1\.,\s*0\.\)/)
})

function flowView(options) {
  const renderer = rendererFor()
  renderer.render = () => {}
  renderer.extensions = { has: () => true }
  return createFlowView(createFlow({ size: 4, resolution: 32, capacity: 4 }), renderer, options)
}

test('scene flow accepts a side and uses the shadow caster instead of an earlier fill', () => {
  const view = flowView({ side: 32, light: 'scene' })
  try {
    const mesh = view.group.children[0], u = mesh.material.uniforms
    const key = new T.DirectionalLight(0xff0000, Math.PI)
    key.castShadow = true
    key.position.set(1, 2, 0)
    const scene = new T.Scene().add(view.group, new T.DirectionalLight(0x0000ff), key)
    scene.updateMatrixWorld()
    mesh.onBeforeRender(null, scene, new T.PerspectiveCamera())
    assert.equal(u.sceneActive.value, true)
    assert.deepEqual(u.sunlight.value.toArray(), [1, 0, 0])
    assert.ok(u.groundSun.value.distanceTo(key.position.clone().normalize()) < 1e-6)
    assert.equal(u.lightCount.value, 1)
  } finally { view.dispose() }
})

function template(id) {
  return {
    uniforms: {},
    vertexShader: T.ShaderLib[id].vertexShader,
    fragmentShader: T.ShaderLib[id].fragmentShader,
  }
}

test('Flow debris variants target installed standard and depth templates with distinct cache keys', () => {
  const variants = [
    ['branch', 'branch', /float streak=sin\(/],
    ['trunk', 'trunk', /float streak=sin\(/],
    ['stone', 'stone', /float vein=sin\(/],
    ['twig', 'twig', /float streak=sin\(/],
    ['clast', 'stone', /float vein=sin\(/],
  ]
  const keys = new Set()
  for (const [supportKind, materialKind, grain] of variants) {
    const material = debrisMaterial(materialKind),
      mesh = new T.InstancedMesh(new T.BoxGeometry(), material, 1)
    followSurface(mesh, new T.Texture(), 10, supportKind)

    const visible = template('standard')
    material.onBeforeCompile(visible, {})
    assert.match(visible.vertexShader, /bark=position;/)
    assert.match(visible.vertexShader, /attribute vec3 support;/)
    assert.match(visible.vertexShader, /textureSize\(skin,0\)/)
    assert.match(visible.vertexShader, /gl_Position=projectionMatrix\*mvPosition;/)
    assert.doesNotMatch(visible.vertexShader, /#include <project_vertex>/)
    assert.match(visible.fragmentShader, /varying float coating;/)
    assert.match(visible.fragmentShader, grain)
    assert.match(visible.fragmentShader, /roughnessFactor=mix\(/)
    if (supportKind === 'twig') assert.match(visible.vertexShader, /float buoyancy=/)
    else assert.match(visible.vertexShader, /vec2 arm=normalize\(axis\.xz\)/)
    if (supportKind === 'clast') assert.match(visible.vertexShader, /y=surface\.x-radius\*\.34;/)

    const depth = template('depth')
    mesh.customDepthMaterial.onBeforeCompile(depth, {})
    assert.match(depth.vertexShader, /attribute vec3 support;/)
    assert.match(depth.vertexShader, /textureSize\(skin,0\)/)
    assert.doesNotMatch(depth.vertexShader, /#include <project_vertex>/)
    assert.doesNotMatch(depth.fragmentShader, /coating/)

    keys.add(material.customProgramCacheKey())
    mesh.geometry.dispose()
    mesh.customDepthMaterial.dispose()
    material.dispose()
  }
  assert.equal(keys.size, variants.length)
})

test('Flow bank grass patch keeps the live blade template valid and applies stain after tone', () => {
  const grass = createBlades({
    at: () => 0,
    normal: () => [0, 1, 0],
    turf: () => 1,
    centre: [0, 0],
    size: [3, 3],
    uniforms: { gNoise: { value: new T.Texture() }, gTime: { value: 0 } },
    range: 3,
    density: 1,
  })
  const camera = new T.PerspectiveCamera()
  camera.position.set(0, 1, 0)
  camera.updateMatrixWorld()
  grass.update(camera)
  assert.ok(grass.group.children.length > 0)

  const material = grass.group.children[0].material,
    shader = template('standard')
  material.onBeforeCompile(shader, {})
  patchBankGrassShader(shader, { value: new T.Texture() })
  assert.match(shader.vertexShader, /float bankStain=smoothstep\(/)
  assert.match(shader.vertexShader, /float bankVigour=texture2D\(/)
  assert.match(shader.vertexShader, /float bankStraw=smoothstep\(/)
  assert.match(shader.vertexShader, /transformed\.z\+=bankStain\*\.14\*t\*t;/)
  assert.match(shader.vertexShader, /vTone=mix\(bankTone,/)
  assert.ok(shader.vertexShader.indexOf('vTone=mix(bankTone,') > shader.vertexShader.indexOf('vec3 transformed ='))
  assert.ok(shader.vertexShader.indexOf('#include <project_vertex>') > shader.vertexShader.indexOf('vTone=mix(bankTone,'))
  assert.equal((shader.vertexShader.match(/\bfloat\s+straw\s*=/g) ?? []).length, 1)
  assert.equal((shader.vertexShader.match(/\bfloat\s+bankStraw\s*=/g) ?? []).length, 1)
  assert.doesNotMatch(shader.vertexShader, /\bfloat\s+vigour\s*=/)

  grass.dispose()
})
