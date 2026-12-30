// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { MeshStandardMaterial } from 'three'
import { cover } from './cover.js'
import { rimeFacets, rimeUnit } from './optics.js'

function finish({ sun, colour, grain, light, state, pivot, texturePhase, chartPhase, localAxes, bounce, loose = false, lifted = false }, solid) {
  const track = state && !solid
  const material = new MeshStandardMaterial({ color: solid ? 0xf3faff : 0xe7f0f7, roughness: loose ? .965 : solid ? .78 : .81, vertexColors: loose })
  material.customProgramCacheKey = () => 'rime/' + Number(solid) + '/' + Number(track) + '/' + Number(loose) + '/' + Number(lifted)
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      rimeSun: { value: sun }, rimeTint: { value: colour }, rimePores: { value: grain },
      rimeOrigin: { value: pivot }, rimeTexturePhase: { value: texturePhase }, rimeChartPhase: { value: chartPhase },
      rimeLight: { value: light.map }, rimeAxes: { value: localAxes }, rimeClear: { value: light.clear },
    })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 rimeOrigin; varying vec3 rimeAt;' +
        (loose ? 'varying vec3 rimeChip, rimeCut;' : '') +
        (track ? 'attribute vec4 groundState; varying float rimeMark;' : '') +
        (lifted ? 'attribute float tmLift; varying float rimeHeight;' : ''))
      .replace('#include <project_vertex>', `
        #include <project_vertex>
        vec4 rimeSite = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          rimeSite = instanceMatrix * rimeSite;
        #endif
        vec3 rimeAnchor = modelMatrix[3].xyz - vec3(rimeOrigin.x, 0., rimeOrigin.y);
        rimeAt = mat3(modelMatrix) * rimeSite.xyz + rimeAnchor;
        ${loose ? 'rimeChip = position; rimeCut = normal;' : ''}
        ${track ? 'rimeMark = groundState.y;' : ''}
        ${lifted ? 'rimeHeight = tmLift;' : ''}
      `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec3 rimeAt;
      uniform vec3 rimeSun, rimeTint;
      uniform vec4 rimeAxes, rimeClear, rimeTexturePhase, rimeChartPhase;
      uniform sampler2D rimeLight, rimePores;
      ${track ? 'varying float rimeMark;' : 'const float rimeMark = 0.;'}
      ${lifted ? 'varying float rimeHeight;' : ''}
      ${rimeUnit}
      ${loose ? 'varying vec3 rimeChip, rimeCut;' : solid ? '' : rimeFacets}
    `).replace('#include <lights_physical_fragment>', `
      vec3 rimeN = inverseTransformDirection(nonPerturbedNormal,viewMatrix);
      vec2 rimeUv = vec2(dot(rimeAt.xz, rimeAxes.xy), dot(rimeAt.zx, rimeAxes.xy * vec2(1., -1.))) + rimeAxes.zw;
      vec2 rimeGap = abs(rimeUv - .5);
      vec4 rimeFlux = mix(texture2D(rimeLight, rimeUv), rimeClear, smoothstep(.44, .499, max(rimeGap.x, rimeGap.y)));
      ${lifted ? 'rimeFlux = mix(rimeFlux, rimeClear, .57 * smoothstep(.003, .042, rimeHeight));' : ''}
      vec3 rimeEye = rimeUnit((vec4(vViewPosition, 0.) * viewMatrix).xyz);
      vec3 rimeHalf = rimeUnit(rimeSun + rimeEye);
      ${solid ? `
        float rimeFlash = pow(clamp(dot(rimeHalf, rimeN), 0., 1.), 2690.) * 4.9;
        float rimeValue = 1.;
      ` : loose ? `
        float rimeFlash = 0.;
        vec3 rimePart = rimeCut * rimeCut;
        rimePart /= max(1e-8, dot(rimePart, vec3(1.)));
        vec3 rimeLocal = rimeChip * .19 + vec3(.16, .64, .13);
        vec4 rimePuff = texture2D(rimePores, rimeLocal.zy) * rimePart.x +
          texture2D(rimePores, rimeLocal.xz) * rimePart.y + texture2D(rimePores, rimeLocal.xy) * rimePart.z;
        // The open cut receives more sky than a downward-facing fleck.
        // Leave the half-angle response to the crystalline material.
        float rimeRoof = clamp(.788 + .236 * rimeN.y + .233 * dot(rimeN, rimeSun), .49, 1.12);
        float rimeValue = (1.077 + (rimePuff.b - .5) * .81) * rimeRoof;
      ` : `
        vec3 rimeW = rimeN * rimeN;
        rimeW *= rimeW;
        rimeW /= dot(rimeW, vec3(1.));
        vec3 rimeFine = rimeAt * 26.93 + vec3(.145, .54, .82) + vec3(rimeTexturePhase.x, 0., rimeTexturePhase.y);
        vec4 rimeDust = texture2D(rimePores, rimeFine.zy) * rimeW.x +
          texture2D(rimePores, rimeFine.xz) * rimeW.y + texture2D(rimePores, rimeFine.xy) * rimeW.z;
        vec3 rimeQ = rimeAt * 10.77 + vec3(rimeTexturePhase.z, 0., rimeTexturePhase.w);
        vec4 rimeX = texture2D(rimePores, rimeQ.zy);
        vec4 rimeY = texture2D(rimePores, rimeQ.xz);
        vec4 rimeZ = texture2D(rimePores, rimeQ.xy);
        vec4 rimeG = rimeX * rimeW.x + rimeY * rimeW.y + rimeZ * rimeW.z;
        vec2 rimeChart = rimeAt.xz;
        vec4 rimeDruse = mix(vec4(.5), texture2D(rimePores, rimeChart * 3.64 + rimeChartPhase.xy), rimeW.y);
        vec3 rimeSlope = vec3(0., rimeX.g - .5, rimeX.r - .5) * rimeW.x +
          vec3(rimeY.r - .5, 0., rimeY.g - .5) * rimeW.y + vec3(rimeZ.r - .5, rimeZ.g - .5, 0.) * rimeW.z;
        rimeSlope += vec3(rimeDruse.r - .5, 0., rimeDruse.g - .5) * .49;
        rimeSlope += vec3(rimeDust.r - .5, rimeDust.b - .5, rimeDust.g - .5) * .61;
        normal = normalize(normal + mat3(viewMatrix) * rimeSlope * (.46 - .18 * rimeMark));
        roughnessFactor = .85 - .32 * rimeMark;
        float rimeValue = 1. + (rimeG.b - .5) * .34 + (rimeDruse.b - .5) * .128 + (rimeDust.b - .5) * .28;
        vec2 rimeDx = dFdx(rimeChart), rimeDy = dFdy(rimeChart);
        float rimeFoot = max(length(rimeDx), length(rimeDy));
        float rimeFlash = rimeSparkle(rimePores, rimeChartPhase.zw, rimeChart, rimeFoot, rimeHalf, rimeN)
          * rimeW.y * (1. - rimeMark * .57);
      `}
      #include <lights_physical_fragment>
    `).replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      vec3 rimeSource = clamp(directionalLights[0].color, 0., 1.);
      vec3 rimeSolar = rimeTint * rimeSource;
      float rimeGate = smoothstep(.003, .064, dot(reflectedLight.directDiffuse, vec3(.33333)));
      reflectedLight.directSpecular += rimeSolar * rimeFlash * rimeGate;
      reflectedLight.directSpecular *= rimeFlux.a;
      reflectedLight.directDiffuse *= rimeFlux.a;
      #endif
    `).replace('#include <opaque_fragment>', `
      #if NUM_DIR_LIGHTS > 0
      ${bounce ? `outgoingLight += rimeSolar * (vec3(${bounce.join(',')}) +
        rimeFlux.a * (${solid ? '.037 + .083' : '.148 + .161'} * max(0., rimeN.y)));` : ''}
      outgoingLight = (outgoingLight * (.394 + .406 * rimeFlux.a) + rimeFlux.rgb * rimeSource) * rimeValue;
      ${lifted ? `
        float rimeBack = smoothstep(.36, .91, -dot(rimeSun, rimeEye));
        float rimeInside = (.187 + .22 * (.5 * dot(rimeN, rimeSun) + .5)) * smoothstep(.001, .023, rimeHeight);
        outgoingLight += rimeSource * mix(rimeTint, vec3(.76, .93, 1.13), .73) *
          (rimeBack * rimeInside * (.73 + .27 * rimeFlux.a) * rimeValue);
      ` : ''}
      #else
      outgoingLight *= rimeValue;
      #endif
      #include <opaque_fragment>
    `)
  }
  return material
}

export function createSnowSurface(options) { return cover(options, finish) }
