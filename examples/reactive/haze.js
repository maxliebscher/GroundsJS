// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Haze takes the colour of the sky behind it, so a far tree can fade into
// that sky but never outshine it. One curve serves the dome, the far hills
// and the fog of both renderers.
import { Color, Fog } from 'three'

const level = 0.03, climb = 3.4
/** Share of the zenith colour at a height of the view direction, from 0 to 1. */
export const zenithShare = rise => 1 - Math.exp(-climb * Math.max(0, rise - level))

/** tsl is the module three/tsl for the node renderer, or nothing for WebGL. */
export function makeHaze(scene, near, far, tsl) {
  const low = { value: new Color() }, zenith = { value: new Color() }, horizon = scene.fog = new Fog(0xffffff, near, far)
  const seen = new WeakSet()
  if (tsl) {
    const { cameraPosition, exp, float, fog, max, mix, positionWorld, rangeFogFactor, uniform } = tsl
    const base = uniform(low.value)
    const top = uniform(zenith.value)
    const rise = max(0, positionWorld.sub(cameraPosition).normalize().y.sub(level))
    scene.fogNode = fog(mix(base, top, float(1).sub(exp(rise.mul(-climb)))), rangeFogFactor(float(near), float(far)))
  }
  function patch(material) {
    if (seen.has(material) || !material.fog) return
    seen.add(material)
    material.onBeforeCompile = shader => {
      shader.uniforms.fogHorizon = low; shader.uniforms.fogZenith = zenith
      shader.vertexShader = shader.vertexShader.replace('#include <fog_pars_vertex>', '#include <fog_pars_vertex>\nvarying vec3 vFogView;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvFogView = mvPosition.xyz;')
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\nuniform vec3 fogHorizon, fogZenith;\nvarying vec3 vFogView;')
        .replace('#include <fog_fragment>', `float fogRise = max(0., dot(normalize(vFogView), (viewMatrix * vec4(0., 1., 0., 0.)).xyz) - ${level.toFixed(3)});
          // WebGL adds fog after the conversion to screen colours.
          vec3 fogSky = mix(fogHorizon, fogZenith, 1. - exp(-${climb.toFixed(2)} * fogRise));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(fogSky, 1.)).rgb, smoothstep(fogNear, fogFar, vFogDepth));`)
    }
    material.customProgramCacheKey = () => 'sky-haze'
    material.needsUpdate = true
  }
  return {
    /** Patch every material below a group. Needed once, for WebGL only. */
    cover(group) { if (!tsl) group.traverse(o => { if (o.material) patch(o.material) }) },
    set(floor, high) { horizon.color.copy(floor); low.value.copy(floor); zenith.value.copy(high) }
  }
}
