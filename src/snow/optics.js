// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Both the registered snow bed and the independent snow finish sample
// the same seeded facets. Keep their support fixed across scale changes.
export const rimeUnit = `
// A vanishing solar bisector contributes no light.
vec3 rimeUnit(vec3 v){ return v*inversesqrt(max(1e-10,dot(v,v))); }`

// Once even a cluster fits inside the pixel, the base specular lobe
// carries the reflection. Reject unreachable facet slopes before sampling.
export const rimeFacets = `
float rimeImage(sampler2D pores, vec2 phase, vec2 p, float level, vec3 bisector, vec3 support) {
  float width = exp2(level);
  vec2 jump = floor(phase / width);
  vec2 q = (p * 627. + (phase - jump * width)) / width;
  vec2 id = floor(q) + jump + vec2(29., 67.) * level;
  vec4 seed = texelFetch(pores, ivec2(id) & ivec2(255), 0);
  vec2 local = fract(q) - .5 + (seed.ba - .5) * .32;
  vec2 slope = (seed.rg - .5) * 1.57;
  vec3 plane = rimeUnit(support + vec3(slope.x, .08, slope.y));
  float miss = 1. - dot(plane, bisector);
  float glare = max(0., 1. - miss * (610. - 36. * level));
  float kernel = max(0., 1. - dot(local, local) * 7.2);
  return glare * glare * kernel * kernel;
}
float rimeSparkle(sampler2D pores,vec2 phase,vec2 p,float pixel,vec3 halfDir,vec3 support){
  float level=clamp(log2(max(1.,pixel*1870.)),0.,6.);
  vec2 offset=halfDir.xz*(support.y+.08)-support.xz*halfDir.y;
  float reach=.79*abs(halfDir.y)+.136;
  float flux=0.;
  if(level<6. && dot(offset,offset)<reach*reach){
    flux=rimeImage(pores,phase,p,floor(level),halfDir,support);
    if(level>0.)flux=mix(flux,rimeImage(pores,phase,p,floor(level)+1.,halfDir,support),fract(level));
    flux*=11.7*(1.-smoothstep(1.8,6.,level));
  }
  return flux;
}`
