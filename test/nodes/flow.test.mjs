// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { Color, MaxEquation, RenderTarget } from 'three/webgpu'
import { createFlow as original } from 'groundsjs/flow'
import { createFlow, createFlowView } from 'groundsjs/nodes'
import { build, rendererFor } from './build.mjs'

function setup(channel) {
  const f = createFlow({
    size: 6, resolution: 32, capacity: 64, channel,
    bed: { at: (x, z) => 0.125 * x - 0.145 * z },
  })
  f.source(0.1, -2, 0.6, 1.3)
  for (const [i, kind] of ['trunk', 'stone', 'branch', 'twig'].entries()) f.add(kind, 0.4 * i, 1, 0.34, 0.064)
  return f
}

test('the flow solver, reconstructed skin, contacts and debris use both node backends', () => {
  assert.equal(createFlow, original)
  for (const backend of ['webgpu', 'webgl']) {
    for (const [channel, side] of [[false, 32], [true, 32], [true, 63]]) {
      const r = rendererFor(backend)
      const outer = new RenderTarget(16, 16)
      const tint = new Color(0.12, 0.34, 0.56)
      const passes = new Map(), draws = []
      const mrt = {}
      r.setRenderTarget(outer, 2, 1)
      r.setMRT(mrt)
      r.setClearColor(tint, 0.7)
      r.autoClear = r.autoClearColor = false
      r.render = (mesh, camera) => {
        assert.ok(camera.isOrthographicCamera)
        const { material } = mesh
        const target = r.getRenderTarget()
        assert.ok(material.isNodeMaterial)
        assert.notEqual(target, outer)
        assert.equal(r.getMRT(), null)
        if (!passes.has(material)) passes.set(material, build(mesh, backend, target))
        if (mesh.geometry.hasAttribute('axis')) {
          assert.equal(material.blendEquation, MaxEquation)
          assert.equal(mesh.geometry.instanceCount, 4)
          assert.equal(r.getClearAlpha(), 0)
          assert.ok(r.autoClearColor)
        }
        draws.push(passes.get(material))
      }
      const f = setup(channel), reference = setup(channel)
      const view = createFlowView(f, r, side)
      const skin = draws[0].builder.uniforms.fragment.filter(u => u.type === 'texture')
      assert.equal(skin.length, 2)
      assert.ok(skin.every(u => u.node.value.isDataTexture))
      try {
        f.step()
        reference.step()
        view.update()
        assert.ok(skin.some(u => u.node.value === view.target.texture))
        const previous = view.target
        f.step()
        reference.step()
        view.update()
        assert.equal(view.target.width, side)
        assert.ok(view.target.isWebGLRenderTarget && view.target.isRenderTarget)
        assert.equal(view.target === previous, side === f.resolution)
        assert.ok(skin.some(u => u.node.value === view.target.texture))
        assert.deepEqual(f.depth, reference.depth)
        assert.deepEqual(f.bodies, reference.bodies)
        assert.equal(passes.size, side === 32 ? 3 : 5)
        if (backend === 'webgl') {
          // Render-target texture reads must use the same physical rows
          // as input DataTextures, even after switching to ping-pong state.
          const reconstruction = draws[0].fragment
          assert.match(reconstruction, /gl_FragCoord/)
          assert.doesNotMatch(reconstruction, /1\.0 - nodeVar\d+\.y/)
          const solver = draws[2].fragment
          assert.match(solver, /\.y - (?:vec2\( gl_FragCoord|nodeConst\d+\.y)/)
          assert.match(solver, /texelFetch\(/)
        }
        for (const mesh of view.group.children) {
          const { vertex, fragment } = build(mesh, backend, null, true)
          if (mesh.isInstancedMesh) {
            if (mesh.customDepthMaterial) {
              assert.ok(mesh.material.castShadowPositionNode)
              assert.match(vertex, /texture(SampleLevel|Lod)/)
            }
          } else {
            assert.match(fragment, /grounds_noise/)
            assert.match(vertex, /ground_layer/)
            assert.ok(vertex.includes('ground_flowNormal') && fragment.includes('ground_flowNormal'),
              'bias shadows along the displaced skin normal')
          }
        }
        assert.equal(r.getRenderTarget(), outer)
        assert.equal(r.getActiveCubeFace(), 2)
        assert.equal(r.getActiveMipmapLevel(), 1)
        assert.equal(r.getMRT(), mrt)
        assert.equal(r.autoClear, false)
        assert.equal(r.autoClearColor, false)
        assert.ok(r.getClearColor(new Color()).equals(tint))
        assert.equal(r.getClearAlpha(), 0.7)
      } finally { view.dispose(); outer.dispose() }
      const count = draws.length
      f.step()
      assert.equal(draws.length, count)
    }
  }
})

test('flow rejects missing capabilities and restores the host target on draw errors', () => {
  const f = setup(true)
  assert.throws(() => createFlowView(f, {}), /renderer\.init/)
  const r = rendererFor('webgpu')
  r.hasFeature = () => false
  assert.throws(() => createFlowView(f, r), /linear sampling/)
  r.hasFeature = () => true
  const outer = new RenderTarget(8, 8)
  r.setRenderTarget(outer, 3, 0)
  r.render = () => { throw Error('interrupted draw') }
  assert.throws(() => createFlowView(f, r), /interrupted draw/)
  assert.equal(r.getRenderTarget(), outer)
  assert.equal(r.getActiveCubeFace(), 3)
  assert.doesNotThrow(() => f.step())
  outer.dispose()
})
