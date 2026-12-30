// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import * as fields from 'groundsjs'
import { ShaderLib, DataUtils, FloatType, HalfFloatType, LinearFilter, Matrix4, NearestFilter, UnsignedByteType, Vector3 } from 'three'
import { createGround } from '../src/ground.js'
import { corridor, createGrounds, createSurfaceMaterial, createSurfaces, getSurface, maskOf, polygon, registerSurface, splash, surfaceNames } from '../src/index.js'

test('foot queries retain independent normals while reusing the result object', t => {
  for (const options of [{}, { weather: { snow: .4 } }, { imprints: true }]) {
    const ground = createSurfaces({ ...options, size: [1, 1], cell: .04,
      grounds: createGrounds({ height: (x, z) => .4*x*x + .1*z }),
      layers: ['sand', { surface: 'slabs', mask: x => .5 + x, angle: .7, scale: .8 }] })
    try {
      const map = ground.layers.map = t.mock.fn(Array.prototype.map)
      const normal = [0, 0, 0], out = { normal }
      for (const x of [-.24, 0, .24]) {
        const previous = out.normal, saved = [...previous]
        const hit = ground.surfaceAt(x, .12, out)
        const copy = ground.surfaceAt(x, .12)
        assert.equal(hit, out)
        assert.notEqual(hit.normal, previous)
        assert.deepEqual(previous, saved)
        assert.deepEqual(hit, copy)
        assert.notEqual(copy.normal, normal)
      }
      assert.equal(map.mock.callCount(), 0, 'no per-sample layer arrays')
    } finally { ground.dispose() }
  }
})

function compiledFields(material) {
  const shader = { ...ShaderLib.standard, uniforms: {} }
  material.onBeforeCompile(shader)
  return shader.uniforms
}

test('public fields retain writable Float32 images and update the packed shader inputs', () => {
  const m = createSurfaceMaterial({
    size: [.2, .2], layers: ['sand', { surface: 'slabs', mask: () => .41235 }],
    damp: .31721, weather: { snow: .3 }, tracks: [{ points: [[-1, 0], [1, 0]] }],
    caps: Object.assign(() => [.1, 0, 0, .00345], { box: [0, 0, .01, .01] }),
    cover: { near: 1, far: 3, colour(x, z, out) { out[1] = .00321 } },
  })
  const g = createGround({ size: [.2, .2], textures: {}, lawn: () => -2.5467, quality: 'low' })
  try {
    const gpu = compiledFields(m.material)
    for (const key of ['gMap', 'gMask', 'gWeather', 'gCaps', 'gDeposit', 'gCover', 'gTrack']) {
      const field = m.uniforms[key].value
      assert.ok(field.image.data instanceof Float32Array, key)
      assert.equal(field.type, FloatType, key)
      const version = gpu[key].value.version
      const data = field.image.data
      data[0] = .71234
      field.needsUpdate = true
      assert.ok(gpu[key].value.version > version, key)
      assert.equal(data[0], Math.fround(.71234), key)
      assert.ok(Math.abs(fields.readField(gpu[key].value)[0] - data[0]) <= .5 / 255, key)
      assert.deepEqual(fields.readField(field), fields.readField(gpu[key].value), key)
    }
    assert.equal(m.info.texture, m.uniforms.gMap.value)
    assert.equal(m.info.get(-1, -1, 0), Math.fround(.71234))
    assert.equal(m.info.texture.image.data[1], Math.fround(.31721))
    assert.equal(m.uniforms.gCover.value.image.data[1], Math.fround(.00321))
    assert.equal(g.uniforms.gMap.value.image.data[3], Math.fround(-2.5467))
    const before = gpu.gCover.value
    m.setCover({ near: 0, far: 2, colour(x, z, out) { out[1] = .006 } })
    assert.notEqual(gpu.gCover.value, before)
    assert.equal(gpu.gCover.value.type, HalfFloatType)
  } finally { m.dispose(); g.dispose() }
})

test('dark planting retains linear detail and signed lawn distances stay bounded', t => {
  const warn = t.mock.method(console, 'warn', () => {})
  const g = createGround({
    size: [.2,.2], textures: {}, lawn: () => -1e6,
    cover: { near: 2, far: 6, colour(x,z,out) {
      out[0] = .004; out[1] = .008; out[2] = .002; out[3] = 1
    } },
  })
  try {
    assert.equal(warn.mock.callCount(), 0)
    const cover = compiledFields(g.mesh.material).gCover.value
    assert.equal(cover.type, HalfFloatType)
    const values = fields.readField(cover)
    for (let i=0; i<3; i++) assert.ok(Math.abs(values[i] - [.004,.008,.002][i]) < .000008)
    assert.equal(fields.readField(g.uniforms.gMap.value)[3], -9)
  } finally { g.dispose() }
})

test('readField gives a float snapshot of byte, half and unfiltered floats', () => {
  const m = createSurfaceMaterial({
    size: [.2, .2], layers: ['sand'], damp: .317, weather: { snow: .3 },
    tracks: [{ points: [[-1, 0], [1, 0]] }],
  })
  try {
    for (const map of [m.info, m.deposit, m.track]) {
      const t = map.texture
      const samples = fields.readField(t)
      assert.ok(samples instanceof Float32Array)
      assert.ok(Math.abs(samples[1] - map.get(-1, -1, 1)) <= .5 / 255)
      assert.notEqual(samples.buffer, t.image.data.buffer)
      samples[1] = -100
      assert.equal(fields.readField(t, samples), samples)
      assert.notEqual(samples[1], -100)
    }
    assert.throws(() => fields.readField(m.info.texture, new Float32Array(2)), RangeError)
    assert.throws(() => fields.readField(null), TypeError)
  } finally { m.dispose() }
})

test('direct custom track lookups keep bilinear filtering on float32 fields', () => {
  const surface = { ...getSurface('sand'), name: 'trackRead',
    glsl: `void trackReadSurface(vec2 p, inout Surface s){
      s.colour=texture2D(gTrack, p).rgb;
      s.ao=texture(gTrack, clamp((p-gBox.xy)/gBox.zw,vec2(0.),vec2(1.))).r;
    }` }
  const m = createSurfaceMaterial({ size: [1,1], layers: [{ surface }],
    tracks: [{ points: [[-1,0],[1,0]] }] })
  try {
    const shader = { ...ShaderLib.standard, uniforms: {} }
    m.material.onBeforeCompile(shader)
    assert.ok(shader.fragmentShader.includes('s.colour=linearField(gTrack, p)'))
    assert.ok(shader.fragmentShader.includes('s.ao=linearField(gTrack, clamp('))
  } finally { m.dispose() }
})

test('field uploads keep CPU samples precise and never filter float32', () => {
  const mask = x => x < 0 ? .12345 : .45678
  const m = createSurfaceMaterial({
    size: [.2, .1], layers: ['slabs', { surface: 'sand', mask }], weather: { snow: .5 },
    tracks: [{ points: [[-1, 0], [300, 0]] }], damp: .79231,
    caps: Object.assign(() => [.1, 0, 0, .00345], { box: [0, 0, .01, .01] }),
    cover: { near: 1, far: 3, colour(x, z, out) { out[1] = .41 } },
  })
  const ground = createGround({ size: [.2, .2], textures: {}, lawn: () => -2.54, quality: 'low' })
  try {
    const gpu = compiledFields(m.material), lawn = compiledFields(ground.mesh.material).gMap.value
    const tex = key => gpu[key].value
    for (const key of ['gMap', 'gMask', 'gWeather']) {
      assert.equal(tex(key).type, UnsignedByteType, key)
      assert.equal(tex(key).magFilter, LinearFilter)
    }
    for (const t of [tex('gCaps'), tex('gDeposit'), tex('gCover'), lawn]) {
      assert.equal(t.type, HalfFloatType)
      assert.equal(t.minFilter, LinearFilter)
    }
    assert.ok(Math.abs(DataUtils.fromHalfFloat(tex('gCaps').image.data[3]) - .00345) < .000003)
    assert.ok(Math.abs(DataUtils.fromHalfFloat(lawn.image.data[3]) + 2.54) < .002)
    assert.equal(tex('gTrack').type, FloatType)
    assert.equal(tex('gTrack').minFilter, NearestFilter)
    assert.equal(tex('gTrack').magFilter, NearestFilter)
    assert.equal(m.mask.sample(0, 0, 0), (Math.fround(mask(-1)) + Math.fround(mask(1))) / 2)
    assert.equal(m.info.get(0, 0, 1), Math.fround(.79231))
    const version = tex('gMap').version
    m.setContacts([{ shade: () => .62171 }])
    assert.ok(tex('gMap').version > version)
    assert.equal(m.info.get(0, 0, 2), Math.fround(.62171))
    assert.ok(Math.abs(tex('gMap').image.data[2] / 255 - .62171) <= .5 / 255)
  } finally { m.dispose(); ground.dispose() }
})

const TREADMARKS = ['stone', 'asphalt', 'earth', 'grass', 'leaves', 'mud', 'snow']
test('every surface follows the common description', () => {
  assert.deepEqual(surfaceNames(), ['gravel', 'cartTrack', 'lawn', 'bed', 'slabs', 'cobbles', 'planks', 'floorboards', 'parquet', 'treadPlate', 'asphalt', 'rammedEarth', 'sand', 'tilth', 'snow', 'wildCobbles', 'aggregate', 'oldConcrete', 'roadSlabs', 'pavers', 'clinker', 'polygonSlabs', 'terrazzo', 'largeTerrazzo', 'roadAsphalt', 'ballast', 'pebbles', 'desert', 'volcanic', 'forestFloor', 'forestTrack', 'ploughed', 'sown', 'crackedClay', 'slush', 'ruttedIce',
    'curledMud', 'washedSilt', 'ironMud', 'churnedLoam', 'duneTrail', 'slateScree', 'windCrust', 'honeycombRock', 'rainPits', 'lavaRafts', 'ashStripes', 'saltPan', 'wadiGravel', 'clayRills', 'hotEarth', 'dryingPool', 'puddleIce', 'zebraCrossing', 'tramJunction', 'brokenAsphalt', 'encaustic', 'romanMosaic'])
  for (const name of surfaceNames()) {
    const s = getSurface(name); assert.equal(s.name, name); assert(s.title && s.family && s.step.kind); assert(TREADMARKS.includes(s.step.material), name)
    for (let i = 0; i < 4000; i++) { const x = (i % 97 - 48) * 0.031, z = (i % 61 - 30) * 0.043, d = s.depth(x, z); assert(d <= 1e-12 && d >= -(s.relief ?? 0) - 1e-9, `${name} ${d}`); assert.equal(d, s.depth(x, z)); if (s.swell) assert(Math.abs(s.swell(x, z)) < 0.05) }
  }
})
test('layer-space rays, sun and depth follow the same frame as the surface', () => {
  for (const [surface, probe] of [['puddleIce', 'refract(-gV,'], ['pebbles', 'dot(s.slope,gSunL.xz)'],
    ['aggregate', 'run*gSunL.xz']]) {
    const m = createSurfaceMaterial({ layers: [{surface, angle: 1, scale: 2}], size: [.5,.5], weather: { growth: 'joints' } })
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <common>\n#include <normal_fragment_maps>' }
    try {
      m.material.onBeforeCompile(shader)
      assert.ok(shader.fragmentShader.includes(probe), surface)
      assert.ok(shader.fragmentShader.replace(/\s/g,'').includes('t.depth*=frame.z;'))
    } finally { m.dispose() }
  }
})

test('herringbone blocks tile the plane', () => {
  const { block } = getSurface('parquet'), cells = new Map()
  for (let i = -30; i < 30; i++) for (let j = -30; j < 30; j++) { const b = block((i + 0.5) * 0.09, (j + 0.5) * 0.09), k = `${b.along},${b.i},${b.j}`; cells.set(k, (cells.get(k) ?? 0) + 1); assert(b.along ? b.j === j && i >= b.i && i < b.i + 6 : b.i === i && j >= b.j && j < b.j + 6) }
  assert(Math.max(...cells.values()) === 6)
})
test('the registry rejects incomplete and repeated entries', () => {
  assert.throws(() => getSurface('lava')); assert.throws(() => registerSurface({ name: 'sand' })); assert.throws(() => registerSurface(getSurface('sand')))
  assert.throws(() => registerSurface({ name: 'cork', step: { kind: 'wood', material: 'stone', hard: true }, depth: () => 0, glsl: '' }))
})
test('blended ground reports height, step and wetness', () => {
  const sandy = maskOf(polygon([[0, -5], [5, -5], [5, 5], [0, 5]]), 0.4), g = createSurfaces({ layers: ['cobbles', { surface: 'sand', mask: sandy, angle: 0.5 }], size: [8, 8], cell: 0.2, damp: x => x < 0 ? 0.5 : 0 })
  assert.equal(g.surfaceAt(-2, 0).kind, 'stone'); assert.equal(g.surfaceAt(2, 0).kind, 'sand'); assert(g.surfaceAt(-2, 0).wet > 0.4); assert.equal(g.surfaceAt(9, 0), null); assert.equal(g.at(9, 0), null)
  assert.equal(g.at(-2, 0), 0); assert.notEqual(g.at(2, 0), 0)
  const p = g.mesh.geometry.attributes.position; for (let i = 0; i < p.count; i += 11) { const y = g.at(p.getX(i), p.getZ(i)); if (y !== null) assert(Math.abs(p.getY(i) - y) < 1e-6) }
  g.setWetness(1); assert(g.surfaceAt(2, 0).wet > 0.6); g.setWear(0.9); g.setQuality('low'); assert.equal(g.quality, 'low'); g.dispose()
})
test('surfaces sit on a wheel profile', () => {
  const grounds = createGrounds({ paths: [{ points: [[0, -4], [0, 4]] }] }), g = createSurfaces({ layers: ['rammedEarth'], grounds, size: [6, 6], cell: 0.2 })
  assert(Math.abs(g.at(0.7, 0) - grounds.at(0.7, 0)) < 0.02); g.dispose()
})
test('invalid layers are refused', () => {
  assert.throws(() => createSurfaces({ layers: [] })); assert.throws(() => createSurfaces({ layers: ['slabs', 'sand'] })); assert.throws(() => createSurfaces({ layers: ['gravel'] }), /loadTextures/)
  assert.throws(() => createSurfaceMaterial({ layers: ['slabs'], wear: () => 1 }), /size/); assert.throws(() => createSurfaces({ layers: [{ surface: 'bed', angle: 1 }] }))
  const m = createSurfaceMaterial({ layers: [{ surface: 'planks', angle: 1.5708 }] }); m.setQuality('medium'); assert.equal(m.quality, 'medium'); m.dispose()
})
test('splash drifts with the wind and ends within its reach', () => {
  const still = splash([[0, 0, 1]]), windy = splash([[0, 0, 1]], { wind: [1, 0] }), sum = (f, side) => { let s = 0; for (let i = 0; i < 40; i++) for (let j = -20; j < 20; j++) { const v = f(side * i * 0.1, j * 0.1); assert(v >= 0 && v <= 1); s += v } return s }
  assert(sum(windy, 1) > 1.6 * sum(windy, -1)); assert(still(0, 0) > 0.4); assert.equal(still(3, 0), 0); assert.throws(() => splash([])); assert.throws(() => splash([[0, 0, -1]]))
})
test('dust needs an extent once it varies', () => {
  assert.throws(() => createSurfaceMaterial({ layers: ['floorboards'], dust: () => 1 }), /size/)
  const m = createSurfaceMaterial({ layers: ['floorboards'], dust: x => x < 0 ? 1 : 0, wear: maskOf(corridor([[0, -2], [0, 2]], 1), 0.8), size: [4, 4] })
  assert.equal(m.mask.get(-1, 0, 3), 1); assert.equal(m.mask.get(1, 0, 3), 0); assert.equal(m.info.get(0, 0, 3), 1); m.dispose()
})
test('contacts and cover can follow later', () => {
  const g = createSurfaces({ layers: ['slabs'], size: [4, 4], cell: 0.5 })
  assert.throws(() => createSurfaceMaterial({ layers: ['slabs'] }).setContacts([]), /size/); assert.throws(() => g.setContacts([1])); assert.throws(() => g.setCover({ colour: () => {}, near: 3, far: 2 }))
  g.setCover({ near: 4, far: 9, colour(x, z, out) { out[1] = 0.5; out[3] = x > 0 ? 1 : 0 } }); assert.equal(g.uniforms.gCoverRange.value.y, 9); assert.equal(g.uniforms.gCover.value.image.data[3], 0); g.setCover(null); assert.equal(g.uniforms.gCover.value, null)
  const m = createSurfaceMaterial({ layers: ['slabs'], size: [4, 4] }); m.setContacts([(x, z) => Math.hypot(x, z) - 0.5, { shape: x => 2 - x, reach: 0.4 }, { shade: (x, z) => z < -1.5 ? 0.7 : 0 }])
  assert.equal(m.info.get(0, 0, 2), 1); assert(m.info.get(1, 0.5, 2) < 0.01); assert(m.info.get(1.95, 1, 2) > 0.9); assert(Math.abs(m.info.get(1, -1.8, 2) - 0.7) < 1e-6); m.dispose(); g.dispose()
})
test('wheel tracks follow the line of the way', () => {
  const tracks = [{ points: [[0, 5], [0, -5]], width: 3, gauge: 1.4, strength: 0.8 }], m = createSurfaceMaterial({ layers: ['rammedEarth'], tracks, size: [10, 14] })
  const at = (x, z) => [0, 1, 2, 3].map(c => m.track.get(x, z, c)), right = at(0.7, 1), left = at(-0.7, 1)
  assert(Math.abs(right[0] - 0.7) < 0.06 && Math.abs(left[0] + 0.7) < 0.06); assert(Math.abs(right[1] - 4) < 0.06); assert(right[2] > 0.75 && right[2] <= 0.8001); assert(Math.abs(right[3] - 0.7) < 1e-6); assert.equal(at(4, 0)[2], 0)
  const plain = createSurfaceMaterial({ layers: ['rammedEarth'], size: [10, 14] }); assert.equal(plain.track, null); assert.notEqual(m.material.customProgramCacheKey(), plain.material.customProgramCacheKey()); m.dispose(); plain.dispose()
  assert.throws(() => createSurfaceMaterial({ layers: ['rammedEarth'], tracks }), /size/)
  for (const bad of [[], [{ points: [[0, 0]] }], [{ points: [[0, 0], [0, 0]] }], [{ points: [[0, 0], [1, 0]], gauge: 5 }], [{ points: [[0, 0], [1, 0]], strength: 2 }]]) assert.throws(() => createSurfaceMaterial({ layers: ['sand'], tracks: bad, size: [4, 4] }))
})
test('a layer can carry its own tint', () => {
  const m = createSurfaceMaterial({ layers: [{ surface: 'rammedEarth', tint: [1.5, 1.4, 1.2] }] }); assert.deepEqual(m.layers[0].tint, [1.5, 1.4, 1.2]); m.dispose()
  assert.throws(() => createSurfaceMaterial({ layers: [{ surface: 'sand', tint: [1, -1, 1] }] }), /tint/)
})
test('dug soil carries clods only where it lies', () => {
  const dug = (x, z) => x > 0 ? 1 : 0, g = createSurfaces({ layers: ['rammedEarth', { surface: 'tilth', mask: dug }], size: [4, 4], cell: 0.1 }), clods = g.group.getObjectByName('grounds-clods')
  const m = new Matrix4(), at = new Vector3(); let n = 0
  for (const mesh of clods.children) for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); at.setFromMatrixPosition(m); assert(at.x > 0 && at.x < 2 && Math.abs(at.y - g.at(at.x, at.z)) < 0.02); n++ }
  assert(n > 1000 && n < 1700, `${n}`); assert.equal(g.surfaceAt(1, 0).kind, 'soil'); g.setQuality('low'); assert.equal(clods.visible, false); g.dispose()
})
