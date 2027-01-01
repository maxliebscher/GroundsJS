import test from 'node:test'
import assert from 'node:assert/strict'
import { MeshStandardMaterial, ShaderLib } from 'three'
import { ploughMaterial } from '../src/index.js'
import { stripBits } from '../src/furrows.js'

const compile = m => { const s = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }; m.onBeforeCompile(s, null); return s }
test('strips are packed into 16 bit words', () => {
  const bits = stripBits(i => i === -128 || i === 0 || i === 127)
  assert.equal(bits.length, 16); assert.equal(bits[0], 1); assert.equal(bits[8], 1); assert.equal(bits[15], 32768)
})
test('the material keeps its own changes and takes the furrows', () => {
  const m = new MeshStandardMaterial(); let called = 0
  m.onBeforeCompile = s => { called++; s.uniforms.mine = { value: 1 } }
  assert.equal(ploughMaterial(m, { width: 12, spacing: 0.4 }), m)
  const s = compile(m)
  assert.equal(called, 1); assert.equal(s.uniforms.mine.value, 1); assert.equal(s.uniforms.fieldStrip.value.z, 12); assert.equal(s.uniforms.fieldRidge.value.x, 0.4)
  for (const part of ['vField', 'fieldRelief(fieldAt', 'fieldOn*.6']) assert.ok(s.fragmentShader.includes(part), part)
  assert.ok(s.vertexShader.includes('vField ='))
})
test('materials with different earlier changes do not share a program', () => {
  const a = ploughMaterial(new MeshStandardMaterial()), b = new MeshStandardMaterial(); b.onBeforeCompile = () => { b.name = 'x' }; ploughMaterial(b)
  assert.notEqual(a.customProgramCacheKey(), b.customProgramCacheKey())
})
test('impossible fields are refused', () => {
  for (const o of [{ width: 0 }, { spacing: 0 }, { depth: -1 }, { near: 10, far: 5 }, { balk: NaN }, { far: Infinity }, { bearing: Infinity }, { centre: [0, NaN] }, { centre: [4] }]) assert.throws(() => ploughMaterial(new MeshStandardMaterial(), o), RangeError)
})
test('a mask ends the fields and is read around the centre', () => {
  const s = compile(ploughMaterial(new MeshStandardMaterial(), { far: 20, centre: [100, 0], mask: x => x > 100 ? 1 : 0 })), { data, width } = s.uniforms.fieldMask.value.image
  assert.equal(data[0], 0); assert.equal(data[width - 1], 255); assert.ok(s.fragmentShader.includes('texture2D(fieldMask'))
  assert.ok(!compile(ploughMaterial(new MeshStandardMaterial())).fragmentShader.includes('fieldMask'))
  assert.throws(() => ploughMaterial(new MeshStandardMaterial(), { mask: 1 }), TypeError)
})
test('an earlier patch may paint the colour itself, a missing anchor is reported', () => {
  const drop = part => { const m = new MeshStandardMaterial(); m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace(`#include <${part}>`, '') }; return ploughMaterial(m) }
  assert.ok(compile(drop('color_fragment')).fragmentShader.includes('float fieldOn = 0.'))
  assert.throws(() => compile(drop('normal_fragment_maps')), /normal_fragment_maps/)
})
test('a second call replaces the fields and patches the shader once', () => {
  const m = new MeshStandardMaterial(); let called = 0
  m.onBeforeCompile = () => called++
  ploughMaterial(m, { width: 12, far: 20, mask: () => 1 }); const first = compile(m), key = m.customProgramCacheKey(), picture = first.uniforms.fieldMask.value; let freed = 0
  picture.addEventListener('dispose', () => freed++)
  assert.equal(ploughMaterial(m, { width: 9 }), m)
  const s = compile(m)
  assert.equal(called, 2); assert.equal(freed, 1)
  assert.equal(s.vertexShader.match(/varying vec3 vField;/g).length, 1); assert.equal(s.fragmentShader.match(/varying vec3 vField;/g).length, 1); assert.equal(s.fragmentShader.match(/float fieldOn = 0\./g).length, 1)
  assert.equal(s.uniforms.fieldStrip.value.z, 9); assert.equal(first.uniforms.fieldStrip.value.z, 9)
  assert.ok(!s.fragmentShader.includes('fieldMask')); assert.notEqual(m.customProgramCacheKey(), key)
  assert.throws(() => ploughMaterial(m, { width: 0 }), RangeError); assert.equal(s.uniforms.fieldStrip.value.z, 9)
})

test('disposing a ploughed material releases its current mask exactly once', () => {
  const material = new MeshStandardMaterial()
  const released = []
  for (const far of [2, 4]) {
    ploughMaterial(material, { far, mask: () => 1 })
    compile(material).uniforms.fieldMask.value.addEventListener('dispose', () => released.push(far))
  }
  assert.deepEqual(released, [2])
  material.dispose()
  assert.deepEqual(released, [2, 4])
})
