// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Color, FloatType, NearestFilter, InstancedMesh, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene } from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import * as gl from 'groundsjs'
import * as nodes from 'groundsjs/nodes'
import { build, maps, rendererFor } from './build.mjs'
import { fieldUpload } from '../../src/fields.js'

const camera = new PerspectiveCamera(50, 1, 0.1, 100)
camera.position.set(0.11, 0.51, 0.23)
camera.lookAt(0, 0, 0)
camera.updateMatrixWorld()

test('switching distance leaves the depth grid active and samples the original near mesh', () => {
  for (const api of [gl, nodes]) {
    const ground = api.createSurfaces({ size: [1, 1], cell: .04, layers: ['sand'], weather: { wet: .1 } })
    const near = ground.mesh.geometry
    const far = camera.clone()
    far.position.z = 20
    ground.update(far)
    const distant = ground.mesh.geometry
    assert.notEqual(distant, near)
    const depth = api.createGroundDepth(ground, { quality: 'low' })
    try {
      const grid = ground.mesh.geometry
      ground.update(camera)
      assert.equal(ground.mesh.geometry.id, grid.id)
      if (api === gl) {
        const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' }
        ground.mesh.material.onBeforeCompile(shader)
        const { width, height } = shader.uniforms.dTerrain.value.image
        assert.equal(width * height, near.attributes.position.count)
      }
      depth.setEnabled(false)
      ground.update(far)
      assert.equal(ground.mesh.geometry.id, distant.id)
      depth.setEnabled(true)
      ground.update(far)
      assert.equal(ground.mesh.geometry.id, grid.id)
    } finally { depth.dispose(); ground.dispose() }
  }
})

for (const surface of ['ploughed', 'gravel', 'lawn']) {
  test('depth follows lazy batches and quality changes on ' + surface, () => {
    for (const api of [gl, nodes]) {
      const ground = api.createSurfaces({ size: [1, 1], textures: maps(), layers: [surface], quality: 'low' })
      const depth = api.createGroundDepth(ground, { quality: 'low' })
      const renderer = rendererFor()
      renderer.render = () => {}
      const shifted = mesh => {
        if (api === nodes) return build(mesh).vertex.includes('grounds_heightAt')
        const shader = { uniforms: {}, vertexShader: '#include <project_vertex>', fragmentShader: '' }
        mesh.material.onBeforeCompile(shader, renderer)
        return shader.vertexShader.includes('heightAt(anchor')
      }
      try {
        depth.update(renderer, camera)
        for (const quality of ['low', 'medium', 'high']) {
          ground.setQuality(quality)
          ground.update(camera)
          if (quality === 'low' && surface !== 'lawn') continue
          const batch = ground.group.getObjectByName('grounds-stones') ??
            (ground.group.getObjectByName('grounds-clods') ?? ground.group.getObjectByName('grounds-blades')).children[0]
          assert.ok(shifted(batch), quality)
          if (surface !== 'lawn') {
            assert.ok(batch.customDepthMaterial)
            if (api === nodes) assert.ok(batch.material.castShadowPositionNode)
          }
          depth.setEnabled(false)
          assert.ok(!shifted(batch))
          depth.setEnabled(true)
          assert.ok(shifted(batch))
        }
      } finally { depth.dispose(); ground.dispose() }
    }
  })
}

test('depth quality upgrades restore node-compatible clod attributes', () => {
  const ground = nodes.createSurfaces({ size: [1, 1], textures: maps(), layers: ['ploughed'], quality: 'low' })
  const depth = nodes.createGroundDepth(ground, { quality: 'low' })
  try {
    ground.setQuality('high')
    function assertRestored() {
      const restored = []
      ground.group.traverse(object => {
        const channel = object.isMesh && object.geometry.attributes.fragmentKind
        if (channel) restored.push(channel.array.constructor.name)
      })
      assert.ok(restored.length > 0, 'expected restored clod batches')
      assert.ok(restored.every(type => type === 'Float32Array'), `restored fragmentKind types: ${restored.join(', ')}`)
    }
    depth.setEnabled(false)
    assertRestored()
    depth.setEnabled(true)
    depth.setEnabled(false)
    assertRestored()
    depth.dispose()
    assertRestored()
  } finally { depth.dispose(); ground.dispose() }
})

test('distant ground groups keep relief coordinates local through projection', () => {
  for (const options of [{ layers: ['cobbles'] }, { layers: ['sand'], imprints: true }, { textures: maps() }]) {
    const make = api => (options.layers ? api.createSurfaces : api.createGround)({ ...options, size: [1, 1], quality: 'low' })
    const a = make(gl), b = make(nodes)
    try {
      for (const ground of [a, b]) ground.group.position.set(10000, 0, -10000)
      const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>\n#include <project_vertex>',
        fragmentShader: '#include <common>\n#include <normal_fragment_maps>' }
      a.mesh.material.onBeforeCompile(shader)
      assert.match(shader.vertexShader, /gWp = transformed;/)
      assert.ok(!shader.fragmentShader.includes('cameraPosition - gWp'))
      assert.ok(!shader.fragmentShader.includes('distance(cameraPosition, gWp)'))
      for (const backend of ['webgl', 'webgpu']) {
        const { vertex, fragment } = build(b.mesh, backend)
        assert.ok(vertex.includes('ground_gWp') && fragment.includes('ground_gWp'))
        assert.ok(!fragment.includes('cameraPosition - positionWorld'))
      }
    } finally { a.dispose(); b.dispose() }
  }
})

test('grass, clods, litter and moving fields use the same precise projection as the ground', () => {
  const renderer = rendererFor()
  renderer.render = () => {}
  const options = { size: [1, 1], textures: maps() }
  const grounds = [
    nodes.createSurfaces({ ...options, layers: ['ploughed', { surface: 'lawn', mask: x => .5 + x }] }),
    nodes.createLitter({ ...options, bedType: 'ivy', density: 80 }),
    nodes.createReactiveGround({ resolution: 128, size: 4 }),
    nodes.createFlowView(nodes.createFlow({ resolution: 32, size: 4 }), renderer),
  ]
  try {
    const seen = new Set()
    for (const ground of grounds) {
      ground.update(camera)
      ground.group.traverse(mesh => {
        if (!mesh.isMesh || seen.has(mesh.material)) return
        seen.add(mesh.material)
        for (const backend of ['webgl', 'webgpu'])
          assert.ok(build(mesh, backend).vertex.includes('highpModelViewMatrix'), mesh.name || mesh.parent.name)
      })
    }
  } finally { for (const ground of grounds) ground.dispose() }
})

test('WebGPU builds blended ground and depth pages without float32-filterable', () => {
  const options = { float32Filterable: false }
  const renderer = rendererFor('webgpu', options)
  const ground = nodes.createSurfaces({
    // Sand actually uses the tracks. r188 removes unused loads on gravel and lawn.
    layers: ['sand', { surface: 'lawn', mask: x => .5 + x }], size: [.6,.6],
    textures: maps(), tracks: [{ points: [[-1,0],[1,0]] }],
  })
  let depth, page
  function check(mesh, target) {
    const { builder, fragment } = build(mesh, 'webgpu', target, false, null, options)
    assert.equal(builder.renderer.hasFeature('float32-filterable'), false)
    const fields = builder.uniforms.fragment.filter(u => u.node.value?.isDataTexture)
    for (const { name, node } of fields) if (node.value.type === FloatType) {
      assert.equal(node.value.minFilter, NearestFilter)
      assert.equal(node.value.magFilter, NearestFilter)
      assert.ok(fragment.includes('textureLoad( ' + name + ','))
      assert.ok(!fragment.includes('textureSample( ' + name + ','))
    }
    assert.ok(fragment.includes('textureLoad('))
    assert.ok(fragment.includes('textureSample('))
    return fields
  }
  try {
    assert.equal(renderer.hasFeature('float32-filterable'), false)
    const fields = check(ground.mesh, null)
    for (const key of ['gMap', 'gMask', 'gTrack'])
      assert.ok(fields.some(u => u.node.value === fieldUpload(ground.uniforms[key].value)), key)
    depth = nodes.createGroundDepth(ground, { quality: 'low' })
    renderer.render = quad => { page ??= check(quad, renderer.getRenderTarget()) }
    assert.ok(depth.update(renderer, camera) > 0)
    assert.ok(page.some(u => u.node.value.type === FloatType))
    for (const key of ['gMap', 'gMask', 'gTrack'])
      assert.ok(page.some(u => u.node.value === fieldUpload(ground.uniforms[key].value)), 'page ' + key)
    check(ground.mesh, null)
  } finally { depth?.dispose(); ground.dispose() }
})

for (const backend of ['webgl', 'webgpu']) test(backend + ' rebinds packed fields when switching the depth page recipe', () => {
  const options = { float32Filterable: false }
  const renderer = rendererFor(backend, options), textures = maps()
  const g = nodes.createSurfaces({
    layers: ['gravel', { surface: 'sand', mask: x => .5 + x }],
    textures, size: [.6, .6], wear: .2, wetness: 1,
  })
  const depth = nodes.createGroundDepth(g, { quality: 'low' })
  const pages = new Map()
  renderer.render = quad => {
    if (pages.has(quad.material)) return
    const target = renderer.getRenderTarget()
    const { builder } = build(quad, backend, target, false, null, options)
    const inputs = new Set(builder.uniforms.fragment.map(u => u.node.value))
    for (const key of ['gMap', 'gMask']) {
      const field = g.uniforms[key].value
      assert.ok(inputs.has(fieldUpload(field)), key)
      assert.ok(!inputs.has(field), key)
    }
    const record = { releases: 0 }
    quad.material.addEventListener('dispose', () => record.releases++)
    pages.set(quad.material, record)
  }
  try {
    for (const level of ['high', 'low', 'medium']) {
      g.setQuality(level)
      g.update(camera)
      assert.ok(depth.update(renderer, camera) > 0)
      g.setWetness(level === 'low' ? .4 : .62)
      const pixels = depth.update(renderer, camera)
      assert.equal(pixels > 0, level === 'low')
    }
    assert.equal(pages.size, 3)
    assert.deepEqual([...pages.values()].map(p => p.releases), [1, 1, 0])
  } finally {
    g.dispose()
    depth.dispose()
    for (const t of Object.values(textures)) t.dispose()
  }
  assert.deepEqual([...pages.values()].map(p => p.releases), [1, 1, 1])
})

test('depth works on a WebGL2 backend with half float targets alone', () => {
  const ground = nodes.createSurfaces({ size: [.5, .5], layers: ['slabs'] })
  const depth = nodes.createGroundDepth(ground, { quality: 'low' })
  const renderer = rendererFor('webgl')
  let probes = 0
  renderer.backend.extensions.has = name => { probes++; return name === 'EXT_color_buffer_half_float' }
  renderer.render = () => {}
  try {
    assert.ok(depth.update(renderer, camera) > 0)
    const first = probes
    assert.equal(depth.update(renderer, camera), 0)
    assert.equal(probes, first, 'reuse the page adapter across frames')
    const other = rendererFor('webgpu')
    other.render = () => {}
    assert.ok(depth.update(other, camera) > 0, 'a new renderer needs its own resident pages')
  }
  finally { depth.dispose(); ground.dispose() }
})

test('a raised bed, holes and the loose gravel edge use the same height and contacts', () => {
  assert.equal(nodes.createGrounds, gl.createGrounds)
  const options = {
    textures: maps(), size: [1.5, 1.5], cell: 0.04, edge: { ragged: 0.01, spill: 0.04 },
    grounds: nodes.createGrounds({ height: (x, z) => x * 0.09 + z * 0.13 }),
    lawn: nodes.ellipse(0, 0, 0.6, 0.6), bed: nodes.ellipse(0, 0, 0.35, 0.42),
    hole: nodes.ellipse(0.36, 0, 0.15, 0.12),
  }
  const a = gl.createGround(options), b = nodes.createGround(options)
  try {
    assert.deepEqual(b.mesh.geometry.attributes.position.array, a.mesh.geometry.attributes.position.array)
    for (let i = -10; i <= 10; i++) assert.equal(b.at(i * 0.07, 0), a.at(i * 0.07, 0))
    assert.equal(b.at(0.36, 0), null)
    b.update(camera, 1.25)
    b.group.traverse(o => {
      if (!o.isMesh) return
      assert.ok(o.material.isNodeMaterial)
      for (const backend of ['webgl', 'webgpu']) assert.match(build(o, backend).fragment, /groundNormal/)
    })
    b.setCover({ near: 0.3, far: 2, colour(x, z, out) { out[3] = 0.3 } })
    b.setQuality('low')
    assert.ok(b.mesh.material.isNodeMaterial)
    assert.doesNotMatch(build(b.mesh).fragment, /groundLoop/)
  } finally { a.dispose(); b.dispose() }
})

test('relief schedules the same wrapped strips, writes both attachments and restores the mesh', async () => {
  const options = { size: [1, 1], cell: 0.1, layers: ['cobbles', { surface: 'sand', mask: x => 0.4 + x }] }
  const a = gl.createSurfaces(options), b = nodes.createSurfaces(options)
  const original = b.mesh.geometry, material = b.mesh.material
  let cache
  const renderer = rendererFor()
  renderer.render = (quad, passCamera) => {
    if (quad.material.isNodeMaterial) assert.ok(passCamera.isOrthographicCamera)
    assert.equal(renderer.getRenderTarget().textures.length, 2)
    assert.equal(renderer.autoClear, false)
    cache = quad
  }
  renderer.compileAsync = async (quad, passCamera) => {
    assert.ok(passCamera.isOrthographicCamera)
    assert.ok(quad.material.isNodeMaterial)
    const active = renderer.getRenderTarget()
    // Three rebinds the compile target across asynchronous pipeline builds.
    await Promise.resolve()
    renderer.setRenderTarget(active)
    cache = quad
  }
  const da = gl.createGroundDepth(a, { quality: 'low' }), db = nodes.createGroundDepth(b, { quality: 'low' })
  try {
    await db.prepare(renderer)
    assert.equal(renderer.getRenderTarget(), null)
    for (const backend of ['webgpu', 'webgl']) {
      const pair = build(cache, backend)
      assert.match(pair.fragment, /ground_paintOut/)
      assert.match(pair.fragment, /ground_shapeOut/)
      assert.match(pair.fragment, /m1 = ground_shapeOut/)
    }
    const view = camera.clone()
    for (const x of [0.11, 0.11, -0.024, -0.28]) {
      view.position.x = x
      const pixels = da.update(renderer, view)
      assert.equal(db.update(renderer, view), pixels)
      assert.equal(renderer.getRenderTarget(), null)
      assert.equal(renderer.autoClear, true)
    }
    assert.equal(db.update(renderer, view), 0)
    db.invalidate()
    assert.ok(db.update(renderer, view) > 0)
    const shoots = b.group.getObjectByName('grounds-joint-sprigs')
    assert.ok(shoots.material.castShadowPositionNode?.isNode)
    for (const backend of ['webgpu', 'webgl']) {
      const { vertex, fragment } = build(b.mesh, backend)
      assert.match(vertex, /texture(SampleLevel|Lod)/)
      // Neighbours, walls, diagonals and the ray march must call a single
      // sampling routine, with all three paint levels still present.
      assert.equal(fragment.match(/(?:fn|float) grounds_heightAt\s*\(/g)?.length, 1)
      assert.ok(fragment.match(/grounds_heightAt\s*\(/g).length >= 15)
      assert.ok(fragment.match(/texture(SampleLevel|Lod)\s*\(/g).length >= 3)
      assert.match(fragment, backend === 'webgpu' ? /@builtin\( frag_depth \)/ : /gl_FragDepth/)
      const cast = new MeshStandardNodeMaterial()
      cast.positionNode = material.castShadowPositionNode
      assert.match(build(new Mesh(b.mesh.geometry, cast), backend).vertex, /texture(SampleLevel|Lod)/)
      const visible = build(shoots, backend).vertex
      assert.match(visible, /ground_vGrass/)
      cast.positionNode = shoots.material.castShadowPositionNode
      const shadow = build(new Mesh(shoots.geometry, cast), backend).vertex
      for (const program of [visible, shadow]) {
        // A late positionLocal = position projects the three unscaled
        // template blades over the entire ground, including culled sites.
        const fitted = [...program.matchAll(/\bpositionLocal = (\w+);/g)].at(-1)?.[1]
        assert.ok(fitted && fitted !== 'position', 'expected a fitted or collapsed sprig')
        assert.ok(program.split(fitted + ' = ').length >= 3, 'both guard and live paths write the fit')
      }
      cast.dispose()
    }
    db.setEnabled(false)
    assert.equal(b.mesh.geometry, original)
    assert.equal(material.castShadowPositionNode, null)
    assert.doesNotMatch(build(b.mesh).fragment, /frag_depth/)
    db.setEnabled(true)
    assert.notEqual(b.mesh.geometry, original)
  } finally {
    db.dispose()
    da.dispose()
    assert.equal(b.mesh.geometry, original)
    assert.equal(b.mesh.material, material)
    a.dispose()
    b.dispose()
  }
})

test('relief can warm its page and visible programs before attaching the ground', async () => {
  for (const backend of ['webgl', 'webgpu']) {
    const renderer = rendererFor(backend)
    const ground = nodes.createSurfaces({ size: [1, 1], cell: 0.1, layers: ['cobbles'] })
    const depth = nodes.createGroundDepth(ground, { quality: 'low' })
    const scene = new Scene()
    const view = { scene, camera }
    let restored = false, pages = 0, visible = 0
    const outer = {}
    renderer.setMRT(outer)
    renderer.setRenderTarget(null, 3, 1)
    renderer.render = () => {
      assert.ok(restored)
      assert.equal(renderer.getRenderTarget().textures.length, 2)
      pages++
    }
    renderer.compileAsync = async (group, eye, lights) => {
      if (group !== ground.group) {
        const page = renderer.getRenderTarget()
        assert.equal(page.textures.length, 2)
        await Promise.resolve()
        renderer.setRenderTarget(page)
        restored = true
        return
      }
      assert.equal(group.parent, null)
      assert.equal(eye, camera)
      assert.equal(lights, scene)
      assert.ok(pages > 0)
      assert.equal(renderer.getRenderTarget(), null)
      assert.equal(renderer.getActiveCubeFace(), 3)
      assert.equal(renderer.getActiveMipmapLevel(), 1)
      assert.equal(renderer.getMRT(), outer)
      await Promise.resolve()
      visible++
    }
    try {
      assert.throws(() => depth.prepare(renderer, { camera }), /scene and camera/)
      await depth.prepare(renderer, view)
      assert.equal(visible, 1)
      assert.equal(depth.update(renderer, camera), 0)
      assert.equal(ground.group.parent, null)
      renderer.compileAsync = async () => { throw new Error('test page error') }
      await assert.rejects(depth.prepare(renderer, view), /test page error/)
      assert.equal(renderer.getRenderTarget(), null)
      assert.equal(renderer.getMRT(), outer)
    } finally { depth.dispose(); ground.dispose() }
  }
})

test('contact projection and blur preserve the XZ orientation on both readback paths', async () => {
  for (const backend of ['webgl', 'webgpu']) {
    const mesh = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial(), 1)
    const parent = new Scene()
    parent.add(mesh)
    const calls = []
    const renderer = rendererFor(backend)
    renderer.shadowMap.autoUpdate = true
    renderer.setClearColor(new Color(0x444444), 1)
    renderer.setRenderTarget(null, 3, 1)
    const outer = {}
    renderer.setMRT(outer)
    renderer.autoClear = renderer.autoClearColor = false
    Object.assign(renderer, {
      render(object) {
        assert.equal(renderer.getMRT(), null)
        assert.ok(renderer.autoClearColor)
        const mat = object.overrideMaterial ?? object.material
        assert.ok(mat.isNodeMaterial)
        if (object.isScene) {
          const clone = mesh.clone()
          clone.material = mat
          const pair = build(clone, backend)
          assert.match(pair.fragment, /discard/)
          assert.match(pair.vertex, /instanceIndex|instance_index|gl_InstanceID|nodeAttribute3/)
        } else assert.match(build(object, backend).fragment, /groundLoop/)
        calls.push(mat)
      },
      async readRenderTargetPixelsAsync(rt, x, y, w, h) {
        assert.equal(rt, renderer.getRenderTarget())
        await Promise.resolve()
        const data = new Uint8Array(4 * w * h)
        data[(backend === 'webgl' ? h - 1 : 0) * w * 4] = 255
        return data
      },
    })
    const baked = await nodes.bakeContacts(renderer, [mesh], { size: [1, 1], texel: 0.25 })
    assert.deepEqual(baked.size, [4, 4])
    assert.equal(baked.shade(-0.49, -0.49), 1)
    assert.equal(baked.shade(-0.49, 0.49), 0)
    assert.equal(calls.length, 3)
    assert.equal(mesh.parent, parent)
    assert.ok(mesh.frustumCulled && renderer.shadowMap.autoUpdate)
    assert.equal(renderer.autoClear, false)
    assert.equal(renderer.autoClearColor, false)
    assert.equal(renderer.getMRT(), outer)
    assert.equal(renderer.getActiveCubeFace(), 3)
    assert.equal(renderer.getActiveMipmapLevel(), 1)
    assert.equal(renderer.getClearAlpha(), 1)
    mesh.geometry.dispose()
    mesh.material.dispose()
    mesh.dispose()
  }
})

test('contact readback accepts rows padded to 256 bytes except the last', async () => {
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial(), 1)
  const renderer = rendererFor('webgpu')
  renderer.render = () => {}
  renderer.readRenderTargetPixelsAsync = async (rt, x, y, w, h) => {
    const data = new Uint8Array((h - 1) * 256 + w * 4)
    data[2 * 256 + 4] = 255
    return data
  }
  const baked = await nodes.bakeContacts(renderer, [mesh], { size: [1, 1], texel: 0.25 })
  assert.equal(baked.shade(-0.125, 0.125), 1)
  mesh.geometry.dispose()
  mesh.material.dispose()
  mesh.dispose()
})
