// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { createGround, createSurfaces, getSurface, surfaceNames } from '../src/index.js'
import { adjacent, conditions, MOVE_MS, moveCamera, names, plots, RADIUS, shot, treatment, viewName, views } from '../examples/lab-study.js'
import { supportBall, tennisBall, verge, fieldSheet } from '../examples/lab-setting.js'
import { sceneryKit, TIERS } from '../examples/study-scene.js'

const textures = { gravel: new T.Texture(), gravelNormal: new T.Texture(), lawn: new T.Texture() }
const plant = sceneryKit(textures, new T.Texture())

test('all registered titles and README lab links resolve, including the wet opening', () => {
  const links = [...readFileSync(new URL('../README.md', import.meta.url), 'utf8')
    .matchAll(/examples\/\?(site=[^)"\s]+)/g)].map(m => new URLSearchParams(m[1]))
  assert.ok(links.some(q => q.get('site') === 'Cobblestones' && q.get('wet') === '1'))
  for (const query of links) assert.ok(names.includes(query.get('site')), String(query))
  for (const key of surfaceNames()) assert.equal(plots[getSurface(key).title]().layers[0].surface, key)
  assert.equal(adjacent(names[0], -1), names.at(-1))
  assert.equal(adjacent(names.at(-1), 1), names[0])
  for (const name of names) assert.equal(adjacent(adjacent(name, 1), -1), name)
  assert.deepEqual(['Eye', 'Near', 'Far', 'detail', 'wide', 'Free'].map(viewName),
    ['Eye', 'Detail', 'Wide', 'Detail', 'Wide', 'Eye'])
})

test('eye, detail and wide keep a tennis ball inside phone and desktop frames on each plot', () => {
  for (const name of names) {
    const opts = plots[name](), ground = opts.grounds ?? { at: () => 0 }
    for (const [aspect, fov] of [[1280 / 720, 48], [375 / 812, 54]]) {
      const cam = new T.PerspectiveCamera(fov, aspect, .014, 120)
      const scale = []
      for (const view of views) {
        const { position, target, ball } = shot(name, view, ground, opts.camera)
        cam.position.copy(position)
        cam.lookAt(target)
        cam.updateMatrixWorld()
        const frame = ball.clone().project(cam)
        const d = -ball.applyMatrix4(cam.matrixWorldInverse).z
        const radius = RADIUS * cam.projectionMatrix.elements[5] / d
        assert.ok(Math.abs(frame.x) + radius / aspect < 1 && Math.abs(frame.y) + radius < .76, name + ' ' + view)
        assert.ok(d > cam.near && d < cam.far)
        scale.push(radius)
      }
      assert.ok(scale[0] > .029 && scale[1] > 3 * scale[0] && scale[2] < scale[0], name)
    }
  }
})

test('a view change starts where the previous move stopped and lands on the requested pose', () => {
  const ground = plots['Cart track']().grounds
  const camera = new T.PerspectiveCamera()
  const { position, target } = shot('Cart track', 'Eye', ground)
  camera.position.copy(position)
  camera.lookAt(target)
  const detail = shot('Cart track', 'Detail', ground)
  const zoom = moveCamera(camera, target, detail, 15)
  assert.equal(zoom(15 + .5 * MOVE_MS), true)
  const halfway = position.clone().lerp(detail.position, .5)
  assert.ok(camera.position.distanceTo(halfway) < 1e-8)
  const wide = shot('Cart track', 'Wide', ground)
  const reset = moveCamera(camera, target, wide, 400)
  reset(400)
  assert.ok(camera.position.distanceTo(halfway) < 1e-8)
  assert.equal(reset(400 + MOVE_MS), false)
  assert.deepEqual(camera.position.toArray(), wide.position.toArray())
  assert.ok(target.distanceTo(wide.target) < 1e-8)
  const forward = camera.getWorldDirection(new T.Vector3())
  assert.ok(forward.distanceTo(wide.target.clone().sub(wide.position).normalize()) < 1e-8)
})

test('lower tiers limit atlas work without changing the registered material', () => {
  const original = getSurface('crackedClay')
  const before = original.bakeLimit, config = plots['Cracked clay']()
  for (const quality of ['medium', 'low']) {
    const options = treatment(config, quality)
    const surface = options.layers[0].surface
    assert.equal(surface.paint, original.paint)
    assert.equal(surface.bakeLimit, TIERS[quality].atlas)
    assert.equal(getSurface('crackedClay').bakeLimit, before)
  }
  assert.equal(treatment(config, 'high').layers[0].surface, 'crackedClay')
  assert.equal(config.layers[0].surface, 'crackedClay')
})

test('real plots support the probe, bank and reversible weather without rebuilding the mesh', () => {
  const ball = tennisBall()
  assert.equal(ball.geometry.parameters.radius, .0335)
  for (const name of ['Park path', 'Cart track', 'Gravel', 'Cobblestones', 'Encaustic carpet', 'Snow', 'Sand', 'Court with pit']) {
    const options = treatment(plots[name](), 'low')
    const ground = (options.layers ? createSurfaces : createGround)({ ...options, textures, quality: 'low' })
    const setting = verge(name, ground, options, 'low', plant)
    try {
      const { ball: point } = shot(name, 'Eye', ground)
      supportBall(ball, point, ground, false)
      assert.ok(Math.abs(ball.position.y - point.y) < .008, name)
      assert.ok(setting.height(point.x, point.z) < point.y - RADIUS)
      assert.ok(setting.group.children.some(m => m.castShadow))
      if (options.imprints) {
        assert.ok(ground.grid.footprint.some(value => value > .25))
        assert.ok(ground.uniforms.gSoles.value.isTexture)
      }
      const mesh = ground.mesh, set = conditions(ground)
      const { gMap, gWet, gWearAll, gMask } = ground.uniforms
      set(0, 0)
      const loose = gMap.value.image.data[0], dust = gMask?.value?.image.data[3]
      set(1, 1)
      assert.equal(gWet.value, 1)
      if (!options.layers || name === 'Gravel') {
        assert.ok(gMap.value.image.data[1] >= .62, name)
      }
      if (gWearAll) assert.equal(gWearAll.value, 1)
      else assert.ok(gMap.value.image.data[0] < loose)
      if (name === 'Encaustic carpet') assert.ok(gMask.value.image.data[3] < dust)
      set(0, 0)
      assert.equal(gMap.value.image.data[0], loose)
      assert.equal(gMask?.value?.image.data[3], dust)
      assert.equal(ground.mesh, mesh)
    } finally {
      ground.dispose()
      setting.dispose()
    }
  }
})

test('the open field responds through its visible plough material, including changes before compilation', () => {
  const { sheet, set } = fieldSheet(plots['Open field']().field)
  const shader = { ...T.ShaderLib.standard, uniforms: {} }
  set(1, 1)
  sheet.material.onBeforeCompile(shader)
  const { fieldRidge, fieldLight } = shader.uniforms
  const worn = fieldRidge.value.y, wet = fieldLight.value.x
  set(0, 0)
  assert.ok(fieldRidge.value.y > worn && fieldLight.value.x > wet)
  sheet.geometry.dispose()
  sheet.material.dispose()
  shader.uniforms.fieldMask.value.dispose()
  assert.ok(TIERS.low.pixels < TIERS.medium.pixels && TIERS.medium.pixels < TIERS.high.pixels)
})
