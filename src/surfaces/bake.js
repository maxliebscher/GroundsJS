// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { DataTexture, LinearMipmapLinearFilter, LinearFilter, SRGBColorSpace } from 'three'
import { hashValues, hashWord } from '../hash.js'
import { smooth } from './base.js'
import { step } from '../prepared.js'

// Nearest and runner-up sites. Their distance difference narrows toward a joint.
export function cell(x, z, pitch, jitter = 0.86, out = {}) {
  x /= pitch
  z /= pitch
  let first = Infinity,
    second = Infinity,
    id,
    runner,
    u0,
    v0
  const i = Math.floor(x),
    j = Math.floor(z)
  for (let u = i - 1; u <= i + 1; u++)
    for (let v = j - 1; v <= j + 1; v++) {
      // Only the two winners need all four channels. Keep the other
      // seven candidates as integers, including in the texture bake.
      const h = hashWord(u, v, 239)
      const dx = x - u - 0.5 - jitter * ((h & 65535) / 65536 - 0.5)
      const dz = z - v - 0.5 - jitter * ((h >>> 16) / 65536 - 0.5)
      const d = dx * dx + dz * dz
      if (d < first) {
        second = first
        runner = id
        first = d
        id = h
        u0 = dx
        v0 = dz
      } else if (d < second) {
        second = d
        runner = h
      }
    }
  const r = Math.sqrt(first)
  out.edge = (Math.sqrt(second) - r) * pitch * 0.5
  out.r = r
  out.h = hashValues(id, out.h)
  out.runner = hashValues(runner, out.runner)
  out.u = u0
  out.v = v0
  out.margin = second - first
  return out
}

// Pigment is packed sRGB, gain is applied in linear space, depth is in metres.
export function pigment(rgb, gain = 1, depth = 0, out = {}) {
  out.rgb = rgb
  out.gain = gain
  out.depth = depth
  return out
}
export const pick = (palette, u) => palette[Math.floor(u * palette.length)]
export function joint(rgb, gain, edge, width, depth, grout = 0x594e40) {
  const face = smooth(width * 0.28, width, edge)
  return pigment(face < 0.18 ? grout : rgb, gain * (0.55 + 0.45 * face), depth * (face - 1))
}

// The published shader squared its sampled bytes. Encode those same linear
// values as sRGB so that interpolation and mipmap generation preserve light.
const pigmentLut = Uint8ClampedArray.from({ length: 256 }, (_, value) => {
  const linear = (value / 255) ** 2
  return 255 * (linear <= .0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - .055)
})

// Align the nominal humus depth (2.35 mm in an 11 mm range) with
// neutral bark. An integer offset preserves the quantised soil slopes.
export const humusBias = Math.round(255 * (.5 - .00235 / .011))

const sampleGLSL = `
vec4 bakedPixel;
vec2 bakedSlope;
#ifdef FOREST_ROOTS
vec3 rootProfile;
#endif
void readBake(sampler2D atlas,vec2 p,float relief){
  vec2 uv=(p-gBox.xy)/gBox.zw, texel=1./vec2(textureSize(atlas,0));
  vec2 dx=gDx/gBox.zw, dy=gDy/gBox.zw;
  bakedPixel=textureGrad(atlas,uv,dx,dy);
#ifdef FOREST_ROOTS
  // Only the red channel stores reflectance in a packed forest atlas.
  float lift=.16*bakedPixel.b;
  rootProfile=vec3((255.*bakedPixel.g-128.)/800.,lift,.5-bakedPixel.a);
  bakedPixel.rgb=vec3(1.,.52,.33)*bakedPixel.r;
#endif
  bakedSlope=vec2(0.);
  if(gDist<14.){
    vec2 neighbour=vec2(textureGrad(atlas,uv+vec2(texel.x,0.),dx,dy).a, textureGrad(atlas,uv+vec2(0.,texel.y),dx,dy).a);
    bakedSlope=clamp((neighbour-bakedPixel.a)*relief/(texel*gBox.zw),-1.,1.)*(1.-smoothstep(6.,14.,gDist));
  }
#ifdef FOREST_ROOTS
  bakedPixel.a-=${humusBias}./255.;
#endif
}`
export function baked(
  name,
  title,
  relief,
  paint,
  { material = 'stone', kind = material, hard = true, swell, rough = 0.89, pitch = 0.005, clods, finish = '', dataMap = false } = {},
) {
  // A point query consumes the depth immediately. Public paint() calls
  // still own their return value and can keep it for later use.
  const probe = {}
  const bakedColour = dataMap ? 'bakedPixel.rgb*bakedPixel.rgb' : 'bakedPixel.rgb'
  return {
    name,
    title,
    step: { kind, material, hard },
    family: hard ? 'paved' : 'loose',
    relief,
    swell,
    paint,
    dataMap,
    pitch,
    clods,
    depth: (x, z) => paint(x, z, undefined, probe).depth,
    chunks: [sampleGLSL],
    glsl: `void ${name}Surface(vec2 p,inout Surface s){
      vec3 stain=gTex(mat2(.8,.6,-.6,.8)*p*.087,.087), grit=gTex(p*1.73+stain.rg*.19,1.73);
      s.depth=-bakedPixel.a*${relief.toFixed(5)};
      s.ao=1.-.71*bakedPixel.a;
      s.lit=1.-.31*bakedPixel.a;
      s.colour=${bakedColour}*(.39+.62*grit.r+.60*stain.b);
      s.slope=bakedSlope+(grit.gb-.5)*${(rough * 0.32).toFixed(3)};
      s.rough=${rough.toFixed(3)};
      ${finish}
    }`,
  }
}

export function bakeLayer(l, size, centre, roots) {
  const { paint, pitch, relief, dataMap } = l.surface
  const [w, h] = size.map((v) => Math.min(roots ? 1280 : l.surface.bakeLimit ?? 1120,
    Math.ceil(v / ((roots ? .003 : pitch) * l.scale))))
  const footprint = Math.max(size[0] / w, size[1] / h) / l.scale
  const bytes = step(['layer', l.surface.name, w, h, ...size, ...centre, l.cos, l.sin, l.scale].join(), paintLayer)
  function paintLayer() {
    const data = new Uint8ClampedArray(w * h * 4)
    const point = [], pixel = {}
    // Finish narrow strips while neighbouring rows still share cached sites.
    const strip = l.surface.bakeStrip ? Math.max(1, Math.floor(l.surface.bakeStrip * l.scale * w / size[0])) : w
    for (let start = 0; start < w; start += strip) {
      const end = Math.min(start + strip, w)
      for (let j = 0; j < h; j++) for (let i = start; i < end; i++) {
        const x = centre[0] + ((i + 0.5) / w - 0.5) * size[0],
          z = centre[1] + ((j + 0.5) / h - 0.5) * size[1]
        if (pixel.coverage !== undefined) pixel.coverage = undefined
        const { rgb, gain, depth, coverage } = paint(
          (x * l.cos + z * l.sin) / l.scale,
          (z * l.cos - x * l.sin) / l.scale,
          footprint, pixel,
        )
        const k = 4 * (i + j * w)
        const g = dataMap ? 1 : Math.sqrt(gain)
        data[k] = (rgb >> 16) * g
        data[k + 1] = ((rgb >> 8) & 255) * g
        data[k + 2] = (rgb & 255) * g
        data[k + 3] = 255 * (coverage ?? -depth / relief)
        if (roots) {
          // Keep the squared pigment linear through filtering. GB carry
          // distance and lift. Where bark replaces humus, A holds grooves.
          data[k] = data[k] * data[k] / 255
          const cap = roots(x, z, point)
          const lift = cap[2] / l.scale
          data[k + 1] = 128 + 800 * cap[1] / l.scale
          data[k + 2] = 255 * lift / .16
          // Differentiate one continuous relief field. A step between two
          // alpha encodings would turn the collar into a row of wet facets.
          const soil = data[k + 3] + humusBias
          if (lift > .003) {
            const bark = 255 * (.5 - cap[3] / (relief * l.scale))
            data[k + 3] = soil + (bark - soil) * smooth(.003, .012, lift)
          } else data[k + 3] = soil
        } else if (!dataMap) {
          data[k] = pigmentLut[data[k]]
          data[k + 1] = pigmentLut[data[k + 1]]
          data[k + 2] = pigmentLut[data[k + 2]]
        }
      }
    }
    return new Uint8Array(data.buffer)
  }
  const map = new DataTexture(bytes, w, h)
  if (roots) map.userData.forestRoots = true
  else if (!dataMap) map.colorSpace = SRGBColorSpace
  map.generateMipmaps = true
  map.minFilter = LinearMipmapLinearFilter
  map.magFilter = LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}
