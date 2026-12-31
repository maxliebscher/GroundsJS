// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated moss support and lighting on woodland slopes.
// Modified the node finish for narrow joints, wet gaps and wet ground around bark.
// Share the pine bed with host trees without packing a second root field.
import { qualitySettings } from './quality.js'
import { grainTexture } from './snow/habits.js'
import { siteFields } from './surfaces/history.js'
import { growthDefines } from './moss.js'
import {wheelGLSL} from './wheel-map.js'
import {soleGLSL} from './sole-map.js'
import { mineralMap, mineralGLSL, needleMap } from './mineral.js'
import { bakeLayer, humusBias } from './surfaces/bake.js'
import { driftGLSL, revealGLSL, revealLayer, usesReveal } from './surfaces/reveal.js'
import { accumulation, checkWeather, weatherField, weatherGLSL } from './weather.js'
import { checkArea, checkSun, finite } from './validation.js'
import {
  Color,
  DataUtils,
  FloatType,
  HalfFloatType,
  LinearMipmapLinearFilter,
  UnsignedByteType,
  MeshStandardMaterial,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import { contactField } from './contacts.js'
import { FieldTexture, fieldUpload, packField, shaderFields } from './fields.js'
import { step } from './prepared.js'
import { INPUT_GLSL } from './shading.js'
import { getSurface } from './surfaces/index.js'
import { noiseTexture } from './textures.js'
import { buildWithMaterial, checkHost, copyHost, ownerOf } from './ownership.js'
import { TRACK_GLSL, trackField } from './tracks.js'

// Keep frequently written numbers in a shape separate from texture and
// vector uniforms. This lets engines store a double in place instead of
// allocating a boxed number on each time or weather update.
class Scalar {
  constructor(value) { this.value = value }
}

const LEVELS = { high: 2, medium: 1, low: 0 },
  RELIEF = { high: 9, medium: 0, low: 0 }
const clamp = (v) => Math.max(0, Math.min(1, v)),
  fn = (v) => (typeof v === 'function' ? v : () => v),
  num = (v) => {
    const s = String(+v.toFixed(6))
    return /[.e]/.test(s) ? s : s + '.'
  }

/** Checks and completes a list such as ['slabs', { surface: 'sand', mask, angle, scale }]. */
export function readLayers(layers) {
  if (!Array.isArray(layers) || !layers.length || layers.length > 4) throw new RangeError('Give one to four layers')
  return layers.map((l, i) => {
    const o = typeof l === 'string' ? { surface: l } : l,
      surface = typeof o.surface === 'string' ? getSurface(o.surface) : o.surface,
      angle = o.angle ?? 0,
      scale = o.scale ?? 1,
      tint = o.tint == null ? null : Array.isArray(o.tint) ? o.tint : new Color(o.tint).toArray()
    if (!surface?.glsl) throw new TypeError('A layer needs a surface name or description')
    if (i && typeof o.mask !== 'function') throw new TypeError(`Layer ${i} (${surface.name}) needs a mask from 0 to 1`)
    if (!(scale > 0) || !Number.isFinite(scale) || !Number.isFinite(angle)) throw new RangeError('Invalid layer angle or scale')
    if (surface.world && (angle || scale !== 1)) throw new RangeError(`${surface.name} cannot be turned or scaled`)
    if (tint && !(tint.length === 3 && tint.every((v) => v >= 0 && Number.isFinite(v))))
      throw new RangeError('A tint is a colour or three linear factors')
    return { surface, mask: i ? o.mask : null, tint, angle, scale, cos: Math.cos(angle), sin: Math.sin(angle) }
  })
}
/** Sample a layer without allocating a coordinate pair at each point. */
export function atLayer(l, x, z, sample, owner = l.surface) {
  return sample.call(owner, (x * l.cos + z * l.sin) / l.scale, (z * l.cos - x * l.sin) / l.scale)
}

export { chunk as surfaceChunks }
function chunk(layers) {
  const list = layers.map((l, i) => `uniform vec3 gFrame${i}, gLayerTint${i};` +
      (l.surface.paint ? ` uniform sampler2D gBake${i};` : '')),
    add = (s) => {
      if (s && !list.includes(s)) list.push(s)
    }
  for (const { surface } of layers) {
    for (const n of surface.needs ?? []) add(getSurface(n).pars)
    for (const c of surface.chunks ?? []) add(c)
    add(surface.pars)
    add(surface.glsl)
  }
  if (layers.length > 1) add(revealGLSL)
  if (layers.some((l, i) => i && l.surface.name === 'sand')) add(driftGLSL)
  // Keep two-argument track reads bilinear in custom surfaces. Commas
  // inside the UV expression belong to nested calls, not a mip bias.
  return list.join('\n').replace(/\btexture(?:2D)?\s*\(\s*gTrack\s*,/g, (call, start, code) => {
    let depth = 0
    for (let i = start + call.length; i < code.length; i++) {
      if (code[i] === '(') depth++
      else if (code[i] === ')' && depth-- === 0) return 'linearField(gTrack,'
      else if (code[i] === ',' && !depth) break
    }
    return call
  })
}

// The atlas follows the patch. Turn its slope into layer coordinates before
// adding local grain, then return the combined slope to the ground once.
export function sampleLayer(surface, i, point = 'p') {
  const name = surface.shader ?? surface.name
  const bake = surface.paint
    ? `readBake(gBake${i},p,${num(surface.relief)}*frame.z); bakedSlope = R*bakedSlope;`
    : ''
  return `{
    vec3 frame = gFrame${i};
    mat2 R = mat2(frame.x, -frame.y, frame.y, frame.x);
    ${bake}
    gDx = R*wx/frame.z; gDy = R*wy/frame.z; gFp = max(1e-7, fp/frame.z);
    gV = vec3(R*V.xz, V.y).xzy; gSunL = vec3(R*gSun.xz, gSun.y).xzy;
    ${name}Surface(R*${point}/frame.z, t);
    t.slope = t.slope*R; t.depth *= frame.z;
    gDx = wx; gDy = wy; gFp = fp; gV = V; gSunL = gSun;
  }`
}

function main(layers, local, upOnly, extra, tracks, weather, caps) {
  // The mineral finish follows the revealed share. Raw masks would leave
  // coarse grain on covered wood and smear fine sand over exposed crowns.
  const mixedSnow = layers.length > 1 && layers.some(l => l.surface.name === 'snow')
  const wood = layers.some(l => l.surface.family === 'wood')
  const sand = layers.some(l => l.surface.step.kind === 'sand')
  function grainWeights(surface, i) {
    function share(name, on) {
      const weight = on ? '1.' : '0.'
      return i ? `${name}=mix(${name},${weight},a);` : `${name}=${weight};`
    }
    const weights = (wood ? share('gTimber', surface.family === 'wood') : '') +
      (mixedSnow ? share('gSnowShare', surface.name === 'snow') : '')
    if (!sand) return weights
    // A sandy step can also describe a compacted trail. Preserve its
    // established projection in each path. Only loose sand opts in here.
    if (surface.step.kind === 'sand' && surface.name !== 'sand')
      return weights + `
#ifdef GROUND_DEPTH
    ${share('gSand', true)}
#else
    ${share('gSand', false)}
#endif
`
    return weights + share('gSand', surface.name === 'sand')
  }
  function call({ surface }, i) {
    const finish = (tracks && surface.family === 'loose' && !surface.maps ? ' tracks(t);' : '') +
      ` t.colour *= gLayerTint${i};`
    const name = surface.shader ?? surface.name
    if (surface.world)
      return `gDx = wx; gDy = wy; gFp = fp; gV = V; gSunL = gSun; gLit = 1.; gAo = 1.; ${name}Surface(p, t); if (t.wets < .5 || ${!!surface.maps}) { t.ao = gAo; t.lit = gLit; }` + finish
    return sampleLayer(surface, i) + finish
  }
  const over = layers
    .slice(1)
    .map(
      (l, k) => `
    { float m = mask[${k}]; if (m > .002) { Surface t = blank; ${call(l, k + 1)}
      ${revealLayer(layers[k].surface, l.surface,
        `float a = clamp((m + (clamp(-s.depth/${num(Math.max(0.004, layers[k].surface.relief ?? 0.004))}, 0., 1.) - .5 + (edge.g - .5)*.9)*2.*m*(1. - m) - .5)/.16 + .5, 0., 1.);`)}
      ${grainWeights(l.surface, k + 1)}
      s.colour = mix(s.colour, t.colour, a); s.slope = mix(s.slope, t.slope, a); s.rough = mix(s.rough, t.rough, a); s.metal = mix(s.metal, t.metal, a); s.ao = mix(s.ao, t.ao, a); s.lit = mix(s.lit, t.lit, a); s.depth = mix(s.depth, t.depth, a); s.pores = mix(s.pores, t.pores, a); s.wets = mix(s.wets, t.wets, a); } }`,
    )
    .join('')
  return /* glsl */ `{ mat3 basis = mat3(${local ? 'modelViewMatrix' : 'viewMatrix'}); float groundScale = ${local ? 'length(modelViewMatrix[0].xyz)' : '1.'}; vec3 wn = normalize(normal*basis); vec2 p = gWp.xz, wx = dFdx(p), wy = dFdy(p);
    ${upOnly ? 'if (wn.y > .6)' : ''} {
#if defined(SUN_JOINTS) || defined(SUN_SNOW)
    gSunHeight=dot(wn,gSun);
    gSunMatch=step(.9995,dot(gSun,normalize(directionalLights[0].direction*basis)));
#endif
    float fx = length(wx), fy = length(wy), fp = max(1e-7, min(max(fx, fy), 4.*min(fx, fy))); vec3 V = normalize(vViewPosition*basis); gDx = wx; gDy = wy; gFp = fp; gDist = length(vViewPosition)/groundScale; vec4 info = texture2D(gMap, (p - gBox.xy)/gBox.zw); gI = info.rgb;
    vec3 edge = gTex(p*.9, .9), spot = gTex(p*.23 + .4, .23); gWear = clamp(gWearAll*2.*info.a, 0., 1.);${tracks ? ' trackStart(p, wx, wy);' : ''}
    const Surface blank = Surface(vec3(.5), vec2(0.), 1., 0., 1., 1., 0., .5, 1.); Surface s = blank; ${layers.length > 1 || extra ? 'vec4 mask = texture2D(gMask, (p - gBox.xy)/gBox.zw);' : ''}
#ifdef SUN_SNOW
    gRimeNormal=vec3(gFrame0.x*wn.x+gFrame0.y*wn.z,wn.y,gFrame0.x*wn.z-gFrame0.y*wn.x);
#endif
    ${grainWeights(layers[0].surface, 0)}
    ${layers.length > 1 && layers[0].surface.name === 'fieldConcrete' ? `
    // Keep the folded face exposed, but skip the concrete samples
    // wherever the soil above it is opaque.
    if(gState.x<-.5) mask.rg=vec2(0.);
    bakedPixel=vec4(0.);
    if(mask.r<.999)` : ''}
    { Surface t = blank; ${call(layers[0], 0)} s = t; }${over}
#ifdef THATCH
    // Fine stems pressed into the bed survive on the flanks, thinning
    // out where the next wheel rolls over the same ground.
    vec4 fibre=soilSample(gThatch,p*1.72,1.72*wx,1.72*wy);
    float roots=${layers.length > 1 ? '4.*mask.r*(1.-mask.r)*smoothstep(.24,.66,.64*spot.g+.36*edge.b)' : '0.'};
    float thatch=clamp(fibre.a*((.21+.53*spot.g)*(1.-.91*gWear)+roots),0.,1.);
    vec3 straw=mix(vec3(.043,.027,.014),vec3(.43,.285,.128),fibre.r*fibre.r);
    straw*=1.+.42*roots;
    s.colour*=1.-.23*roots;
    s.colour=mix(s.colour,straw,thatch);
    s.slope+=(fibre.gb-.5)*thatch;
#endif
#ifdef LIVING_WET
    gLevel=smoothstep(.971,.998,dot(normal,mat3(viewMatrix)*vec3(0.,1.,0.)));
#endif
    /* ground-depth */
${
  caps
    ? `
    { vec4 cap=texture2D(gCaps,(p-gCapBox.xy)/gCapBox.zw);
      float amount=smoothstep(.13,.41,max(cap.r,cap.g));
      vec3 grain=gTex(p*14.37,14.37);
      vec3 knot=gTex(p*1.18,1.18);
      vec2 texel=1./vec2(textureSize(gCaps,0)), uv=(p-gCapBox.xy)/gCapBox.zw;
      vec2 ridge=vec2(texture2D(gCaps,uv+vec2(texel.x,0.)).a,texture2D(gCaps,uv+vec2(0.,texel.y)).a);
      vec2 relief=clamp((cap.a-ridge)/(texel*gCapBox.zw),-.87,.87);
      vec3 bark=mix(vec3(.18,.151,.117),vec3(.317,.285,.239),knot.b);
      s.colour=mix(s.colour,mix(bark,vec3(.21,.185,.16),cap.g)*(.29+1.41*grain.g),amount);
      s.ao=mix(s.ao,(.59+.41*smoothstep(.0,.043,cap.b))*(.8+.2*smoothstep(-.0014,.0008,cap.a)),amount);
      s.slope=mix(s.slope,(grain.rb-.5)*.46+relief*cap.r*(1.-smoothstep(2.,6.,gDist)),amount);
      s.wets*=1.-amount*.76; s.depth*=1.-amount; s.metal*=1.-amount; s.rough=mix(s.rough,.94,amount);
    }`
    : ''
}
${
  extra
    ? `
    // Dust gathers in joints first and leaves the lanes that feet keep clear
    { float low = max(clamp(-s.depth/.004, 0., 1.), clamp((1. - s.ao)*2.5, 0., 1.)), d = clamp(mask.a*(.40 + .70*spot.b + .55*low)*(1. - .55*gWear*(1. - low)), 0., .92); s.colour = mix(s.colour, vec3(.42,.365,.285)*(.90 + .20*edge.r), d); s.rough = mix(s.rough, .94, d); s.metal *= 1. - d; s.slope *= 1. - .6*d; s.pores = mix(s.pores, .9, d); }`
    : ''
}
#ifdef COVER
    plantCover(p, gDist, s.colour, s.slope);
#endif
#ifdef GROWTH
    mossUp=abs(wn.y);
#endif
#ifdef NODE_MOSS
    mossFrame(wn,edge,spot);
#endif
#ifdef LIVING_WET
    // At full coverage even an unmarked bed can carry a film.
    float wet=clamp(info.g+gWet*(.94+.13*gState.w)+(spot.g-.5)*.26*smoothstep(0.,.35,gWet),0.,1.)*s.wets;
#else
    float wet = clamp(info.g + gWet*(.62 + .45*gState.w) + (spot.g - .5)*.34*smoothstep(0., .2, gWet), 0., 1.)*s.wets;
#endif
    if (gDrops > 0. && info.g > .10 && gDist < 9.) { vec2 c = p*23., f = fract(c) - .5; vec4 h = hash4(ivec2(floor(c)), 83u); wet = max(wet, step(1. - gDrops*smoothstep(.10, .55, info.g)*.7, h.x)*smoothstep(.05 + .30*h.y*h.y, .02 + .22*h.y*h.y, length(f + (h.zw - .5)*.62))*smoothstep(9., 4., gDist)*.62*s.wets); }
    /* ground-litter */
    ${weather ? 'weather(p,gTex(p*5.7+spot.rb*.81,5.7),s,wet);' : ''}
#ifdef LIVING_WET
    vec2 bedSlope=s.slope;
#endif
#ifdef LITTER_MAT
    vec3 leafColour=s.colour;
    vec2 leafSlope=s.slope;
#endif
#ifndef SNOW_BED
#ifdef HEATH
    float pad=smoothstep(.19,.62,texture2D(gDeposit,(p-gBox.xy)/gBox.zw).r);
    vec3 before=s.colour; vec2 beforeSlope=s.slope;
    mineral(p,wx,wy,s);
#ifdef LAVA_MOSS
    // A thick mat hides mineral glints. Grazing light catches hair
    // tips above a softer diffuse surface, particularly on backlit rims.
    float nap=pow(1.-clamp(dot(wn,V),0.,1.),3.);
    float glancing=.24+.76*smoothstep(-.28,.6,dot(wn,gSun));
    s.colour=mix(s.colour,before+vec3(.23,.22,.15)*nap*glancing,pad);
    s.slope=mix(s.slope,beforeSlope*.37,pad);
    s.rough=mix(s.rough,.99,pad);
#else
    s.colour=mix(s.colour,before,pad*.62);
    s.slope=mix(s.slope,beforeSlope,pad*.63);
#endif
#else
    ${layers.length > 1 && layers[0].surface.name === 'fieldConcrete' ? `
    float exposed=mix(.23+.35*bakedPixel.b,1.,mask.r);
    vec3 skin=s.colour; vec2 smoothFace=s.slope;
    mineral(p,wx,wy,s);
    s.colour=mix(skin,s.colour,exposed); s.slope=mix(smoothFace,s.slope,exposed);`
      : layers.length === 1 && layers[0].surface.name === 'crackedClay' ? 'vec3 baseClay=s.colour; vec2 claySlope=s.slope; mineral(p,wx,wy,s); s.colour=mix(baseClay,s.colour,.54); s.slope=mix(claySlope,s.slope,.45);' : 'mineral(p,wx,wy,s);'}
#endif
#endif
#ifdef LITTER_MAT
    // Pressed leaves preserve a fold and a rib over the soil grain.
    float matFilter=buried*(.44+.56*smoothstep(.00085,.0028,fp));
    s.colour=mix(s.colour,leafColour,.76*matFilter);
    s.slope=mix(s.slope,leafSlope,.64*matFilter);
#endif
#ifdef LIVING_WET
    vec2 grainSlope=s.slope-bedSlope;
#endif
#ifdef IMPRINTS
    vec2 dims=vec2(textureSize(gImprint,0));
    vec2 gridUV=((p-gBox.xy)/gBox.zw*(dims-1.)+.5)/dims;
    vec4 printMap=texture2D(gImprint,gridUV);
    vec2 horizontal=(printMap.rg*255.-128.)/127.;
    vec3 smoothN=vec3(horizontal.x,sqrt(max(.001,1.-dot(horizontal,horizontal))),horizontal.y);
    wn=normalize(mix(wn,smoothN,smoothstep(.55,1.8,fp*max(dims.x/gBox.z,dims.y/gBox.w))));
#ifdef SOLES
    float soleFade=smoothstep(.002,.016,fp);
    wn=normalize(mix(wn,vec3(0.,1.,0.),.58*printMap.b*(1.-soleFade)));
    s.ao*=1.-.28*soleFade*printMap.b;
    s.lit*=1.-.23*soleFade*printMap.b;
    wet=max(wet,.42*soleFade*printMap.b);
#elif !defined(WHEEL_BEDS)
    s.colour*=1.-.41*printMap.b;
#endif
    ${soleGLSL}
#ifndef MOULDED_TREAD
    s.rough=mix(s.rough,.52,printMap.b);
#endif
    wet=max(wet,printMap.a);
    // Interpolate bank saturation on the same triangles that clip the water.
    s.colour*=1.-mix(.42,.23,smoothstep(5.,18.,gDist))*smoothstep(.38,.93,gState.x);
    ${wheelGLSL}
#endif
#ifdef LIVING_WET
    // The pore volume responds before a continuous film can exist. The
    // extra pigment traversal is bounded for bright grains and host tints.
    if(s.wets>0. && (wet>0. || gPool>0.)){
      float low=clamp(-s.depth/.009,0.,1.);
      float pores=clamp(s.pores*(1.-s.metal),0.,1.);
      float pool=gPool*s.wets;
      float water=clamp(max(wet,pool),0.,s.wets);
      float pocket=.44*low+.48*(edge.r-.5)+.37*(spot.r-.5)-.08;
      water+=water*(1.-water)*pocket;
      float full=.28+.25*pores;
      float fill=smoothstep(.025,full,water);
      float startFilm=full+.13-.046*gWear;
      float film=smoothstep(startFilm,startFilm+.225,water)*(1.-s.metal);
#ifdef NODE_MOSS
      film=mossFilm(film);
#endif
      float retreat=gReceding*smoothstep(.0,.11,gWet);
      float rim=(1.-smoothstep(.006,.036,abs(water-startFilm+.056)))*retreat*(1.-pool);
      vec3 second=s.colour*(.29+.70*clamp(s.colour,0.,1.));
      s.colour=mix(s.colour,second,.91*pores*fill)*(1.-.19*pores*rim);
      s.rough=mix(s.rough,min(s.rough,.151+.083*pores),film);
      s.rough=mix(s.rough,min(s.rough,.095),pool);
      // A film follows the bed. Only a level pool hides the bed slopes.
      float smoothing=max(.73*film,.97*pool);
      s.slope=s.slope*(1.-.97*pool)-grainSlope*(smoothing-.97*pool);
      if(pool>0.){
        vec3 up=normalize((mat3(viewMatrix)*vec3(0.,1.,0.))*basis);
        wn=normalize(mix(wn,up,.97*pool));
      }
    }
#else
    float damp = smoothstep(.22, .55, wet), low = clamp(-s.depth/.006, 0., 1.), film = smoothstep(.62, .92, wet + .30*(low - .5)*wet + (spot.r - .5)*.25);
#ifdef NODE_MOSS
    film=mossFilm(film);
#endif
    s.colour *= mix(1., .46, s.pores*damp); s.rough = mix(s.rough, mix(s.rough*.67, .21, film), damp); s.metal *= 1. - .3*film; s.slope *= 1. - .72*film;
#endif
#ifdef CAMP_SOIL
    // Broken mud on steep banks has a broader highlight than the still water.
    s.rough=max(s.rough,.26+.11*smoothstep(.08,.58,length(s.slope)+length(wn.xz)));
#endif
#ifdef NODE_MOSS
    mossWetGap(s,wn,wet);
#endif
    s.colour *= 1. - .30*gI.b*s.wets; s.ao *= 1. - .30*gI.b*s.wets; gAo = s.ao; gLit = s.lit;
    vec3 reliefNormal=vec3(s.slope.x,0.,s.slope.y);
#ifdef GROWTH
    // Match the wall coordinates used for growth and grit in weather.
    vec3 facet=gFace(dFdx(gWp),dFdy(gWp));
    reliefNormal=mix(reliefNormal,(facet.x>facet.z ? vec3(0.,s.slope.y,s.slope.x) : reliefNormal.xzy),1.-smoothstep(.39,.89,min(wn.y,facet.y)));
#endif
    reliefNormal-=wn*dot(wn,reliefNormal);
    diffuseColor.rgb = s.colour; roughnessFactor = clamp(s.rough, .05, 1.); metalnessFactor = s.metal; normal = normalize(basis*(wn + reliefNormal));
  }
  }`
}

/** Read a packed field in RGBA order. The returned array is independent of the upload. */
export function readField(texture, out) {
  texture = fieldUpload(texture)
  const data = texture?.image?.data, type = texture?.type
  if (!texture?.isDataTexture || !data || ![UnsignedByteType, HalfFloatType, FloatType].includes(type))
    throw new TypeError('Expected a byte, half or float ground texture')
  out ??= new Float32Array(data.length)
  if (!(out instanceof Float32Array) || out.length !== data.length)
    throw new RangeError('Expected one float per field component')
  if (type === FloatType) out.set(data)
  else {
    const decode = type === HalfFloatType ? DataUtils.fromHalfFloat : n => n / 255
    for (let i = 0; i < data.length; i++) out[i] = decode(data[i])
  }
  return out
}

/** Keep float32 CPU samples. Only the upload uses the field's storage format. */
export function fieldMap(size, centre, read, spacing = 0.1, limit = 1024, type = UnsignedByteType) {
  const W = Math.max(1, Math.min(limit, Math.ceil(size[0] / spacing))),
    H = Math.max(1, Math.min(limit, Math.ceil(size[1] / spacing))),
    x0 = centre[0] - size[0] / 2,
    z0 = centre[1] - size[1] / 2
  const samples = step(['field', W, H, type, ...size, ...centre].join(), () => {
    const data = new Float32Array(W * H * 4)
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++)
        data.set(read(x0 + ((i + 0.5) * size[0]) / W, z0 + ((j + 0.5) * size[1]) / H), (j * W + i) * 4)
    return { data, pixels: type === FloatType ? undefined : packField(data, type) }
  })
  const { data } = samples, t = new FieldTexture(data, W, H, type, samples.pixels)
  const cell = (x, z) =>
    (Math.min(H - 1, Math.max(0, Math.floor(((z - z0) / size[1]) * H))) * W +
      Math.min(W - 1, Math.max(0, Math.floor(((x - x0) / size[0]) * W)))) *
    4
  /** Rewrites one channel, for contacts of models that load later. */
  const fill = (channel, one) => {
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const k = (j * W + i) * 4 + channel
        data[k] = one(x0 + ((i + 0.5) * size[0]) / W, z0 + ((j + 0.5) * size[1]) / H)
      }
    t.needsUpdate = true
  }
  // Match linear filtering at texel centres, including the clamped outer rim.
  function sample(x, z, c) {
    const a = Math.max(0, Math.min(W - 1, ((x - x0) * W) / size[0] - 0.5)),
      b = Math.max(0, Math.min(H - 1, ((z - z0) * H) / size[1] - 0.5))
    const i = Math.floor(a),
      j = Math.floor(b),
      k = (j * W + i) * 4 + c
    const u = a - i,
      v = b - j,
      right = i + 1 < W ? 4 : 0,
      down = j + 1 < H ? W * 4 : 0
    return (
      (1 - v) * ((1 - u) * data[k] + u * data[k + right]) + v * ((1 - u) * data[k + down] + u * data[k + down + right])
    )
  }
  return { texture: t, fill, sample, get: (x, z, c) => data[cell(x, z) + c] }
}

export function checkCover({ colour, near, far }) {
  if (typeof colour !== 'function' || !(near >= 0 && far > near))
    throw new TypeError('A cover needs colour(x, z, out), near and far')
}

/** Colour of a planting for the ground below it. See "Planting" in docs/API.md. Returns the texture or null. */
export function coverMap(cover, size, centre, uniforms, owner) {
  if (!cover) {
    owner?.replace(uniforms.gCover.value, null)
    uniforms.gCover.value = null
    return null
  }
  checkCover(cover)
  const { near, far } = cover,
    out = [0, 0, 0, 0]

  const { texture } = fieldMap(
    size,
    centre,
    (x, z) => {
      out.fill(0)
      cover.colour(x, z, out)
      return out
    },
    0.06, 1024, HalfFloatType,
  )
  owner?.replace(uniforms.gCover.value, texture)
  uniforms.gCover.value = texture
  uniforms.gCoverRange.value.set(near, far)
  return texture
}

// Internal patches use group coordinates. Public state only requests the vertex attribute.
export const localSurface = Symbol('local surface')
// Only the node entry supplies a living bed. The classic entry keeps its
// original climate, relief, scatter and shader, with no TSL imports.
export const mossLayer = Symbol('node moss')

/**
 * Lays surfaces on any mesh by its world position on XZ. Use it for floors that already exist.
 * With size and centre the masks and local fields cover that rectangle, outside it the rim continues.
 */
export function createSurfaceMaterial(options = {}) {
  return buildWithMaterial(options, buildSurfaceMaterial)
}

function buildSurfaceMaterial({
  layers,
  weather,
  caps,
  preparedSite,
  height = () => 0,
  size,
  centre = [0, 0],
  textures,
  looseness,
  damp = 0,
  wear,
  dust = 0,
  patches = 0,
  drops = 0,
  contacts = [],
  tracks = null,
  cover = null,
  wetness = 0,
  tint = 0xffffff,
  sun = new Vector3(0.5, 0.6, 0.4),
  quality = 'high',
  living = true,
  upOnly = true,
  imprints = false, soles=false,wheelBeds=false,moulded=false,
  state = false, [localSurface]: local = false,
  [mossLayer]: prepareMoss,
  material: host, [copyHost]: privateHost = false,
}, acquire) {
  if (host) checkHost(host)
  checkArea(size, centre)
  checkWeather(weather)
  checkSun(sun)
  finite(patches, 'patches')
  finite(drops, 'drops')
  finite(wetness, 'wetness')
  if (typeof dust !== 'function') finite(dust, 'dust')
  if (wear != null && typeof wear !== 'function') finite(wear, 'wear')
  const list = readLayers(layers)
  const site = preparedSite ?? siteFields(list, size, wear, looseness, weather)
  wear ??= site?.wear ?? 0.5
  looseness ??= site?.looseness ?? 0.45
  qualitySettings(quality)
  if (list.some((l) => l.surface.maps) && !textures)
    throw new TypeError('Gravel, cart track and lawn need the result of loadTextures()')
  const varies =
    list.length > 1 || contacts.length || [looseness, damp, wear, dust].some((v) => typeof v === 'function')
  if ((varies || weather || list.some((l) => l.surface.paint)) && !size)
    throw new TypeError('Masks and local fields need size and centre')
  if (tracks && !size) throw new TypeError('Tracks need size and centre')
  if (cover && !size) throw new TypeError('A cover needs size and centre')
  if (cover) checkCover(cover)
  const readTrack = tracks && trackField(tracks)
  const dusty = typeof dust === 'function' || dust > 0,
    isDusty = fn(dust),
    area = size ?? [1, 1],
    isLoose = fn(looseness),
    isDamp = fn(damp),
    isWorn = typeof wear === 'function' ? wear : () => 0.5
  const near = contactField(contacts)
  // A second live patch needs its own hooks and uniforms. Return the first
  // host to the caller with its previous hooks when this patch is released.
  const borrowed = host && !privateHost && !ownerOf(host)
  const material = borrowed ? host : host ? new MeshStandardMaterial().copy(host) : new MeshStandardMaterial({ roughness: 1 })
  const owner = acquire(material, borrowed)
  function field(...args) {
    const map = fieldMap(...args)
    owner.keep(map.texture)
    return map
  }
  const info = field(
      area,
      centre,
      (x, z) => [clamp(finite(isLoose(x, z), 'looseness')), clamp(finite(isDamp(x, z), 'damp')),
        near(x, z), clamp(finite(isWorn(x, z), 'wear field'))],
      // Resolve narrow tyre ribs on wet sediment without increasing every contact atlas.
      size ? (weather?.mud > 0.56 && typeof wear === 'function' ? 0.014 : list[0].surface.fieldStep ?? (site ? .035 : .1)) : 1e9,
    )
  const mask =
      list.length > 1 || dusty
        ? field(
            area,
            centre,
            (x, z) => [...[1, 2, 3].map((i) => (list[i] ? clamp(list[i].mask(x, z)) : 0)), clamp(finite(isDusty(x, z), 'dust'))],
            size ? (list.some((l) => l.mask?.distance) ? 0.025 : 0.1) : 1e9,
          )
        : null,
    track = readTrack ? field(area, centre, readTrack, 0.1, 1024, FloatType) : null
  const noise = noiseTexture(list[0].surface.name === 'campSoil' ? 128 : 256)
  owner.keep(noise)
  const uniforms = {
    gTrack: { value: track?.texture ?? null },
    gGravel: { value: textures?.gravel ?? null },
    gGravelN: { value: textures?.gravelNormal ?? null },
    gLawn: { value: textures?.lawn ?? null },
    gNoise: { value: noise },
    gMap: { value: info.texture },
    gMask: { value: mask?.texture ?? null },
    gBox: { value: new Vector4(centre[0] - area[0] / 2, centre[1] - area[1] / 2, area[0], area[1]) },
    gSun: { value: sun.clone().normalize() },
    gTint: { value: new Color(tint) },
    gWet: new Scalar(clamp(wetness)),
    gReceding: new Scalar(0),
    gWearAll: new Scalar(typeof wear === 'number' ? clamp(wear) : 0.5),
    gStones: { value: 0 },
    gSpill: { value: 0 },
    gPatch: { value: clamp(patches) },
    gDrops: new Scalar(clamp(drops)),
    gCover: { value: null },
    gCoverRange: { value: new Vector2(0, 1) },
    gTime: new Scalar(0),
  }
  // Snow uses the same sampler slot for its own pore directions. A stack
  // still needs the ordinary mineral map for the other layers.
  const single = list.length === 1 ? list[0].surface.name : null
  const grain = single === 'snow' ? grainTexture() : mineralMap(false, list[0].surface.name === 'campSoil')
  uniforms.gMineral = { value: grain }
  owner.keep(grain)
  if (list.some(({surface}) => surface.name === 'aggregate' || surface.needs?.includes('aggregate'))) {
    const value = mineralMap(true)
    uniforms.gWashed = { value }
    owner.keep(value)
  }
  list.forEach((l, i) => {
    uniforms['gFrame' + i] = { value: new Vector3(l.cos, l.sin, l.scale) }
    uniforms['gLayerTint' + i] = { value: new Vector3(...(l.tint ?? [1, 1, 1])) }
    if (!l.surface.paint) return
    const value = bakeLayer(l, area, centre, caps?.grove ? caps : null)
    uniforms['gBake' + i] = { value }
    owner.keep(value)
  })
  if (caps && !caps.grove) {
    const [x, z, w, h] = caps.box
    const capPoint = []
    uniforms.gCaps = { value: field([w, h], [x + w / 2, z + h / 2], (u, v) => caps(u, v, capPoint),
      .0015, 1280, HalfFloatType).texture }
    uniforms.gCapBox = { value: new Vector4(...caps.box) }
  }
  // Sample the drainage catchment once. Adjacent climate samples reuse the
  // same elevations for slope and basin tests instead of re-evaluating the terrain.
  const catchment =
    weather && area[0] * area[1] > 36 && fieldMap(area, centre, (x, z) => [height(x, z), 0, 0, 0], 0.052, 1024, FloatType)
  const elevation = catchment ? (x, z) => catchment.sample(x, z, 0) : height
  const depositPitch = .008, depositLimit = 640, jointLimit = 1280
  const jointSpacing = Math.max(depositPitch, area[0]/jointLimit, area[1]/jointLimit)
  let climate
  let bed
  try {
    bed = single && prepareMoss?.(list[0], weather, substrateDepth, jointSpacing, caps, uniforms.gWet)
    const read = weather && weatherField(weather, info, wear, elevation, area, centre)
    climate = weather && field(area, centre, bed ? bed.climate(read) : read, 0.035, 256)
  } finally { if (catchment) catchment.texture.dispose() }
  const depthBias = caps?.grove ? humusBias : 0
  function substrateDepth(x, z) {
    let remaining = 1,
      depth = 0
    for (let i = list.length - 1; i >= 0 && remaining > 0; i--) {
      const l = list[i],
        weight = remaining * (i ? mask.sample(x, z, i - 1) : 1)
      if (weight) {
        const atlas = uniforms['gBake' + i]?.value.image
        if (atlas && !l.surface.coverage) {
          // A joint probe can straddle the lower edge as well as the upper one.
          const u = Math.min(atlas.width - 1, Math.floor(clamp((x - centre[0])/area[0]+.5) * atlas.width))
          const v = Math.min(atlas.height - 1, Math.floor(clamp((z - centre[1])/area[1]+.5) * atlas.height))
          const sample = atlas.data[4 * (v * atlas.width + u) + 3] - depthBias
          depth -= (weight * sample * l.surface.relief * l.scale) / 255
        } else depth += weight * atLayer(l, x, z, l.surface.depth) * l.scale
      }
      remaining -= weight
    }
    return depth
  }
  // Exclude turf before generating both the cushion height and its shoots.
  const hasTurf = list.some((l) => l.surface.step.kind === 'grass')
  const rootPoint = []
  function substrate(x, z) {
    if (bed?.forest) return bed.support(x, z)
    if (caps?.grove) return 1 - .96 * caps(x, z, rootPoint)[0]
    let left = 1,
      share = 0
    for (let i = list.length - 1; i >= 0 && left > 0; i--) {
      const l = list[i],
        weight = left * (i ? mask.sample(x, z, i - 1) : 1)
      if (l.surface.step.kind === 'grass') share += weight
      left -= weight
    }
    return Math.max(0, 1 - 2 * share)
  }
  const woodland = single === 'forestFloor' && !!site && weather?.growth === 'carpet'
  const deposit =
    weather &&
    field(
      area,
      centre,
      accumulation(
        weather,
        climate,
        substrateDepth,
        hasTurf || caps?.grove || bed?.forest ? substrate : null,
        list.length === 1 && list[0].surface.name === 'volcanic',
        list.length === 1 && list[0].surface.name === 'pebbles',
        list.length === 1 && list[0].surface.name === 'wildCobbles' && weather.mud > 0.56,
        list.length === 1 && list[0].surface.name === 'aggregate',
        list.length === 1 && list[0].surface.name === 'forestFloor',
        list.length === 1 && list[0].surface.name === 'schist',
        woodland,
        bed,
      ),
      depositPitch,
      bed?.joint ? jointLimit : depositLimit,
      HalfFloatType,
    )
  if (bed) {
    uniforms.gMossBed = { value: bed.profile, cobbles:bed.cobbles,
      treeFoot:bed.forest && !!weather.treeFoot, get quality() { return level } }
    const value = bed.tile()
    uniforms.gMossTile = { value }
    owner.keep(value)
    // Keep CPU queries at full resolution. Minify the coverage and the
    // height together before taking differences for the distant normals.
    const upload = fieldUpload(deposit.texture)
    upload.generateMipmaps = true
    upload.minFilter = LinearMipmapLinearFilter
  }
  const pine = !!(caps?.grove && weather?.growth || bed?.forest && weather?.treeFoot)
  if (weather?.litter) {
    const mix = weather.litterMix
    const value = needleMap(mix && mix[3] > mix[0], pine)
    uniforms.gNeedles = { value }
    owner.keep(value)
  }
  const thatch = imprints?.meadow && list.some(l => l.surface.winterGrass)
  if (thatch) {
    const value = needleMap()
    uniforms.gThatch = { value }
    owner.keep(value)
  }
  if (weather) {
    uniforms.gDeposit = { value: deposit.texture }
    uniforms.gWeather = { value: climate.texture }
    const controls = (...keys) => ({ value: new Vector4(...keys.map((k) => clamp(weather[k] ?? 0)), 0) })
    uniforms.gGrowth = controls('moss', 'algae', 'puddles')
    uniforms.gGrowth.value.w = +(list.length === 1 && list[0].surface.name === 'volcanic')
    uniforms.gCold = controls('frost', 'ice', 'snow')
    uniforms.gWash = controls('soil', 'sand', 'mud')
  }
  let level = quality,
    covered = coverMap(cover, area, centre, uniforms, owner)
  const defines = [
    single === 'snow' && 'SNOW_BED',
    !single && list.some(l => l.surface.name === 'snow') && 'MIXED_SNOW',
    moulded && 'MOULDED_TREAD',
    thatch && 'THATCH',
    list[0].surface.name === 'leafMud' && 'LEAF_MUD',
    ...growthDefines(bed?.joint ? 'joints' : weather?.growth, single),
    imprints && 'IMPRINTS', list[0].surface.name==='campSoil' && 'CAMP_SOIL', imprints?.meadow && 'IMPRINT_MEADOW', soles && 'SOLES',wheelBeds && 'WHEEL_BEDS',
    single === 'pebbles' && 'RIVERBED',
    list.some(l => l.surface.family === 'wood') && 'WOOD_GRAIN',
    list.some(l => l.surface.step.kind === 'sand') && 'SAND_GRAIN',
    single === 'wildCobbles' && weather?.mud > 0.56 && 'PACKED_GRIT',
    single === 'forestFloor' && 'FOREST_BED',
    woodland && 'WOODLAND',
    pine && 'PINE_BED',
    caps?.grove && 'FOREST_ROOTS',
    single === 'gravel' && caps && 'ROOT_GRAVEL',
    single === 'volcanic' && weather && 'HEATH',
    list.some((l) => l.surface.name === 'forestTrack') && 'TRACKBED',
    list.some((l) => l.surface.step.kind === 'grass') && 'GRASS_MARGIN',
  ]
    .filter(Boolean)
    .map((name) => '\n#define ' + name + '\n')
    .join('')
  const body = (local ? 'uniform mat4 modelViewMatrix;\n' : '') +
      (thatch ? 'uniform sampler2D gThatch;\n' : '') + chunk(list),
    code = main(list, local, upOnly, dusty, !!track, weather, caps?.grove ? null : caps)
  const cavities = living !== false && living.cavities !== false && body.includes('jointLight(')
  const soaking = living !== false && living.wetness !== false
  const reveal = usesReveal(list, living)
  const highWater = new Scalar(uniforms.gWet.value)
  const features = (q) => q === 'low' ? '' :
    (soaking ? '#define LIVING_WET\nuniform float gReceding; float gLevel=0., gPool=0.;\n' : '') +
    (reveal ? '#define LIVING_REVEAL\n' : '') +
    (cavities ? '#define LIVING_CAVITIES\n' : '')
  material.customProgramCacheKey = () =>
    `grounds-surfaces-${defines}-${features(level)}-${level}-${state}-${!!covered}-${!!weather?.litter}-${body}-${code}`
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shaderFields(uniforms))
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\n${state ? 'attribute vec4 groundState;' : ''} varying vec4 gState; varying vec3 gWp;`,
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ngState = ' + (state ? 'groundState' : 'vec4(0.)') + ';',
      )
      .replace(
        '#include <project_vertex>',
        local ? '#include <project_vertex>\ngWp = transformed;' :
          '#include <project_vertex>\n{ vec4 q = vec4(transformed, 1.);\n#ifdef USE_BATCHING\n q = batchingMatrix*q;\n#endif\n#ifdef USE_INSTANCING\n q = instanceMatrix*q;\n#endif\n gWp = (modelMatrix*q).xyz; }',
      )
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n#define LEVEL ${LEVELS[level]}\n#define RELIEF ${RELIEF[level]}\n${features(level)}${covered ? '#define COVER\n' : ''}${track ? '#define TRACKS\n' : ''}${defines} ${INPUT_GLSL} ${mineralGLSL} uniform sampler2D gWheelBed,gImprint,gSolePages,gSoles; uniform sampler2D gMask, gCaps; uniform vec4 gCapBox; uniform float gWearAll, gDrops;\n${TRACK_GLSL}${weather?.litter ? '\n#define NEEDLES\n' : ''}${weather ? weatherGLSL : ''}${body}`,
      )
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + code + '\n/* ground-finish */')
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
#ifdef SUN_SNOW
        float rimeGate=smoothstep(.003,.064,dot(reflectedLight.directDiffuse,vec3(.33333)));
        reflectedLight.directSpecular+=clamp(directionalLights[0].color,0.,1.)*vec3(1.,.94,.82)*gRimeFlash*rimeGate;
#endif
        reflectedLight.indirectDiffuse *= gAo; reflectedLight.indirectSpecular *= gAo; reflectedLight.directDiffuse *= gLit; reflectedLight.directSpecular *= gLit;`,
      )
  }
  if (borrowed) material.needsUpdate = true
  const setCover = (value) => {
    if (value && !size) throw new TypeError('A cover needs size and centre')
    covered = coverMap(value, area, centre, uniforms, owner)
    owner.invalidate()
  }
  return {
    material,
    uniforms,
    layers: list,
    info,
    mask,
    track,
    climate,
    deposit,
    [mossLayer]: bed,
    setCover,
    /** Replaces the contacts, for example when a model has loaded. */
    setContacts(list) {
      if (!size) throw new TypeError('Contacts need size and centre')
      info.fill(2, contactField(list))
    },
    get quality() {
      return level
    },
    setQuality(name) {
      qualitySettings(name)
      if (name !== level) {
        level = name
        owner.invalidate()
      }
    },
    setWetness(v) {
      const next = clamp(finite(v, 'wetness'))
      // The last rising edge starts a new drying cycle. A repeated
      // sample leaves the current rim intact.
      if (next === 0 || next > uniforms.gWet.value) highWater.value = next
      uniforms.gReceding.value = Math.min(1, (highWater.value - next) * 7)
      uniforms.gWet.value = next
    },
    setWear(v) {
      uniforms.gWearAll.value = clamp(finite(v, 'wear'))
    },
    setSun(d) {
      uniforms.gSun.value.copy(checkSun(d)).normalize()
    },
    dispose: () => owner.release(),
  }
}
