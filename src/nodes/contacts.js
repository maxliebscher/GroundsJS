// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { DoubleSide, NodeMaterial } from 'three/webgpu'
import { Fn, positionWorld, uniform, vec2, vec4 } from 'three/tsl'
import { bakeContacts as bake } from '../contacts.js'
import { gridPass, offscreen, requireRenderer } from './pass.js'

function projection(source) {
  const { mid, box, span } = source.uniforms
  const material = new NodeMaterial()
  material.side = DoubleSide
  material.depthTest = material.depthWrite = material.fog = material.toneMapped = false
  // Row zero represents minimum Z. Render targets have a top-left origin
  // in TSL, including when Three's WebGL backend supplies the framebuffer.
  const clip = positionWorld.xz.sub(uniform(mid.value)).div(uniform(box.value)).mul(vec2(2, -2))
  material.vertexNode = vec4(clip, 0, 1)
  material.fragmentNode = Fn(() => {
    const limits = uniform(span.value)
    positionWorld.y.lessThan(limits.x).or(positionWorld.y.greaterThan(limits.y)).discard()
    return vec4(1)
  })()
  source.addEventListener('dispose', () => material.dispose())
  return material
}

export async function bakeContacts(renderer, objects, options) {
  requireRenderer(renderer)
  let readback
  // Preserve the model traversal, culling restoration, kernel, target sizes
  // and CPU lookup from contacts.js. Only the passes and readback differ.
  const adapter = {
    get autoClear() { return renderer.autoClear },
    set autoClear(value) { renderer.autoClear = value },
    shadowMap: renderer.shadowMap,
    getRenderTarget: () => renderer.getRenderTarget(),
    setRenderTarget: target => renderer.setRenderTarget(target),
    getClearAlpha: () => renderer.getClearAlpha(),
    getClearColor: color => renderer.getClearColor(color),
    setClearColor: (color, alpha) => renderer.setClearColor(color, alpha),
    render(object, camera) {
      if (object.isScene) {
        const previous = object.overrideMaterial
        object.overrideMaterial = projection(previous)
        try { renderer.render(object, camera) }
        finally { object.overrideMaterial = previous }
      } else {
        const source = object.material
        if (source.isShaderMaterial) object.material = gridPass(source)
        renderer.render(object, camera)
      }
    },
    readRenderTargetPixels(target, x, y, width, height, destination) {
      // The copy is enqueued before the targets are released. Readback on
      // the GL backend exposes native (bottom-first) rows.
      readback = renderer.readRenderTargetPixelsAsync(target, x, y, width, height).then(data => {
        // Three r185 pads every row but the last to 256 bytes, later releases return tight rows.
        const stride = data.length === width * height * 4 ? width * 4 : Math.ceil(width / 64) * 256
        for (let j = 0; j < height; j++) {
          const row = renderer.backend.isWebGLBackend ? height - 1 - j : j
          destination.set(data.subarray(row * stride, row * stride + width * 4), j * width * 4)
        }
      })
    },
  }
  const result = offscreen(renderer, () => bake(adapter, objects, options))
  await readback
  return result
}
