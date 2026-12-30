// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { castGLSL } from './cast.js'
import { smooth } from './base.js'

/** Poured floor asphalt: dense, seams every 3 m, trodden bright along the walks. */
export const asphalt = {
  name: 'asphalt', title: 'Poured asphalt', family: 'paved', step: { kind: 'asphalt', material: 'asphalt', hard: true }, relief: 0.001,
  chunks: [castGLSL],
  depth(x,z) {
    const bend=.0014*Math.sin(x*5.33+z*2.7)+.00067*Math.sin(z*61.4+x*23.2)
    const gap=Math.min(Math.abs(x-3*Math.floor(x/3+.5)+bend),Math.abs(z-3*Math.floor(z/3+.5)-bend))
    return -.00021-.00078*smooth(.0,.0048,.006-gap)
  },
  glsl: /* glsl */`
void asphaltSurface(vec2 p,inout Surface s){
  vec3 g=gTex(p*.045,.045), m=gTex(mat2(.8,.6,-.6,.8)*p*.31,.31);
  vec3 k=gTex(p*5.1,5.1), v=gTex(p*17.+m.rb*.11+k.rg*.023,17.);
  float near=1.-smoothstep(.002,.016,gFp);
  float bend=.0014*sin(p.x*5.33+p.y*2.7)+.00067*sin(p.y*61.4+p.x*23.2);
  vec2 q=p/3., d=(fract(q+.5)-.5)*3.+vec2(bend,-bend);
  float gap=min(abs(d.x),abs(d.y));
  vec4 batch=hash4(ivec2(floor(q)),81u);
  vec4 fines=textureGrad(gMineral,p*.858+.023*m.gb,gDx*.858,gDy*.858);
  float exposed=smoothstep(.57,.74,fines.r+.16*(v.b-.5))*near;
  float ragged=gap+near*(.0047*(v.g-.5)+.0031*(fines.b-.5)+.0013*exposed);
  float join=gSeam(ragged,.0032);
  // Trowel passes in one pour stop at a joint. Repeated use opens
  // a lighter, more reflective path through the bituminous skin.
  float sweep=p.y-.20*p.x+.15*sin(1.2*p.x)+.31*(g.g-.5);
  float pass=abs(fract(3.21*sweep+.62*batch.y+.21*(m.g-.5))-.5);
  float lap=(1.-smoothstep(.0,.22,pass))*(1.-smoothstep(.023,.16,gFp));
  float aisle=abs(sweep-4.73*floor(sweep/4.73+.5));
  float worn=gWear*smoothstep(.04,.77,.71-aisle+.74*(m.r-.5)+.37*(g.b-.5));
  // Along the last pass, aggregate shows through the reworked
  // binder. Trowel strokes run into the lip and stop at the pour.
  float mixTone=smoothstep(.22,.74,.66*g.g+.43*m.r+.21*(batch.z-.5));
  float skim=smoothstep(.28,.65,.41*m.b+.62*g.r+.39*(k.b-.5)+.47*(v.b-.5));
  float thin=clamp(.19+.57*skim+.49*worn-.34*lap,0.,1.);
  float binderWidth=.015+.051*(1.-thin);
  float seal=(1.-smoothstep(.0,binderWidth,gap+.024*(k.r-.5)))*(.39+.61*m.b);
  float lip=seal*(1.-.72*thin);
  join*=1.-.67*thin;
  float bare=clamp(.19+.26*gWear+.76*worn+.68*(m.b-.5)+.33*(k.g-.5)-.48*lip,0.,1.);
  vec3 binder=mix(vec3(.032,.031,.034),vec3(.122,.119,.113),bare);
  binder*=(.78+.18*batch.x+.22*g.r)*(.81+.37*m.g-.12*lap);
  vec4 grain;
  float arris;
  vec2 point=mat2(.91,.42,-.42,.91)*p+.0024*(v.rb-.5);
  float grit=castChip(point,.019,1.08,823u,grain,arris);
  float bit=grit*(.55+.44*bare);
  vec3 flint=mix(vec3(.019,.019,.016),vec3(.38,.341,.306),smoothstep(.19,.89,grain.y));
  vec3 c=mix(binder,flint*(.66+.48*grain.x+.25*v.b),bit);
  c*=1.+((k.r-.5)*.23+(v.g-.5)*.31)*near-.22*arris*bare;
  c*=1.+.51*(fines.r-.5)*near;
  c=mix(c,vec3(.237,.214,.181),exposed*bare*(1.-grit)*.51);
  c=mix(c,vec3(.317,.286,.232),smoothstep(.68,.85,v.r)*bare*near*.58);
  // A second cut of small quartz persists in the old, dark binder.
#if LEVEL > 0
  if(gFp<.006){
    vec4 chipSeed;
    float rim;
    float pin=castChip(mat2(.62,.78,-.78,.62)*p+.0017*(k.rg-.5),.0073,1.1,824u,chipSeed,rim);
    float silica=smoothstep(.28,.82,chipSeed.x+.21*(v.g-.5));
    vec3 chips=mix(vec3(.015,.013,.012),vec3(.373,.347,.304),silica);
    float scaleFlint=(1.-grit)*(.31+.45*thin+.22*bare);
    c=mix(c,chips*(.49+.44*fines.b+.58*chipSeed.z),pin*scaleFlint);
    c*=1.-.29*rim*scaleFlint;
  }
#endif
  float polish=smoothstep(.19,.62,.56*m.g+.41*g.r+.17*(k.g-.5));
  c*=mix(vec3(.94,.94,.97),vec3(1.09,1.04,.92),mixTone)*(.92+.14*polish);
  float graded=smoothstep(.003,.012,gFp)*(1.-smoothstep(.016,.039,gFp));
  c*=1.+graded*((k.g-.5)*.81+.46*(fines.r-.5));
  // A tar collar follows the irregular lip. Fine grit lodges on its edge.
  float chip=smoothstep(.49,.74,v.r+.4*(m.b-.5))*lip*near;
  c=mix(c,vec3(.041,.032,.027)*(.68+.62*k.g),.74*lip);
  s.colour=mix(c,vec3(.22,.193,.151),chip*.56)*(1.-(.31+.21*v.r)*join);
  s.rough=clamp(.82-.29*bare+.17*grit-.27*lip+.13*(k.r-.5)-.082*polish,.35,1.);
  s.slope=(k.rg-.5)*.22*near+(v.rb-.5)*(.16+.27*arris)*near;
  s.slope+=.51*(fines.gb-.5)*near;
  s.slope-=sign(d)*step(abs(d),abs(d.yx))*gSeam(abs(ragged-.0043),.00135)*.19;
  s.ao=1.-.24*join-.19*arris*bare;
  s.depth=-.00021-.00078*smoothstep(.0,.0048,.006-gap);
  s.pores=.33+.24*bare;
#ifdef SUN_JOINTS
  s.lit=jointLight(join,s.lit);
#endif
}`
}
