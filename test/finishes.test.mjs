// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { DirectionalLight, HemisphereLight, NoColorSpace, PerspectiveCamera, PointLight } from 'three'
import { bakeLayer } from '../src/surfaces/bake.js'
import { createGroundDepth, createSurfaceMaterial, createSurfaces, getSurface } from '../src/index.js'
import { shrinkage } from '../src/surfaces/earth-clay.js'
import { forestRoots } from '../src/outcrops.js'
import { readLayers } from '../src/material.js'
import { setLitterRange } from '../src/weather.js'
import { livingShots, livingScene } from '../examples/compare-nodes/living.js'
import * as standard from '../src/index.js'
import * as nodes from '../src/nodes/index.js'
import { build } from './nodes/build.mjs'

const names = ['forestFloor', 'cobbles', 'romanMosaic', 'crackedClay', 'snow']
const renderSource = material => {
  const sh = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\nvoid main() {\n#include <normal_fragment_maps>\n}' }
  material.onBeforeCompile(sh)
  return sh
}

test('bed fields are frozen at construction and setters do not move the supporting surface', () => {
  for (const name of names) {
    let calls = 0
    const wear = x => { calls++; return x < 0 ? 1 : 0 }
    const g = createSurfaces({ size: [.84, .56], layers: [name], weather: null, wear, looseness: .7 })
    try {
      const field = g.uniforms.gMap.value.image
      assert.ok(field.data instanceof Float32Array)
      assert.equal(field.data[3], 1)
      assert.equal(field.data.at(-1), 0)
      const upload = renderSource(g.mesh.material).uniforms.gMap.value.image.data
      assert.ok(upload instanceof Uint8Array)
      assert.equal(upload[3], 255)
      assert.equal(upload.at(-1), 0)
      const n = calls, out = { normal: [0, 0, 0] }
      const x = -.21, z = .08
      const y = (getSurface(name).swell?.(x, z) ?? 0) + getSurface(name).settle(1, .7)
      assert.ok(Math.abs(g.at(x, z) - y) < 1e-6, name)
      const camera = new PerspectiveCamera()
      for (const level of ['medium', 'low', 'high']) {
        g.setWear(.09)
        g.setQuality(level)
        g.setWetness(.6)
        g.update(camera)
        const previous = out.normal, saved = [...previous]
        assert.equal(g.surfaceAt(x, z, out), out)
        assert.notEqual(out.normal, previous)
        assert.deepEqual(previous, saved)
        assert.ok(out.normal.every(Number.isFinite))
        assert.ok(Math.abs(out.height - y) < 1e-6)
      }
      assert.equal(calls, n, name)
      assert.equal(g.uniforms.gMap.value.image, field)
    } finally { g.dispose() }
  }
})

test('the default history rotates with the layer and explicit fields override it', () => {
  const base = { size: [1.4, 1.4] }
  const a = createSurfaceMaterial({ ...base, layers: ['cobbles'] })
  const b = createSurfaceMaterial({ ...base, layers: [{ surface: 'cobbles', angle: Math.PI / 2 }] })
  const c = createSurfaceMaterial({ ...base, layers: ['cobbles'], wear: .27, looseness: .35 })
  try {
    let lo = 1, hi = 0
    for (let i = -10; i <= 10; i++) for (let j = -12; j <= 12; j++) {
      const x = i * .06, z = j * .05
      for (const k of [0, 3]) {
        assert.ok(Math.abs(a.info.sample(x, z, k) - b.info.sample(-z, x, k)) < 1e-6)
      }
      lo = Math.min(lo, a.info.get(x, z, 3))
      hi = Math.max(hi, a.info.get(x, z, 3))
      assert.equal(c.info.get(x, z, 3), .5)
      assert.ok(Math.abs(c.info.get(x, z, 0) - .35) < 1e-6)
    }
    assert.ok(hi - lo > .6)
    assert.equal(c.uniforms.gWearAll.value, .27)
  } finally { a.dispose(); b.dispose(); c.dispose() }
})

test('root forks continue across patches, taper at the tips and use the capped local map', () => {
  const [l] = readLayers(['forestFloor'])
  const a = forestRoots([2.4, 2], [-.3, 0], l), b = forestRoots([2.4, 2], [.4, .11], l)
  const out = []
  let raised = 0
  for (let i = -24; i <= 28; i++) for (let j = -29; j <= 30; j++) {
    const x = i * .027, z = j * .027
    const h = a(x, z, out)
    assert.deepEqual(h, b(x, z))
    if (h[2] > .01) {
      raised++
      assert.equal(h, out)
      assert.ok(h[2] < .15)
    }
  }
  assert.ok(raised > 50)
  assert.equal(forestRoots([80, 20], [0, 0], l), null)
})

test('the forest default keeps whole curved pieces and respects explicit outcrops and weather', () => {
  const options = { layers: ['forestFloor'], size: [1.2, 1.2] }
  const forest = createSurfaces(options)
  const bare = createSurfaces({ ...options, weather: null })
  const custom = createSurfaces({ ...options, outcrops: [] })
  try {
    assert.ok(forest.uniforms.gBake0.value.userData.forestRoots)
    assert.equal(forest.uniforms.gCaps, undefined)
    assert.ok(forest.uniforms.gBake0.value.image.data.some((v, k) => k % 4 === 2 && v > 32))
    assert.ok(forest.uniforms.gNeedles.value.isDataTexture)
    assert.equal(bare.uniforms.gDeposit, undefined)
    assert.equal(custom.uniforms.gCaps, undefined)
    assert.equal(bare.uniforms.gCaps, undefined)
    const raised = forest.group.getObjectByName('grounds-moss')
    assert.ok(raised?.isInstancedMesh)
    const shoot = forest.group.getObjectsByProperty('name', 'grounds-moss').find(m => m.geometry.index)
    const { normal } = shoot.geometry.attributes
    assert.equal(shoot.geometry.index.count, 60 * 3)
    assert.equal(normal.count, 20 * 5)
    for (let i = 0; i < normal.count; i++) assert.ok(normal.getY(i) > 0)
    const litter = forest.group.getObjectByName('grounds-litter').geometry
    const ends = litter.userData.pieceEnds
    assert.ok(ends.length > 3)
    assert.equal(ends.at(-1), litter.index.count)
    setLitterRange(litter, ends[3] - 1)
    assert.equal(litter.drawRange.count, ends[2])
    const data = forest.uniforms.gMap.value.image.data
    const before = data.slice()
    forest.setContacts([])
    assert.deepEqual(data, before)
  } finally { forest.dispose(); bare.dispose(); custom.dispose() }
})

test('forest needle tips get pixel coverage in a single pass, separate from opaque shoots', () => {
  const camera = new PerspectiveCamera()
  for (const api of [standard, nodes]) {
    const g = api.createSurfaces({ layers: ['forestFloor'], size: [1, 1] })
    try {
      const mesh = g.group.getObjectByName('grounds-litter')
      assert.ok(mesh.material.transparent && mesh.material.forceSinglePass)
      assert.equal(g.group.getObjectByName('grounds-moss').material.transparent, false)
      const { uv, fibreAxis } = mesh.geometry.attributes
      const i = fibreAxis.array.findIndex((v, k) => k % 3 === 0 && v !== 0) / 3
      assert.ok(i >= 0)
      for (let j = i; j <= i + 4; j += 2) {
        assert.ok(uv.getY(j) < 0 && uv.getY(j) === -uv.getY(j + 1))
        assert.equal(fibreAxis.getY(j), fibreAxis.getY(j + 1))
      }
      assert.ok(uv.getY(i + 5) < .01 * uv.getY(i + 1))
      if (api === standard) {
        const { fibrePixel } = renderSource(mesh.material).uniforms
        mesh.onBeforeRender({ getCurrentViewport: v => v.set(0, 0, 1920, 1080) }, null, camera)
        const half = 1 / (1080 * camera.projectionMatrix.elements[5])
        assert.equal(fibrePixel.value, half)
        mesh.onBeforeRender({ getRenderTarget: () => ({ viewport: { w: 540 } }) }, null, camera)
        assert.equal(fibrePixel.value, 2 * half)
      } else for (const backend of ['webgl', 'webgpu']) {
        const { vertex, fragment } = build(mesh, backend)
        // A conditional write can be overwritten by a later position initialiser.
        assert.ok(vertex.lastIndexOf('positionLocal = ( positionLocal +') > vertex.lastIndexOf('positionLocal = position;'))
        assert.match(fragment, /min\( ground_fibreEdges,/)
        assert.match(fragment, /DiffuseColor\.w = .*DiffuseColor\.w \* max\(/)
      }
    } finally { g.dispose() }
  }
})

test('a depth page and the public paving use exactly one shared course layout', () => {
  const g = createSurfaces({ layers: ['cobbles', { surface: 'slabs', mask: () => .5 }], size: [.6, .6] })
  const d = createGroundDepth(g)
  const renderer = { getRenderTarget() {}, setRenderTarget() {}, getActiveCubeFace() {}, getActiveMipmapLevel() {},
    compile(quad) { this.source = quad.material.fragmentShader } }
  try {
    d.prepare(renderer)
    for (const code of [renderer.source, renderSource(g.mesh.material).fragmentShader]) {
      assert.equal(code.match(/float course\(/g)?.length, 1)
      assert.equal(code.match(/void cobblesSurface\(/g)?.length, 1)
      assert.doesNotMatch(code, /#define cobblesSurface/)
      assert.match(code, /cobblesSurface\(R\*p\/frame.z/)
    }
  } finally { d.dispose(); g.dispose() }
})

test('the forest atlas filters linear pigment without converting width, lift or grooves', () => {
  const [layer] = readLayers(['forestFloor'])
  layer.surface = { ...layer.surface, paint: x => ({ rgb: 0x806040, gain: .5625, depth: x > 0 ? -.003 : -.002 }) }
  const map = bakeLayer(layer, [.009, .003], [0, 0], x => x < 0 ? [1, .025, .064, .0011] : [0, 0, 0, 0])
  try {
    assert.equal(map.colorSpace, NoColorSpace)
    const [intensity, offset, rise, groove] = map.image.data
    assert.ok(Math.abs(intensity / 255 - (96 / 255) ** 2) <= .5 / 255)
    assert.deepEqual([offset, rise, groove], [148, 102, 102])
    // The bare soil keeps its full one-millimetre slope.
    const units = 255 / layer.surface.relief
    assert.equal(map.image.data[11] - map.image.data[7], Math.round(.003 * units) - Math.round(.002 * units))
  } finally { map.dispose() }
})

test('the forest root collar has no row of false slopes under a wet film', () => {
  const [layer] = readLayers(['forestFloor'])
  const roots = forestRoots([4, 4], [0, 0], layer)
  // The oblique root in the close view. Follow the same one-texel
  // differences used by readBake, before the slope clamp hides peaks.
  const size = [.12, .126]
  const map = bakeLayer(layer, size, [-.084, -.064], roots)
  try {
    const { data, width, height } = map.image
    const lift = i => data[i + 2] * .16 / 255
    let crossings = 0, steep = 0
    for (let z = 0; z < height - 1; z++) for (let x = 0; x < width - 1; x++) {
      const i = 4 * (z * width + x)
      for (const j of [i + 4, i + 4 * width]) {
        const low = Math.min(lift(i), lift(j)), high = Math.max(lift(i), lift(j))
        if (low >= .003 || high <= .003 || high > .009) continue
        crossings++
        const delta = Math.abs(data[i + 3] - data[j + 3]) / 255 * layer.surface.relief
        if (delta > .4 * size[0] / width) steep++
      }
    }
    assert.ok(crossings > 75)
    assert.equal(steep, 0, `${steep} steep steps in ${crossings} root crossings`)
  } finally { map.dispose() }
})

test('forest roots share the woodland texture in both the depth page and the screen pass', () => {
  const options = { layers: ['forestFloor'], size: [.6, .6] }
  const g = createSurfaces(options)
  const depth = createGroundDepth(g)
  const renderer = { getRenderTarget() {}, setRenderTarget() {}, getActiveCubeFace() {}, getActiveMipmapLevel() {},
    compile(quad) { this.source = quad.material.fragmentShader } }
  try {
    depth.prepare(renderer)
    for (const code of [renderer.source, renderSource(g.mesh.material).fragmentShader]) {
      assert.match(code, /#define FOREST_ROOTS/)
      assert.match(code, /lift=\.16\*bakedPixel\.b/)
      assert.doesNotMatch(code, /texture2D\(gCaps/)
    }
  } finally { depth.dispose(); g.dispose() }
  const ground = nodes.createSurfaces(options)
  const relief = nodes.createGroundDepth(ground)
  try {
    for (const backend of ['webgl', 'webgpu']) {
      const inputs = build(ground.mesh, backend).builder.uniforms.fragment
      const maps = new Set(inputs.filter(u => u.node.value?.isTexture).map(u => u.node.value))
      assert.ok(maps.has(ground.uniforms.gBake0.value))
      assert.ok(maps.size <= 15, backend)
    }
  } finally { relief.dispose(); ground.dispose() }
})

test('a detached clay skin stays aligned after a quarter turn and a change of scale', () => {
  const make = scale => createSurfaces({ layers: [{ surface: 'crackedClay', angle: scale === 1 ? 0 : Math.PI / 2, scale }],
    size: [2 * scale, 2 * scale], cell: .02 * scale, wear: .24, looseness: .51 })
  const a = make(1), b = make(1.5)
  try {
    const u = a.group.children[1].geometry.attributes.position
    const v = b.group.children[1].geometry.attributes.position
    assert.ok(u.count > 30)
    assert.equal(v.count, u.count)
    for (let i = 0; i < u.count; i++) {
      assert.ok(Math.abs(v.getX(i) + 1.5 * u.getZ(i)) < 1e-6)
      assert.ok(Math.abs(v.getZ(i) - 1.5 * u.getX(i)) < 1e-6)
    }
    assert.doesNotMatch(shrinkage, /jointLight|oldShade|clayOpening|gWear/)
  } finally { a.dispose(); b.dispose() }
})

test('clay reserves indexed faces and their shadows before distributing the remaining detail', () => {
  const surface = { ...getSurface('crackedClay'), bakeLimit: 64 }
  const camera = new PerspectiveCamera()
  camera.position.set(-.445, .22, .037)
  for (const [size, scale] of [[[14, 6], 1], [[4, 4], .125], [[1, 1], .01]]) {
    const g = createSurfaces({ size, layers: [{ surface, scale }] })
    try {
      g.update(camera)
      let total = 0, skins = 0
      g.group.traverseVisible(m => {
        if (!m.geometry) return
        const geo = m.geometry
        const n = m.isInstancedMesh ? m.count : geo.instanceCount ?? 1
        total += Math.min(geo.drawRange.count, geo.index?.count ?? geo.attributes.position.count) / 3 *
          n * (m.castShadow ? 2 : 1)
        if (m.parent === g.group && m !== g.mesh && geo.index) skins++
      })
      assert.ok(total > 0 && total <= 495000, String(total))
      assert.equal(skins, scale === .01 ? 0 : 1)
      assert.equal(renderSource(g.mesh.material).fragmentShader.includes('#define EARTH_CONTACT'), skins > 0)
      assert.ok(Number.isFinite(g.surfaceAt(.02, -.03).height))
    } finally { g.dispose() }
  }
})

test('infinite transforms fail before iterating the local forest or clay sites', () => {
  assert.throws(() => readLayers([{ surface: 'crackedClay', scale: Infinity }]), /scale/)
  assert.throws(() => createSurfaces({ layers: ['forestFloor'], centre: [Infinity, 0] }), /finite/)
  assert.throws(() => createSurfaces({ layers: ['crackedClay'], cell: Infinity }), /cell/)
})

test('an existing snow mesh can supply pressure without a new sampler or a second displacement', () => {
  const m = createSurfaceMaterial({ layers: ['snow'], state: true, wear: 0 })
  try {
    const { vertexShader, fragmentShader } = renderSource(m.material)
    assert.match(vertexShader, /attribute vec4 groundState;/)
    assert.match(vertexShader, /gWp = \(modelMatrix\*q\).xyz;/)
    assert.match(fragmentShader, /mat3 basis = mat3\(viewMatrix\)/)
    assert.doesNotMatch(vertexShader, /transformed\.y[\s+*-]*=/)
    assert.match(fragmentShader, /pressure=clamp\(gState.y/)
    assert.equal(getSurface('snow').depth(0, 0), 0)
    assert.equal(m.uniforms.gWearAll.value, 0)
    assert.deepEqual(Object.keys(m.uniforms).filter(k => m.uniforms[k].value?.isTexture).sort(),
      ['gMap', 'gMineral', 'gNoise'])
  } finally { m.dispose() }
})

test('hardware finish checks hold registration fixed and change only moisture', async () => {
  for (const name of names) {
    const shot = livingShots.find(s => s.id === 'finish-' + name)
    assert.ok(shot.finish)
    const sample = { ...shot, size: .6 }
    const dry = await livingScene(standard, null, null, sample, false, 'Close')
    const wet = await livingScene(standard, null, null, sample, true, 'Close')
    try {
      const mesh = run => run.scene.getObjectByName('grounds-surface')
      assert.equal(renderSource(mesh(dry).material).uniforms.gWet.value, 0)
      assert.equal(renderSource(mesh(wet).material).uniforms.gWet.value, shot.wet)
      assert.ok(dry.camera.matrixWorld.equals(wet.camera.matrixWorld))
      assert.deepEqual(mesh(dry).geometry.attributes.position.array, mesh(wet).geometry.attributes.position.array)
    } finally { dry.dispose(); wet.dispose() }
  }
})

for (const backend of ['webgl', 'webgpu']) test(backend + ' snow adds a gated flash under a single sun independently of joint shading', () => {
  const g = nodes.createSurfaces({ size: [.6, .6], layers: ['snow'], living: false })
  const sky = new HemisphereLight(), sun = new DirectionalLight()
  const shader = sceneLights => build(g.mesh, backend, null, false, null, { sceneLights }).fragment
  const flashes = source => source.split('\n').filter(l => /^\s*directSpecular\s*=/.test(l) && /0\.94\b/.test(l)).length
  try {
    for (const level of ['high', 'medium', 'low']) {
      g.setQuality(level)
      const lit = shader([sky, sun])
      assert.equal(flashes(lit), level === 'low' ? 0 : 1)
      if (level !== 'low') {
        assert.ok(lit.includes('0.9995') && lit.includes('0.33333'))
        assert.ok(lit.includes('627.0'))
      }
    }
    g.setQuality('high')
    for (const lights of [[sky], [sun, new DirectionalLight()], [sun, new PointLight()]]) {
      const mixed = shader(lights)
      assert.equal(flashes(mixed), 0)
      assert.ok(!mixed.includes('627.0'))
    }
  } finally { g.dispose() }
})

test('woodland gaps leave exposed soil and clusters of needles between raised pads', () => {
  const bed = createSurfaces({ size: [3, 2], layers: ['forestFloor'], quality: 'low' })
  try {
    const field = standard.readField(bed.uniforms.gDeposit.value)
    let moss = 0, soil = 0, clean = 0, litter = 0
    for (let i = 0; i < field.length; i += 4) {
      if (field[i] > .36) moss++
      if (field[i] < .17) {
        soil++
        if (field[i + 2] < .16) clean++
        if (field[i + 2] > .37) litter++
      }
    }
    const cells = field.length / 4
    assert.ok(moss > .22 * cells && moss < .54 * cells)
    assert.ok(soil > .33 * cells && clean > .09 * cells && litter > .1 * cells)
    const needles = bed.uniforms.gNeedles.value
    let cover = 0
    for (let i = 3; i < needles.image.data.length; i += 4) cover += needles.image.data[i]
    cover /= 255 * needles.image.width * needles.image.height
    assert.ok(cover > .19 && cover < .38)
    assert.ok(needles.generateMipmaps)
  } finally { bed.dispose() }
})

test('snow forms a smooth depression, a rounded shoulder and drifts independent of compression', () => {
  const powder = getSurface('snow')
  const shoulder = powder.settle(0, .37) - powder.settle(.2, .37)
  assert.ok(shoulder > 0 && shoulder < .002)
  assert.ok(powder.settle(.5, .37) - powder.settle(.7, .37) > shoulder * 10)
  assert.ok(powder.settle(1, .37) < -.05)
  const base = { layers: ['snow'], size: [2, 2], looseness: .37 }
  const fresh = createSurfaces({ ...base, wear: 0 }), used = createSurfaces(base)
  try {
    let deepest = 0, spread = 0, min = Infinity, max = -Infinity
    for (let i = -48; i <= 48; i++) {
      const z = i * .02, h = fresh.at(0, z), compression = h - used.at(0, z)
      assert.ok(Math.abs(h - powder.swell(0, z)) < 1e-6)
      deepest = Math.max(deepest, compression)
      spread += +(compression > .04)
      min = Math.min(min, h)
      max = Math.max(max, h)
    }
    assert.ok(max - min > .05 && deepest > .047)
    assert.ok(spread > 6 && spread < 38)
  } finally { used.dispose(); fresh.dispose() }
})

for (const api of [standard, nodes]) test('high snow detail follows its bed and releases each shared resource once', () => {
  const g = api.createSurfaces({ size: [.76, .54], quality: 'low', layers: ['snow'] })
  const camera = new PerspectiveCamera()
  camera.position.set(0, .21, 0)
  assert.equal(g.group.getObjectByName('grounds-crystals'), undefined)
  const released = new Map()
  try {
    g.setQuality('high')
    g.update(camera)
    const detail = g.group.getObjectByName('grounds-crystals')
    assert.ok(detail.visible)
    const assets = new Set([g.uniforms.gMineral.value])
    for (const mesh of detail.children) {
      assets.add(mesh)
      assets.add(mesh.geometry)
      assets.add(mesh.material)
      assert.equal(!!mesh.material.isNodeMaterial, api === nodes)
      assert.ok(mesh.count > 0)
      for (let i = 0; i < mesh.count; i++) {
        const data = mesh.instanceMatrix.array, at = i * 16
        assert.ok(Math.abs(data[at + 12]) <= .38 && Math.abs(data[at + 14]) <= .27)
      }
    }
    assert.equal(assets.size, 8)
    for (const asset of assets) asset.addEventListener('dispose', () => released.set(asset, (released.get(asset) ?? 0) + 1))
    const versions = () => detail.children.map(m => m.instanceMatrix.version)
    const initial = versions()
    g.update(camera)
    assert.deepEqual(versions(), initial)
    g.setWear(0)
    g.update(camera)
    assert.notDeepEqual(versions(), initial)
    for (const level of ['medium', 'low', 'high']) {
      g.setQuality(level)
      g.update(camera)
      assert.equal(detail.visible, level === 'high')
      assert.equal(g.group.getObjectByName(detail.name), detail)
    }
    camera.position.y = 1.65
    g.update(camera)
    assert.equal(detail.visible, false)
  } finally { g.dispose(); g.dispose() }
  assert.equal(released.size, 8)
  for (const times of released.values()) assert.equal(times, 1)
})
