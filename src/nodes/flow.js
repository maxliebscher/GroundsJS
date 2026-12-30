// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { Color, DoubleSide, Material, NodeMaterial } from 'three/webgpu'
import * as T from 'three/tsl'
import { createFlowView as view } from '../flow/view.js'
import { vertex, fragment, reconstruct } from '../flow/skin.js'
import { readRecipe } from './recipe.js'
import { stage } from './graph.js'
import { connections, casterPosition, nodeMaterial } from './material.js'
import { gridCamera, gridPass, offscreen, requireRenderer } from './pass.js'
import { radianceMaterial } from './radiance.js'

const displacement = vertex.slice(0, vertex.indexOf('vec4 worldPosition')) + '}'

// The contact atlas uses the original projected capsules and MAX blending.
// Its first row corresponds to minimum Z, as in the other offscreen grids.
function capsulePass(source) {
  const material = new NodeMaterial()
  Material.prototype.copy.call(material, source)
  material.side = DoubleSide
  material.toneMapped = material.fog = false
  const vs = readRecipe(source.vertexShader), fs = readRecipe(source.fragmentShader)
  const varyings = connections(vs)
  material.vertexNode = T.Fn(() => {
    const clip = T.vec4(0).toVar()
    stage(vs, source.uniforms, { ...varyings, gl_Position: clip }).run()
    return clip.mul(T.vec4(1, -1, 1, 1))
  })()
  material.fragmentNode = T.Fn(() => {
    const colour = T.vec4(0).toVar()
    stage(fs, source.uniforms, { ...varyings, gl_FragColor: colour }).run()
    return colour
  })()
  source.addEventListener('dispose', () => material.dispose())
  return material
}

// Reversing the field in memory and sampling at 1-v changes the rounding
// of hardware bilinear weights on D3D11. Keep raw solver rows in CPU order
// through prediction, limiting, gather and the cubic reconstruction reads.
// Only these sample nodes bypass Three's automatic render-target Y flip.
function rawSample(node) {
  node.setupUV = (_, uv) => uv
  return node
}

function flowGrid(source, renderer) {
  if (!renderer.backend.isWebGLBackend) return gridPass(source)
  const screen = T.screenCoordinate
  const coordinate = source.fragmentShader === reconstruct
    ? screen // The public surfaceMap retains Three's normal sampling convention.
    : T.vec2(screen.x, T.screenSize.y.sub(screen.y))
  return gridPass(source, coordinate, {
    texture2D: (tex, uv) => rawSample(tex.sample(uv)),
    texelFetch: (tex, cell) => rawSample(tex.load(cell)),
  })
}

// Let the existing view schedule the same targets, substeps and ping-pong
// swaps. Isolate each draw from the host's target, MRT and clear settings.
function passes(renderer) {
  const compiled = new WeakMap(), state = {}, clear = new Color(0)
  const camera = gridCamera()
  let target = null, alpha = 0
  return {
    extensions: { has: name => renderer.backend.isWebGLBackend
      ? renderer.backend.extensions.has(name)
      : name === 'EXT_color_buffer_float' || renderer.hasFeature('float32-filterable') },
    getRenderTarget: () => target,
    setRenderTarget(value) { target = value },
    getClearAlpha: () => alpha,
    getClearColor: color => color.copy(clear),
    setClearColor(color, opacity) { clear.set(color); alpha = opacity },
    autoClear: true, autoClearColor: true,
    render(mesh) {
      const source = mesh.material
      if (!compiled.has(source)) {
        compiled.set(source, mesh.geometry.hasAttribute('axis') ? capsulePass(source) : flowGrid(source, renderer))
      }
      offscreen(renderer, () => {
        renderer.setRenderTarget(target)
        renderer.setClearColor(clear, alpha)
        mesh.material = compiled.get(source)
        try { renderer.render(mesh, camera) }
        finally { mesh.material = source }
      }, state)
    },
  }
}

export function createFlowView(flow, renderer, options) {
  requireRenderer(renderer)
  // view() draws once before returning its disposer. On an initial shader
  // error let it finish construction so its solver and targets can be freed.
  const adapter = passes(renderer)
  const { render } = adapter
  let failure
  adapter.render = mesh => {
    if (failure) return
    try { render(mesh) }
    catch (error) { failure = error }
  }
  const result = view(flow, adapter, options)
  adapter.render = render
  try {
    if (failure) throw failure
    for (const mesh of result.group.children) {
      if (mesh.material.isShaderMaterial) {
        mesh.material = radianceMaterial(mesh.material, displacement, fragment, false, 'world', 'flowNormal')
      } else {
        mesh.material = nodeMaterial(mesh.material)
        if (mesh.customDepthMaterial)
          mesh.material.castShadowPositionNode = casterPosition(mesh.customDepthMaterial)
      }
    }
    return result
  } catch (error) {
    result.dispose()
    throw error
  }
}
