// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { corridor, createGrounds, ellipse, polygon } from '../src/index.js'
import { ragged } from '../src/ground.js'
import { buildMesh, LAWN_HEIGHT } from '../src/mesh.js'
import { hash4, stone } from '../src/hash.js'
import { SITES } from '../examples/sites.js'
import { Group, PerspectiveCamera, ShaderLib, Texture, TextureLoader, Vector3 } from 'three'
import { createGround, createLitter, createPaving, createPavingMaterial, createReactiveGround, createSurfaces, loadTextures } from '../src/index.js'
import { noiseTexture } from '../src/textures.js'

test('repeated materials reuse noise bakes while owning separate pixels and textures', t => {
  const from = t.mock.method(Float32Array, 'from')
  function paving() {
    const material = createPavingMaterial()
    const shader = { ...ShaderLib.standard, uniforms: {} }
    material.onBeforeCompile(shader)
    material.dispose()
    return shader.uniforms.stoneGrain.value
  }
  for (const make of [noiseTexture, () => noiseTexture(128), paving]) {
    const first = make(), count = from.mock.callCount()
    const second = make()
    assert.equal(from.mock.callCount(), count, 'no more random grids for ' + make.name)
    assert.notEqual(first, second)
    assert.notEqual(first.image.data.buffer, second.image.data.buffer)
    assert.deepEqual(first.image.data, second.image.data)
    first.dispose()
    second.dispose()
  }
})

test('uniform scale preserves ground distances and directions and invalid scale warns once', t => {
  const warn = t.mock.method(console, 'warn', () => {})
  const camera = new PerspectiveCamera()
  camera.position.set(1, .4, .7)
  const parent = new Group()
  parent.rotation.set(.2, Math.PI/2, .4)
  parent.scale.setScalar(2)
  parent.add(camera)
  for (const make of [
    () => createGround({ size: [1,1], textures: {} }),
    () => createSurfaces({ size: [1,1], layers: ['sand'] }),
    () => createReactiveGround({ resolution: 128 }),
    () => createPaving({ line: [[0,0], [1,1]] }),
  ]) {
    const ground = make()
    parent.add(ground.group)
    const start = warn.mock.callCount()
    try {
      ground.update(camera)
      assert.equal(warn.mock.callCount(), start)
      if (ground.uniforms?.gSun) {
        const shader = { ...ShaderLib.standard, uniforms: {} }
        ground.mesh.material.onBeforeCompile(shader)
        assert.ok(shader.fragmentShader.includes('length(vViewPosition)/groundScale'))
        assert.ok(shader.fragmentShader.includes('normalize(vViewPosition*basis)'))
      }
      if (ground.uniforms?.groundSun) {
        const expected = new Vector3(.3, 1, .8).normalize()
        ground.setSun(expected.clone().applyQuaternion(parent.quaternion))
        ground.update(camera)
        assert.ok(ground.uniforms.groundSun.value.distanceTo(expected) < 1e-6)
      }
      parent.scale.set(2, 1, 2)
      ground.update(camera)
      ground.update(camera)
      assert.equal(warn.mock.callCount(), start + 1)
      assert.match(warn.mock.calls[start].arguments[0], /positive uniform scale/)
    } finally { parent.scale.setScalar(2); ground.dispose() }
  }
  const mirrored = createSurfaces({ size: [.5,.5], layers: ['slabs'] })
  try {
    mirrored.group.scale.set(-1, 1, 1)
    mirrored.update(camera)
    mirrored.update(camera)
    assert.equal(warn.mock.callCount(), 5)
  } finally { mirrored.dispose() }
})

test('a manually supplied parent matrix also warns once for unequal or negative scale', t => {
  const warn = t.mock.method(console, 'warn', () => {})
  const camera = new PerspectiveCamera()
  for (const x of [3, -2]) {
    const ground = createSurfaces({ size: [.5, .5], layers: ['sand'] })
    const parent = new Group().add(ground.group), count = warn.mock.callCount()
    parent.matrixAutoUpdate = false
    try {
      parent.matrix.makeRotationY(1.3).scale(new Vector3(2, 2, 2))
      ground.update(camera)
      assert.equal(warn.mock.callCount(), count)
      parent.matrix.makeScale(x, 2, 2)
      ground.update(camera)
      ground.update(camera)
      assert.equal(warn.mock.callCount(), count + 1)
    } finally { ground.dispose() }
  }
})

test('litter LOD distances scale with a parent while the camera remains in patch units', () => {
  const g = createLitter({ size: [1, 1], bedType: 'autumn' })
  const camera = new PerspectiveCamera(), group = new Group()
  group.add(g.group, camera)
  const lod = g.group.children.find(o => o.isLOD)
  try {
    camera.position.copy(lod.position).y = 3
    for (const scale of [1, 2, .5]) {
      group.scale.setScalar(scale)
      group.updateMatrixWorld()
      g.update(camera)
      lod.update(camera)
      assert.equal(lod.getCurrentLevel(), 0)
      assert.ok(Math.abs(lod.levels[1].distance - 3.6*scale) < 1e-6)
    }
  } finally { g.dispose() }
})

test('moving and turning the parent preserves grass, detail budgets and the local sun', () => {
  for (const make of [createGround, createSurfaces]) {
    const sun = new Vector3(1, 0, 0)
    const ground = make({ size: [2,2], layers: ['ploughed', { surface: 'lawn', mask: x => +(x > 0) }],
      lawn: x => -x, textures: {}, weather: {}, sun, cell: .04 })
    const parent = new Group(), rig = new Group(), camera = new PerspectiveCamera()
    parent.add(ground.group, rig)
    rig.add(camera)
    camera.position.set(.5,.4,.3)
    const counts = () => {
      ground.update(camera)
      const result = []
      ground.group.traverseVisible(m => {
        if (m.isMesh) result.push(m.geometry.instanceCount ?? m.count ?? m.geometry.index.count)
      })
      return result
    }
    try {
      const before = counts()
      assert.ok(ground.group.getObjectByName('grounds-blades').children.length)
      const mesh = ground.mesh.geometry
      parent.position.set(1e4, 20, -1e4)
      parent.rotation.y = Math.PI / 2
      assert.deepEqual(counts(), before)
      assert.equal(ground.mesh.geometry, mesh)
      assert.ok(ground.uniforms.gSun.value.distanceTo(new Vector3(0,0,1)) < 1e-10)
      const shader = { ...ShaderLib.standard, uniforms: {} }
      ground.group.getObjectByName('grounds-blades').children[0].material.onBeforeCompile(shader)
      assert.ok(shader.vertexShader.includes('modelViewMatrix*vec4(root.xyz,1.)'))
      const bed = { ...ShaderLib.standard, uniforms: {} }
      ground.mesh.material.onBeforeCompile(bed)
      assert.ok(bed.fragmentShader.includes('mat3(modelViewMatrix)'))
    } finally { ground.dispose() }
  }
})

test('when automatic maps are missing the error names the explicit base URL', async t => {
  const failure = new Error('image could not be decoded')
  t.mock.method(TextureLoader.prototype, 'loadAsync', async () => { throw failure })
  await assert.rejects(loadTextures(), e => /loadTextures\(baseUrl\)/.test(e.message) && e.cause === failure)
  await assert.rejects(loadTextures('/missing'), e => e === failure)
})

test('a failed texture set frees successes before and after the rejection', async t => {
  const available = new Texture(), late = new Texture()
  const counts = [0, 0], failure = new Error('normal map missing')
  available.addEventListener('dispose', () => counts[0]++)
  late.addEventListener('dispose', () => counts[1]++)
  let finish
  const delayed = new Promise(resolve => { finish = resolve })
  t.mock.method(TextureLoader.prototype, 'loadAsync', async url => {
    if (url.endsWith('gravel-normal.webp')) throw failure
    return url.endsWith('lawn.webp') ? delayed : available
  })
  const load = loadTextures('/maps')
  await assert.rejects(load, error => error === failure)
  assert.deepEqual(counts, [1, 0])
  finish(late)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(counts, [1, 1])
})

test('loadTextures accepts a directory with or without a trailing slash', async t => {
  const load = t.mock.method(TextureLoader.prototype, 'loadAsync', async () => new Texture())
  for (const base of ['/maps', '/maps/', new URL('https://example.org/maps')]) {
    const maps = await loadTextures(base, 4)
    assert.deepEqual(load.mock.calls.slice(-3).map(c => c.arguments[0]),
      ['gravel', 'gravel-normal', 'lawn'].map(name => String(base).replace(/\/$/, '') + '/' + name + '.webp'))
    assert.equal(maps.gravelNormal.anisotropy, 4)
    maps.dispose()
  }
})

const base = { size: [6, 6], centre: [0, 0], cell: 0.1, bedHeight: 0.12, holeDepth: 0.5 }
function areas(g) {
  const p = g.attributes.position, s = g.attributes.groundState, ix = g.index, sum = [0, 0, 0, 0]
  for (let i = 0; i < ix.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => ix.getX(i + k)), kind = s.getX(a)
    const area = ((p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a))) / 2
    if (kind !== 2) assert(area > -1e-9, 'surface triangles face up')
    sum[kind] += area
  }
  return sum
}

test('shapes return signed distances', () => {
  const square = polygon([[-1, -1], [1, -1], [1, 1], [-1, 1]])
  assert.equal(square(0, 0), -1); assert.equal(square(3, 0), 2)
  assert(Math.abs(corridor([[0, 0], [0, 4]], 2)(3, 2) - 2) < 1e-12)
  assert(Math.abs(ellipse(0, 0, 2, 1)(2, 0)) < 1e-12)
  assert.throws(() => polygon([[0, 0], [1, 1]]))
})
test('lawn, bed and hole cut the surface without gaps', () => {
  const lawn = ellipse(-1, 0, 1.6, 2), bed = ellipse(-1, 0, 0.8, 1), hole = polygon([[1.23, -0.61], [2.31, -0.61], [2.31, 0.72], [1.23, 0.72]])
  const [path, turf, , soil] = areas(buildMesh({ ...base, grounds: createGrounds(), lawn, bed, hole }))
  assert(Math.abs(path + turf + soil - (36 - 1.08 * 1.33)) < 0.02)
  assert(Math.abs(turf + soil - Math.PI * 3.2) < 0.05); assert(Math.abs(soil - Math.PI * 0.8) < 0.03)
})
test('path vertices follow the height function', () => {
  const grounds = createGrounds({ paths: [{ points: [[0, -4], [0, 4]], width: 3 }] }), g = buildMesh({ ...base, grounds, lawn: polygon([[2, -3], [3, -3], [3, 3], [2, 3]]) }), p = g.attributes.position, s = g.attributes.groundState
  for (let i = 0; i < p.count; i += 7) { const y = grounds.at(p.getX(i), p.getZ(i)); if (s.getX(i) === 0) assert(Math.abs(p.getY(i) - y) < 1e-6); if (s.getX(i) === 1) assert(Math.abs(p.getY(i) - y - LAWN_HEIGHT) < 1e-6) }
})
test('walls close lawn edges and face the path', () => {
  const g = buildMesh({ ...base, grounds: createGrounds(), lawn: ellipse(0, 0, 1.5, 1.5) }), p = g.attributes.position, s = g.attributes.groundState, n = g.attributes.normal, ix = g.index; let length = 0
  for (let i = 0; i < ix.count; i += 3) { const [a, b, c] = [0, 1, 2].map(k => ix.getX(i + k)); if (s.getX(a) !== 2) continue
    const u = [p.getX(b) - p.getX(a), p.getY(b) - p.getY(a), p.getZ(b) - p.getZ(a)], v = [p.getX(c) - p.getX(a), p.getY(c) - p.getY(a), p.getZ(c) - p.getZ(a)]
    const f = [u[1] * v[2] - u[2] * v[1], 0, u[0] * v[1] - u[1] * v[0]]; assert(f[0] * n.getX(a) + f[2] * n.getZ(a) >= -1e-12, 'winding matches normal'); assert(n.getX(a) * p.getX(a) + n.getZ(a) * p.getZ(a) > 0, 'normal points to the path'); length += Math.hypot(f[0], f[2]) / 2 / LAWN_HEIGHT }
  assert(Math.abs(length - Math.PI * 3) < 0.05)
})
test('scatter is deterministic and bounded', () => {
  for (let i = -300; i < 300; i++) { const h = hash4(i, i * 7, 1); assert.deepEqual(h, hash4(i, i * 7, 1)); for (const v of h) assert(v >= 0 && v < 1); const s = stone(i, 3, 1); assert(s[2] >= 0 && s[2] < 0.0137) }
})
test('every lab site builds', () => { for (const site of Object.values(SITES)) { const { size, grounds = createGrounds(), lawn, bed, hole } = site(); const g = buildMesh({ ...base, size, cell: 0.2, grounds, lawn, bed, hole }); assert(g.index.count > 1000); assert(g.attributes.position.array.every(Number.isFinite)) } })
test('a ragged lawn edge stays within its limit and closes', () => {
  const round = ellipse(0, 0, 1.5, 1.5), rough = ragged(round, 0.05); let moved = 0
  for (let i = 0; i < 720; i++) { const a = i / 720 * Math.PI * 2, d = rough(Math.cos(a) * 1.5, Math.sin(a) * 1.5); assert(Math.abs(d) <= 0.05); moved = Math.max(moved, Math.abs(d)) }
  assert(moved > 0.02); assert.equal(rough(0, 0), round(0, 0)); assert.equal(ragged(round, 0), round)
  const [path, turf] = areas(buildMesh({ ...base, grounds: createGrounds(), lawn: rough })); assert(Math.abs(path + turf - 36) < 1e-6)
})
test('sod is marked at the top of a lawn edge only', () => {
  const g = buildMesh({ ...base, grounds: createGrounds(), lawn: ellipse(0, 0, 1.5, 1.5) }), p = g.attributes.position, s = g.attributes.groundState
  for (let i = 0; i < p.count; i++) if (s.getX(i) === 2) assert.equal(s.getZ(i), p.getY(i) > 0.02 ? 1 : 0)
})
