import test from 'node:test'
import assert from 'node:assert/strict'
import { compareDepth } from '../../examples/flow/compare.js'
import { axis, gully, populate } from '../../examples/flow/gully.js'
import { contactMap } from '../../src/flow/contact.js'
import { createFlow } from '../../src/flow/index.js'
import { createFlowView } from '../../src/flow/view.js'
import { PlaneGeometry } from 'three'

test('a 1024 cell flow cannot allocate a 4096 by 4096 display mesh', () => {
  const f = createFlow({ resolution: 32, size: 6, capacity: 4 })
  const renderer = { extensions: { has: () => true } }
  // Stop before Three allocates any large arrays, even on regression.
  const stop = new Error('recorded the display lattice')
  let grid
  Object.defineProperty(PlaneGeometry.prototype, 'parameters', {
    configurable: true,
    set(p) {
      if (p.width === 6) { grid = p; throw stop }
      Object.defineProperty(this, 'parameters', { value: p, writable: true })
    },
  })
  try { assert.throws(() => createFlowView(f, renderer, 1024), error => error === stop) }
  finally { delete PlaneGeometry.prototype.parameters }
  assert.equal(grid.widthSegments, 1024)
  assert.equal(grid.heightSegments, 1024)
})

test('depth diagnostics distinguish nearest-texel aliasing from real error', () => {
  const f = createFlow({ resolution: 3, size: 2 })
  const data = new Float32Array(4 * 4 * 4)
  for (let i = 0; i < 16; i++) data[4 * i] = i % 4
  for (let i = 0; i < 9; i++) f.depth[i] = 1.5 * (i % 3)
  const alias = compareDepth(f, data, 4)
  assert.equal(alias.peak, 0)
  assert.equal(alias.nearest, 0.5)
  f.depth[7] += 1.25
  const difference = compareDepth(f, data, 4)
  assert.equal(difference.peak, 1.25)
  assert.equal(difference.x, 0)
  assert.equal(difference.z, 1)
  assert.equal(difference.gradient, 1)
})
test('gravel bars stay in the channel and fine brush outnumbers long wood', () => {
  for (const level of [0, 1, 2]) {
    let seed = 17
    const { f } = gully(64)
    populate(f, level, () => (seed = (seed * 16807) % 2147483647) / 2147483647)
    const rocks = f.bodies.filter((b) => b.kind === 'stone')
    assert.ok(rocks.length <= 40)
    for (const rock of rocks) assert.ok(Math.abs(rock.x - axis(rock.z)) < 2.4)
    assert.ok(
      f.bodies.filter((b) => b.kind === 'twig').length >
        4 * f.bodies.filter((b) => b.kind === 'branch').length,
    )
  }
})
test('contact shadow follows moved wood using the same instance buffer', () => {
  const f = createFlow({ size: 16, resolution: 64 })
  const b = f.add('trunk', 0, 0, 3, 0.25)
  const c = contactMap(f, 64)
  const data = c.axes.array
  c.update()
  assert.equal(data[1], 0)
  assert.ok(c.shape.getZ(0) > 0)
  b.z = 4
  c.update()
  assert.equal(data[1], 4)
  assert.equal(c.axes.array, data)
  c.dispose()
})

test('aggregate has repeatable embedded chips and a filtered distance representation', async () => {
  const { aggregate } = await import('../../src/flow/grain.js')
  const a = aggregate(),
    b = aggregate()
  assert.deepEqual(a.image.data, b.image.data)
  assert.ok(a.generateMipmaps)
  let chips = 0
  for (let i = 3; i < a.image.data.length; i += 4) if (a.image.data[i]) chips++
  assert.ok(chips > 10000 && chips < a.image.width * a.image.height * 0.65)
  a.dispose()
  b.dispose()
})

test('shallow brush catches at either shoulder and lifts off again in deep flow', () => {
  for (const x of [-3.35, 3.35]) {
    const { f } = gully(64)
    const b = f.add('twig', x, 0, 0.24, 0.012)
    f.depth.fill(0.11)
    f.v.fill(2)
    f.step(1 / 60)
    assert.equal(b.z, 0)
    f.depth.fill(0.65)
    f.v.fill(2)
    f.step(1 / 60)
    assert.ok(b.z > 0)
  }
})

test('the gully returns trunks at staggered positions and leaves held wood alone', () => {
  const { f } = gully(64)
  const a = f.add('trunk', -2, 11.8, 1, 0.08)
  const b = f.add('trunk', 0, 11.8, 1, 0.08)
  const held = f.add('trunk', 2, 11.8, 1, 0.08)
  held.held = true
  f.step(1 / 60)
  assert.ok(a.z < -7 && b.z < -7 && Math.abs(a.z - b.z) > 1)
  assert.equal(held.z, 11.8)
})

test('flexible gully brush uses the centre probe while rigid wood retains pitch', () => {
  const { f } = gully(64)
  const brush = f.add('twig', 0, 0, 0.36, 0.012, Math.PI / 2)
  const log = f.add('trunk', 0, 3, 1.8, 0.125, Math.PI / 2)
  f.step(1 / 60)
  assert.equal(brush.pitch, 0)
  assert.ok(Math.abs(brush.y - f.at(0, 0) - 0.51 * brush.radius) < 1e-6)
  assert.ok(Math.abs(log.pitch) > 0.1)
})
