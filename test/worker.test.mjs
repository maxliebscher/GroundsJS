// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import * as gl from 'groundsjs'
import * as nodes from 'groundsjs/nodes'
import { bakeGround, buildGround, loadGround, serveGround } from 'groundsjs/worker'
import { fieldUpload } from '../src/fields.js'

const describe = ({ surface, weather, size = [3.2, 4.1] }) => ({
  layers: [{ surface }], size, centre: [.4, -1.2], grounds: gl.createGrounds({ height: (x, z) => .02 * Math.sin(x * 2 + z) }),
  wear: (x, z) => Math.abs(Math.sin(x)) * .8, damp: (x, z) => z > 0 ? .4 : .1, weather,
})
const cases = [
  { surface: 'cobbles', weather: { moss: .6, litter: .5, weeds: .1, moisture: .7, sand: .3 } },
  { surface: 'wildCobbles', weather: { moss: .9, shade: .7, moisture: .8 } },
  { surface: 'aggregate', weather: { moss: .8, growth: 'carpet', moisture: .8 } },
  { surface: 'forestFloor' }, { surface: 'slabs' },
  // Large enough for the shared catchment.
  { surface: 'cobbles', weather: { moss: .5, litter: .4 }, size: [6.5, 7] },
]

/** Every array that reaches the renderer or answers a query, by its place in the ground. */
function arrays(ground) {
  const found = new Map()
  let meshes = 0
  const texture = (name, t) => {
    if (!t?.isTexture) return
    if (ArrayBuffer.isView(t.image?.data)) found.set(name, t.image.data)
    if (fieldUpload(t) !== t) found.set(name + ' upload', fieldUpload(t).image.data)
  }
  ground.group.traverse(o => {
    if (!o.isMesh) return
    const id = meshes++ + ' ' + o.name
    for (const key in o.geometry.attributes) found.set(id + ' ' + key, o.geometry.attributes[key].array ?? o.geometry.attributes[key].data.array)
    if (o.geometry.index) found.set(id + ' index', o.geometry.index.array)
    if (o.isInstancedMesh) { found.set(id + ' matrix', o.instanceMatrix.array); if (o.instanceColor) found.set(id + ' colour', o.instanceColor.array) }
    if (o.geometry.userData.pieceEnds) found.set(id + ' ends', o.geometry.userData.pieceEnds)
  })
  for (const [key, u] of Object.entries(ground.uniforms)) texture(key, u?.value)
  return found
}
function same(a, b, label) {
  const p = arrays(a), q = arrays(b)
  assert.deepEqual([...q.keys()], [...p.keys()], label)
  for (const [key, one] of p) {
    const two = q.get(key)
    assert.equal(two.constructor, one.constructor, label + ' ' + key)
    assert.ok(Buffer.from(one.buffer, one.byteOffset, one.byteLength).equals(Buffer.from(two.buffer, two.byteOffset, two.byteLength)), label + ' ' + key + ' differs')
  }
  return p.size
}

for (const [entry, create] of [['groundsjs', gl.createSurfaces], ['groundsjs/nodes', nodes.createSurfaces]])
  test(entry + ' builds the same bytes from the steps of a worker', () => {
    for (const input of cases) {
      const plain = create(describe(input)), steps = structuredClone(bakeGround(create, describe(input)))
      const ready = buildGround(create, describe(input), steps), label = input.surface + ' ' + (input.size ?? '')
      try {
        assert.ok(same(plain, ready, label) > 4, label)
        // Everything but the tiles that a page keeps anyway has been used.
        const left = [...steps].filter(([name, list]) => list.length && !/^(noise|mineral)/.test(name)).map(([name]) => name)
        assert.deepEqual(left, [], label)
        // Later changes work on the received samples as on own ones.
        for (const g of [plain, ready]) { g.setQuality('low'); g.setQuality('high'); g.setContacts([]) }
        same(plain, ready, label + ' after a change')
      } finally { plain.dispose(); ready.dispose() }
    }
  })

class Channel {
  constructor() { this.scope = { postMessage: (data, { transfer } = {}) => { const copy = structuredClone(data, { transfer }); queueMicrotask(() => this.onmessage({ data: copy })) } } }
  postMessage(data) { queueMicrotask(() => this.scope.onmessage({ data: structuredClone(data) })) }
  terminate() { this.ended = true }
}

test('the page takes the steps of the worker and evaluates no field a second time', async () => {
  let calls = 0
  const counted = input => { const o = describe(input), wear = o.wear; return { ...o, wear: (x, z) => { calls++; return wear(x, z) } } }
  const worker = new Channel()
  serveGround(nodes.createSurfaces, describe, worker.scope)
  const input = cases[0], ready = await loadGround(nodes.createSurfaces, counted, { createWorker: () => worker, input, onFallback: assert.ifError })
  const plain = nodes.createSurfaces(describe(input))
  try {
    assert.ok(worker.ended)
    assert.ok(calls < 10, calls + ' reads of the wear field on the page')
    same(plain, ready, 'worker')
  } finally { plain.dispose(); ready.dispose() }
})

test('without a worker the page builds the same ground', async () => {
  const input = cases[0], plain = gl.createSurfaces(describe(input)), broken = new Channel()
  serveGround(gl.createSurfaces, () => { throw new Error('no such ground') }, broken.scope)
  const silent = { postMessage() { queueMicrotask(() => this.onerror({ message: 'blocked' })) }, terminate() {} }
  try {
    for (const [createWorker, reason] of [[() => { throw new Error('no workers here') }, /no workers/], [() => broken, /no such ground/], [() => silent, /blocked/]]) {
      const reasons = [], ground = await loadGround(gl.createSurfaces, describe, { createWorker, input, onFallback: e => reasons.push(e.message) })
      same(plain, ground, String(reason))
      assert.match(reasons.join(), reason)
      ground.dispose()
    }
  } finally { plain.dispose() }
})

test('a failing description leaves no recorder behind', () => {
  assert.throws(() => bakeGround(gl.createSurfaces, { layers: ['unknown'], size: [1, 1] }))
  const a = gl.createSurfaces(describe(cases[4])), b = gl.createSurfaces(describe(cases[4]))
  same(a, b, 'plain'); a.dispose(); b.dispose()
})
