// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { DataTexture, LinearFilter, RedFormat, Vector2, Vector3, Vector4 } from 'three'
import { HASH_GLSL } from './hash.js'
import { checkHost, ownMaterial } from './ownership.js'

const num = (name, v, min) => { if (!Number.isFinite(v) || v < min) throw new RangeError(`${name} must be at least ${min}`); return v }
/** Which strips are ploughed, as 16 numbers of 16 bits: strip -128 to 127 counted across the field. */
export function stripBits(ploughed) {
  const bits = new Array(16).fill(0)
  for (let i = 0; i < 256; i++) if (ploughed(i - 128)) bits[i >> 4] += 2 ** (i & 15)
  return bits
}
// One byte per place over the square of `reach` around the centre, about half a metre fine.
function maskMap(mask, reach, [x, z]) {
  const n = Math.max(2, Math.min(1024, Math.ceil(reach * 4))), data = new Uint8Array(n * n), at = i => ((i + 0.5) / n * 2 - 1) * reach
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) data[j * n + i] = Math.round(255 * Math.max(0, Math.min(1, +mask(x + at(i), z + at(j)) || 0)))
  const t = new DataTexture(data, n, n, RedFormat); t.minFilter = t.magFilter = LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true
  return t
}

/**
 * Plough land for any large ground sheet with a standard material: open fields where the fine ground ends. Ridges run along the
 * strips, broken into clods. They exist in colour and light only and fade before they could shimmer.
 * Calling it again on the same material replaces its fields, the shader is patched once.
 */
export function ploughMaterial(material, options) {
  checkHost(material)
  return installFurrows(material, prepareFurrows(options), true)
}

export function prepareFurrows({ bearing = 0, width = 17, centre = [0, 0], ploughed = () => true, spacing = 0.32, depth = 0.09, balk = 0.5, soil = [[0.055, 0.036, 0.022], [0.19, 0.135, 0.085]], near = 0, far = 260, amount = 1, mask } = {}) {
  num('width', width, 0.5); num('spacing', spacing, 0.05); num('depth', depth, 0); num('balk', balk, 0); num('near', near, 0); num('amount', amount, 0); num('far', far, 0)
  if (![bearing, centre[0], centre[1]].every(Number.isFinite)) throw new RangeError('bearing and centre must be finite')
  if (!(far > near)) throw new RangeError('far must be more than near')
  if (mask !== undefined && typeof mask !== 'function') throw new TypeError('mask must be a function of x and z')
  const dark = new Vector3(...soil[0]), light = new Vector3(...soil[1])
  const bits = stripBits(ploughed), row = i => new Vector4(...bits.slice(i * 4, i * 4 + 4))
  return {
    fieldMask: { value: mask ? maskMap(mask, far, centre) : null }, fieldReach: { value: far },
    fieldTurn: { value: new Vector2(Math.cos(bearing), Math.sin(bearing)) }, fieldStrip: { value: new Vector4(centre[0], centre[1], width, balk) }, fieldBits: { value: [0, 1, 2, 3].map(row) },
    fieldRidge: { value: new Vector4(spacing, depth, near, far) }, fieldAmount: { value: Math.min(1, amount) }, fieldDark: { value: dark }, fieldLight: { value: light }
  }
}

export function installFurrows(material, uniforms, borrowed = false) {
  ownMaterial(material, borrowed).setFurrows(uniforms, patchFurrows)
  return material
}

function patchFurrows(shader, uniforms) {
  const masked = uniforms.fieldMask.value !== null
  // Both ground recipes set colour and normals after the standard maps.
  // Keep the ordinary material hook for a standalone field.
  const finish = shader.fragmentShader.includes('/* ground-finish */')
    ? '/* ground-finish */' : '#include <normal_fragment_maps>'
  for (const [part, code] of [['common', shader.vertexShader], ['project_vertex', shader.vertexShader], ['common', shader.fragmentShader], ['alphamap_fragment', shader.fragmentShader], ['normal_fragment_maps', shader.fragmentShader]])
    if (!code.includes(`#include <${part}>`)) throw new Error(`ploughMaterial() needs #include <${part}> in the shader. An earlier onBeforeCompile removed it`)
  Object.assign(shader.uniforms, uniforms)
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vField;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvField = (modelMatrix * vec4(transformed, 1.)).xyz;')
  // Move the ground's shared hash ahead of the furrows, its first caller.
  shader.fragmentShader = shader.fragmentShader.replace(HASH_GLSL, '').replace('#include <common>', `#include <common>
      varying vec3 vField; uniform vec2 fieldTurn; uniform vec4 fieldStrip, fieldBits[4], fieldRidge; uniform float fieldAmount;${masked ? ' uniform sampler2D fieldMask; uniform float fieldReach;' : ''} uniform vec3 fieldDark, fieldLight;
      ${HASH_GLSL}
      float fieldNoise(vec2 p){ ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(hash4(i, 31u).x, hash4(i + ivec2(1, 0), 31u).x, f.x), mix(hash4(i + ivec2(0, 1), 31u).x, hash4(i + ivec2(1), 31u).x, f.x), f.y); }
      // Broken lumps of very different size, the highest one wins.
      float fieldLumps(vec2 p){
        ivec2 c = ivec2(floor(p)); float top = 0.;
        for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) {
          vec4 h = hash4(c + ivec2(i, j), 37u); vec2 d = p - (vec2(c + ivec2(i, j)) + .15 + .7*h.xy); float r = .28 + .62*h.z*h.z, turn = h.w*6.28;
          d = vec2(d.x*cos(turn) + d.y*sin(turn), (d.y*cos(turn) - d.x*sin(turn))*(1.1 + .7*h.w)); float k = max(abs(d.x)*.8 + abs(d.y)*.6, max(abs(d.y), abs(d.x)*.95));
          top = max(top, r*min(1., 1.9*(1. - k/r)));
        }
        return top;
      }
      // Ridge, clods and height in metres at a place across and along the furrows. fade.x keeps the ridges, fade.y the clods.
      vec3 fieldRelief(vec2 q, vec2 fade){
        float bend = .16*fieldNoise(q*vec2(.35, .6)) + .1*fieldNoise(q*4.), ridge = .5 + .5*sin((q.x/fieldRidge.x + bend)*6.2832);
        float clod = fade.y > 0. ? fieldLumps(q*7.5 + .5*fieldNoise(q*14.))*.8 + fieldLumps(q*19. + 5.)*.3 + fieldNoise(q*34.)*.12 : .5; clod = mix(.5, clod, fade.y);
        ridge = mix(.5, ridge, fade.x);
        return vec3(ridge, clod, fieldRidge.y*(ridge + (clod - .5)*.75));
      }`)
      .replace(finish, `${finish}
      vec2 fieldAt = vField.xz - fieldStrip.xy; fieldAt = vec2(fieldAt.x*fieldTurn.x + fieldAt.y*fieldTurn.y, fieldAt.y*fieldTurn.x - fieldAt.x*fieldTurn.y);
      float fieldOn = 0.; vec2 fieldFade = vec2(0.);
      {
        float s = fieldAt.x/fieldStrip.z, cell = floor(s), rim = min(s - cell, cell + 1. - s)*fieldStrip.z, reach = length(vField.xz - fieldStrip.xy), px = max(fwidth(fieldAt.x), fwidth(fieldAt.y));
        int n = int(cell) + 128;
        if (n >= 0 && n < 256) { float word = fieldBits[n >> 6][(n >> 4) & 3]; fieldOn = float((int(word) >> (n & 15)) & 1); }
        fieldOn *= fieldAmount*(1. - smoothstep(fieldRidge.w*.8, fieldRidge.w, reach));
        if (fieldStrip.w > 0.) fieldOn *= smoothstep(fieldStrip.w*.55, fieldStrip.w, rim + .3*fieldNoise(fieldAt*1.7) - .15 + 1e-4);
        if (fieldRidge.z > 0.) fieldOn *= smoothstep(fieldRidge.z*.9, fieldRidge.z, reach);
${masked ? '        fieldOn *= texture2D(fieldMask, (vField.xz - fieldStrip.xy)/(2.*fieldReach) + .5).r;\n' : ''}        fieldFade = vec2(1. - smoothstep(fieldRidge.x*.22, fieldRidge.x*.6, px), 1. - smoothstep(.012, .045, px));
        if (fieldOn > .01) {
          vec3 r = fieldRelief(fieldAt, fieldFade); float fine = mix(.5, fieldNoise(fieldAt*70.), fieldFade.y);
          vec3 earth = mix(fieldDark, fieldLight, clamp(.2 + .5*r.x + (r.y - .5)*.75, 0., 1.))*(.82 + .36*fieldNoise(fieldAt*vec2(.3, .05) + 3.))*(.8 + .4*fine);
          diffuseColor.rgb = mix(diffuseColor.rgb, earth, fieldOn);
        }
      }
      if (fieldOn > .01 && fieldFade.x > 0.) {
        const float e = .012; float h = fieldRelief(fieldAt, fieldFade).z;
        vec2 slope = (vec2(fieldRelief(fieldAt + vec2(e, 0.), fieldFade).z, fieldRelief(fieldAt + vec2(0., e), fieldFade).z) - h)/e*fieldOn*.6;
        vec3 lean = vec3(slope.x*fieldTurn.x - slope.y*fieldTurn.y, 0., slope.x*fieldTurn.y + slope.y*fieldTurn.x);
        normal = normalize(normal - (viewMatrix*vec4(lean, 0.)).xyz);
      }`)
}
