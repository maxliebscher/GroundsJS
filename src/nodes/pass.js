// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { NodeMaterial, OrthographicCamera, RendererUtils } from 'three/webgpu'
import * as T from 'three/tsl'
import { readRecipe } from './recipe.js'
import { stage } from './graph.js'
import { connections } from './material.js'
import { ownMaterial } from '../ownership.js'

export function requireRenderer(renderer) {
  if (!renderer?.isWebGPURenderer || !renderer.initialized)
    throw new TypeError('GroundsJS nodes: use WebGPURenderer and await renderer.init() before offscreen passes')
}

// A bare Camera has no updateProjectionMatrix(). The renderer calls it
// when switching clip conventions, even for a clip-space fullscreen quad.
export function gridCamera() {
  return new OrthographicCamera(-1, 1, 1, -1, 0, 1)
}

// Isolate offscreen draws from an application's MRT, face, mip and clear
// settings. r185 and r186 do not include autoClearColor in RendererUtils.
export function offscreen(renderer, draw, state = {}) {
  const autoClearColor = renderer.autoClearColor
  RendererUtils.resetRendererState(renderer, state)
  function restore() {
    RendererUtils.restoreRendererState(renderer, state)
    renderer.autoClearColor = autoClearColor
  }
  // compileAsync can yield and reapply its own target several times.
  // Restore the application state after its last continuation.
  let result
  try {
    renderer.autoClearColor = true
    result = draw()
  } finally {
    if (!result?.then) restore()
  }
  return result?.then ? result.finally(restore) : result
}

// Display maps use Three's screen orientation. Numerical solver data can
// supply raw cell coordinates and matching reads instead.
export function gridPass(source, coordinate = T.screenCoordinate, reads) {
  const material = new NodeMaterial()
  material.depthTest = material.depthWrite = material.fog = material.toneMapped = false
  material.vertexNode = T.vec4(T.positionGeometry.xy, 0, 1)
  const { uniforms } = source
  const recipe = readRecipe(source.fragmentShader
    .replace(/layout\(location=\d+\)\s*/g, '')
    .replace('texture(gMask,uv)', uniforms.gMask?.value ? 'texture(gMask,uv)' : 'vec4(0.)')
    .replace('textureLod(dContacts,uv,0.)', uniforms.dContacts?.value ? 'textureLod(dContacts,uv,0.)' : 'vec4(0.)'),
  source.defines)
  const outputs = recipe.globals.filter(d => d.storage === 'out')
  const values = outputs.length
    ? Object.fromEntries(outputs.map(({ name, type }) => [name, T.property(type, 'ground_' + name)]))
    : { gl_FragColor: T.property('vec4', 'groundResult') }
  const [first, ...others] = Object.values(values)
  const result = T.Fn(() => {
    stage(recipe, uniforms, {
      ...connections(recipe), ...values, vUv: T.screenUV, gl_FragCoord: T.vec4(coordinate, 0, 1),
    }, reads).run()
    return first
  })()
  material.fragmentNode = others.length ? T.outputStruct(result, ...others) : result
  ownMaterial(source).bind(material, false)
  return material
}
