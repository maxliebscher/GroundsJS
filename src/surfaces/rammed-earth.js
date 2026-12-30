// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { swellNoise } from './base.js'

/** Trodden earth with small stones, crazed where it dried out. */
export const rammedEarth = {
  name: 'rammedEarth', title: 'Rammed earth', family: 'loose', step: { kind: 'earth', material: 'earth', hard: false }, relief: 0.003,
  depth: () => 0,
  swell: (x, z) => 0.024 * (swellNoise(x * 0.8, z * 0.8, 91) - 0.5) + 0.009 * (swellNoise(x * 2.7, z * 2.7, 92) - 0.5),
  glsl: /* glsl */`
void rammedEarthSurface(vec2 p, inout Surface s){ vec3 a = gTex(p*.071, .071), b = gTex(mat2(.8,.6,-.6,.8)*p*.47, .47), k = gTex(p*2.9, 2.9), v = gTex(p*13., 13.); float near = 1. - smoothstep(.0015, .010, gFp), mid = 1. - smoothstep(.01, .05, gFp), packed = clamp(.35 + .6*gWear + (a.g - .5)*.8, 0., 1.);
  vec3 c = mix(vec3(.265,.190,.118), vec3(.375,.290,.195), packed)*(.80 + .40*b.r)*(.92 + .16*a.b); c *= 1. + ((k.r - .5)*.40*mid + (v.r - .5)*.45*near)*(1. - .4*packed);
#ifdef IMPRINTS
  // Weathered fines show ochre through dry breaks in the compressed skin.
  vec3 crumbs=gTex(p*.93+.17*b.rg,.93);
  c=mix(c,vec3(.298,.219,.146),.52);
  c*=mix(vec3(.72,.58,.47),vec3(.94,.89,.77),smoothstep(.23,.71,.65*a.g+.35*b.b));
  c*=.82+.36*crumbs.r;
  p+=.021*(b.rb-.5);
#endif
#ifndef IMPRINTS
  // The compressed seal survives on the high, swept stretches.
  // Between them it breaks up into thin, dull ochre flakes.
  float sweep=p.y-.22*p.x+.32*sin(1.13*p.x-.21*p.y)+.67*(a.b-.5);
  float shear=abs(sweep+.13*(b.r-.5)+.028*(k.b-.5));
  float lane=1.-smoothstep(.04,.61+.76*a.r,shear);
  float seal=smoothstep(.28,.64,.39*gWear+.34*lane+.44*a.g+.52*(b.g-.5)+.23*(k.r-.5)+.34*gState.y);
  float lip=(1.-smoothstep(.01,.176,abs(shear-.48)))*smoothstep(.24,.69,b.b+.25*k.r);
  packed=mix(.17,.95,seal);
  float earth=smoothstep(.26,.79,a.r+.71*(b.r-.5)+.28*(v.g-.5));
  vec3 bank=mix(vec3(.108,.065,.037),vec3(.243,.138,.068),earth);
  vec3 path=mix(vec3(.238,.146,.082),vec3(.364,.257,.153),.42*a.b+.58*b.b);
  c=mix(bank,path,seal)*(.83+.27*k.b);
  c*=1.-.24*lip*(1.-seal);
#endif
  // Embedded stones
#ifdef IMPRINTS
  vec2 cell = floor(p/.07); vec4 h = hash4(ivec2(cell), 95u); vec2 o = p - (cell + .25 + .5*h.xy)*.07; float r = h.z < .30 ? .003 + .009*h.w*h.w : 0., st = r > 0. ? 1. - smoothstep(r*.8, r*.8 + max(.001, gFp), length(o*vec2(1., 1.3))) : 0.; st *= mid; c = mix(c, mix(vec3(.30,.27,.23), vec3(.45,.40,.32), h.x), st*.8);
#else
  vec2 cell=floor(p/.071);
  vec4 h=hash4(ivec2(cell),95u);
  vec2 o=p-(cell+.24+.52*h.xy)*.071;
  float r=.002+.012*h.w*h.w;
  vec2 face=o/r+(.12+.31*h.x)*(v.rg-.5);
  float edge=max(length(face*vec2(.88,1.31)),max(abs(face.x+.73*face.y)*1.12,-face.y-.42*face.x));
  float st=(1.-smoothstep(.72,1.+gFp/r,edge))*step(h.z,.48-.31*seal)*(1.-smoothstep(.33,1.6,gFp/r));
  float rim=(1.-smoothstep(.0,.32,abs(edge-1.)))*near*step(h.z,.48-.31*seal);
  c*=1.-.48*rim;
  vec3 core=mix(vec3(.091,.071,.047),vec3(.417,.341,.23),smoothstep(.2,.87,h.x));
  c=mix(c,core*(.7+.51*k.r+.37*(v.b-.5)),st*.87);
#endif
  // Drying cracks between packed plates
  float open = smoothstep(.45, .75, packed)*smoothstep(.47, .68, a.r*.5 + b.b*.5)*mid, crack = 0.;
#ifdef IMPRINTS
  open=max(open,.82*smoothstep(.04,.31,gState.w)*(1.-smoothstep(.36,.71,gState.w))*mid);
#endif
#ifdef LEAF_MUD
  open*=.18*(1.-smoothstep(.22,.40,gI.g));
#endif
#if defined(IMPRINT_MEADOW) && defined(GRASS_MARGIN)
  // Fine, light dust packs into the beds. The torn shoulders retain
  // darker pockets with flecks of old roots between the crumbs.
  open*=.15*(1.-smoothstep(.16,.41,gI.g));
  vec3 roots=gTex(mat2(.81,.59,-.59,.81)*p*1.63+.29*b.gb,1.63);
  float loam=smoothstep(.24,.76,.53*roots.r+.31*b.b+.16*k.g);
  c*=mix(vec3(.52,.52,.49),vec3(1.11,1.07,1.02),loam);
  c=mix(c,vec3(.236,.183,.129)*(.68+.56*b.g+.16*k.g),.64*gWear);
  c*=1.+(.53-.32*gWear)*(roots.g-.5);
#endif
#ifndef IMPRINTS
  float flank=0., level=0.;
  vec2 side=vec2(0.);
  open=max(open,.87*seal*smoothstep(.12,.59,.34*k.r+.71*b.b+.31*(a.g-.5))*mid);
#endif
  if(open>.01){
    vec2 q=p/.105+(b.rg-.5)*1.1+(k.rb-.5)*.12;
    ivec2 c0=ivec2(floor(q));
    float d1=9., d2=9., hue=.5;
    vec2 first=vec2(0.);
    for(int i=-1;i<2;i++) for(int j=-1;j<2;j++){
      ivec2 n=c0+ivec2(i,j);
      vec4 block=hash4(n,96u);
      vec2 w=vec2(n)+.1+.8*block.xy-q;
      float d=dot(w,w);
      if(d<d1){ d2=d1; d1=d; first=w; hue=block.z; }
      else d2=min(d2,d);
    }
    float margin=(sqrt(d2)-sqrt(d1))*.0525;
    crack=gSeam(margin,.0011)*open;
    c*=1.-.6*crack;
#ifndef IMPRINTS
    flank=open*(1.-smoothstep(.0008,.0075,margin));
    level=open*(hue-.5);
    side=-first*flank;
    c*=(1.+.21*level)*(1.-.31*flank);
#endif
  }
  // Grit between the stones
  vec2 cg=floor(p/.021);
  vec4 hg=hash4(ivec2(cg),97u);
  vec2 og=p-(cg+.25+.5*hg.xy)*.021;
  float rg=hg.z<.42 ? .0009+.0032*hg.w*hg.w : 0.;
  float gr=0.;
  if(rg>0.){
    float edgeGrit=length(og);
#ifndef IMPRINTS
    vec2 chipFace=og+.00081*(v.br-.5);
    edgeGrit=max(length(chipFace*vec2(.97,1.42)),abs(chipFace.x+(hg.x-.5)*2.1*chipFace.y)*1.31);
#endif
    gr=(1.-smoothstep(rg*.75,rg*.75+max(.0007,gFp),edgeGrit))*(1.-smoothstep(.002,.008,gFp));
  }
#ifdef IMPRINTS
  c=mix(c,mix(vec3(.22,.18,.13),vec3(.47,.41,.33),hg.x),gr*.7);
#else
  c=mix(c,mix(vec3(.082,.048,.024),vec3(.42,.27,.15),hg.x),gr*.71);
#endif
  s.colour = c*vec3(.86,.95,1.05); s.slope = (k.rg - .5)*mix(.55, .22, packed)*mid + (v.rg - .5)*.40*near*(1. - st) + (r > 0. ? o/r*.45*st : vec2(0.)) + (rg > 0. ? og/rg*.4*gr : vec2(0.)); s.rough = 1. - .12*packed; s.ao = 1. - .30*crack - .10*(1. - st)*near*v.b; s.depth = -.0015 - .0015*(1. - packed); s.pores = 1.;
#ifndef IMPRINTS
  // A small aggregate remains embedded as the finer glue is rubbed out.
  const mat2 skew=mat2(.91,.42,-.42,.91);
  vec4 bits=textureGrad(gMineral,skew*p*.32+.08*a.rg,skew*gDx*.32,skew*gDy*.32);
  float chip=smoothstep(.58,.73,bits.r+.21*(k.r-.5))*mid*(1.-.82*seal);
  float rind=(1.-smoothstep(.0,.11,abs(bits.r-.58)))*mid*(1.-.74*seal);
  vec3 stone=mix(vec3(.078,.06,.05),vec3(.44,.341,.21),smoothstep(.36,.65,k.b+.14*(a.r-.5)));
  s.colour=mix(s.colour*(1.-.26*rind),stone*(.55+.72*bits.r),.71*chip);
  s.slope+=.86*side+.63*(bits.gb-.5)*skew*(1.-.78*seal);
  s.depth=clamp(s.depth+.0019*level-.001*flank+.0011*chip+.0008*st,-.003,0.);
  s.rough=clamp(.96-.29*seal+.15*crack+.1*(k.g-.5),.55,1.);
  s.ao*=1.-.29*flank;
  s.pores=.93-.38*seal;
#endif
#ifdef SUN_JOINTS
  s.lit=jointLight(crack,s.lit);
#endif
}`
}
