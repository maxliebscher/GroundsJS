// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { Mesh, NoColorSpace, PerspectiveCamera, SRGBColorSpace, Texture } from 'three'
import { bakeLayer } from '../src/surfaces/bake.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { campGround, createGrounds, createSurfaceMaterial, createSurfaces, getSurface, transition, groundPresets, surfaceNames } from '../src/index.js'

const decode = value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4

test('weather responds to shelter, wear and drainage and releases its map', () => {
  const weather = { edge: (x) => x, wear: (_, z) => +(z > 0), drainage: (x) => +(x < 0), litter: 1 }
  const m = createSurfaceMaterial({ layers: ['slabs'], size: [4, 4], weather })
  const map = m.uniforms.gWeather.value,
    f = m.climate.get
  assert.equal(f(1, 1, 1), 0)
  assert(f(1, -1, 1) > 0)
  assert(f(1, -1, 0) > f(-1, -1, 0))
  assert(f(0.1, -1, 2) > f(1, -1, 2))
  let freed = false
  map.addEventListener('dispose', () => {
    freed = true
  })
  m.dispose()
  assert(freed)
  const g = createSurfaces({ layers: ['slabs'], size: [2, 2], weather })
  assert(g.group.children[1].children.every((m) => m.castShadow))
  g.dispose()
})

test('a worn boundary supplies signed distances, normals and footing', () => {
  const mask = transition((x) => x, { ragged: 0, spill: 0 })
  assert.deepEqual(mask.sample(0, 0), { distance: 0, nx: 1, nz: 0, cover: 0.5 })
  const g = createSurfaces({ layers: ['slabs', { surface: 'asphalt', mask }], size: [2, 2] })
  assert(g.at(0, 0) < 0)
  assert.equal(g.at(1, 0), 0)
  assert.equal(g.surfaceAt(-0.5, 0).name, 'asphalt')
  g.dispose()
})

test('baked colour filters in linear light while packed masks and alpha stay linear', () => {
  const layer = { scale: 1, sin: 0, cos: 1 }
  const source = { ...getSurface('clinker'), pitch: 1, relief: .01,
    paint: x => ({ rgb: x < 0 ? 0x000000 : 0xffffff, gain: .5, depth: -.005 }) }
  const bake = surface => bakeLayer({ ...layer, surface }, [2, 1], [0, 0])
  const colour = bake(source)
  assert.equal(colour.colorSpace, SRGBColorSpace)
  assert.deepEqual([...colour.image.data], [0, 0, 0, 128, 187, 187, 187, 128])
  const bakedSurfaces = new Map()
  for (const name of surfaceNames()) {
    const surface = getSurface(name)
    if (surface.paint) bakedSurfaces.set(surface.name, surface)
  }
  for (const options of Object.values(groundPresets))
    for (const layer of options.layers ?? []) {
      const source = layer.surface ?? layer
      const surface = typeof source === 'string' ? getSurface(source) : source
      if (surface?.paint) bakedSurfaces.set(surface.name, surface)
    }
  for (const surface of bakedSurfaces.values()) {
    assert.equal(/bakedPixel\.rgb\s*\*\s*bakedPixel\.rgb/.test(surface.glsl), !!surface.dataMap, surface.name)
    // Compare the actual centre texel against the published byte packing for each paint function.
    const { pitch, paint } = surface
    const map = bakeLayer({ ...layer, surface }, [pitch, pitch], [0, 0])
    const { rgb, gain } = paint(0, 0, pitch)
    const bytes = Uint8ClampedArray.from([rgb >> 16, rgb >> 8 & 255, rgb & 255], x => x * Math.sqrt(gain))
    for (const [i, byte] of bytes.entries()) {
      const stored = map.image.data[i]
      if (surface.dataMap) assert.equal(stored, byte, surface.name)
      else assert.ok(Math.abs(decode(stored / 255) - (byte / 255) ** 2) < .0043, surface.name)
    }
    map.dispose()
  }
  colour.dispose()
  for (const surface of [getSurface('roadAsphalt'), getSurface('crackedClay'),
    ...['tractorTrack', 'fieldPanels', 'fieldRoad'].map(key => groundPresets[key].layers[0].surface)]) {
    const mask = bake({ ...surface, pitch: 1, paint: () => ({ rgb: 0x804020, gain: 1, depth: 0 }) })
    assert.equal(mask.colorSpace, NoColorSpace, surface.name)
    assert.deepEqual([...mask.image.data.slice(0, 3)], [128, 64, 32])
    mask.dispose()
  }
})

test('linear-light pigment textures decode to the published squared byte values', () => {
  for (const gain of [0.25, 1, 1.44]) {
    const source = { ...getSurface('clinker'), pitch: 1, relief: 0.1,
      paint: x => ({ rgb: (Math.round(x + 127.5) << 16) | 0x0080ff, gain, depth: -0.1 }) }
    const texture = bakeLayer({ surface: source, scale: 1, cos: 1, sin: 0 }, [256, 1], [0, 0])
    for (let byte = 0; byte <= 255; byte++) {
      const published = new Uint8ClampedArray(1)
      published[0] = byte * Math.sqrt(gain)
      const expected = (published[0] / 255) ** 2
      const actual = decode(texture.image.data[byte * 4] / 255)
      assert(Math.abs(actual - expected) < 0.0043, `${gain}:${byte}:${actual}:${expected}`)
    }
    texture.dispose()
  }
})

test('pigment channels used as coordinates or thresholds retain their published range', () => {
  const surfaces = [...surfaceNames().map(getSurface), campGround().layers[0].surface]
  for (const surface of surfaces) {
    if (!surface.paint || surface.dataMap) continue
    const code = surface.glsl.replace(/sqrt\(bakedPixel\.[rgb]\)/g, '')
    assert.ok(!/bakedPixel\.[rgb]{1,2}\b/.test(code), surface.name)
  }
  assert.ok(getSurface('ruttedIce').glsl.includes('vec2 shift=vec2(sqrt(bakedPixel.r),stain.b)'))
})

test('hot-earth sulphur threshold recovers the published channel range', () => {
  const surface = getSurface('hotEarth')
  assert.match(surface.glsl, /float sulphur=smoothstep\(\.57,\.84,sqrt\(bakedPixel\.b\)\)/)
})

test('camp grass threshold compares the published sRGB channel difference', () => {
  const source = campGround().layers[0].surface.glsl
  assert.match(source, /smoothstep\(\.03,\.13,sqrt\(bakedPixel\.g\)-sqrt\(bakedPixel\.b\)\)/)
})

test('rotated and repeated layers own distinct filtered bakes', () => {
  const m = createSurfaceMaterial({
    size: [0.6, 0.4],
    layers: ['clinker', { surface: 'clinker', mask: () => 0.4, angle: 1 }],
  })
  const a = m.uniforms.gBake0.value,
    b = m.uniforms.gBake1.value
  assert(a.generateMipmaps)
  assert.notDeepEqual(a.image.data, b.image.data)
  let n = 0
  for (const t of [a, b]) t.addEventListener('dispose', () => n++)
  m.dispose()
  assert.equal(n, 2)
})

test('wheel depressions carry feet and distant relief drops triangles', () => {
  const g = createSurfaces({ layers: ['forestTrack'], size: [2, 2] })
  assert(g.at(0.69, 0) < g.at(0, 0))
  const near = g.mesh.geometry,
    c = new PerspectiveCamera()
  c.position.y = 15
  g.update(c)
  assert(g.mesh.geometry.index.count < near.index.count)
  c.position.y = 0.4
  g.update(c)
  assert.equal(g.mesh.geometry, near)
  g.dispose()
})

test('root and buried stone caps lift the mesh and collect deposits', () => {
  const g = createSurfaces({
    layers: ['asphalt'],
    size: [1, 1],
    weather: { litter: 1 },
    outcrops: [
      {
        kind: 'root',
        points: [
          [-0.4, 0],
          [0.4, 0],
        ],
        radius: 0.08,
      },
      { kind: 'stone', centre: [0, 0.3], radius: 0.12 },
    ],
  })
  assert(g.at(0, 0) > 0.02)
  assert(g.surfaceAt(0, 0.3).height > 0.06)
  assert.equal(g.at(0, -0.3), 0)
  assert(g.mesh.castShadow)
  const p = g.mesh.geometry.attributes.position
  for (let i = 0; i < p.count; i += 17) assert(Math.abs(g.at(p.getX(i), p.getZ(i)) - p.getY(i)) < 1e-5)
  g.dispose()
})

test('all presets build at each quality without image assets', () => {
  assert.equal(Object.keys(groundPresets).length, 14)
  for (const options of Object.values(groundPresets)) {
    const ground = createSurfaces({ ...options, size: [1, 1] })
    for (const level of ['low', 'medium', 'high']) {
      ground.setQuality(level)
      ground.update(new PerspectiveCamera())
      assert(Number.isFinite(ground.surfaceAt(0.2, 0.2).height))
    }
    ground.dispose()
  }
})

test('the lee side changes with wind direction', () => {
  function retained(wind) {
    const m = createSurfaceMaterial({ layers: ['asphalt'], size: [2, 2], weather: { edge: (x) => x, wind, wear: 0.8 } })
    const v = m.climate.get(0.15, 0, 2)
    m.dispose()
    return v
  }
  assert(retained([1, 0]) > retained([-1, 0]))
})

test('winter and washed layers inject shader code for every surface and preserve caller textures', () => {
  const texture = new Texture()
  texture.addEventListener('dispose', () => assert.fail('disposed a borrowed texture'))
  const textures = { gravel: texture, gravelNormal: texture, lawn: texture }
  for (const name of surfaceNames()) {
    const weather = { snow: 0.65, ice: 0.7, frost: 0.5, puddles: 0.45, moss: 0.3, soil: 0.3, sand: 0.2, mud: 0.1 }
    const m = createSurfaceMaterial({ layers: [name], weather, textures, size: [0.25, 0.25] })
    const shader = {
      uniforms: {},
      vertexShader: '#include <common>',
      fragmentShader: '#include <common>\n#include <normal_fragment_maps>',
    }
    m.material.onBeforeCompile(shader)
    assert.match(shader.fragmentShader, /weather\(p,gTex/)
    assert.equal(shader.uniforms.gCold.value.y, 0.7)
    assert.equal(shader.uniforms.gWash.value.z, 0.1)
    m.dispose()
  }
})

test('joint growth and sediment change the same footing and mesh, with a filtered map', () => {
  const base = { layers: ['slabs'], size: [1, 1], cell: 0.02 }
  const weather = { shade: 1, moisture: 1, age: 1, wear: 0, moss: 1 }
  const grown = createSurfaces({ ...base, weather })
  const washed = createSurfaces({ ...base, weather: { mud: 1, moisture: 1 } })
  assert(grown.at(0, 0) > grown.at(0.23, 0.25))
  assert(washed.at(0, 0) > 0)
  const p = grown.mesh.geometry.attributes.position
  for (let i = 0; i < p.count; i += 23) assert(Math.abs(grown.at(p.getX(i), p.getZ(i)) - p.getY(i)) < 1e-5)
  let disposed = false
  grown.uniforms.gDeposit.value.addEventListener('dispose', () => {
    disposed = true
  })
  grown.dispose()
  washed.dispose()
  assert(disposed)
})

test('windrows favour an edge and a needle bed retains more than an open tile', () => {
  const counts = []
  for (const litterBed of [0, 1]) {
    const g = createSurfaces({
      layers: ['asphalt'],
      size: [2, 2],
      weather: { edge: (x) => x, litter: 1, litterBed, litterMix: [1, 0, 0, 0] },
    })
    let near = 0,
      far = 0
    for (const mesh of g.group.children[1].children) {
      const p = mesh.geometry.attributes.position
      for (let i = 0; i < p.count; i++) {
        const d = Math.abs(p.getX(i))
        if (d < 0.2) near++
        if (d > 0.6 && d < 0.8) far++
      }
    }
    if (!litterBed) assert(near > far * 2)
    counts.push(near + far)
    g.dispose()
  }
  assert(counts[1] > counts[0])
})
test('a raised verge and eroded toe share their placement mask', () => {
  const m = transition((x) => x, { ragged: 0, spill: 0, width: 0.2, erosion: 0.013, lip: 0.035 })
  assert(m.cut(-0.08, 0) > 0)
  assert(m.cut(0.15, 0) < 0)
  assert.equal(m.sample(0.15, 0).cover, m(0.15, 0))
})

test('road panels have a solid centre, sockets and a recessed longitudinal joint', () => {
  const slab = createSurfaces({ layers: ['roadSlabs'], weather: {}, size: [2, 2] })
  assert.equal(slab.surfaceAt(0, 0.5).depth, 0)
  assert(slab.surfaceAt(0.62, 0.5).depth < -0.02)
  assert(slab.surfaceAt(1.24 * 0.37, 1.65 * 0.11).depth < -0.015)
  slab.dispose()
})

test('mixed rounded stones and angular ballast keep their silhouettes and cull far away', () => {
  const ground = createSurfaces({
    layers: ['ballast', { surface: 'pebbles', mask: transition((x) => x) }],
    size: [2, 2],
  })
  const loose = ground.group.getObjectByName('grounds-clods')
  const meshes = loose.children
  assert(meshes.every((m) => m.castShadow && m.receiveShadow))
  assert.equal(new Set(meshes.map((m) => m.geometry.attributes.position.count)).size, 2)
  const camera = new PerspectiveCamera()
  camera.position.y = 15
  ground.update(camera)
  assert(!loose.visible)
  camera.position.y = 0.4
  ground.update(camera)
  assert(loose.visible)
  let disposed = 0
  for (const m of meshes) m.addEventListener('dispose', () => disposed++)
  ground.dispose()
  assert.equal(disposed, meshes.length)
})

import { studies } from '../examples/edges.js'
test('the six boundary studies cover all quality settings and release both meshes', () => {
  const texture = new Texture()
  const textures = { gravel: texture, gravelNormal: texture, lawn: texture }
  assert.equal(Object.keys(studies).length, 6)
  for (const options of Object.values(studies)) {
    const g = createSurfaces({ ...options, size: [1, 1], textures, quality: 'low' })
    const c = new PerspectiveCamera()
    const seen = new Set()
    for (const [h, q] of [
      [0.4, 'high'],
      [1.7, 'medium'],
      [15, 'low'],
    ]) {
      c.position.y = h
      g.setQuality(q)
      g.update(c)
      seen.add(g.mesh.geometry)
      assert(Number.isFinite(g.surfaceAt(0, 0).height))
    }
    const geometries = [...seen]
    assert.equal(geometries.length, 2)
    for (const geometry of geometries) geometry.addEventListener('dispose', () => seen.delete(geometry))
    g.dispose()
    assert.equal(seen.size, 0)
  }
  texture.dispose()
})
test('old snow accumulates in exposed patches and affects height', () => {
  const site = createSurfaces({ layers: ['asphalt'], size: [1, 1], weather: { snow: 1, moisture: 1, drainage: 0 } })
  const p = site.mesh.geometry.attributes.position
  let lo = Infinity,
    hi = -Infinity
  for (let i = 0; i < p.count; i++) {
    lo = Math.min(lo, p.getY(i))
    hi = Math.max(hi, p.getY(i))
  }
  assert(hi > lo && hi <= 0.0191)
  site.dispose()
})

test('moss tips thin at distance and share one disposable geometry', () => {
  const ground = createSurfaces({ ...studies['Moss and river stone'], size: [1, 1] })
  const camera = new PerspectiveCamera()
  camera.position.y = 0.4
  ground.update(camera)
  const tips = []
  ground.group.traverse((m) => {
    if (m.name === 'grounds-moss') tips.push(m)
  })
  assert(tips.length > 0 && tips.some((m) => m.visible && m.count))
  const geometry = tips[0].geometry
  assert(tips.every((m) => m.geometry === geometry))
  camera.position.y = 15
  ground.update(camera)
  assert(tips.every((m) => !m.visible))
  let count = 0
  geometry.addEventListener('dispose', () => count++)
  ground.dispose()
  assert.equal(count, 1)
})

test('washed stone and grain keep a physical texel size independent of the plot', () => {
  const m = createSurfaceMaterial({ layers: ['aggregate'], size: [12, 12] })
  let freed = 0
  for (const key of ['gWashed', 'gMineral']) {
    const t = m.uniforms[key].value
    assert.equal(t.image.width, 512)
    assert(t.generateMipmaps)
    t.addEventListener('dispose', () => freed++)
  }
  m.dispose()
  assert.equal(freed, 2)
})

test('the garden verge grows blades and the autumn wheel lanes stay bare', () => {
  const g = createSurfaces({ ...groundPresets.gardenPath, size: [2, 2] })
  g.update(new PerspectiveCamera())
  assert(g.group.getObjectByName('grounds-blades').children.length)
  g.dispose()
  const t = createSurfaces({ layers: ['forestTrack'], size: [2, 2], weather: {} })
  t.update(new PerspectiveCamera())
  for (const field of t.group.getObjectByName('grounds-blades').children) {
    const roots = field.geometry.attributes.root
    for (let i = 0; i < roots.count; i++) assert(Math.abs(Math.abs(roots.getX(i)) - 0.69) > 0.14)
  }
  t.dispose()
})

test('river stone stays below half a million triangles including a shadow pass', () => {
  const g = createSurfaces({ ...studies['Moss and river stone'], size: [5, 5] })
  const camera = new PerspectiveCamera()
  const count = (height) => {
    camera.position.set(0, height, 0.2)
    g.update(camera)
    let triangles = 0
    g.group.traverseVisible((m) => {
      if (!m.isMesh) return
      const geometry = m.geometry
      const vertices = geometry.index?.count ?? geometry.attributes.position.count
      triangles += (Math.min(vertices, geometry.drawRange.count) / 3) * (m.count ?? 1) * (m.castShadow ? 2 : 1)
    })
    return triangles
  }
  const near = count(0.4)
  assert(near < 500000, String(near))
  assert(count(1.7) < near)
  assert(count(15) < near / 10)
  assert.equal(count(0.4), near)
  g.dispose()
})

test('litter owns its needle map and has a distinct shader variant', () => {
  const opts = { layers: ['slabs'], size: [1, 1] }
  const a = createSurfaceMaterial({ ...opts, weather: { litter: 1 } })
  const b = createSurfaceMaterial({ ...opts, weather: {} })
  assert.notEqual(a.material.customProgramCacheKey(), b.material.customProgramCacheKey())
  let disposed = 0
  a.uniforms.gNeedles.value.addEventListener('dispose', () => disposed++)
  a.dispose()
  b.dispose()
  assert.equal(disposed, 1)
})

test('layered autumn litter keeps matching position, vein and colour buffers', () => {
  const g = createSurfaces({ ...groundPresets.autumnTrack, size: [2, 2] })
  let covered = 0
  g.group.traverse((m) => {
    if (!m.isMesh || m.isInstancedMesh || !m.geometry.attributes.uv) return
    const { position, uv, color } = m.geometry.attributes
    assert.equal(position.count, uv.count)
    assert.equal(color.count, uv.count)
    assert.equal(uv.count % 3, 0)
    assert(uv.array.every(Number.isFinite))
    covered += uv.count
  })
  assert(covered > 8192)
  g.dispose()
})

test('garden turf excludes both moss coverage and cushion height', () => {
  const g = createSurfaceMaterial({ ...groundPresets.gardenPath, size: [3, 3] })
  for (let i = 0; i < 60; i++) {
    const z = i * 0.04 - 1.2
    for (const x of [-1, 1]) {
      assert.equal(g.deposit.sample(x, z, 0), 0)
      assert.equal(g.deposit.sample(x, z, 3), 0)
    }
  }
  g.dispose()
})

test('bark resolution follows the outcrop bounds on an offset plot', () => {
  const g = createSurfaces({
    layers: ['asphalt'],
    size: [12, 12],
    centre: [20, 15],
    outcrops: [
      {
        kind: 'root',
        radius: 0.1,
        points: [
          [19, 15],
          [21, 15],
        ],
      },
    ],
  })
  const box = g.uniforms.gCapBox.value,
    atlas = g.uniforms.gCaps.value
  assert(box.x < 19 && box.y < 15 && box.z < 3 && box.w < 0.5)
  assert(box.z / atlas.image.width < 0.004)
  assert.equal(atlas.image.data[0], 0)
  assert(g.at(20, 15) > 0.01)
  let disposed = false
  atlas.addEventListener('dispose', () => {
    disposed = true
  })
  g.dispose()
  assert(disposed)
})

test('eye height and close camera updates restore the same scatter budget', () => {
  const g = createSurfaces({ ...groundPresets.autumnTrack, size: [12, 12] })
  const camera = new PerspectiveCamera()
  function count(y) {
    camera.position.set(0, y, 1)
    g.update(camera)
    let total = 0
    g.group.traverseVisible((m) => {
      if (!m.isMesh) return
      const geo = m.geometry
      const n = geo.instanceCount ?? m.count ?? 1
      total +=
        (Math.min(geo.drawRange.count, geo.index?.count ?? geo.attributes.position.count) *
          n *
          (m.castShadow ? 2 : 1)) /
        3
    })
    assert(total > 0 && total < 500000, String(total))
    return total
  }
  const attachment = new Mesh()
  g.group.add(attachment)
  g.update(camera)
  assert.equal(attachment.userData.detailWeight, undefined)
  g.group.remove(attachment)
  attachment.geometry.dispose()
  attachment.material.dispose()
  const first = count(0.4)
  count(1.7)
  assert(count(15) < first)
  assert.equal(count(0.4), first)
  g.dispose()
})

test('polished centre of the ice stays free of debris between raised banks', () => {
  const g = createSurfaces({ layers: ['ruttedIce'], size: [3, 3] })
  for (let z = -1; z <= 1; z += 0.1) {
    assert(g.at(0, z) < g.at(0.68, z))
    assert(g.at(0, z) < g.at(-0.68, z))
  }
  let pieces = 0
  for (const m of g.group.getObjectByName('grounds-clods').children) {
    for (let i = 0; i < m.count; i++) {
      assert(Math.abs(m.instanceMatrix.array[16 * i + 12]) > 0.2)
      pieces++
    }
  }
  assert(pieces > 100)
  g.dispose()
})

test('a mixed ground keeps smooth indexed soil separate from fractured snow', () => {
  const g = createSurfaces({ layers: ['ploughed', { surface: 'ruttedIce', mask: transition((x) => x) }], size: [3, 3] })
  const pieces = g.group.getObjectByName('grounds-clods').children
  const kinds = new Set()
  for (const m of pieces) {
    const kind = m.geometry.attributes.fragmentKind.getX(0)
    assert.equal(Boolean(m.geometry.index), kind === 2)
    kinds.add(kind)
  }
  assert.deepEqual(kinds, new Set([0, 2]))
  g.dispose()
})

test('mud compaction uses the same wheel positions for shading and relief', () => {
  const g = createSurfaces({ ...groundPresets.rainyCobbles, size: [2, 2] })
  const wear = g.uniforms.gMap.value.image
  assert(wear.width > 100)
  assert(groundPresets.rainyCobbles.wear === groundPresets.rainyCobbles.weather.wear)
  assert(groundPresets.rainyCobbles.wear(0.68, 0) > groundPresets.rainyCobbles.wear(0, 0))
  g.dispose()
})

test('embedded river stones have disjoint projected footprints across tile boundaries', () => {
  const g = createSurfaces({ ...studies['Moss and river stone'], size: [4, 4] })
  const stones = []
  for (const m of g.group.getObjectByName('grounds-clods').children) {
    const a = m.instanceMatrix.array,
      p = m.geometry.attributes.position
    for (let j = 0; j < a.length; j += 16) {
      let radius = 0
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          z = p.getZ(i)
        radius = Math.max(radius, Math.hypot(a[j] * x + a[j + 8] * z, a[j + 2] * x + a[j + 10] * z))
      }
      const x = a[j + 12],
        z = a[j + 14]
      for (const other of stones) assert(Math.hypot(x - other.x, z - other.z) > radius + other.radius)
      stones.push({ x, z, radius })
    }
  }
  const area = stones.reduce((sum, s) => sum + Math.PI * s.radius ** 2, 0)
  assert(area > 16 * 0.42 && area < 16 * 0.6, String(area))
  assert(stones.length > 300)
  g.dispose()
})

test('displaced soil collects on both shoulders and leaves wheel bottoms clear', () => {
  const g = createSurfaces({ layers: ['forestTrack'], size: [3, 3] })
  const shoulders = new Set()
  for (const mesh of g.group.getObjectByName('grounds-clods').children) {
    const a = mesh.instanceMatrix.array
    for (let i = 0; i < mesh.count; i++) {
      const x = a[16 * i + 12],
        z = a[16 * i + 14]
      const side = Math.abs(x + 0.046 * Math.sin(1.7 * z)) - 0.69
      assert(Math.abs(side) > 0.074 && Math.abs(side) < 0.302)
      shoulders.add(Math.sign(x) * 2 + Math.sign(side))
    }
  }
  assert.equal(shoulders.size, 4)
  g.dispose()
})

test('packed grit leaves groups of flush stone tops between the wheel lines', () => {
  const g = createSurfaceMaterial({ ...groundPresets.rainyCobbles, size: [4, 4] })
  const { data, width, height } = g.uniforms.gBake0.value.image
  let exposed = 0,
    total = 0
  // Estimate area from the centre of the edge filter, before fine grain.
  for (let j = 0; j < height; j += 5)
    for (let i = 0; i < width; i += 5) {
      const x = ((i + 0.5) * 4) / width - 2,
        z = ((j + 0.5) * 4) / height - 2
      const depth = (data[(j * width + i) * 4 + 3] / 255) * 0.029
      const t = Math.min(1, Math.max(0, (depth - 0.002) / 0.007))
      if (0.63 * g.deposit.sample(x, z, 1) + 0.64 * t * t * (3 - 2 * t) < 0.53) exposed++
      total++
    }
  assert(exposed / total > 1 / 3 && exposed / total < 0.5)
  g.dispose()
})

test('snow stays within terrain relief limits on both sides of the bank', () => {
  const g = createSurfaces({ layers: ['ruttedIce'], size: [4, 4] })
  for (let i = -40; i <= 40; i++) for (let j = -40; j <= 40; j++) assert(Math.abs(g.at(i * 0.05, j * 0.05)) < 0.05)
  g.dispose()
})

test('baked footing follows actual triangle vertices and releases the water and mask', () => {
  const g = createSurfaces({
    layers: ['rammedEarth'], size: [2,2], cell: .04,
    grounds: createGrounds({height:(x,z)=>.15*(x*x+z*z)}),
    imprints: { puddles: {fill:.55} }
  })
  const geometry=g.mesh.geometry, p=geometry.attributes.position
  for(let i=0;i<geometry.index.count;i+=81) {
    let x=0,y=0,z=0
    for(let n=0;n<3;n++) {
      const k=geometry.index.getX(i+n)
      x+=p.getX(k)/3
      y+=p.getY(k)/3
      z+=p.getZ(k)/3
    }
    const hit=g.grid.query(x,z)
    assert(Math.abs(hit.y-y)<1e-6)
    assert(Math.abs(g.at(x,z)-y)<1e-6)
  }
  const water=g.group.getObjectByName('grounds-water')
  let disposed=0
  for(const item of [water.geometry,water.material,g.uniforms.gImprint.value])
    item.addEventListener('dispose',()=>disposed++)
  g.dispose()
  assert.equal(disposed,3)
})

test('a bake reuses one output across texels without retaining optional coverage', () => {
  for (const source of [getSurface('largeTerrazzo'), getSurface('terrazzo'), getSurface('pebbles'),
    groundPresets.fieldRoad.layers[0].surface]) {
    const outputs = new Set()
    const surface = { ...source, pitch: .01, paint(x, z, step, out) {
      const sample = source.paint(x, z, step, out)
      outputs.add(sample)
      assert.equal(sample, out, source.name)
      assert.deepEqual(sample, source.paint(x, z, step))
      return sample
    } }
    const map = bakeLayer({ surface, scale: 1, sin: 0, cos: 1 }, [.4, .16], [0, 0])
    map.dispose()
    assert.equal(outputs.size, 1)
  }
  const surface = { pitch: 1, dataMap: true, relief: 1, paint(x, z, step, out) {
    if (x < 0) out.coverage = 1
    return Object.assign(out, { rgb: 0, gain: 1, depth: -.25 })
  } }
  const map = bakeLayer({ surface, scale: 1, sin: 0, cos: 1 }, [2, 1], [0, 0])
  assert.deepEqual([...map.image.data], [0, 0, 0, 255, 0, 0, 0, 64])
  map.dispose()
})

test('wide pebble bakes finish a cache strip before wrapping, with the same texel order in memory', () => {
  const bed = getSurface('pebbles'), rows = []
  const surface = { ...bed, pitch: .1, paint(x, z, step, out) {
    if (z !== rows.at(-1)?.z) rows.push({ z, start: x })
    assert.ok(x - rows.at(-1).start < 512 * bed.clods.cell)
    return bed.paint(x, z, step, out)
  } }
  const layer = { surface, scale: .25, cos: 1, sin: 0 }
  const map = bakeLayer(layer, [20, .1], [0, 0])
  const reference = bakeLayer({ ...layer, surface: { ...bed, pitch: .1, bakeStrip: undefined } }, [20, .1], [0, 0])
  try {
    assert.ok(rows.length > map.image.height)
    assert.deepEqual(map.image.data, reference.image.data)
  } finally { map.dispose(); reference.dispose() }
})
