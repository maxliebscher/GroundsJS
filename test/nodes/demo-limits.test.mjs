// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import test from 'node:test'
import { CubeTexture, HalfFloatType } from 'three'
import * as nodes from 'groundsjs/nodes'
import { cases, controls, makeScene, settings } from '../../examples/compare-nodes/cases.js'
import { livingScene, livingShots } from '../../examples/compare-nodes/living.js'
import { litterShots } from '../../examples/compare-nodes/litter.js'
import { checkScene, maps, rendererFor } from './build.mjs'

// A smaller bed keeps the real factories and shaders while cutting down
// time spent baking the fields. Include a rail crossing on a wider bed.
function compactScene(side, label, centre) {
  const renderer = rendererFor(), api = { ...nodes }, seen = new Set()
  let ground
  for (const name of ['createSurfaces','createGround','createLitter','createStoneField']) {
    api[name] = options => ground = nodes[name]({ ...options, size:[side,side], centre:centre ?? options.centre })
  }
  // Compile offscreen passes as well. No device or readback is needed
  // for the binding layout of the subsequent contact texture.
  renderer.initTexture = () => {}
  renderer.readRenderTargetPixelsAsync = async (target,x,y,w,h) => new Uint8Array(4*w*h)
  renderer.render = (pass,eye) => checkScene(pass,eye,seen,label,renderer.getRenderTarget())
  renderer.compileAsync = async (pass,eye) => renderer.render(pass,eye)
  function check(fixture, levels = []) {
    const { scene, camera } = fixture
    try {
      if (scene.environment) {
        // Supply the prefiltered cube binding. Convolving the HDR strip
        // itself would require a device. The fixture never draws pixels.
        scene.environment.dispose()
        const cube = scene.environment = new CubeTexture()
        cube.type = HalfFloatType
        cube.isPMREMTexture = true
        cube.mipmaps.push({ width:64, height:64 })
      }
      checkScene(scene,camera,seen,label)
      // A quality switch may rebuild the program or add a new dressing.
      // Reuse an unchanged mesh, geometry and material version.
      if (ground?.setQuality) for (const quality of levels) {
        ground.setQuality(quality)
        ground.update?.(camera,settings.seconds)
        checkScene(scene,camera,seen,label+' '+quality)
      }
      assert.ok(seen.size>0,label)
    } finally { fixture.dispose() }
  }
  return { api, renderer, check }
}

test('WebGPU pipeline limits across the comparison catalogue', async () => {
  const textures = maps()
  for (const entry of [...cases,...controls]) {
    if (entry.id==='benchmark-empty') continue
    const side = entry.name==='tramJunction' ? 2 : entry.group==='surface' || entry.group==='litter' ? .45 : .76
    const modes = entry.group==='path' ? ['high','low'] : entry.group==='reactive' ? ['high','medium','low'] : ['high']
    for (const quality of modes) {
      const { api, renderer, check } = compactScene(side,entry.id+' '+quality)
      check(await makeScene(api,entry,renderer,textures,{ ...settings, quality }),['medium','low'])
    }
  }
})

test('WebGPU pipeline limits for living surfaces and litter', async () => {
  const textures = maps()
  for (const shot of [...livingShots,...litterShots]) {
    const view = shot.views?.[0] ?? 'Close'
    const side = shot.mode ? .65 : shot.id==='rail-turn' ? 2 : .52
    const centre = shot.mode ? [shot.x ?? .31,shot.z ?? .09] : undefined
    // Include controls that switch a material or its features. Other
    // controls only change a uniform, light or pose in the same graph.
    const switches = shot.baseline || shot.mode==='pieces' || (!shot.finish && !shot.motion && !shot.mode)
    for (const enabled of switches ? [true,false] : [true]) {
      const { api, renderer, check } = compactScene(side,shot.id+(enabled ? '' : ' control'),centre)
      check(await livingScene(api,renderer,textures,shot,enabled,view))
    }
  }
})
