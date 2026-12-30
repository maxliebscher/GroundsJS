// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Reactive terrain and flowing mud own their radiance. Three still owns
// projection, shadow maps, fog, colour management and tone mapping.
import { NodeMaterial } from 'three/webgpu'
import * as T from 'three/tsl'
import { connections, instanceMatrix } from './material.js'
import { stage } from './graph.js'
import { readRecipe } from './recipe.js'

const includes = /#include <(?:common|shadowmap_pars_vertex|shadowmap_vertex|fog_pars_vertex|fog_vertex|bsdfs|packing|fog_pars_fragment|lights_pars_begin|shadowmap_pars_fragment|shadowmask_pars_fragment|tonemapping_fragment|colorspace_fragment|fog_fragment)>/g

function shadows(builder) {
  let mask = T.float(1), directional = 0, point = 0, spot = 0, coord
  if (builder.renderer.shadowMap.enabled && builder.object.receiveShadow && builder.lightsNode) {
    for (const lightNode of builder.lightsNode.getLightNodes(builder)) {
      const light = lightNode.light
      if (!light?.castShadow || !light.shadow) continue
      // Use the renderer's light node so the same shadow target is shared
      // with the other materials in this scene, including point lights.
      const color = lightNode.colorNode
      lightNode.setupShadow(builder)
      lightNode.colorNode = color
      mask = mask.mul(T.float(lightNode.shadowNode))
      if (light.isPointLight) point++
      if (light.isSpotLight) spot++
      if (light.isDirectionalLight) {
        directional++
        const bias = T.reference('normalBias', 'float', light.shadow)
        const p = T.positionWorld.add(T.normalWorld.mul(bias))
        coord = T.lightShadowMatrix(light).mul(T.vec4(p, 1))
      }
    }
  }
  return { mask, directional, point, spot, coord }
}

export function radianceMaterial(source, vertex, fragment, instanced, position, normal) {
  const { uniforms } = source
  const defines = { ...source.defines, ...(instanced ? { USE_INSTANCING: 1 } : {}) }
  const code = vertex.replace(includes, '')
  const vs = readRecipe(code, defines)
  const varyings = connections(vs)
  const material = new NodeMaterial()
  material.contextNode = T.context({ modelViewMatrix: T.highpModelViewMatrix })
  material.name = source.name
  material.fog = source.fog
  // The fifth view writes signed coordinates to a linear float target.
  const debugView = uniforms.debugView && T.reference('value', 'int', uniforms.debugView)
  if (debugView) material.setupFog = function (builder, output) {
    if (!builder.fogNode) return output
    const fogged = NodeMaterial.prototype.setupFog.call(this, builder, output)
    return T.select(debugView.equal(5), output, fogged)
  }
  material.lights = true
  material.positionNode = T.Fn(builder => {
    const receive = builder.renderer.shadowMap.enabled && builder.object.receiveShadow
    const program = stage(receive ? readRecipe(code, { ...defines, USE_SHADOWMAP: 1 }) : vs, uniforms, {
      ...varyings, normal: T.normalGeometry,
      instanceMatrix: instanced ? instanceMatrix(builder.object) : null,
    }, { texture2D: (tex, uv) => tex.sample(uv).level(T.float(0)) })
    program.run()
    return varyings[position]
  })()
  material.normalNode = T.transformNormalToView(normal ? varyings[normal].normalize() : T.vec3(0, 1, 0))
  material.fragmentNode = T.Fn(builder => {
    const { mask, directional, point, spot, coord } = shadows(builder)
    const fs = readRecipe(fragment.replace(includes, ''), {
      ...defines, NUM_DIR_LIGHT_SHADOWS: directional, NUM_POINT_LIGHT_SHADOWS: point,
      NUM_SPOT_LIGHT_SHADOWS: spot, ...(directional ? { USE_SHADOWMAP: 1 } : {}),
    })
    const colour = T.vec4(0).toVar()
    stage(fs, uniforms, {
      debugView,
      ...varyings, gl_FragColor: colour, vDirectionalShadowCoord: { element: () => coord },
    }, { getShadowMask: () => mask }).run()
    return colour
  })().context({ materialLightings: [] })
  source.addEventListener('dispose', () => material.dispose())
  return material
}
