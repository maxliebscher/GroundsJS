// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BoxGeometry, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh, Mesh,
  DirectionalLight, PerspectiveCamera, PlaneGeometry, PointLight, ShaderLib,
} from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { build } from './nodes/build.mjs'
import { createSnowSurface } from 'groundsjs'
import { createSnowSurface as nodes } from 'groundsjs/nodes'

for (const factory of [createSnowSurface, nodes]) test('snow relight matches a cold rebuild and then sleeps', () => {
  const options = { resolution: 136, pitch: .004, sunlight: [.85, .27, -.51], facets: 128 }
  const cover = factory(options), reference = factory(options), eye = new PerspectiveCamera()
  eye.position.set(.13, .2, .041)
  let dent = false
  function sample(x, z, out) {
    out.height = .01 * x + (dent && Math.abs(x) < .045 && Math.abs(z) < .029 ? -.046 : 0)
    return out
  }
  cover.update(eye, sample)
  const before = cover.map.image.data.slice()
  dent = true
  cover.invalidate(-.045, -.029, .045, .029)
  cover.update(eye, sample)
  reference.update(eye, sample)
  assert.ok(cover.stats.samples > 0 && cover.stats.shaded < 136 ** 2)
  assert.deepEqual(cover.map.image.data, reference.map.image.data)
  assert.notDeepEqual(cover.map.image.data, before)
  const version = cover.map.version
  assert.equal(cover.update(eye, sample), false)
  assert.equal(cover.stats.uploadBytes, 0)
  eye.position.x += .4
  cover.update(eye, sample)
  assert.ok(cover.stats.facets > 0 && cover.stats.facets < 500)
  assert.equal(cover.map.version, version)
  cover.setSun(0, 1, 0)
  cover.update(eye, sample)
  assert.ok(cover.map.version > version)
  cover.dispose()
  reference.dispose()
})

test('one continuous change can upload one strip and an identical resample uploads nothing', () => {
  const view = new PerspectiveCamera()
  const cover = nodes({ resolution: 128, pitch: .005, sunlight: [1, .52, 0], facets: 0 })
  let cut = false, writes = 0, bytes = 0
  const renderer = {
    initTexture() {},
    copyTextureToTexture(source, destination, { min, max }) {
      assert.equal(destination, cover.map)
      writes++
      bytes += 4 * (max.x - min.x) * (max.y - min.y)
    },
  }
  function sample(x, z, p) {
    p.height = cut && Math.abs(x) < .02 && Math.abs(z) < .085 ? -.037 : 0
    return p
  }
  cover.update(view, sample, renderer)
  cut = true
  cover.invalidate(-.02, -.09, .02, .09)
  assert.ok(cover.update(view, sample, renderer))
  assert.equal(writes, 1)
  assert.equal(bytes, 4 * cover.stats.shaded)
  cover.invalidate(-.02, -.09, .02, .09)
  assert.equal(cover.update(view, sample, renderer), false)
  assert.equal(cover.stats.uploadBytes, 0)
  assert.equal(writes, 1)
  cover.dispose()
})

test('redundant invalidation leaves unchanged facets and illumination resident', () => {
  const view = new PerspectiveCamera()
  view.position.set(.1, .2, .14)
  const cover = nodes({ resolution: 128, pitch: .005, facets: 1300 })
  const at = (x, z, p) => {
    p.height = cover.height(x, z)
    return p
  }
  cover.update(view, at)
  const versions = cover.group.children.map(o => o.instanceMatrix.version)
  for (const mesh of cover.group.children) mesh.onAfterRender()
  cover.invalidate(-.1, -.1, .1, .1, .005)
  assert.equal(cover.update(view, at), false)
  assert.equal(cover.stats.facets + cover.stats.shaded + cover.stats.uploadBytes, 0)
  assert.deepEqual(cover.group.children.map(o => o.instanceMatrix.version), versions)
  cover.dispose()
})

test('two distant edits only probe their own texels, including a pressure-only change', () => {
  const view = new PerspectiveCamera()
  const options = { resolution: 128, pitch: .01, sunlight: [1, .06, 0], facets: 0 }
  const cover = nodes(options), other = createSnowSurface(options)
  let changed = false, calls = 0
  function at(x, z, p) {
    calls++
    p.height = changed && Math.hypot(x - .475, z + .185) < .003 ? .07 : 0
    p.pressure = changed && Math.hypot(x + .475, z - .185) < .003 ? .9 : 0
    return p
  }
  cover.update(view, at)
  calls = 0
  changed = true
  cover.invalidate(.475, -.185, .475, -.185)
  cover.invalidate(-.475, .185, -.475, .185)
  cover.update(view, at)
  assert.equal(calls, 2)
  assert.ok(cover.stats.shaded < 128 * 16)
  other.update(view, at)
  assert.deepEqual(cover.map.image.data, other.map.image.data)
  cover.dispose()
  other.dispose()
})

test('visible sites survive sparse eviction, camera turns, a zoom and movement', () => {
  const eye = new PerspectiveCamera(), light = [.4, .45, -.85]
  let direction = 1, pixels = 3100
  const options = { facets: 832, resolution: 64, sunlight: light,
    footprint(x, z) { return x * direction < .02 && z < .25 ? pixels : 0 } }
  const live = nodes(options)
  const at = (x, z, p) => {
    p.height = .001 * Math.cos(x * 23 + z)
    p.pressure = Math.abs(x) < .06 ? .78 : 0
    return p
  }
  function sites(mesh) {
    const matrices = []
    for (let i = 0; i < mesh.count; i++) matrices.push(mesh.instanceMatrix.array.subarray(i * 16, i * 16 + 16).join(','))
    return matrices.sort()
  }
  const sizes = []
  for (let i = 0; i < 6; i++) {
    if (i === 1) { eye.rotation.y += .8; direction = -1 }
    if (i === 2) { eye.zoom = .05; pixels = 128; eye.updateProjectionMatrix() }
    if (i === 3) { eye.zoom = 1; pixels = 3100; eye.updateProjectionMatrix() }
    if (i === 4) eye.position.x = .27
    if (i === 5) { eye.position.x = 0; eye.rotation.y = 0; direction = 1 }
    const cold = createSnowSurface(options)
    live.update(eye, at)
    cold.update(eye, at)
    for (let j = 0; j < 3; j++) {
      const o = live.group.children[j]
      assert.deepEqual(sites(o), sites(cold.group.children[j]))
      o.onAfterRender()
    }
    sizes.push(live.group.children.reduce((sum, o) => sum + o.count, 0))
    assert.equal(live.update(eye, at), false)
    assert.equal(live.stats.uploadBytes, 0)
    cold.dispose()
  }
  assert.ok(sizes[0] > 0 && sizes[0] < options.facets * .6 && sizes[1] > sizes[2] && sizes[0] === sizes[5])
  live.dispose()
})

test('a host footprint can resolve a telephoto patch or reject it without querying the bed', () => {
  const view = new PerspectiveCamera()
  view.position.y = 1.6
  let scale = 60, calls = 0
  const cover = nodes({ facets: 540, resolution: 64, footprint() { return scale } })
  function query(x, z, p) {
    calls++
    p.height = 0
    return p
  }
  cover.update(view, query)
  assert.equal(cover.group.visible, false)
  assert.equal(calls, 64 * 64)
  calls = 0
  view.zoom = 18
  view.updateProjectionMatrix()
  scale = 8400
  cover.update(view, query)
  assert.ok(calls > 0 && cover.group.visible)
  assert.equal(cover.stats.shaded, 0)
  view.zoom = 1
  view.updateProjectionMatrix()
  scale = 60
  calls = 0
  cover.update(view, query)
  assert.equal(cover.group.visible, false)
  assert.equal(calls, 0)
  cover.dispose()
})

test('a diagonally moving strip publishes nearby rows in bounded packets', () => {
  const size = 144, view = new PerspectiveCamera()
  const s = createSnowSurface({ sunlight: [.39, .42, -.85], pitch: .013, resolution: size, facets: 0 })
  const received = new Uint8Array(size * size * 4)
  let calls = 0, bytes = 0, limit = 0
  const renderer = {
    initTexture(t) { received.set(t.image.data) },
    copyTextureToTexture(source, target, region) {
      const { min, max } = region
      assert.ok(min.x >= 0 && min.y >= 0 && max.y <= size && max.x <= size)
      calls++
      bytes += 4 * (max.x - min.x) * (max.y - min.y)
      for (let j = min.y; j < max.y; j++) {
        const a = 4 * (j * size + min.x), b = 4 * (j * size + max.x)
        received.set(source.image.data.subarray(a, b), a)
      }
    },
  }
  function at(x, z, p) {
    p.height = Math.abs(x) < .023 && Math.abs(z) < limit ? -.04 : 0
    return p
  }
  s.update(view, at, renderer)
  limit = .395
  s.invalidate(-.024, -limit, .024, limit)
  s.update(view, at, renderer)
  assert.deepEqual(received, s.map.image.data)
  assert.equal(bytes, s.stats.uploadBytes)
  assert.ok(bytes <= 4.8 * s.stats.shaded)
  assert.ok(calls > 0 && calls <= 10, 'packets ' + calls)
  s.dispose()
})

test('small plates stay sparse and separate from rough broken snow', () => {
  const s = createSnowSurface({ facets: 4000, resolution: 72, pitch: .007 })
  const camera = new PerspectiveCamera()
  camera.position.set(.13, .12, -.04)
  try {
    s.update(camera, (x, z, p) => { p.height = 0; return p })
    const plates = s.group.children[0]
    assert.ok(plates.count > 0 && plates.count < 800)
    const m = plates.instanceMatrix.array
    for (let i = 0; i < 16 * plates.count; i += 16) {
      assert.ok(Math.hypot(m[i], m[i + 1], m[i + 2]) < .0008)
      assert.ok(m[i + 13] <= 0)
    }
    assert.ok(s.clumpMaterial.roughness > .94 && !s.clumpMaterial.transparent)
    assert.notEqual(plates.material, s.clumpMaterial)
  } finally { s.dispose() }
})

// A reusable output may contain optional fields only on occupied samples.
test('pressure and settled debris never leak across borrowed snow samples', () => {
  const options = { resolution: 64, facets: 192, pitch: .009 }
  const sparse = nodes(options), full = createSnowSurface(options)
  const camera = new PerspectiveCamera()
  camera.position.y = .2
  function at(x, z, p) {
    p.height = 0
    if (x < 0) p.pressure = .79
    if (z < 0) p.debris = 1
    return p
  }
  try {
    sparse.update(camera, at)
    full.update(camera, (x, z, p) => {
      p.pressure = p.debris = 0
      return at(x, z, p)
    })
    assert.ok(sparse.map.image.data.every((v, i) => v === full.map.image.data[i]))
    for (let i = 0; i < 3; i++)
      assert.deepEqual(sparse.group.children[i].instanceMatrix.array, full.group.children[i].instanceMatrix.array)
  } finally { full.dispose(); sparse.dispose() }
})

test('a failed sample is recoverable on the next snow update', () => {
  const options = { resolution: 64, facets: 0 }
  const live = createSnowSurface(options), cold = nodes(options), eye = new PerspectiveCamera()
  const at = (x, z, p) => { p.height = .17 * z; p.pressure = .3; return p }
  let calls = 0
  try {
    assert.throws(() => live.update(eye, (x, z, p) => {
      if (++calls === 37) throw new Error('incomplete field')
      return at(x, z, p)
    }), /incomplete field/)
    cold.update(eye, at)
    assert.equal(live.update(eye, at), true)
    assert.ok(live.map.image.data.every((v, i) => v === cold.map.image.data[i]))
  } finally { live.dispose(); cold.dispose() }
})

test('a cold renderer receives the current light map once even when the camera is still', () => {
  const snow = createSnowSurface({ resolution: 64, facets: 0 }), eye = new PerspectiveCamera()
  const at = (x, z, p) => { p.height = 0; return p }
  let inits = 0
  const initTexture = texture => { assert.equal(texture, snow.map); inits++ }
  const a = { initTexture }, b = { initTexture }
  try {
    assert.equal(snow.update(eye, at), true)
    for (const renderer of [a, b, a]) {
      assert.equal(snow.update(eye, at, renderer), true)
      assert.equal(snow.stats.samples, 0)
      assert.equal(snow.stats.uploadBytes, snow.map.image.data.byteLength)
      assert.equal(snow.update(eye, at, renderer), false)
      assert.equal(snow.stats.uploadBytes, 0)
    }
    assert.equal(inits, 3)
  } finally { snow.dispose() }
})

test('changing crystal visibility also reports a change to an on-demand host', () => {
  const snow = nodes({ resolution: 64, facets: 120 }), eye = new PerspectiveCamera()
  const at = (x, z, p) => { p.height = 0; return p }
  try {
    for (const y of [.15, 2, .15]) {
      eye.position.y = y
      assert.equal(snow.update(eye, at), true)
      assert.equal(snow.group.visible, y < .84)
      assert.equal(snow.update(eye, at), false)
    }
  } finally { snow.dispose() }
})

for (const gpu of [false, true]) test(`snow regions reach a resident ${gpu ? 'WebGPU' : 'WebGL'} map and survive failed transfers`, () => {
  const size = 136, cover = nodes({ resolution: size, pitch: .005, facets: 0 })
  const camera = new PerspectiveCamera(), resident = new Uint8Array(4 * size * size)
  const handle = {}, borrowed = {}, pack = [37, 8, true, true, 6, 9]
  const slot = { type: 17, texture: borrowed }
  const state = {
    currentTextureSlot: 1, currentBoundTextures: [null, slot], parameters: pack.slice(),
    pixelStorei(key, value) { this.parameters[key] = value },
    bindTexture(type, texture) { slot.type = type; slot.texture = texture },
    unbindTexture() { slot.type = slot.texture = undefined },
  }
  let broken = false, uploads = 0, bytes = 0, depth = 0
  function write(x, y, w, h, data, stride, offset) {
    if (broken) throw Error('interrupted write')
    for (let j = 0; j < h; j++) {
      const row = offset + stride * j
      resident.set(data.subarray(row, row + w * 4), 4 * (x + (y + j) * size))
    }
    bytes += w * h * 4
  }
  const gl = {
    UNPACK_ROW_LENGTH: 0, UNPACK_ALIGNMENT: 1, UNPACK_FLIP_Y_WEBGL: 2, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 3,
    UNPACK_SKIP_PIXELS: 4, UNPACK_SKIP_ROWS: 5, TEXTURE_2D: 6, RGBA: 7, UNSIGNED_BYTE: 8,
    texSubImage2D(target, level, x, y, w, h, format, type, data, offset) {
      assert.deepEqual([target, level, format, type], [6, 0, 7, 8])
      assert.equal(slot.texture, handle)
      assert.deepEqual(state.parameters, [size, 1, false, false, 0, 0])
      write(x, y, w, h, data, state.parameters[0] * 4, offset)
    },
  }
  const queue = {
    writeTexture({ texture, origin }, data, layout, span) {
      assert.equal(texture, handle)
      write(origin.x, origin.y, span.width, span.height, data, layout.bytesPerRow, layout.offset)
    },
  }
  const renderer = {
    backend: gpu
      ? { isWebGPUBackend: true, device: { queue }, get: () => ({ texture: handle }) }
      : { isWebGLBackend: true, gl, state, get: () => ({ textureGPU: handle }) },
    initTexture(t) { uploads++; resident.set(t.image.data) },
  }
  function sample(x, z, p) {
    p.height = Math.abs(x - .084) < .017 && Math.abs(z + .024) < .018 ? depth : 0
    return p
  }
  function checkState() {
    assert.equal(slot.type, 17)
    assert.equal(slot.texture, borrowed)
    assert.deepEqual(state.parameters, pack)
  }
  try {
    cover.update(camera, sample, renderer)
    depth = -.025
    cover.invalidate(.06, -.05, .11, 0)
    cover.update(camera, sample, renderer)
    assert.equal(uploads, 1)
    assert.ok(bytes > 0 && bytes < resident.length / 2)
    assert.equal(bytes, cover.stats.uploadBytes)
    assert.deepEqual(resident, cover.map.image.data)
    checkState()
    depth = .034
    broken = true
    cover.invalidate(.06, -.05, .11, 0)
    assert.throws(() => cover.update(camera, sample, renderer), /interrupted write/)
    checkState()
    broken = false
    assert.ok(cover.update(camera, sample, renderer))
    assert.deepEqual(resident, cover.map.image.data)
    checkState()
    renderer.backend.get = () => ({})
    depth = -.01
    cover.invalidate(.06, -.05, .11, 0)
    cover.update(camera, sample, renderer)
    assert.equal(uploads, 2)
    assert.deepEqual(resident, cover.map.image.data)
  } finally { cover.dispose() }
})

test('snow owns its staging texture, light, grain, instances, geometry and shared materials once', () => {
  const cover = createSnowSurface({ resolution: 80, facets: 500 })
  const shader = { ...ShaderLib.standard, uniforms: {} }
  cover.material.onBeforeCompile(shader)
  const parent = new Group().add(cover.group)
  const camera = new PerspectiveCamera()
  camera.position.y = .2
  let height = 0, staging
  function sample(x, z, out) {
    out.height = Math.hypot(x, z) < .03 ? height : 0
    return out
  }
  const renderer = { initTexture() {}, copyTextureToTexture(source) { staging = source } }
  cover.update(camera, sample, renderer)
  height = -.04
  cover.invalidate(-.03, -.03, .03, .03)
  cover.update(camera, sample, renderer)
  const owned = new Set([staging, cover.map, shader.uniforms.rimePores.value, cover.material, cover.clumpMaterial])
  for (const mesh of cover.group.children) {
    owned.add(mesh)
    owned.add(mesh.geometry)
    owned.add(mesh.material)
  }
  assert.equal(owned.size, 12)
  const freed = new Map()
  for (const item of owned) item.addEventListener('dispose', () => freed.set(item, (freed.get(item) ?? 0) + 1))
  cover.dispose()
  cover.dispose()
  assert.equal(parent.children.length, 0)
  for (const item of owned) assert.equal(freed.get(item), 1)
  assert.equal(cover.update(camera, sample, renderer), false)
})

for (const state of [false, true]) test(`fresh snow bed, loose pieces and crystals compile for both node backends (state ${state})`, () => {
  const cover = nodes({ resolution: 72, state, facets: 256 })
  const field = new PlaneGeometry(1, 1, 6, 6).rotateX(-Math.PI / 2)
  const piece = new BoxGeometry(.1, .1, .1)
  piece.setAttribute('color', new Float32BufferAttribute(new Float32Array(piece.attributes.position.count * 3).fill(1), 3))
  if (state) {
    field.setAttribute('groundState', new Float32BufferAttribute(new Float32Array(field.attributes.position.count * 4), 4))
    piece.setAttribute('tmLift', new InstancedBufferAttribute(new Float32Array([0, .05]), 1))
  }
  const bed = new Mesh(field, cover.material), loose = new InstancedMesh(piece, cover.clumpMaterial, 2)
  const plain = new Mesh(field, new MeshStandardNodeMaterial())
  const texturesOf = b => new Set(b.uniforms.fragment.map(u => u.node.value).filter(v => v?.isTexture))
  try {
    const lights = new Map(['webgl', 'webgpu'].map(key => [key, texturesOf(build(plain, key).builder)]))
    for (const mesh of [bed, loose, cover.group.children[1]]) for (const backend of ['webgl', 'webgpu']) {
      const { vertex, fragment, builder } = build(mesh, backend, null, false, null, { float32Filterable: false })
      assert.doesNotMatch(vertex + fragment, /undefined|NaN/)
      assert.equal(vertex.includes('groundState'), state && mesh === bed)
      assert.equal(vertex.includes('tmLift'), state && mesh === loose)
      const textures = texturesOf(builder)
      for (const texture of lights.get(backend)) textures.delete(texture)
      assert.ok(textures.has(cover.map))
      assert.equal(textures.size, mesh === bed || mesh === loose ? 2 : 1)
      if (mesh === bed) {
        assert.match(fragment, backend === 'webgpu' ? /textureLoad/ : /texelFetch/)
        assert.match(fragment, /0\.064/)
      }
    }
  } finally { cover.dispose(); field.dispose(); loose.dispose(); piece.dispose(); plain.material.dispose() }
})

test('node covers never share program bindings for different maps or uniforms', () => {
  const a = nodes({ resolution: 64 }), b = nodes({ resolution: 64, seed: 777 })
  try {
    const keys = [a, b].flatMap(c => [c.material, c.clumpMaterial, c.group.children[0].material])
      .map(m => m.customProgramCacheKey())
    assert.equal(new Set(keys).size, 6)
    a.setSun(0, 1, 0)
    assert.equal(a.material.customProgramCacheKey(), keys[0])
  } finally { a.dispose(); b.dispose() }
})

test('snow provides a writable normal even after sampling a host that replaces its output normal', () => {
  const cover = createSnowSurface({ resolution: 64, facets: 192 })
  const camera = new PerspectiveCamera()
  camera.position.y = .22
  const borrowed = Object.freeze([.6, .8, 0])
  let probes = 0
  try {
    cover.update(camera, (x, z, p) => {
      assert.deepEqual(p.normal, [0, 1, 0])
      p.normal[0] = .04
      if (++probes % 2) p.normal = borrowed
      return p
    })
    assert.ok(probes > 64 ** 2)
  } finally { cover.dispose() }
})

test('snow only adds scattered solar light when the scene supplies a sun', () => {
  const options = { resolution: 64, facets: 256 }
  const classic = createSnowSurface(options), cover = nodes(options)
  const field = new PlaneGeometry(), piece = new BoxGeometry()
  piece.setAttribute('color', new Float32BufferAttribute(new Float32Array(piece.attributes.position.count * 3).fill(1), 3))
  const sun = new DirectionalLight(0xfff1de, 2.15)
  assert.ok(sun.color.toArray().every(channel => channel * sun.intensity > 1))
  try {
    for (const material of [classic.material, classic.clumpMaterial, classic.group.children[0].material]) {
      const shader = { ...ShaderLib.standard, uniforms: {} }
      material.onBeforeCompile(shader)
      assert.equal(material.emissive.getHex(), 0)
      assert.ok(/#if NUM_DIR_LIGHTS > 0\s+vec3 rimeSource = clamp\(directionalLights\[0\]\.color/.test(shader.fragmentShader))
      assert.ok(/#if NUM_DIR_LIGHTS > 0[^#]+rimeFlux\.rgb \* rimeSource[^#]+#else\s+outgoingLight \*= rimeValue;/.test(shader.fragmentShader))
    }
    const surfaces = [new Mesh(field, cover.material), new InstancedMesh(piece, cover.clumpMaterial, 1), cover.group.children[0]]
    for (const mesh of surfaces) for (const backend of ['webgl', 'webgpu']) {
      assert.equal(mesh.material.emissive.getHex(), 0)
      const shader = sceneLights => build(mesh, backend, null, false, null, { sceneLights }).fragment
      for (const lights of [[], [new PointLight()]]) {
        const dark = shader(lights)
        assert.ok(!dark.includes('0.394') && !dark.includes('2690.0'))
      }
      const lit = shader([sun])
      assert.ok(lit.includes('0.394'))
    }
  } finally { cover.dispose(); classic.dispose(); field.dispose(); piece.dispose() }
})
