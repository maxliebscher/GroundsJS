// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { reliefGLSL, swellNoise } from './base.js'

const shape = { relief: 0.007, feature: 0.11, mean: 0.0035 }
const { sin } = Math
// Two wave trains cancel locally. The second harmonic steepens the lee
// flank and the longer train lets ridges end without splitting the sheet.
function wave(x, z) {
  const q = z + .044*sin(x*1.7 + z*.78) + .016*sin(4.61*x+1.9*z) + .043*sin(z*1.66+.78*x)
  const a = 65.6*q + .42*sin(11.62*x+.68*z)
  const b = 47.7*q + 6.01*x
  const w = .32 + .265*sin(2.7*x+.66*z)
  return -.0035 + .00318*((sin(a)-.23*sin(2*a))*(1-w)+w*sin(b))
}
/** Dry sand with wind ripples. The steep flank faces +Z. Wear treads the ripples flat in the picture. */
export const sand = {
  name: 'sand', title: 'Sand', family: 'loose', step: { kind: 'sand', material: 'earth', hard: false }, relief: shape.relief,
  depth: wave,
  swell: (x, z) => 0.05 * (swellNoise(x * 0.45, z * 0.45, 96) - 0.5) + 0.012 * (swellNoise(x * 1.7, z * 1.7, 97) - 0.5),
  glsl: /* glsl */`
float sandDepth(vec2 p){
  float q=p.y+.044*sin(p.x*1.7+p.y*.78)+.016*sin(4.61*p.x+1.9*p.y)+.043*sin(p.y*1.66+.78*p.x);
  float a=65.6*q+.42*sin(11.62*p.x+.68*p.y);
  float b=47.7*q+6.01*p.x;
  float w=.32+.265*sin(2.7*p.x+.66*p.y);
  return -.0035+.00318*mix(sin(a)-.23*sin(2.*a),sin(b),w);
}
${reliefGLSL('sand', shape)}
void sandSurface(vec2 p,inout Surface s){
  sandRelief(p,s);
  vec3 air=gTex(p*.112,.112);
  vec3 drift=gTex(mat2(.75,.66,-.66,.75)*p*.51+.047*air.gb,.51);
  float exposure=(.49+.51*smoothstep(.22,.62,air.b))*(1.-.89*gWear*gWear);
  float wave=s.depth+.0035;
  float resolved=1.-smoothstep(.012,.049,gFp);
  float crest=clamp(.5+wave/.0067,0.,1.);
  s.depth=-.0035+exposure*wave;
  s.slope*=exposure;
  s.lit=mix(1.,s.lit,exposure);
  s.ao=mix(1.,s.ao,.59*exposure);
  // Heavier grains remain in narrow bands on the lee side.
  float lee=smoothstep(.009,.17,s.slope.y)*smoothstep(.34,.68,drift.r+.36*(air.r-.5));
  float rust=smoothstep(.28,.74,air.g+.32*(drift.g-.5));
  vec3 paste=mix(vec3(.435,.326,.193),vec3(.675,.535,.334),rust);
  paste*=.91+.18*drift.b+.39*(crest-.5)*exposure;
  paste=mix(paste,vec3(.258,.132,.066),lee*.53);
  vec4 sandChip=textureGrad(gMineral,p*3.41+.038*drift.br,gDx*3.41,gDy*3.41);
  float close=1.-smoothstep(.0008,.0032,gFp);
  float iron=(1.-smoothstep(.17,.28,sandChip.r))*(.31+.69*lee)*close;
  float quartz=smoothstep(.73,.84,sandChip.r)*close;
  s.colour=mix(paste,vec3(.091,.059,.038),iron)+vec3(.121,.122,.113)*quartz;
  s.colour*=.93+.14*air.r;
  s.slope+=(sandChip.gb-.5)*.49+(drift.rb-.5)*.16*resolved;
  s.rough=.99-.129*quartz;
  s.pores=.93;
}`
}
