import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three'
import { createDeformation, createReactiveGround } from '../src/index.js'
import { createField } from '../src/reactive/field.js'
import { reactiveMesh } from '../src/reactive/mesh.js'

const options = { resolution: 256, size: 6, relief: 0 }
const close = (a, b, eps = 1e-6) => assert(Math.abs(a - b) <= eps, `${a} vs ${b}`)
const boot = { x: 0, z: 0, side: -1 }
const wheel = { kind: 'tyre', x: 0.6, z: -1.6, fromZ: 1.6, width: 0.3, travel: 3.2 }

test('the reactive window follows a parented camera in ground coordinates', () => {
  const ground = createReactiveGround(options), rig = new Group(), camera = new PerspectiveCamera()
  try {
    ground.group.position.set(55, 2, 3)
    ground.group.rotation.y = Math.PI / 2
    rig.add(camera)
    rig.position.set(57, 3, 0)
    ground.update(camera)
    close(ground.x, 3, ground.cell)
    close(ground.z, 2, ground.cell)
    const { vertexShader, fragmentShader } = ground.mesh.material
    assert.ok(vertexShader.includes('modelViewMatrix * vec4(vAt'))
    assert.ok(!fragmentShader.includes('cameraPosition - vAt'))
  } finally { ground.dispose() }
})

test('a contact changes support, traction and compaction without allocating an output or normal', () => {
  const g = createDeformation(options), out = { normal: [0, 0, 0] }, n = out.normal
  const virgin = g.surfaceAt(0, 0)
  assert.equal(virgin.sinkDepth, 0); assert.equal(virgin.waterDepth, 0)
  assert(g.stamp(boot)); assert.equal(g.surfaceAt(0, 0, out), out); assert.equal(out.normal, n)
  assert(out.sinkDepth > 0.31 && out.sinkDepth < 0.4)
  assert(out.compaction > 0.65 && out.resistance < virgin.resistance && out.grip < virgin.grip)
  close(Math.hypot(...n), 1); close(g.at(0, 0), out.height); close(out.undisturbed - out.height, out.sinkDepth)
  const first = out.sinkDepth
  g.stamp(boot)
  assert(g.surfaceAt(0, 0).sinkDepth > first)
  for (let i = 0; i < 100; i++) g.stamp(boot)
  assert(g.at(0, 0) >= -g.depth - 1e-6)
  // Fractured shoulders move in and out along the track. Measure the
  // cross-section on both sides, not a single assumed crest location.
  for (const sign of [-1, 1]) {
    let crest = 0
    for (let i = 12; i <= 27; i++) crest = Math.max(crest, g.at(sign * i / 100, 0))
    assert(crest > 0.003 && crest <= g.depth * 0.175)
  }
  g.clear(); assert.equal(g.at(0, 0), 0); assert.equal(g.stats.active, 0)
})

test('swept tyre, crossing body and runners merge without a rim across an existing floor', () => {
  const g = createDeformation(options)
  g.stamp(wheel)
  for (let i = -150; i < 150; i++) assert(g.at(0.6, i / 100) < -0.22)
  const floor = g.at(0.6, 0)
  g.stamp({ kind: 'body', x: 0, z: 0, dx: 1, dz: 0 })
  assert(g.at(0.6, 0) <= floor)
  assert(g.at(-0.3, 0) < -0.16)
  g.stamp({ kind: 'sledge', x: -0.9, z: -1.2, fromZ: 1.2 })
  assert(g.at(-0.9, 0.9) < -0.12)
  g.clear(); g.stamp(wheel)
  const initial = g.at(0.6, 0)
  g.stamp({ ...wheel, z: 0, fromZ: 0, slip: 0.48 })
  assert(g.at(0.6, 0) < initial - 0.07)
})

test('sub-texel motion, negative wrap, diagonal moves, eviction and teleport preserve world addresses', () => {
  const { near, api: g } = createField({ ...options, centre: [-0.5, 0.7], height: (x, z) => 0.07 * x + 0.13 * z })
  g.stamp(boot); g.step(0.5)
  const y = g.at(0, 0), storage = near.data, bytes = g.stats.bytes
  assert(!g.move(g.x + g.cell * 0.19, g.z - g.cell * 0.22))
  for (const [x, z] of [[-1.6, 1.1], [1.3, -1.6], [0.2, 0.3], [0, 0]]) {
    g.move(x, z); close(g.at(0, 0), y, 0); close(g.x / g.cell, Math.round(x / g.cell))
  }
  g.move(6, -6); close(g.at(6, -6), -0.36)
  assert.equal(g.stats.active, 0)
  g.move(-300.28, 91.6); g.stamp({ x: g.x, z: g.z })
  assert(g.surfaceAt(g.x, g.z).sinkDepth > 0.3)
  g.move(0, 0); assert.equal(g.at(0, 0), 0)
  assert.equal(near.data, storage); assert.equal(g.stats.bytes, bytes)
})

test('slope failure, damp cohesion, slow refill and seepage use fixed seconds', () => {
  const dry = createDeformation({ ...options, material: 'sand' })
  const wet = createDeformation({ ...options, material: 'wetSand' })
  const mud = createDeformation({ ...options, material: 'mud' })
  for (const g of [dry, wet, mud]) g.stamp(boot)
  const a = dry.at(0, 0), b = wet.at(0, 0)
  assert.equal(mud.surfaceAt(0, 0).waterDepth, 0)
  dry.step(1); wet.step(1); mud.step(1)
  assert(dry.at(0, 0) - a > wet.at(0, 0) - b + 0.005)
  const pool = mud.surfaceAt(0, 0)
  assert(pool.waterDepth > 0.015 && pool.waterDepth < pool.sinkDepth)
  assert.equal(wet.surfaceAt(0, 0).waterDepth, 0)
  const snow = createDeformation({ ...options, snowfall: 0.007 })
  snow.stamp(boot); const first = snow.at(0, 0); snow.step(1)
  close(snow.at(0, 0) - first, 0.007, 2e-5)
  dry.setWeather({ wind: 1 }); const before = dry.at(0, 0); dry.step(1); assert(dry.at(0, 0) > before)
  const hill = createDeformation({ ...options, material: 'sand', height: (x, z) => 0.95 * z })
  const s = hill.surfaceAt(0, 0)
  assert(s.slide > 0.9); close(s.normal[2] / s.normal[1], -0.95)
})

test('equal fixed steps replay bit for bit including across physical texture seams', () => {
  for (const material of ['snow', 'mud', 'sand', 'wetSand']) {
    const o = { ...options, material, relief: 1, seed: -123, wind: 0.2 }
    const a = createField(o), b = createField(o)
    for (const g of [a.api, b.api]) { g.stamp(boot); g.stamp(wheel) }
    for (let i = 0; i < 120; i++) a.api.step(1 / 120)
    for (let i = 0; i < 25; i++) b.api.step(1 / 25)
    assert.equal(a.api.time, 1); assert.equal(b.api.time, 1)
    assert.deepEqual(a.near.data, b.near.data)
  }
})

test('CPU query follows the chosen triangle, including an oblique non-planar cut', () => {
  const { api, near } = createField(options)
  api.stamp({ ...boot, dx: 0.48, dz: 0.86 })
  const h = (i, j) => near.data[near.index(i, j) * 4 + 1]
  for (let j = -10; j <= 10; j++) for (let i = -10; i <= 10; i++) {
    for (const [u, v] of [[0.18, 0.62], [0.78, 0.5], [0.5, 0.5]]) {
      const expected = u + v <= 1 ? h(i, j) * (1 - u - v) + h(i + 1, j) * u + h(i, j + 1) * v
        : h(i + 1, j + 1) * (u + v - 1) + h(i + 1, j) * (1 - v) + h(i, j + 1) * (1 - u)
      close(api.at((i + u) * near.cell, (j + v) * near.cell), expected, 1e-8)
    }
  }
})

test('stitched geometry is upward facing, nondegenerate and covers the square exactly', () => {
  for (const [radius, stride] of [[56, 8], [112, 16], [240, 16]]) {
    const geometry = reactiveMesh(radius, stride, 24), p = geometry.attributes.position, t = geometry.index.array
    let twiceArea = 0
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i], b = t[i + 1], c = t[i + 2]
      const cross = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a))
      assert(cross > 0); twiceArea += cross
    }
    assert.equal(twiceArea, 2 * (48 * stride) ** 2)
    geometry.dispose()
  }
})

test('updates reuse textures, idle frames skip uploads and disposal frees owned resources once', () => {
  const g = createReactiveGround(options), scene = new Scene()
  scene.add(g.group); g.update({ position: new Vector3() })
  const { bed, grains, apron } = g.uniforms, start = bed.value.version
  g.update(); assert.equal(bed.value.version, start)
  g.stamp(boot); g.update(); assert(bed.value.version > start)
  assert(g.group.getObjectByName('grounds-crust').count > 0)
  const resources = [bed.value, grains.value, apron.value, g.mesh.geometry, g.mesh.material]
  let disposed = 0
  for (const resource of resources) resource.addEventListener('dispose', () => disposed++)
  g.dispose(); g.dispose(); assert.equal(scene.children.length, 0); assert.equal(disposed, resources.length)
  assert.equal(g.step(1 / 60), 0); assert.equal(g.stamp(boot), false)
})

test('rejects invalid input and ignores contacts outside the active window', () => {
  for (const o of [{ material: 'dust' }, { size: 0 }, { resolution: 242 }, { quality: 'ultra' }, { depth: -1 }, { wind: 2 }])
    assert.throws(() => createDeformation(o), RangeError)
  const g = createDeformation(options)
  for (const o of [{ x: NaN }, { width: -1 }, { kind: 'bad' }, { dx: 0, dz: 0 }]) assert.throws(() => g.stamp({ ...boot, ...o }), RangeError)
  assert(!g.stamp({ x: 900, z: 0 })); assert(!g.stamp({ ...boot, pressure: 0 }))
  assert.throws(() => g.move(Infinity, 0)); assert.throws(() => g.step(-1)); assert.throws(() => g.at(0, NaN))
})

test('a range of broken lips leaves a bank on each side and a flat centre', () => {
  for (const seed of [0, 1, 6, 42, 815, -17]) {
    const g = createDeformation({ ...options, seed })
    g.stamp(boot); g.step(0.35)
    assert(g.at(0, 0) < -0.31)
    for (const sign of [-1, 1]) {
      let high = 0
      for (let i = 12; i <= 28; i++) high = Math.max(high, g.at(sign * i / 100, 0))
      assert(high > 0.003, 'missing shoulder at seed ' + seed + ', side ' + sign)
    }
  }
})

test('snow left between adjacent cuts collapses without bridging unrelated tracks', () => {
  const g = createDeformation(options)
  for (const sign of [-1, 1]) g.stamp({ x: 0.127 * sign, z: 0 })
  const before = g.at(0, 0)
  g.step(0.5)
  assert(g.at(0, 0) < before - 0.04)
  assert(g.surfaceAt(0, 0).compaction > 0.12)
  g.clear()
  for (const sign of [-1, 1]) g.stamp({ ...wheel, x: 0.4 * sign })
  g.step(0.5)
  close(g.at(0, 0), 0)
})

test('settled clay stops updating until a contact or new weather arrives', () => {
  const g = createDeformation({ ...options, material: 'mud' })
  g.stamp(boot); g.step(8)
  const { revision, ticks } = g.stats
  const p = g.surfaceAt(0, 0)
  assert(p.waterDepth > 0.035 && p.waterDepth <= p.sinkDepth)
  g.step(3)
  assert.equal(g.stats.ticks, ticks + 180)
  assert.equal(g.stats.revision, revision)
  assert.deepEqual(g.surfaceAt(0, 0), p)
  g.setWeather({ wind: 0.8 }); g.step()
  assert(g.stats.revision > revision && g.at(0, 0) > p.height)
})

test('context loss releases old renderer bindings once without clearing deformation', () => {
  const g = createReactiveGround(options), first = new EventTarget(), second = new EventTarget()
  const bed = g.uniforms.bed.value, texture = bed.image.data
  const mesh = g.mesh
  let releases = 0
  bed.addEventListener('dispose', () => releases++)
  g.stamp(boot); g.update()
  const height = g.at(0, 0)
  mesh.onBeforeRender({ domElement: first }); mesh.onBeforeRender({ domElement: first })
  first.dispatchEvent(new Event('webglcontextlost'))
  assert.equal(releases, 1)
  assert.equal(bed.image.data, texture); assert.equal(g.at(0, 0), height)
  mesh.onBeforeRender({ domElement: second })
  first.dispatchEvent(new Event('webglcontextlost')); assert.equal(releases, 1)
  second.dispatchEvent(new Event('webglcontextlost')); assert.equal(releases, 2)
  g.dispose(); mesh.onBeforeRender({ domElement: second })
  second.dispatchEvent(new Event('webglcontextlost')); assert.equal(releases, 3)
})

test('the compact render upload tracks every change, refill, wrap, teleport and clear', () => {
  const { api, near, far, pixels } = createField({ ...options, resolution: 160, material: 'mud' }, true)
  const heights = new Float32Array(pixels.buffer)
  assert.equal(pixels.byteLength, near.size * near.size * 8)
  assert.equal(far.data.byteLength, far.size * far.size * 4)
  assert.equal(createField(options).pixels, undefined)
  function check() {
    for (let k = 0; k < near.size * near.size; k++) {
      const p = k * 4, encoded = pixels[2 * k + 1]
      assert.equal(heights[2 * k], Math.fround(near.data[p] + near.data[p + 1]))
      close(((encoded & 65535) - 32768) * api.depth / 32767, near.data[p + 1], api.depth / 65534 + 1e-8)
      close((encoded >> 16 & 255) / 255, near.data[p + 2], 0.002)
      close((encoded >>> 24) * 0.036 / 255, near.data[p + 3], 0.000072)
    }
  }
  api.stamp(boot); api.stamp(wheel); check()
  api.step(0.7); api.move(1.7, -1.6); check()
  api.setWeather({ wind: 1 }); api.step(0.31); check()
  api.clear(); check()
  api.stamp(boot); api.move(120.3, -96.5); check()
  api.dispose()
})

test('a return trip restores an older cut, while wind, reset and travel still retire it', () => {
  const { api: g, history } = createField(options, true)
  const { ink } = history, bytes = g.stats.bytes
  g.stamp(boot); g.step(0.7)
  const sample = g.surfaceAt(0, 0)
  assert(ink[0] > 170)
  g.move(-2, 1); g.move(-4.3, 3.8)
  assert.equal(g.surfaceAt(0, 0).sinkDepth, 0)
  assert(ink[0] > 170)
  g.move(-1.6, 2.4); g.move(0, 0)
  assert.deepEqual(g.surfaceAt(0, 0), sample)
  g.move(-4.7, -3.1)
  g.setWeather({ wind: 1 }); g.step(2)
  g.move(0, 0)
  close(g.at(0, 0) - sample.height, 0.006, 1e-6)
  g.setWeather({ wind: 0 })
  g.move(-4.7, -3.1); g.clear(); g.move(0, 0)
  assert.equal(g.at(0, 0), 0); assert.equal(ink[0], 0)
  g.stamp(boot); g.step(0.5)
  for (let i = 1; i <= 21; i++) g.move(1.7 * i, -i)
  for (let i = 20; i >= 0; i--) g.move(1.7 * i, -i)
  assert.equal(g.at(0, 0), 0); assert.equal(ink[0], 0)
  assert.equal(g.stats.bytes, bytes)
})

test('old tyre tracks restore on both axes at every quality without changing CPU support', () => {
  for (const quality of ['high', 'medium', 'low']) {
    const g = createDeformation({ material: 'mud', quality })
    g.stamp(wheel); g.step(1)
    const p = g.surfaceAt(0.6, -0.5)
    assert(p.waterDepth > 0.01)
    for (const [x, z] of [[-8.3, 1.04], [0, -9.1], [8.6, 1.5], [0, 8.8], [0, 0]]) g.move(x, z)
    assert.deepEqual(g.surfaceAt(0.6, -0.5), p)
    g.stamp({ ...wheel, slip: 0.35 })
    assert(g.at(0.6, -0.5) < p.height)
    g.dispose()
  }
})

test('rendering and server fields agree through off-screen weather and repeated visits', () => {
  const params = { ...options, resolution: 160, wind: 0.6, snowfall: 0.005, relief: 0.75 }
  const server = createDeformation(params), client = createReactiveGround(params)
  const { bed, apron, trail } = client.uniforms
  const uploads = () => [bed.value.version, apron.value.version, trail.value.version]
  const before = uploads()
  client.step(2); server.step(2); client.update()
  assert.deepEqual(uploads(), before)
  const path = [[0, 0], [3, 0.8], [5.1, -3.1], [1.5, 1.32], [0, 0], [-4.3, 3.8], [0, 0]]
  for (const [x, z] of path) {
    for (const field of [client, server]) {
      field.move(x, z)
      field.stamp({ ...wheel, x: x + 0.25, z: z - 1.4, fromZ: z + 1.1 })
      field.stamp({ ...boot, x, z }); field.step(0.65)
    }
    client.update()
    assert.equal(server.stats.active, client.stats.active)
    for (let dz = -3; dz < 3; dz += 0.113) for (const dx of [0, 0.07, 0.23, -0.07]) {
      assert.deepEqual(server.surfaceAt(x + dx, z + dz), client.surfaceAt(x + dx, z + dz))
    }
  }
  assert(trail.value.version > before[2])
  server.dispose(); client.dispose()
})

test('incremental texture copies reproduce all packed data, including signed wrap and batched edits', () => {
  for (const n of [128, 160, 256, 384, 512]) {
    const { api, dirty, pixels } = createField({ resolution: n, size: 12, snowfall: 0.0008 }, true)
    const gpu = pixels.slice(), start = api.stats.bytes
    dirty.clear()
    let transfers = 0, bytes = 0
    function copy(x, y, endX, endY) {
      assert(x >= 0 && y >= 0 && endX <= n && endY <= n && endX > x && endY > y)
      for (let j = y; j < endY; j++) {
        const a = 2 * (j * n + x), b = 2 * (j * n + endX)
        gpu.set(pixels.subarray(a, b), a)
        bytes += (b - a) * 4
      }
      transfers++
    }
    function check() {
      if (!dirty.upload(copy)) gpu.set(pixels)
      assert(Buffer.from(gpu.buffer).equals(Buffer.from(pixels.buffer)))
      const before = transfers
      assert(dirty.upload(copy)); assert.equal(transfers, before)
    }
    api.stamp(boot); api.step(); check()
    assert(transfers && bytes < pixels.byteLength * 0.1)
    for (let i = 1; i <= 55; i++) {
      const x = 7 * Math.sin(i * 0.21), z = 0.4 * i - 0.71
      api.move(x, z)
      api.stamp({ ...wheel, x, z, fromX: x - 0.45, fromZ: z - 0.21, slip: (i % 5) * 0.04 })
      api.step()
      if (i % 7 !== 1) check()
    }
    api.clear(); check()
    api.move(-70.5, 328.5); assert(!dirty.upload(copy))
    assert.equal(api.stats.bytes, start)
    api.dispose()
  }
})

test('a fresh renderer gets a complete bed and a stationary one skips pending uploads', () => {
  const g = createReactiveGround(options), bed = g.uniforms.bed.value
  let copies = 0
  const renderer = { domElement: new EventTarget(), copyTextureToTexture(source, destination, bounds, offset) {
    assert.equal(source.image.data, bed.image.data)
    assert.equal(destination, bed); assert.equal(bounds.min, offset)
    copies++
  } }
  const draw = r => { g.update(); g.mesh.onBeforeRender(r) }
  draw(renderer)
  const v = bed.version
  g.stamp(boot); draw(renderer); const n = copies
  assert(n > 0 && n <= 4); assert.equal(bed.version, v)
  draw(renderer); assert.equal(copies, n)
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'))
  draw(renderer); assert(bed.version > v); assert.equal(copies, n)
  const restored = bed.version
  draw({ ...renderer, domElement: new EventTarget() })
  assert(bed.version > restored)
  g.dispose()
})

test('wet sand preserves alternating pressure and height across the boot tread', () => {
  const g = createDeformation({ ...options, material: 'wetSand' })
  g.stamp({ ...boot, pressure: 0.89, impact: 0.51 })
  g.step(0.65)
  const ridges = [], lugs = []
  for (let i = -4; i <= 4; i++) {
    const p = g.surfaceAt(0, i * g.cell)
    if (p.compaction > 0.67) lugs.push(p.sinkDepth)
    if (p.compaction < 0.56) ridges.push(p.sinkDepth)
  }
  assert(ridges.length >= 2 && lugs.length >= 2)
  assert(Math.min(...lugs) > Math.max(...ridges) + 0.003)
  g.dispose()
})
