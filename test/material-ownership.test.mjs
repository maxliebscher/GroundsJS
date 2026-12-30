// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Regression cases for borrowed materials, shared field maps and relief.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BufferGeometry, DataTexture, EventDispatcher, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, ShaderLib, WebGLRenderTarget } from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { vec3, vec4 } from 'three/tsl'
import * as classic from 'groundsjs'
import * as nodes from 'groundsjs/nodes'
import { sourceOf } from '../src/nodes/material.js'
import { build, maps, rendererFor } from './nodes/build.mjs'

const options = { layers: ['slabs'], size: [.35, .35], cell: .07, quality: 'low' }
const mask = { mask: () => 1, far: 2 }

function compile(material) {
  const shader = { ...ShaderLib.standard, uniforms: {} }
  sourceOf(material).onBeforeCompile(shader)
  return shader
}

function releases(object) {
  let count = 0
  object.addEventListener('dispose', () => count++)
  return () => count
}

function allocations(run) {
  // Three assigns consecutive IDs to each resource family, even before first upload.
  const markers = () => [new DataTexture(), new BufferGeometry(), new MeshStandardMaterial()]
  const before = markers()
  run(before)
  const after = markers()
  for (const resource of [...before, ...after]) resource.dispose()
  return after.map((v, i) => v.id - before[i].id - 1)
}

for (const api of [nodes, classic]) {
  const name = api === classic ? 'classic' : 'nodes'
  test(name + ' plough changes detach only the edited clone', () => {
    const host = new MeshStandardMaterial()
    const original = api.ploughMaterial(host, mask)
    const a = compile(original).uniforms
    const picture = a.fieldMask.value, freed = releases(picture)
    const copy = original.clone()
    try {
      assert.equal(compile(copy).uniforms.fieldMask?.value, picture)
      api.ploughMaterial(copy, { bearing: 1 })
      assert.equal(freed(), 0, 'the original still needs its mask')
      assert.equal(compile(original).uniforms.fieldMask.value, picture)
      assert.deepEqual(a.fieldTurn.value.toArray(), [1, 0])
      assert.equal(compile(copy).uniforms.fieldMask.value, null)
      assert.notEqual(compile(copy).uniforms.fieldTurn, a.fieldTurn)
      api.ploughMaterial(copy, { ...mask, width: 5 })
      const b = compile(copy).uniforms
      assert.notEqual(b.fieldMask.value, picture)
      assert.equal(a.fieldStrip.value.z, 17)
      const other = releases(b.fieldMask.value)
      copy.dispose()
      assert.equal(other(), 1)
      assert.equal(freed(), 0)
    } finally { copy.dispose(); original.dispose(); if (host !== original) host.dispose() }
    assert.equal(freed(), 1)
  })
}

test('compiled node clones keep the previous mask when their parent is edited or disposed', () => {
  const host = new MeshStandardNodeMaterial(), geometry = new PlaneGeometry()
  const parent = nodes.ploughMaterial(host, mask), copy = parent.clone()
  const original = compile(parent).uniforms.fieldMask.value
  const freed = releases(original)
  const pictures = (m, backend) => build(new Mesh(geometry, m), backend).builder.uniforms.fragment
    .map(u => u.node.value).filter(value => value?.isDataTexture && value.format === original.format)
  try {
    nodes.ploughMaterial(parent, { bearing: .71 })
    for (const backend of ['webgl', 'webgpu']) {
      assert.deepEqual(pictures(parent, backend), [])
      assert.deepEqual(pictures(copy, backend), [original])
    }
    host.dispose()
    assert.equal(freed(), 0)
    assert.deepEqual(pictures(copy, 'webgpu'), [original])
    assert.equal(nodes.ploughMaterial(host, mask), host)
    const [replacement] = pictures(host, 'webgl')
    assert.ok(replacement && replacement !== original)
  } finally { copy.dispose(); host.dispose(); geometry.dispose() }
  assert.equal(freed(), 1)
})

test('returning a dressed host frees its contact map and removes only owned listeners', () => {
  const host = new MeshStandardMaterial()
  const disposed = releases(host)
  const before = host._listeners.dispose.slice()
  for (const layer of ['ironMud', 'curledMud', 'ironMud']) {
    const g = classic.createSurfaces({ ...options, layers: [layer], material: host, quality: 'medium' })
    const contact = compile(host).uniforms.earthContact.value
    const freed = releases(contact)
    g.dispose()
    g.dispose()
    assert.equal(freed(), 1, layer)
    assert.equal(disposed(), 0)
    assert.deepEqual(host._listeners.dispose, before)
  }
  host.dispose()
  assert.equal(disposed(), 1)
})

test('a surface with furrows defines the shared hash once before its first use', () => {
  for (const api of [classic, nodes]) {
    const g = api.createSurfaces(options)
    const d = api.createGroundDepth(g, { quality: 'low' })
    try {
      for (const field of [mask, { bearing: .71 }]) {
        api.ploughMaterial(g.mesh.material, field)
        for (const enabled of [false, true]) {
          d.setEnabled(enabled)
          const shader = compile(g.mesh.material)
          assert.equal(shader.fragmentShader.match(/vec4 hash4\(/g)?.length, 1)
          assert.ok(shader.fragmentShader.indexOf('vec4 hash4(') < shader.fragmentShader.indexOf('float fieldNoise('))
          assert.equal(!!shader.uniforms.dTerrain, enabled)
        }
      }
    } finally { g.dispose(); d.dispose() }
  }
})

test('restoring the host releases the plough mask and permits a fresh installation', () => {
  const host = new MeshStandardMaterial()
  const original = host.onBeforeCompile
  const shade = classic.createSurfaceMaterial({ ...options, material: host })
  classic.ploughMaterial(host, mask)
  const freed = releases(compile(host).uniforms.fieldMask.value)
  shade.dispose()
  assert.equal(host.onBeforeCompile, original)
  classic.ploughMaterial(host, { bearing: .5 })
  const shader = compile(host)
  assert.ok(shader.uniforms.fieldTurn, 'the plough hook must be installed again')
  assert.equal(freed(), 1)
  assert.equal(shader.uniforms.fieldTurn.value.x, Math.cos(.5))
  host.dispose()
  assert.equal(freed(), 1)
  assert.equal(host.onBeforeCompile, original)
})

test('depth hooks and samplers cannot migrate to a clone or another ground', () => {
  const host = new MeshStandardNodeMaterial()
  const saved = host.castShadowPositionNode = vec3(.1, .2, .3)
  const g = nodes.createSurfaces({ ...options, material: host })
  const d = nodes.createGroundDepth(g, { quality: 'low' })
  const other = nodes.createSurfaces({ ...options, layers: ['sand'], material: host })
  const copy = host.clone()
  try {
    assert.ok(host.castShadowPositionNode !== saved)
    for (const m of [other.mesh.material, copy]) {
      assert.ok(m.castShadowPositionNode === saved, 'foreign depth caster')
      assert.ok(!compile(m).uniforms.dTerrain, 'foreign terrain texture')
    }
    d.setEnabled(false)
    assert.ok(host.castShadowPositionNode === saved)
    d.setEnabled(true)
  } finally { d.dispose(); g.dispose(); copy.dispose(); other.dispose() }
  assert.ok(host.castShadowPositionNode === saved)
  host.dispose()
})

test('incompatible node hosts are rejected before creating any resources', () => {
  for (const key of ['fragmentNode', 'vertexNode']) {
    const host = new MeshStandardNodeMaterial()
    host[key] = vec4(1)
    const invalid = { ...options, material: host }
    const calls = [
      () => nodes.createSurfaceMaterial(invalid), () => nodes.createSurfaces(invalid),
      () => nodes.createLitter(invalid), () => nodes.createStoneField(invalid),
      () => nodes.ploughMaterial(host, mask),
    ]
    const counts = calls.map(call => allocations(() => assert.throws(call, /vertex or fragment/)))
    assert.deepEqual(counts, calls.map(() => [0, 0, 0]), key)
    host.dispose()
  }
})

test('late depth disposal cannot allocate a new node material or undo another owner', () => {
  const host = new MeshStandardNodeMaterial()
  const g = nodes.createSurfaces({ ...options, material: host })
  const d = nodes.createGroundDepth(g, { quality: 'low' })
  g.dispose()
  const next = nodes.createSurfaces({ ...options, layers: ['sand'], material: host })
  const compileNext = host.customProgramCacheKey
  try {
    assert.deepEqual(allocations(() => { d.dispose(); d.dispose(); g.dispose() }), [0, 0, 0])
    assert.equal(host.customProgramCacheKey, compileNext)
  } finally { next.dispose(); host.dispose() }
})

test('invalid field settings leave both hosts and resource counters untouched', () => {
  for (const [api, Host] of [[classic, MeshStandardMaterial], [nodes, MeshStandardNodeMaterial]]) {
    const calls = [
      material => api.createSurfaceMaterial({ ...options, material, tracks: [] }),
      material => api.createSurfaces({ ...options, material, weather: { litter: 1, litterMix: [1] } }),
      material => api.ploughMaterial(material, { ...mask, soil: [] }),
      material => api.ploughMaterial(material, { ...mask, far: -1 }),
      material => api.createStoneField({ ...options, material, quality: 'high', pattern: 'rows', cover: {} }),
    ]
    const counts = calls.map(call => {
      const host = new Host(), original = host.onBeforeCompile
      const result = allocations(() => assert.throws(() => call(host)))
      const restored = host.onBeforeCompile === original && !host._listeners?.dispose?.length
      host.dispose()
      return [...result, restored]
    })
    assert.deepEqual(counts, calls.map(() => [0, 0, 0, true]))
  }
})

test('invalid classic hosts cannot allocate a mask or any layer textures', () => {
  for (const call of [
    () => classic.ploughMaterial({}, mask),
    () => classic.createSurfaceMaterial({ ...options, material: {} }),
  ]) assert.deepEqual(allocations(() => assert.throws(call, TypeError)), [0, 0, 0])
})

for (const [name, api, Host] of [['classic', classic, MeshStandardMaterial], ['nodes', nodes, MeshStandardNodeMaterial]]) {
  test(name + ' replacing depth retires the old grid and leaves the new one active', () => {
    const g = api.createSurfaces(options)
    const a = api.createGroundDepth(g, { quality: 'low' })
    const freed = releases(g.mesh.geometry)
    const b = api.createGroundDepth(g, { quality: 'low' })
    const grid = g.mesh.geometry
    try {
      assert.equal(freed(), 1)
      a.dispose()
      assert.ok(g.mesh.geometry === grid)
    } finally { b.dispose(); g.dispose() }
  })

  test(name + ' stale depth requests cannot take a reused host from its new ground', () => {
    const host = new Host()
    const old = api.createSurfaces({ ...options, material: host })
    old.dispose()
    const g = api.createSurfaces({ ...options, material: host })
    const depth = api.createGroundDepth(g, { quality: 'low' })
    const grid = g.mesh.geometry
    const lawn = api.createGround({ ...options, textures: {} })
    try {
      for (const invalid of [old, lawn]) {
        const counts = allocations(() => assert.throws(() => api.createGroundDepth(invalid, { quality: 'low' }), /regular surface/))
        assert.deepEqual(counts, [0, 0, 0])
        assert.ok(g.mesh.geometry === grid)
      }
    } finally { lawn.dispose(); depth.dispose(); g.dispose(); host.dispose() }
  })

  test(name + ' host disposal detaches depth before a new owner borrows the same host', () => {
    const host = new Host(), original = host.onBeforeCompile, key = host.customProgramCacheKey
    const g = api.createSurfaces({ ...options, material: host })
    const freeMap = releases(g.uniforms.gMap.value), freeGeometry = releases(g.mesh.geometry)
    const depth = api.createGroundDepth(g, { quality: 'low' })
    const freeGrid = releases(g.mesh.geometry)
    host.dispose()
    assert.deepEqual([freeMap(), freeGeometry(), freeGrid()], [1, 1, 1])
    assert.equal(host.onBeforeCompile, original)
    assert.equal(host.customProgramCacheKey, key)
    const next = api.createSurfaces({ ...options, material: host })
    try {
      assert.ok(next.mesh.material === host)
      const now = host.customProgramCacheKey
      g.dispose()
      depth.setEnabled(true)
      depth.dispose()
      assert.equal(host.customProgramCacheKey, now)
      assert.deepEqual([freeMap(), freeGeometry(), freeGrid()], [1, 1, 1])
    } finally { next.dispose(); host.dispose() }
  })

  test(name + ' a lawn clone keeps its field when the ground replaces its material', () => {
    const textures = maps()
    const g = api.createGround({ size: [.35, .35], textures, lawn: x => x, quality: 'low' })
    const original = g.mesh.material, copy = original.clone()
    const shader = compile(original)
    const map = shader.uniforms.gMap.value, freed = releases(map)
    try {
      g.setQuality('medium')
      assert.equal(freed(), 0)
      assert.ok(compile(copy).uniforms.gMap?.value === map)
      g.dispose()
      assert.equal(freed(), 0)
      assert.ok(compile(copy).uniforms.gMap.value === map)
    } finally {
      g.dispose()
      copy.dispose()
      for (const t of Object.values(textures)) t.dispose()
    }
    assert.equal(freed(), 1)
  })

  test(name + ' live clones follow cover removal and replacement without losing their own furrows', () => {
    const cover = { near: 1, far: 3, colour(x, z, out) { out[1] = .4; out[3] = 1 } }
    for (const create of [api.createSurfaceMaterial, api.createSurfaces, api.createGround]) {
      const textures = maps(), g = create({ ...options, textures, cover })
      const geometry = g.mesh?.geometry ?? new PlaneGeometry()
      const clone = (g.mesh?.material ?? g.material).clone()
      api.ploughMaterial(clone, mask)
      const picture = compile(clone).uniforms.fieldMask.value
      const check = enabled => {
        const shader = compile(clone)
        assert.equal(shader.fragmentShader.includes('#define COVER'), enabled)
        assert.equal(shader.uniforms.fieldMask.value, picture)
        if (api === nodes) {
          const mesh = new Mesh(geometry, clone)
          const inputs = build(mesh).builder.uniforms.fragment.map(u => u.node.value)
          assert.ok(inputs.includes(picture))
          if (enabled) assert.ok(inputs.includes(shader.uniforms.gCover.value))
        }
      }
      try {
        check(true)
        const freed = releases(compile(clone).uniforms.gCover.value)
        const version = clone.version
        g.setCover(null)
        assert.equal(freed(), 1)
        check(false)
        assert.ok(clone.version > version, create.name)
        g.setCover(cover)
        check(true)
      } finally {
        if (!g.mesh) geometry.dispose()
        clone.dispose()
        g.dispose()
        for (const t of Object.values(textures)) t.dispose()
      }
    }
  })

  test(name + ' a rejected lawn never allocates private fields or geometry', () => {
    const calls = [{ cover: {} }, { edge: { ragged: -1 } }, { contacts: [{}] }]
    for (const extra of calls) {
      const counts = allocations(() => assert.throws(() => api.createGround({ ...options, ...extra, textures: {} })))
      assert.deepEqual(counts, [0, 0, 0])
    }
  })

  test(name + ' a clone retains ground textures but never owns the ground geometry', () => {
    const g = api.createSurfaces({ ...options, layers: ['ironMud'] })
    const m = g.mesh.material
    const active = compile(m).uniforms
    const maps = [active.gMap, active.gNoise, active.earthContact].map(u => releases(u.value))
    const freeGeometry = releases(g.mesh.geometry)
    const copy = m.clone()
    g.dispose()
    assert.equal(freeGeometry(), 1)
    assert.deepEqual(maps.map(count => count()), [0, 0, 0])
    assert.ok(compile(copy).uniforms.gMap.value === active.gMap.value)
    copy.dispose()
    copy.dispose()
    assert.deepEqual(maps.map(count => count()), [1, 1, 1])
  })
}

// r185 and r186 also assign an ID to a temporary template that never becomes
// a texture attachment. Measure the cost of the same two-output target.
const targetTextures = allocations(() => new WebGLRenderTarget(1, 1, { count: 2, depthBuffer: false }).dispose())[0]

// Count private shader inputs and temporary pages as well as exposed resources.
function audit(run) {
  const proto = EventDispatcher.prototype
  const { dispatchEvent, addEventListener } = proto
  const freed = [new Set(), new Set(), new Set()], targets = new Set(), listeners = []
  const counts = allocations(([texture, geometry, material]) => {
    proto.dispatchEvent = function (event) {
      if (event.type === 'dispose') {
        if (this.isRenderTarget) {
          assert.equal(this.textures.length, 2)
          targets.add(this)
        }
        if (this.isTexture && this.id > texture.id) freed[0].add(this)
        if (this.isBufferGeometry && this.id > geometry.id) freed[1].add(this)
        if (this.isMaterial && this.id > material.id) freed[2].add(this)
      }
      return dispatchEvent.call(this, event)
    }
    proto.addEventListener = function (type, cb) {
      listeners.push([this, type, cb])
      return addEventListener.call(this, type, cb)
    }
    try { run() }
    finally { Object.assign(proto, { dispatchEvent, addEventListener }) }
  })
  return {
    textures: counts[0] - freed[0].size - targetTextures * targets.size,
    geometries: counts[1] - freed[1].size,
    materials: counts[2] - freed[2].size,
    listeners: listeners.filter(([obj, type, fn]) => obj.hasEventListener(type, fn)).length,
  }
}

const none = { textures: 0, geometries: 0, materials: 0, listeners: 0 }

test('the counters detect unreturned resources even beside a released target', () => {
  const open = [], listener = () => {}
  const counts = audit(() => {
    const material = new MeshStandardMaterial()
    open.push(new DataTexture(), new BufferGeometry(), material)
    material.addEventListener('dispose', listener)
    new WebGLRenderTarget(1, 1, { count: 2, depthBuffer: false }).dispose()
  })
  open[2].removeEventListener('dispose', listener)
  for (const resource of open) resource.dispose()
  assert.deepEqual(counts, { textures: 1, geometries: 1, materials: 1, listeners: 1 })
})

for (const [name, api, Host] of [['classic', classic, MeshStandardMaterial], ['nodes', nodes, MeshStandardNodeMaterial]]) {
  test(name + ' a living finish keeps its maps and drying state when the host is reused', () => {
    const host = new Host()
    try {
      for (const [layers, keys] of [
        [['forestFloor'], ['gBake0', 'gNeedles', 'gDeposit', 'gWeather']],
        [['crackedClay'], ['gBake0', 'earthContact']],
        [['cobbles', { surface: 'aggregate', mask: () => .5 }], ['gWashed', 'gMask']],
      ]) {
        const g = api.createSurfaces({ layers, material: host, size: [.6, .6], wetness: 1 })
        const copy = g.mesh.material.clone()
        const original = compile(copy).uniforms
        const textures = new Set()
        let next
        try {
          for (const key of ['gMap', 'gMineral', ...keys]) {
            assert.ok(original[key]?.value.isTexture, key)
            textures.add(original[key].value)
            if (g.uniforms[key]) textures.add(g.uniforms[key].value)
          }
          const freed = [...textures].map(releases)
          g.setWetness(.5)
          assert.equal(original.gReceding.value, 1)
          g.dispose()
          next = api.createSurfaceMaterial({ material: host, layers: ['sand'], living: false })
          next.setWetness(.25)
          const fresh = compile(next.material)
          assert.doesNotMatch(fresh.fragmentShader, /#define LIVING_WET/)
          assert.match(compile(copy).fragmentShader, /#define LIVING_WET/)
          assert.notEqual(fresh.uniforms.gWet, original.gWet)
          assert.equal(original.gWet.value, .5)
          assert.equal(original.gReceding.value, 1)
          assert.ok(freed.every(count => count() === 0))
          copy.dispose()
          assert.ok(freed.every(count => count() === 1))
        } finally { g.dispose(); copy.dispose(); next?.dispose() }
      }
    } finally { host.dispose() }
  })

  test(name + ' stone fragments and gutter details end with their ground', () => {
    for (const layer of ['polygonSlabs', 'brokenAsphalt']) {
      const counts = audit(() => {
        const g = api.createSurfaces({ layers: [layer], size: [2, 2.4] })
        const mesh = g.group.children.find(m => m.isMesh && m !== g.mesh)
        assert.ok(mesh, layer)
        let disposed = 0
        const check = () => disposed++
        if (mesh.isInstancedMesh) mesh.addEventListener('dispose', check)
        g.dispose()
        g.dispose()
        mesh.removeEventListener('dispose', check)
        if (mesh.isInstancedMesh) assert.equal(disposed, 1)
      })
      assert.deepEqual(counts, none, layer)
    }
  })

  test(name + ' failed surface callbacks leave a borrowed host and external maps alone', () => {
    const host = new Host(), original = Object.getOwnPropertyDescriptors(host)
    const textures = maps(), external = Object.values(textures).map(releases)
    const fail = () => { throw new Error('incomplete ground input') }
    const slab = classic.getSurface('slabs')
    const invalid = [
      { layers: ['gravel', { surface: 'sand', mask: fail }] },
      { layers: ['forestFloor'], weather: null, cover: { colour: fail, near: 1, far: 2 } },
      { layers: ['cobbles'], weather: { moisture: fail } },
      { layers: [{ surface: { ...slab, dress: fail } }] },
    ]
    try {
      for (const extra of invalid) {
        const counts = audit(() => {
          assert.throws(() => api.createSurfaces({ ...options, ...extra, material: host, textures }),
            /incomplete ground input/)
        })
        assert.deepEqual(counts, none)
        assert.deepEqual(Reflect.ownKeys(host), Reflect.ownKeys(original))
        for (const key of ['clone', 'onBeforeCompile', 'customProgramCacheKey', 'normalNode', 'roughnessNode', 'metalnessNode'])
          assert.deepEqual(Object.getOwnPropertyDescriptor(host, key), original[key])
        assert.deepEqual(external.map(released => released()), [0, 0, 0])
      }
    } finally {
      host.dispose()
      for (const t of Object.values(textures)) t.dispose()
    }
  })

  test(name + ' depth pages and lazy grass batches detach all listeners', () => {
    const camera = new PerspectiveCamera(), renderer = rendererFor(), textures = maps()
    camera.position.y = .3
    renderer.render = () => {}
    const counts = audit(() => {
      const host = new Host()
      const g = api.createSurfaces({ ...options, material: host, textures, layers: ['lawn'] })
      const d = api.createGroundDepth(g, { quality: 'low' })
      for (const quality of ['low', 'medium']) {
        g.setQuality(quality)
        g.update(camera)
        d.invalidate()
        assert.ok(d.update(renderer, camera) > 0)
      }
      host.dispose()
      g.dispose()
      d.dispose()
    })
    for (const t of Object.values(textures)) t.dispose()
    assert.deepEqual(counts, none)
  })

  test(name + ' returning a fresh host restores its original own properties', () => {
    const host = new Host(), keys = Reflect.ownKeys(host)
    const s = api.createSurfaceMaterial({ ...options, material: host })
    s.dispose()
    assert.deepEqual(Reflect.ownKeys(host), keys)
    host.dispose()
  })

  test(name + ' host disposal owns the geometry of litter and stone beds too', () => {
    for (const factory of [api.createLitter, api.createStoneField]) {
      const host = new Host()
      const g = factory({ ...options, size: [1, 1], material: host, density: 150, pattern: 'fan', wetness: .5 })
      const shapes = new Set(), materials = new Set()
      g.group.traverse(m => {
        if (m.isMesh) {
          shapes.add(m.geometry)
          if (m.material !== host) materials.add(m.material)
        }
      })
      assert.ok(shapes.size > 1)
      const counts = [...shapes, ...materials, g.uniforms.gMap.value].map(releases)
      host.dispose()
      try { assert.ok(counts.every(count => count() === 1), factory.name) }
      finally { g.dispose(); g.dispose() }
      assert.ok(counts.every(count => count() === 1), factory.name)
    }
  })

  test(name + ' stone bed disposal removes private paving listeners', () => {
    const counts = audit(() => {
      const field = api.createStoneField({ ...options, pattern: 'rows' })
      field.dispose()
    })
    assert.deepEqual(counts, none)
  })

  test(name + ' a clone retains the maps attached after the base material was built', () => {
    for (const [factory, extra, key] of [
      [api.createSurfaces, { imprints: true }, 'gImprint'],
      [api.createLitter, { bedType: 'roots', density: 0 }, 'gritContact'],
      [api.createStoneField, { pattern: 'rows', quality: 'high' }, 'gSockets'],
    ]) {
      const g = factory({ ...options, ...extra })
      const copy = g.mesh.material.clone(), texture = compile(copy).uniforms[key].value
      const freed = releases(texture)
      try {
        g.dispose()
        assert.equal(freed(), 0, key)
      } finally { copy.dispose() }
      assert.equal(freed(), 1, key)
    }
  })

  test(name + ' material ownership survives 200 reproducible operation sequences', () => {
    let seed = 1153
    const random = n => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n
    const take = items => items.splice(random(items.length), 1)[0]
    const camera = new PerspectiveCamera(), renderer = rendererFor()
    camera.position.y = .2
    renderer.render = () => {}
    for (let i = 0; i < 200; i++) {
      const host = new Host()
      host.name = 'user material'
      host.userData.value = i
      host.color.setRGB(.2, .3, .1)
      host.customProgramCacheKey = () => 'original-' + i
      if (api === nodes && i % 2) host.castShadowPositionNode = vec3(.1, .2, .3)
      const user = () => {}
      host.addEventListener('dispose', user)
      // Three's monotonically increasing version invalidates the restored program.
      const state = () => {
        const { version, _listeners, ...rest } = Object.getOwnPropertyDescriptors(host)
        return [rest, host.color.toArray(), { ...host.userData }]
      }
      const initial = state(), label = name + ' sequence ' + i + ', seed ' + seed
      const counts = audit(() => {
        const make = layer => api.createSurfaces({ ...options, layers: [layer], material: host })
        const g = make(['slabs', 'sand', 'ironMud', 'curledMud', 'cobbles'][random(5)])
        const materials = [g.mesh.material], releases = []
        const add = (material, dispose) => {
          materials.push(material)
          releases.push(() => {
            const index = materials.indexOf(material)
            if (index >= 0) materials.splice(index, 1)
            dispose()
          })
        }
        let depth, ploughed = false
        const plough = () => {
          const material = materials[random(materials.length)]
          api.ploughMaterial(material, random(2) ? mask : { bearing: random(5) })
          if (material === g.mesh.material) ploughed = true
        }
        const clone = () => {
          const copy = materials[random(materials.length)].clone()
          add(copy, () => copy.dispose())
        }
        const operations = [clone, clone, plough, plough, () => {
          const other = make('sand')
          add(other.mesh.material, () => other.dispose())
        }, () => {
          depth = api.createGroundDepth(g, { quality: 'low' })
          if (random(3) === 0) assert.ok(depth.update(renderer, camera) > 0)
        }, () => {
          if (!releases.length) clone()
          const release = take(releases)
          release()
          release()
        }]
        while (operations.length) {
          take(operations)()
          if (depth && random(2)) depth.setEnabled(!random(2))
        }
        depth.setEnabled(false)
        if (ploughed) assert.ok(compile(g.mesh.material).uniforms.fieldStrip, label)
        depth.setEnabled(true)
        releases.push(() => depth.dispose())
        if (random(2)) {
          if (random(2)) host.dispose()
          g.dispose()
          materials.shift()
          const next = make('slabs')
          assert.ok(next.mesh.material === host)
          add(host, () => next.dispose())
          // A stale release must not undo the new patch.
          g.dispose()
          plough()
          clone()
        } else releases.push(() => g.dispose())
        while (releases.length) {
          const dispose = take(releases)
          dispose()
          dispose()
        }
      })
      assert.deepEqual(counts, none, label)
      assert.deepEqual(state(), initial, label)
      assert.deepEqual(host._listeners.dispose, [user])
      host.dispose()
    }
  })
}

for (const api of [classic,nodes]) {
  const name=api===classic?'classic':'nodes'
  test(name+' releases a partial lawn build when a host callback throws', () => {
    const textures=maps(), external=Object.values(textures).map(releases)
    const stop=()=>{ throw new Error('incomplete lawn') }
    const turf={ lawn:()=>-1, bed:()=>-1 }
    const badHeight={ ...api.createGrounds(),at:stop }
    try {
      for (const extra of [
        {lawn:stop}, {damp:stop}, {contacts:[{shade:stop}]},
        {grounds:{...api.createGrounds(),sample:stop}},
        {...turf,grounds:badHeight},
        {...turf,cover:{near:1,far:2,colour:stop}},
        {grounds:badHeight,quality:'high',looseness:1},
      ]) {
        const counts=audit(()=>assert.throws(()=>api.createGround({
          ...options, size:[1,1], textures, ...extra
        }),/incomplete lawn/))
        assert.deepEqual(counts,none)
      }
      assert.deepEqual(external.map(read=>read()),[0,0,0])
    } finally { for(const t of Object.values(textures)) t.dispose() }
  })

  test(name+' keeps ploughed lawn inputs through cover and quality changes', () => {
    const textures=maps(),g=api.createGround({...options,textures})
    try {
      api.ploughMaterial(g.mesh.material,mask)
      const map=compile(g.mesh.material).uniforms.fieldMask.value
      const released=releases(map)
      g.setQuality('medium')
      assert.equal(compile(g.mesh.material).uniforms.fieldMask?.value,map)
      g.setCover({near:1,far:2,colour(){}})
      assert.equal(compile(g.mesh.material).uniforms.fieldMask?.value,map)
      assert.equal(released(),0)
      g.dispose()
      assert.equal(released(),1)
    } finally { g.dispose(); for(const t of Object.values(textures)) t.dispose() }
  })
}

test('a late-bound uniform follows packed fields, ordinary textures and removal',async()=>{
  const {FieldTexture,fieldUpload,shaderField}=await import('../src/fields.js')
  const {HalfFloatType}=await import('three')
  const ref={value:null}, bound=shaderField(ref)
  const map=new FieldTexture(new Float32Array(4),1,1,HalfFloatType), plain=new DataTexture()
  try {
    for(const current of [map,plain,null,map]) {
      ref.value=current
      assert.equal(bound.value,fieldUpload(current))
    }
  } finally { map.dispose(); plain.dispose() }
})

test('a cloned field owns its CPU samples, packed image and sampler settings',async()=>{
  const {FieldTexture,fieldUpload}=await import('../src/fields.js')
  const {HalfFloatType,UnsignedByteType,FloatType,RepeatWrapping,NearestFilter}=await import('three')
  for(const type of [HalfFloatType,UnsignedByteType,FloatType]) {
    const source=new FieldTexture(new Float32Array([0,.4,.5,1]),1,1,type)
    const gpu=fieldUpload(source)
    gpu.wrapT=RepeatWrapping
    gpu.minFilter=NearestFilter
    gpu.anisotropy=4
    const copy=source.clone(), upload=fieldUpload(copy)
    try {
      assert.notEqual(upload.image.data,gpu.image.data)
      assert.equal(upload.wrapT,gpu.wrapT)
      assert.equal(upload.minFilter,gpu.minFilter)
      assert.equal(upload.anisotropy,gpu.anisotropy)
      copy.image.data[0]=1
      copy.needsUpdate=true
      assert.equal(source.image.data[0],0)
      assert.equal(gpu.image.data[0],0)
      assert.ok(upload.image.data[0]>0)
    } finally { source.dispose(); copy.dispose() }
  }
})
