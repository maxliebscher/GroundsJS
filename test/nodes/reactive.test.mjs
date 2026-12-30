// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { FloatType, RenderTarget } from 'three/webgpu'
import { vec4 } from 'three/tsl'
import * as gl from 'groundsjs'
import * as nodes from 'groundsjs/nodes'
import { build } from './build.mjs'
import { LIGHTS } from '../../src/lighting.js'
import { AmbientLight, DirectionalLight, Group, HemisphereLight, PerspectiveCamera, PointLight, RectAreaLight, Scene, SpotLight } from 'three'

test('scene point and spot lights avoid zero-distance zero-decay attenuation', () => {
  const safeAttenuation = /if \(d > 0\.\)\s*att = 1\.\/max\(pow\(d,energy\.w\),\.01\);/
  const point = new PointLight(0xffffff, 1, 10, 0)
  const spot = new SpotLight(0xffffff, 1, 10, Math.PI / 3, 0, 0)
  point.position.set(0, 0, 0)
  spot.position.set(0, 0, 0)
  spot.target.position.set(0, 0, -1)
  const scene = new Scene().add(point, spot)
  scene.updateMatrixWorld()
  const classic = gl.createReactiveGround({ resolution: 128, light: 'scene' })
  const ground = nodes.createReactiveGround({ resolution: 128, light: 'scene' })
  try {
    classic.mesh.onBeforeRender(null, scene, new PerspectiveCamera())
    ground.mesh.onBeforeRender(null, scene, new PerspectiveCamera())
    assert.match(classic.mesh.material.fragmentShader, safeAttenuation)
    assert.match(LIGHTS, safeAttenuation)
    for (const uniforms of [classic.uniforms, ground.uniforms]) {
      assert.equal(uniforms.lightCount.value, 2)
      assert.deepEqual([uniforms.groundLights.value[3], uniforms.groundLights.value[19]], [2, 3])
      assert.deepEqual([uniforms.groundLights.value[7], uniforms.groundLights.value[23]], [0, 0])
    }
    for (const backend of ['webgl', 'webgpu']) {
      const { fragment } = build(ground.mesh, backend, null, false, null, { sceneLights: [point, spot] })
      // The exponentiation itself has to stay inside the distance guard.
      assert.match(fragment, /if\s*\(+\s*\(?\s*(\w+)\s*>\s*0\.0[\s)]*\{[^{};]*pow\(\s*\1,\s*\w+\.w\s*\)/)
    }
  } finally { classic.dispose(); ground.dispose() }
})

test('scene lights choose the same shadow key and retain every supported fill', () => {
  for (const api of [gl, nodes]) {
    const g = api.createReactiveGround({ resolution: 128, light: 'scene' })
    try {
      const camera = new PerspectiveCamera(), u = g.uniforms
      const fill = new DirectionalLight(0x0000ff, Math.PI), key = new DirectionalLight(0xff0000, Math.PI)
      key.position.set(0, 2, 1)
      key.castShadow = true
      const scene = new Scene().add(g.group, fill, key, new HemisphereLight(), new HemisphereLight(),
        new AmbientLight(0x00ff00, Math.PI / 2), new AmbientLight(0x00ff00, Math.PI / 2),
        new PointLight(0xff00ff, 2, 6), new SpotLight(0x0000ff, 2, 7))
      scene.updateMatrixWorld()
      const draw = () => g.mesh.onBeforeRender(null, scene, camera)
      draw()
      assert.deepEqual(u.sunlight.value.toArray(), [1, 0, 0])
      assert.ok(u.groundSun.value.distanceTo(key.position.clone().normalize()) < 1e-6)
      assert.deepEqual(u.skylight.value.toArray(), [0, 1, 0])
      assert.equal(u.lightCount.value, 5)
      const records = u.groundLights.value
      assert.deepEqual([3, 19, 35, 51, 67].map(i => records[i]), [0, 1, 1, 2, 3])
      g.setSun(key.position, 0, 0)
      draw()
      assert.deepEqual(u.sunlight.value.toArray(), [0, 0, 0])
      assert.deepEqual(u.skylight.value.toArray(), [0, 0, 0])
      g.setSun(key.position)
      draw()
      assert.deepEqual(u.sunlight.value.toArray(), [1, 0, 0])
      g.setSun()
      key.visible = false
      draw()
      assert.deepEqual(u.sunlight.value.toArray(), [0, 0, 1])
      if (api === nodes) for (const backend of ['webgl', 'webgpu']) {
        const { fragment, builder } = build(g.mesh, backend)
        assert.ok(builder.uniforms.fragment.some(u => u.node.value === records))
        assert.match(fragment, /4 \* groundLoop\d+/)
        assert.ok(!fragment.includes('undefined'))
      }
    } finally { g.dispose() }
  }
})

test('scene lighting warns once and restores daylight when no supported light is visible', t => {
  const warn = t.mock.method(console, 'warn', () => {})
  const g = nodes.createReactiveGround({ resolution: 128, light: 'scene' })
  const camera = new PerspectiveCamera()
  const key = new DirectionalLight(0xffffff, Math.PI)
  const hidden = new Group().add(new AmbientLight())
  hidden.visible = false
  key.layers.set(1)
  try {
    const scene = new Scene().add(g.group, hidden, key, new RectAreaLight())
    const draw = () => g.mesh.onBeforeRender(null, scene, camera)
    draw()
    draw()
    assert.equal(warn.mock.callCount(), 1)
    assert.match(warn.mock.calls[0].arguments[0], /daylight/)
    assert.equal(g.uniforms.sceneActive.value, false)
    assert.deepEqual(g.uniforms.sunlight.value.toArray(), [1.13, 1.04, .91])
    camera.layers.enable(1)
    draw()
    assert.equal(g.uniforms.sceneActive.value, true)
    key.visible = false
    draw()
    assert.equal(warn.mock.callCount(), 1)
  } finally { g.dispose() }
})

test('height readback bypasses fog on a linear float target', () => {
  const ground = nodes.createReactiveGround({ size: 4, resolution: 128 })
  const target = new RenderTarget(16, 16, { type: FloatType })
  try {
    ground.uniforms.debugView.value = 5
    for (const backend of ['webgl', 'webgpu']) {
      const { fragment } = build(ground.mesh, backend, target, false, vec4(0.12345))
      assert.ok(fragment.includes('0.12345'), 'fog still applies to the colour views')
      assert.equal(fragment.match(/== 5\b/g)?.length, 2, 'also skip fog on raw coordinates')
    }
  } finally { target.dispose(); ground.dispose() }
})

test('baked soles, wheel beds and water use the original imprint grid', () => {
  const options = {
    ...nodes.groundPresets.tractorTrack, size: [1.95, 1.5], cell: 0.031, quality: 'high',
  }
  const a = gl.createSurfaces(options)
  const b = nodes.createSurfaces(options)
  try {
    for (const key of ['gImprint', 'gWheelBed']) {
      assert.deepEqual(b.uniforms[key].value.image.data, a.uniforms[key].value.image.data)
    }
    assert.deepEqual(b.mesh.geometry.attributes.position.array, a.mesh.geometry.attributes.position.array)
    const water = b.group.getObjectByName('grounds-water')
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <normal_fragment_begin>' }
    a.group.getObjectByName('grounds-water').material.onBeforeCompile(shader)
    assert.ok(shader.fragmentShader.includes('(mat3(modelViewMatrix)*(1./length(modelViewMatrix[0].xyz)))*vec3(wave'),
      'imprint ripples turn with the pool and keep their slope under uniform scale')
    for (const backend of ['webgl', 'webgpu']) {
      assert.match(build(b.mesh, backend).fragment, /groundNormal/)
      assert.match(build(water, backend).fragment, /= indirectSpecular;[\s\S]+1\.65 - /)
    }
  } finally { a.dispose(); b.dispose() }
})

test('moving beds preserve packed samples, tyre travel, history and crust', () => {
  for (const material of ['snow', 'mud', 'sand', 'wetSand']) {
    const options = { material, size: 4, resolution: 128, seed: 33 }
    const a = gl.createReactiveGround(options), b = nodes.createReactiveGround(options)
    const renderer = { domElement: {} }
    const draw = () => b.group.children.forEach(mesh => mesh.onBeforeRender(renderer))
    try {
      draw()
      const bed = b.uniforms.bed.value
      const version = bed.version
      draw()
      assert.equal(bed.version, version)
      for (const ground of [a, b]) {
        ground.stamp({ x: 0.05, z: 0.02 })
        ground.stamp({ kind: 'tyre', x: 0.6, z: -1.6, fromZ: 1.6, width: 0.3, travel: 3.2, slip: 0.38 })
        ground.step(0.25)
        ground.update()
      }
      draw()
      assert.equal(bed.version, version + 1)
      draw()
      assert.equal(bed.version, version + 1)
      for (const x of [0, 7.72, 0.05]) {
        for (const ground of [a, b]) { ground.move(x, 0); ground.update() }
        draw()
        for (const key of ['bed', 'apron', 'trail', 'grains']) {
          assert.deepEqual(b.uniforms[key].value.image.data, a.uniforms[key].value.image.data, key)
        }
        for (const z of [-0.31, 0, 1.11]) {
          assert.deepEqual(b.surfaceAt(x, z), a.surfaceAt(x, z))
          assert.equal(b.at(x + 0.6, z), a.at(x + 0.6, z))
        }
      }
      assert.equal(b.group.children.length, a.group.children.length)
      for (const [i, mesh] of b.group.children.entries()) {
        assert.ok(mesh.material.isNodeMaterial)
        if (mesh.isInstancedMesh)
          assert.deepEqual(mesh.instanceMatrix.array, a.group.children[i].instanceMatrix.array)
        for (const backend of ['webgpu', 'webgl']) {
          const { vertex, fragment } = build(mesh, backend, null, true)
          if (mesh === b.mesh) {
            assert.equal(vertex.match(/bitcast<f32>|uintBitsToFloat/g)?.length, 1)
            assert.ok(vertex.match(/grounds_fineAt\s*\(/g).length >= 4)
          }
          if (backend === 'webgpu') assert.match(fragment, /textureSampleCompare/)
          assert.match(fragment, /0\.499/)
        }
      }
    } finally { a.dispose(); b.dispose() }
  }
})

test('directional edge feathering never erases a point or spot shadow', () => {
  const ground = nodes.createReactiveGround({ resolution: 128, light: 'scene' })
  const sun = new DirectionalLight(), point = new PointLight(), spot = new SpotLight()
  sun.castShadow = point.castShadow = spot.castShadow = true
  try {
    for (const backend of ['webgl', 'webgpu']) {
      const hasFeather = sceneLights => build(ground.mesh, backend, null, true, null, { sceneLights }).fragment.includes('0.396')
      assert.equal(hasFeather([sun]), true)
      assert.equal(hasFeather([sun, point]), false)
      assert.equal(hasFeather([sun, spot]), false)
    }
  } finally { ground.dispose() }
})
