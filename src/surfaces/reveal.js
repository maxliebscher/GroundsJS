// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// All inputs to the ordinary boundary are in the patch frame. Depth is
// signed in metres. Only the transition zone admits noise and relief.
export const revealGLSL = `
#ifdef LIVING_REVEAL
float revealGround(float amount,float bed,float top,float grain,float softness){
  float zone=4.*amount*(1.-amount);
  float rise=clamp((top-bed)*22.,-.28,.28);
  float target=amount+zone*(rise+.42*(grain-.5));
  return smoothstep(.5-softness,.5+softness,target);
}
#endif
`

export const driftGLSL = `
#if defined(LIVING_REVEAL) || defined(GROUND_DEPTH)
// A thin wind deposit leaves the crown exposed while filling the
// adjoining joint. A thicker layer carries its own relief over both.
float driftCover(vec2 world,float amount,float bed,inout Surface cover){
  if(amount<=.002 || amount>=1.) return amount;
  float shelter=gTex(world*.81,.81).g;
  float depth=mix(-.019,.008,amount)+.007*(shelter-.5)+.46*cover.depth;
  float width=min(.007,.0018+.23*gFp);
  float exposed=smoothstep(-width,width,depth-bed);
  float burial=smoothstep(.57,1.,amount);
  cover.depth=mix(max(bed,depth),cover.depth,burial);
  cover.slope*=.46+.54*burial;
  return mix(exposed,1.,burial)*smoothstep(.0,.21,amount);
}
#endif
`

export function usesReveal(layers, living) {
  return layers.length > 1 && living !== false && living?.reveal !== false
}

// Each successive layer settles on the composite below it. A sand drift
// also changes height. Tuft openings can survive even at nominal full cover.
export function revealLayer(lower, upper, legacy) {
  if (upper.winterGrass) return `
    float tuft=.58*edge.g+.42*gTex(p*3.1,3.1).b;
    float a=smoothstep(${upper.lean ? '.32,.72' : '.06,.97'},m+(tuft-.5)*(3.6*m*(1.-m)+.34*m));`
  if (lower.name === 'lawn' && upper.name === 'rammedEarth')
    return 'float a=smoothstep(.32,.68,m+(.7*edge.g+.3*gTex(p*3.1,3.1).b-.5)*3.1*m*(1.-m));'
  const sand = upper.name === 'sand'
  const code = sand ? 'float a = driftCover(p,m,s.depth,t);' :
    `float a = revealGround(m,s.depth,t.depth,edge.g,${upper.family === 'loose' ? '.215' : '.16'});`
  if (!legacy) return code
  return `
#if defined(LIVING_REVEAL)${sand ? ' || defined(GROUND_DEPTH)' : ''}
    ${code}
#else
    ${legacy}
#endif
`
}
