// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to cover both the common catalogue and node-only moss defaults.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Float32BufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, ShaderLib, Vector3 } from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { float, vec4 } from 'three/tsl'
import * as gl from 'groundsjs'
import * as nodes from 'groundsjs/nodes'
import { build, maps } from './build.mjs'
import { sourceOf } from '../../src/nodes/material.js'

const camera = new PerspectiveCamera()
camera.position.set(0.1, 1, 1.1)

function assertSurface(mesh) {
  assert.ok(mesh.material.isMeshStandardNodeMaterial)
  assert.ok(!Object.hasOwn(mesh.material, 'onBeforeCompile'))
  for (const backend of ['webgpu', 'webgl']) {
    const { vertex, fragment } = build(mesh, backend)
    assert.match(vertex, backend === 'webgpu' ? /@vertex/ : /#version 300 es/)
    if (mesh.geometry.hasAttribute('fragmentKind')) {
      assert.match(vertex, backend === 'webgpu' ? /fragmentKind\s*:\s*f32/ : /in float fragmentKind;/)
    }
    assert.match(fragment, backend === 'webgpu' ? /@fragment/ : /#version 300 es/)
    assert.doesNotMatch(vertex + fragment, /#include|undefined|\bNaN\b|onBeforeCompile/)
    assert.match(fragment, /groundNormal/)
    assert.match(fragment, /groundRoughness/)
    if (mesh.name === 'grounds-surface') {
      assert.match(fragment, backend === 'webgpu' ? /textureSampleGrad/ : /textureGrad/)
      // r185–186 store these products in a temporary before assigning.
      assert.match(fragment, /\( directDiffuse \*/)
      assert.match(fragment, /\( indirectDiffuse \*/)
    }
  }
}

test('the node entry shares the catalogue and builds every ground and its dressing on both backends', () => {
  const textures = maps()
  assert.equal(nodes.getSurface, gl.getSurface)
  assert.equal(nodes.loadTextures, gl.loadTextures)
  assert.equal(nodes.QUALITY, gl.QUALITY)
  const visited = new Set()
  for (const name of gl.surfaceNames()) {
    // Include a rail head in the tram fixture and exercise the detached skins.
    const options = { layers: [name], size: name === 'tramJunction' ? [2, 2] : [0.45, 0.45], textures }
    const a = gl.createSurfaces(options), b = nodes.createSurfaces({ ...options, living: { moss: false } })
    try {
      a.update(camera, 1.25)
      b.update(camera, 1.25)
      assert.deepEqual(b.surfaceAt(-0.02, 0.04), a.surfaceAt(-0.02, 0.04), name)
      assert.deepEqual(b.mesh.geometry.attributes.position.array, a.mesh.geometry.attributes.position.array, name)
      assert.deepEqual(b.mesh.geometry.attributes.groundState.array, a.mesh.geometry.attributes.groundState.array, name)
      for (const key of Object.keys(a.uniforms)) {
        const raw = a.uniforms[key].value
        if (raw?.isDataTexture) assert.deepEqual(b.uniforms[key].value.image.data, raw.image.data, name + ' ' + key)
      }
      const materials = new Set()
      const codes = []
      a.group.traverse(mesh => {
        const channel = mesh.geometry?.attributes.fragmentKind
        if (channel) codes.push(channel)
      })
      b.group.traverse(mesh => {
        const channel = mesh.geometry?.attributes.fragmentKind
        if (channel) {
          const original = codes.shift()
          assert.ok(channel.array instanceof Float32Array)
          assert.deepEqual(channel.array, Float32Array.from(original.array))
          visited.add('fragmentKind')
        }
        if (!mesh.isMesh || materials.has(mesh.material)) return
        materials.add(mesh.material)
        visited.add(mesh.name || mesh.parent.name)
        assertSurface(mesh)
      })
      assert.equal(codes.length, 0)
      if (['forestFloor','wildCobbles','roadSlabs'].includes(name)) {
        const living = nodes.createSurfaces(options)
        try {
          living.update(camera)
          assert.ok(living.uniforms.gMossBed)
          assert.ok(living.mesh.geometry.attributes.position.array.every(Number.isFinite))
          assertSurface(living.mesh)
          const shoot = living.group.getObjectByName('grounds-moss')
          if (shoot) assertSurface(shoot)
        } finally { living.dispose() }
      }
    } catch (cause) {
      throw new Error('Failed to build ' + name, { cause })
    } finally { a.dispose(); b.dispose() }
  }
  assert.ok(visited.has('grounds-blades'))
  assert.ok(visited.has('grounds-clods'))
  assert.ok(visited.has('fragmentKind'))
})

test('equal recipes emit the same programs and keep their own live texture bindings', () => {
  const create = () => nodes.createSurfaces({ size: [0.6, 0.6], layers: ['gravel'], textures: maps() })
  const a = create(), b = create()
  try {
    for (const backend of ['webgl', 'webgpu']) {
      const first = build(a.mesh, backend), second = build(b.mesh, backend)
      assert.equal(first.vertex, second.vertex)
      assert.equal(first.fragment, second.fragment)
      assert.equal(first.fragment.match(/(?:fn|vec3) grounds_gTex\s*\(/g)?.length, 1)
      assert.match(first.fragment, /grounds_gTex\s*\([^)]*gDx[^)]*gDy/)
      for (const key of ['gNoise', 'gGravel', 'gGravelN']) {
        const values = result => result.builder.uniforms.fragment.map(u => u.node.value)
        const texture = a.uniforms[key].value
        assert.ok(values(first).includes(texture))
        assert.ok(!values(second).includes(texture))
        assert.ok(values(second).includes(b.uniforms[key].value))
      }
    }
  } finally { a.dispose(); b.dispose() }
})

test('layer transforms and tints share shader programs across tiles and clones', () => {
  const layers = ['slabs', { surface: 'slabs', angle: .37, scale: 2, tint: [.6, .7, .8] }]
  const [a, b] = layers.map(layer => nodes.createSurfaces({ size: [.5, .5], layers: [layer] }))
  const copy = a.mesh.clone()
  copy.material = a.mesh.material.clone()
  try {
    for (const backend of ['webgl', 'webgpu']) {
      const builds = [a.mesh, b.mesh, copy].map(m => build(m, backend))
      assert.equal(new Set(builds.map(b => b.fragment)).size, 1)
      assert.equal(new Set(builds.map(b => b.vertex)).size, 1)
    }
  } finally { a.dispose(); b.dispose(); copy.material.dispose() }
})

test('honeycomb recomputes distance and radius per site in the GL search', () => {
  const ground = nodes.createSurfaces({ size: [0.6, 0.6], layers: ['honeycombRock'] })
  try {
    const { fragment } = build(ground.mesh, 'webgl')
    if (fragment.includes('% 3')) {
      assert.match(fragment, /for \( int (groundLoop\d+) = 0; \1 < 9;[^{}]*\{\s*[^;]*\1 \/ 3 [^;]*\1 % 3 /)
    } else {
      assert.match(fragment, /for \( int groundLoop\d+ = \( - 1 \)[^{]*\{\s*vec2 nodeVar\d+ =[^{}]*float nodeVar\d+ =[^{}]*float nodeVar\d+ =/)
    }
  } finally { ground.dispose() }
})

test('quality changes recreate lazy blade nodes without patching application meshes', () => {
  const ground = nodes.createSurfaces({ size: [0.4, 0.4], layers: ['lawn'], textures: maps() })
  const guest = new Mesh()
  ground.group.add(guest)
  let releases = 0
  ground.mesh.material.addEventListener('dispose', () => { releases++ })
  for (const level of ['medium', 'low', 'high']) {
    ground.setQuality(level)
    ground.update(camera, 2)
    assert.equal(ground.quality, level)
    const batch = ground.group.getObjectByName('grounds-blades').children[0]
    assertSurface(batch)
    assert.ok(Number.isFinite(batch.userData.fieldHeight))
    const shader = { ...ShaderLib.standard, uniforms: {} }
    sourceOf(batch.material).onBeforeCompile(shader)
    for (const key of ['gTime', 'gPatch', 'gNoise']) assert.equal(shader.uniforms[key], ground.uniforms[key])
    assert.deepEqual(Object.keys(shader.uniforms).sort(), ['gNoise', 'gPatch', 'gTime', 'uRange'])
    assert.equal(guest.material.isNodeMaterial, undefined)
  }
  ground.dispose()
  assert.equal(releases, 1)
  guest.geometry.dispose()
  guest.material.dispose()
})

test('a ground releases its own resources and returns the borrowed material to the caller', () => {
  for (const [factory, host] of [[gl, new MeshStandardMaterial()], [nodes, new MeshStandardNodeMaterial()]]) {
    const original = host.onBeforeCompile, key = host.customProgramCacheKey, normal = host.normalNode
    let disposed = 0
    host.addEventListener('dispose', () => disposed++)
    for (const make of [
      () => factory.createSurfaceMaterial({ layers: ['sand'], material: host }),
      () => factory.createSurfaces({ size: [.5, .5], layers: ['slabs'], material: host }),
      () => factory.createStoneField({ size: [1, 1], pattern: 'rows', material: host }),
      () => factory.createLitter({ size: [.5,.5], density: 4, material: host }),
    ]) {
      const result = make()
      const map = result.uniforms.gMap.value
      let freed = 0
      map.addEventListener('dispose', () => freed++)
      result.dispose()
      assert.equal(disposed, 0)
      assert.equal(freed, 1)
      assert.equal(host.onBeforeCompile, original)
      assert.equal(host.customProgramCacheKey, key)
      assert.equal(host.normalNode, normal)
    }
    host.dispose()
    assert.equal(disposed, 1)
  }
})

test('a rejected cover leaves the host and the last working texture intact', () => {
  const host = new MeshStandardMaterial(), original = host.onBeforeCompile
  const options = { layers: ['slabs'], size: [.5,.5], material: host }
  assert.throws(() => gl.createSurfaceMaterial({ ...options, cover: {} }), /cover/)
  assert.equal(host.onBeforeCompile, original)
  const shade = gl.createSurfaceMaterial({ ...options, cover: { near: 0, far: 2, colour() {} } })
  assert.equal(shade.material, host)
  const map = shade.uniforms.gCover.value
  let released = 0
  map.addEventListener('dispose', () => released++)
  try {
    assert.throws(() => shade.setCover({}), /cover/)
    assert.equal(shade.uniforms.gCover.value, map)
    assert.equal(released, 0)
  } finally { shade.dispose(); host.dispose() }
  assert.equal(released, 1)
})

test('two live patches do not overwrite one shared host or dispose it underneath each other', () => {
  for (const [api, host] of [[gl, new MeshStandardMaterial()], [nodes, new MeshStandardNodeMaterial()]]) {
    const make = surface => api.createSurfaces({ layers: [surface], size: [.5,.5], material: host })
    const a = make('slabs'), b = make('sand')
    assert.equal(a.mesh.material, host)
    assert.ok(a.mesh.material !== b.mesh.material)
    let freed = 0
    b.mesh.material.addEventListener('dispose', () => freed++)
    a.dispose()
    assert.equal(freed, 0)
    if (api === nodes) assertSurface(b.mesh)
    else {
      const shader = { ...ShaderLib.standard, uniforms: {} }
      b.mesh.material.onBeforeCompile(shader)
      b.setContacts([{ shade: () => .76 }])
      assert.deepEqual(gl.readField(shader.uniforms.gMap.value), gl.readField(b.uniforms.gMap.value))
      assert.equal(shader.uniforms.gMap.value.image.data[2], Math.round(255 * .76))
    }
    b.dispose()
    assert.equal(freed, 1)
    host.dispose()
  }
})

test('standalone state attributes preserve world coordinates, instancing and batching', () => {
  const options = { state: true, layers: ['slabs'] }
  const classic = gl.createSurfaceMaterial(options), shaded = nodes.createSurfaceMaterial(options)
  const geo = new PlaneGeometry()
  geo.setAttribute('groundState', new Float32BufferAttribute(new Float32Array(16), 4))
  const mesh = new InstancedMesh(geo, shaded.material, 2)
  mesh.position.x = 5
  mesh.setMatrixAt(1, new Matrix4().makeTranslation(3, 0, 0))
  try {
    const shader = { ...ShaderLib.standard, uniforms: {} }
    classic.material.onBeforeCompile(shader)
    assert.ok(shader.vertexShader.includes('gState = groundState'))
    for (const step of ['batchingMatrix*q', 'instanceMatrix*q', 'gWp = (modelMatrix*q).xyz'])
      assert.ok(shader.vertexShader.includes(step), step)
    assert.ok(shader.fragmentShader.includes('mat3(viewMatrix)'))
    for (const backend of ['webgl', 'webgpu']) {
      const { vertex } = build(mesh, backend)
      assert.ok(vertex.includes('groundState'))
      assert.ok(vertex.includes('v_positionWorld'))
      assert.ok(!vertex.includes('ground_gWp = positionLocal'))
    }
  } finally { mesh.dispose(); geo.dispose(); shaded.dispose(); classic.dispose() }
})

test('existing geometry uses the transformed world position and a copied standard host', () => {
  const host = new MeshStandardMaterial({ color: 0x806039, roughness: 0.25 })
  const result = nodes.createSurfaceMaterial({
    material: host, size: [0.5, 0.5],
    layers: ['sand', { surface: 'slabs', angle: 0.9, scale: 1.25, tint: [1, 0.8, 0.7], mask: x => 0.5 + x }],
  })
  const mesh = new Mesh(new PlaneGeometry(), result.material)
  assert.ok(!Object.hasOwn(host, 'onBeforeCompile'))
  assert.ok(result.material.color.equals(host.color))
  const high = build(mesh).fragment
  assert.match(high, /groundLoop/)
  result.setQuality('low')
  const low = build(mesh).fragment
  assert.doesNotMatch(low, /groundLoop/)
  result.setCover({ near: 1, far: 3, colour(x, z, out) { out[3] = 1 } })
  assert.ok(build(mesh).fragment.length > low.length)
  result.setCover(null)
  assertSurface(mesh)
  result.setSun(new Vector3(3, 0, 0))
  assert.equal(result.uniforms.gSun.value.x, 1)
  mesh.geometry.dispose()
  result.dispose()
  host.dispose()
})

test('a standard node host keeps its inputs and clones retain the surface graph', () => {
  const host = new MeshStandardNodeMaterial()
  host.roughnessNode = float(0.413)
  const g = nodes.createSurfaces({ size: [0.6, 0.6], layers: ['sand'], material: host })
  const copy = host.clone()
  try {
    assert.equal(g.mesh.material, host)
    assert.notEqual(copy.normalNode, host.normalNode)
    assert.equal(copy.color.equals(host.color), true)
    for (const material of [host, copy]) {
      const { fragment } = build(new Mesh(g.mesh.geometry, material))
      assert.match(fragment, /0\.413/)
      assert.match(fragment, /groundNormal/)
    }
    const version = host.version
    g.setQuality(g.quality)
    assert.equal(host.version, version)
  } finally { copy.dispose(); g.dispose() }
})

test('detached rock finishes follow quality and cover changes', () => {
  const g = nodes.createSurfaces({ size: [1, 1], layers: ['slateScree'] })
  try {
    const chip = g.group.children.find(o => o.isMesh && o !== g.mesh)
    const base = chip.material.version
    g.setQuality('low')
    assert.ok(chip.material.version > base)
    const low = build(chip).fragment
    g.setCover({ near: 1, far: 3, colour(x, z, out) { out[3] = 1 } })
    assert.ok(build(chip).fragment.length > low.length)
    g.setCover(null)
    assert.equal(build(chip).fragment.length, low.length)
  } finally { g.dispose() }
})

test('unsupported early returns cannot fall through in custom surface functions', () => {
  const geo = new PlaneGeometry()
  for (const body of [
    'if(x>0.) return 1.; else return 0.;',
    'if(x>0.) { if(x>.5) return 1.; }',
    'for(int i=0;i<2;i++){ if(x>float(i)) return 1.; }',
    '{ if(x<0.) return 1.; }',
    'if(x>.1){ return 1.; x=0.; }',
  ]) {
    const surface = {
      name: 'early', step: { kind: 'stone', material: 'stone', hard: true }, depth: () => 0,
      pars: 'float choose(float x){' + body + 'return .5;}',
      glsl: 'void earlySurface(vec2 p,inout Surface s){ s.colour=vec3(choose(p.x)); }',
    }
    const g = nodes.createSurfaceMaterial({ layers: [{ surface }] })
    try {
      for (const backend of ['webgl', 'webgpu'])
        assert.throws(() => build(new Mesh(geo, g.material), backend), /unsupported return.*choose/)
    } finally { g.dispose() }
  }
  geo.dispose()
})

test('custom surfaces use supported operations or fail with a named diagnostic', () => {
  const host = new MeshStandardNodeMaterial()
  host.fragmentNode = vec4(1)
  assert.throws(() => nodes.createSurfaceMaterial({ material: host, layers: ['sand'] }), /custom vertex or fragment/)
  host.dispose()
  const geo = new PlaneGeometry()
  for (const [body, problem] of [
    ['s.colour=vec3(.12345);', null],
    ['s.colour=unsupportedPigment(p);', /GroundsJS nodes: unsupported shader function unsupportedPigment/],
    ['while (p.x > 0.) { p.x-=1.; }', /GroundsJS nodes: unsupported/],
    ['\n#include <other_shader>\n', /GroundsJS nodes: Unsupported directive/],
  ]) {
    const surface = {
      name: 'testTile', step: { kind: 'stone', material: 'tile', hard: true }, depth: () => 0,
      // This ring reads a caller-local footprint. It is unrelated to the
      // level selector of the same name in the terrain depth pass.
      glsl: 'float ring(vec2 p){return gFp+p.y;}' +
        'void testTileSurface(vec2 p, inout Surface s){s.rough=ring(p);' + body + '}',
    }
    const g = nodes.createSurfaceMaterial({ layers: [{ surface }] })
    const compile = () => build(new Mesh(geo, g.material)).fragment
    try {
      if (problem) assert.throws(compile, problem)
      else {
        const shader = compile()
        assert.match(shader, /0\.12345/)
        assert.doesNotMatch(shader, /grounds_ring/)
      }
    } finally { g.dispose() }
  }
  geo.dispose()
})
