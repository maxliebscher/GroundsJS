import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, MeshStandardMaterial, PerspectiveCamera, ShaderLib, Vector3 } from 'three'
import { createPaving, createPavingMaterial, pavingKinds } from '../src/index.js'
import * as standalone from 'groundsjs/paving'

test('the standalone paving entry exposes only the public factories and kinds', () => {
  assert.deepEqual(Object.keys(standalone), ['createPaving', 'createPavingMaterial', 'pavingKinds'])
})

const material = new MeshStandardMaterial(), street = { line: [[0, 0], [10, 0]], band: [-2, 2], material }
const spots = p => p.stones.map(s => new Vector3().setFromMatrixPosition(s.matrix))
const sizes = s => { const e = s.matrix.elements; return [Math.hypot(e[0], e[1], e[2]), Math.hypot(e[8], e[9], e[10])] }

test('a moving parent carries paving detail and its camera together', () => {
  const p = createPaving({ line: [[0, 0], [1, 1]] })
  const camera = new PerspectiveCamera(), rig = new Group()
  rig.add(p.group, camera)
  rig.position.set(1e4, 0, -1e4)
  rig.rotation.y = Math.PI / 2
  try {
    p.update(camera)
    assert.ok(p.group.children[0].visible)
    const shader = { ...ShaderLib.standard, uniforms: {} }
    p.material.onBeforeCompile(shader)
    assert.ok(shader.vertexShader.includes('vPave = pavePoint.xyz;'))
    assert.ok(shader.fragmentShader.includes('mat3(modelViewMatrix)'))
    const host = createPavingMaterial()
    assert.notEqual(p.material.customProgramCacheKey(), host.customProgramCacheKey())
    host.dispose()
  } finally { p.dispose() }
})

test('Stones fill the band without overlap', () => {
  for (const kind of Object.keys(pavingKinds)) {
    const p = createPaving({ ...street, kind }), area = p.stones.reduce((a, s) => a + sizes(s)[0] * sizes(s)[1], 0)
    assert.ok(area > 40 * 0.74 && area < 40, `${kind} covers ${area}`)
    for (const v of spots(p)) assert.ok(v.x > 0 && v.x < 10 && Math.abs(v.z) < 2)
  }
})
test('Rows run across the line or along it', () => {
  const x = s => Math.abs(s.matrix.elements[0]) / sizes(s)[0]
  assert.ok(createPaving(street).stones.every(s => x(s) < 0.1)); assert.ok(createPaving({ ...street, kind: 'kerb', band: [0, 0.3] }).stones.every(s => x(s) > 0.99))
})
test('Stones follow ground, mask and look', () => {
  const p = createPaving({ ...street, height: x => x * 0.1, mask: x => x < 5, look: x => ({ damp: x < 2 ? 1 : 0, sink: 0.02 }), rough: 0, lift: 0 })
  for (const s of p.stones) { const v = new Vector3().setFromMatrixPosition(s.matrix); assert.ok(v.x < 5 && Math.abs(v.y - v.x * 0.1 + 0.02) < 1e-6); assert.equal(s.damp, v.x < 2 ? 1 : 0); assert.ok(s.matrix.determinant() > 0) }
  const up = new Vector3().setFromMatrixColumn(p.stones[0].matrix, 1); assert.ok(up.y > 0.98 && up.x < 0)
})
test('Bends keep their stones together', () => {
  const p = createPaving({ ...street, line: [[0, 0], [6, 0], [10, 6]], kind: 'kerb', band: [0, 0.3] }), v = spots(p)
  for (let i = 1; i < v.length; i++) assert.ok(v[i].distanceTo(v[i - 1]) < 1.3)
})
test('Detail follows the camera and shapes face outwards', () => {
  const p = createPaving({ ...street, line: [[0, 0], [80, 0]] }), camera = new PerspectiveCamera(); camera.position.set(0, 1.6, 0); camera.updateMatrixWorld(); p.update(camera)
  const seen = p.group.children.filter(c => c.visible).map(c => c.children[0].name); assert.ok(seen.includes('paving-near') && seen.includes('paving-far')); assert.equal(seen.length, p.group.children.length / 2)
  for (const c of p.group.children.slice(0, 2)) { const g = c.children[0].geometry, i = g.index, q = g.attributes.position, a = new Vector3(), b = new Vector3(), d = new Vector3(), m = new Vector3(0, -0.05, 0)
    for (let k = 0; k < i.count; k += 3) { a.fromBufferAttribute(q, i.getX(k)); b.fromBufferAttribute(q, i.getX(k + 1)); d.fromBufferAttribute(q, i.getX(k + 2)); const n = b.clone().sub(a).cross(d.clone().sub(a)); assert.ok(n.dot(a.clone().add(b).add(d).divideScalar(3).sub(m)) > -1e-9, c.children[0].name + ' triangle ' + k / 3) } }
})
test('A seed repeats the paving', () => {
  const key = seed => createPaving({ ...street, seed }).stones.map(s => s.matrix.elements.join()).join()
  assert.equal(key(3), key(3)); assert.notEqual(key(3), key(4))
})
test('Bad input is refused', () => {
  assert.throws(() => createPaving({ ...street, kind: 'marble' }), /Unknown paving kind/); assert.throws(() => createPaving({ ...street, line: [[0, 0]] }), RangeError)
  assert.throws(() => createPaving({ ...street, band: [1, 1] }), RangeError); assert.throws(() => createPaving({ ...street, height: () => NaN }), /finite/)
})
test('Cut stones end at the edge of the mask', () => {
  const mask = (x, z) => Math.hypot(x - 5, z) < 1.7, p = createPaving({ ...street, mask, cut: true }), whole = createPaving({ ...street, mask })
  const area = q => q.stones.reduce((a, s) => a + sizes(s)[0] * sizes(s)[1], 0)
  for (const s of p.stones) for (const [a, b] of [[-0.5, -0.4], [0.5, -0.4], [-0.5, 0.4], [0.5, 0.4]]) { const v = new Vector3(a, 0, b).applyMatrix4(s.matrix); assert.ok(Math.hypot(v.x - 5, v.z) < 1.72) }
  assert.ok(area(p) > Math.PI * 1.7 ** 2 * 0.74); assert.ok(whole.stones.some(s => { const v = new Vector3(0.5, 0, 0).applyMatrix4(s.matrix); return Math.hypot(v.x - 5, v.z) > 1.72 }))
})

test('cut stones are also split along their length, so no course stays open beside an edge', () => {
  // The edge runs along the slabs and leaves 60 % of a course.
  const base = { kind: 'slabs', line: [[0, 0], [12, 0]], band: [0, 4], bond: 'along', seed: 4 }, free = createPaving(base), courses = [...new Set(free.stones.map(s => s.matrix.elements[14].toFixed(1)))].map(Number).sort((a, b) => a - b)
  const course = 4 / courses.length, edge = course * (courses.length - 1) + course * 0.62, p = createPaving({ ...base, mask: (x, z) => z < edge, cut: true })
  const outer = Math.max(...p.stones.map(({ matrix: { elements: e } }) => e[14] + Math.abs(e[10]) / 2))
  assert.ok(outer <= edge + 0.01, `${outer} beyond ${edge}`)
  assert.ok(outer > edge - course * 0.25, `${outer} leaves a gap to ${edge}`)
  assert.equal(p.count, free.count)
})
test('variation controls how much single stones differ in brightness', () => {
  const spread = options => { const v = createPaving({ ...street, palette: [0x808080], look: () => ({ tone: 1 }), ...options }).stones.map(s => s.colour.r), m = v.reduce((a, b) => a + b, 0) / v.length; return (Math.max(...v) - Math.min(...v)) / m }
  assert.equal(spread({ variation: 0 }), 0); assert.ok(Math.abs(spread({}) - 0.28) < 0.02); assert.equal(spread({}), spread({ variation: 0.14 })); assert.ok(spread({ variation: 0.05 }) < 0.11)
  for (const variation of [-0.1, 1, NaN]) assert.throws(() => createPaving({ ...street, variation }), RangeError)
})
test('fill lightens the sides of the stones and leaves their crown alone', () => {
  const tones = options => { const p = createPaving({ ...street, ...options }), out = []; p.group.traverse(m => { if (m.isMesh) out.push(...Array.from(m.geometry.getAttribute('color').array)) }); p.dispose(); return [Math.min(...out), Math.max(...out)] }
  const open = tones({}), filled = tones({ fill: 0.75 })
  assert.deepEqual(open, tones({ fill: 0 })); assert.ok(Math.abs(open[0] - 0.2) < 1e-6); assert.ok(Math.abs(filled[0] - 0.8) < 1e-6); assert.equal(open[1], 1); assert.equal(filled[1], 1)
  for (const fill of [-0.1, 1.1, NaN]) assert.throws(() => createPaving({ ...street, fill }), RangeError)
})

test('edge samples never carry a negative colour into the grain', () => {
  const m = createPavingMaterial(), shader = { uniforms: {}, vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>' }
  m.onBeforeCompile(shader)
  const code = shader.fragmentShader, guard = code.indexOf('diffuseColor.rgb = max(diffuseColor.rgb, 0.)')
  assert.ok(guard > code.indexOf('#include <color_fragment>') && guard < code.indexOf('diffuseColor.rgb *='))
  m.dispose()
})

test('paving rejects malformed points and zero-width courses, and stays finite on hairpins and tight gaps', () => {
  assert.throws(() => createPaving({ ...street, line: [[0], [10, 0]] }), RangeError)
  assert.throws(() => createPaving({ ...street, kind: 'kerb', band: [0, 0.009], gap: 0.009 }), RangeError)
  assert.throws(() => createPaving({ ...street, palette: [] }), RangeError)
  const hairpin = createPaving({ ...street, line: [[0, 0], [5, 0], [0, 0]], band: [-0.5, 0.5] })
  assert.ok(hairpin.stones.length > 0)
  for (const s of hairpin.stones) assert.ok(s.matrix.elements.every(Number.isFinite) && s.matrix.determinant() > 0)
  const tight = createPaving({ ...street, length: [0.02, 0.04], gap: 0.015, course: 0.03, band: [0, 0.03], bond: 'along', mask: (x, z) => x > 1 && z < 0.025, cut: true })
  for (const s of tight.stones) assert.ok(s.matrix.elements.every(Number.isFinite) && s.matrix.determinant() > 0)
  hairpin.dispose()
  tight.dispose()
})

test('basinWater and deposits set explicit customProgramCacheKey', async () => {
  const { basinWater } = await import('../src/water.js')
  const { createSurfaces } = await import('../src/index.js')
  const grid = {
    waterTriangles: () => new Float32Array([0, 0.1, 0, 1, 0.1, 0, 0, 0.1, 1]),
    query: () => ({ y: 0 }),
    puddleLevel: new Float32Array(0),
  }
  const water = basinWater(grid, null)
  assert.equal(water.material.customProgramCacheKey(), 'grounds-water-v1')
  water.geometry.dispose()
  water.material.dispose()
  const s = createSurfaces({ size: [4, 4], layers: [{ surface: 'forestFloor' }], weather: { litter: 1 } })
  const keys = []
  s.group.traverse((obj) => {
    if (obj.material?.customProgramCacheKey) keys.push(obj.material.customProgramCacheKey())
  })
  assert.ok(keys.includes('grounds-deposits-v1'))
  s.dispose()
})
