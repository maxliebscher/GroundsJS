// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
const PARS = /* glsl */`
vec2 shift(float i){ return fract(sin(vec2(12.7, 41.3)*(i + 1.7))*vec2(437.58, 218.31)); }
vec4 two(sampler2D t, vec2 p, vec2 dx, vec2 dy, vec2 a, vec2 b, float w){ return mix(textureGrad(t, p + a, dx, dy), textureGrad(t, p + b, dx, dy), w); }
float gHeight(vec2 q, vec2 dx, vec2 dy, float floor_){ return max((textureGrad(gGravel, q, dx, dy).a - .25)*1.3333, floor_); }
vec2 gGravelBed=vec2(0.);
vec3 gravel(vec2 p, vec3 info, float fp, float dist, vec3 V, inout vec2 n, inout float rough){
  vec3 m = gTex(mat2(.87,.5,-.5,.87)*p*.083, .083), s = gTex(mat2(.3,.95,-.95,.3)*p*.61, .61); s = mix(s, vec3(.5), smoothstep(.022, .10, fp));
  float far = smoothstep(.0035, .016, fp), loose = clamp(info.r*(1. - .55*gWear) + (m.g - .5)*.30 + (s.r - .5)*.20*(1. - far) - gState.y*.35 + gState.z*.12, 0., 1.), L = mix(.90, .14, loose);
#ifdef LEVEL
  // Water carries the fines along a shallow run. Compaction covers the
  // exposed mix again, with looser material left at the shoulder.
  float flow=abs(p.y-.3*p.x+.51*sin(1.7*p.x+.27*p.y)+.79*(m.r-.5)+.12*(s.b-.5));
  float scour=1.-smoothstep(.056,.63+.48*m.b,flow);
  loose=clamp(.17+.85*info.r-.31*gWear+.31*scour+.79*(m.b-.5)+.63*(s.r-.5)
    -.57*gState.y+.23*gState.z,0.,1.);
  L=mix(.82,.064,loose);
  far=smoothstep(.006,.026,fp);
#endif
  float k=gTex(p*.041,.041).r*9., f=fract(k), i=floor(k), w=smoothstep(.36,.64,f);
  vec2 q=p*1.3889, dx=gDx*1.3889, dy=gDy*1.3889;
#ifdef LEVEL
  // Integer hashes keep the paired map origins stable across backends.
  vec2 oa=hash4(ivec2(int(i),0),833u).xy, ob=hash4(ivec2(int(i)+1,0),833u).xy;
#else
  vec2 oa=shift(i), ob=shift(i+1.);
#endif
#if RELIEF > 0
  float near = 1. - smoothstep(2.6, 5.2, dist); if (near > 0.) {
#ifdef LEVEL
    // Spend all nine steps between the highest stone and the local
    // fill plane. A secant update resolves the last steep edge.
    const float T=.0077;
    vec2 o=f<.5 ? oa : ob;
    vec2 st=-V.xz/max(V.y,.376)*T*near*(1.-2.8*w*(1.-w));
    float dz=(1.-L)/float(RELIEF);
    float h=1., prev=1.-gHeight(q+o,dx,dy,L);
    for(int j=1;j<=RELIEF;j++){
      h=1.-float(j)*dz;
      float here=h-gHeight(q+o+st*(1.-h),dx,dy,L);
      if(here<=0.){
        float upper=h+dz, low=h;
        float test=h+dz*(-here)/max(prev-here,1e-5);
        float atTest=test-gHeight(q+o+st*(1.-test),dx,dy,L);
        if(atTest<0.){ low=test; here=atTest; }
        else { upper=test; prev=atTest; }
        h=low+(upper-low)*(-here)/max(prev-here,1e-5);
        break;
      }
      prev=here;
    }
#else
    // Keep the original createGround projection and step spacing.
    const float T = .0118, N = float(RELIEF); vec2 o = f < .5 ? oa : ob, st = -V.xz/max(V.y, .22)*T*near; float h = 1., tv = 1.;
    for (int j = 1; j <= RELIEF; j++) { h = 1. - float(j)/N; float t = gHeight(q + o + st*(1. - h), dx, dy, L); if (t >= h) { float a = t - h, b = h + 1./N - tv; h += a/max(a + b, 1e-4)/N; break; } tv = t; }
#endif
    q += st*(1. - h);
#if NUM_DIR_LIGHTS > 0
    vec2 sl = gSun.xz/max(gSun.y, .2)*T; float h0 = gHeight(q + o, dx, dy, L), oc = 0.;
    for (int j = 1; j <= 4; j++) { float u = float(j)*.25*(1. - h0) + .02; oc = max(oc, (gHeight(q + o + sl*u, dx, dy, L) - h0 - u)*(1.25 - float(j)*.15)); }
    gLit = 1. - .8*smoothstep(0., .16, oc)*near;
#endif
  }
#endif
  vec4 c = two(gGravel, q, dx, dy, oa, ob, w), g = two(gGravelN, q, dx, dy, oa, ob, w); float h = (c.a - .25)*1.3333, sand = (g.a - .25)*1.3333, soft = mix(.05, .16, smoothstep(.0012, .006, fp));
  float cover = mix(smoothstep(L - soft, L + soft, h + (sand - .5)*.1), 1. - L, far); vec3 col = mix(vec3(.413,.362,.294)*mix(.8 + .4*sand, 1., far), c.rgb*(.78+.38*s.b), cover);
  n += (g.rg - .5)*2.*mix(.22, 1.05, cover) + (s.rg - .5)*mix(.30, .55, loose)*(1. - .5*far); gAo = mix(mix(.97, g.b, .25), g.b, cover);
#ifdef LEVEL
  float cut=1.-smoothstep(.0,.13+soft,abs(h-L));
  float edge=cut*(1.-far);
  float exposed=clamp(max(h,L),0.,1.);
  gGravelBed=vec2(cover,mix(-.00555*(1.-exposed),-.0029,far));
  vec3 fines=mix(vec3(.146,.108,.073),vec3(.317,.257,.185),smoothstep(.29,.73,.61*m.g+.39*s.g));
  fines*=mix(.67+.66*sand,1.,far);
  vec3 chip=max(vec3(.022),c.rgb*1.23-vec3(.117,.091,.065));
  col=mix(fines,chip*(.92+.19*s.b),cover);
  col*=1.-.29*edge;
  gAo*=1.-.29*edge;
  n+=(g.rg-.5)*.53*edge;
#endif
  col *= .82 + .24*(m.r - .5) + (s.g - .5)*.24;
  // Coarse grain carries the texture once single stones are no longer resolved
  const mat2 A = mat2(.81,.59,-.59,.81)*.31, B = mat2(.28,-.96,.96,.28)*.117; float g1 = textureGrad(gGravel, A*p, A*gDx, A*gDy).a, g2 = textureGrad(gGravel, B*p + .3, B*gDx, B*gDy).a;
  col *= clamp(1. + ((g1 - .66)*.85 + (g2 - .66)*.65)*smoothstep(.0025, .012, fp)*(.55 + .6*loose), .45, 1.3);
#ifdef LEVEL
  // Coarse broken patches outlive the individual highlights, with a much
  // shallower variation than the facets seen at the foot.
  float patchTone=smoothstep(.37,.84,g1+.62*(g2-.5));
  float sorted=smoothstep(.0012,.008,fp);
  col*=1.+sorted*(.46*(patchTone-.57)+.36*(loose-.48))-.17*scour;
  float shoulder=smoothstep(.41,.71,m.r+.26*(g2-.5));
  col*=mix(vec3(.79,.74,.67),vec3(1.09,1.08,1.04),shoulder);
#endif
  col *= gTint*(1. - (.32 + .26*s.r)*gState.y)*(1. - .13*smoothstep(.57,.72,s.b));
  // Both wetness settings start from the same dry bed. Mineral grain
  // takes its strength from this roughness before the shared film.
#if defined(LEVEL) && LEVEL > 0
  rough=.97-.21*cover-.09*gWear;
#else
  rough=1.;
#endif
#ifndef LIVING_WET
  float damp = info.g + gWet*(.18 + .55*gState.w) + .10*gState.y*gWet + (m.g - .5)*.16 + (s.r - .5)*.07, d = smoothstep(.52, .60, damp), film = smoothstep(.72, .86, damp)*(1. - .7*cover);
  col *= mix(vec3(1.), vec3(.58,.545,.50), d); rough = mix(mix(rough, .72, d), .22, film); n *= 1. - .75*film;
  col *= mix(vec3(1.), vec3(.60,.555,.49), clamp(info.b*(.75 + .5*(m.g - .5)), 0., 1.)); gAo *= 1. - .28*info.b;
#endif
  if (gStones > .5 && dist < 7.) { ivec2 ce = ivec2(floor(p/CELL)); vec2 cc = (vec2(ce) + .5)*CELL; ivec2 tx = ivec2(clamp((cc - gBox.xy)/gBox.zw, 0., .99999)*vec2(textureSize(gMap, 0))); vec4 st = stoneAt(ce, texelFetch(gMap, tx, 0).r);
    if (st.z > 0.) { vec2 sd = gSun.xz/max(gSun.y, .25)*st.z, e = p - st.xy + sd*.55; float fade = 1. - smoothstep(5., 7., dist); gLit *= mix(1., .3 + .7*smoothstep(.65, 1.35, length(e)/st.z), fade); gAo *= mix(1., .62 + .38*smoothstep(.7, 1.9, length(p - st.xy)/st.z), fade); } }
  return col; }
`
/** Loose crushed stone in sand. Wear packs it down, looseness opens it up. */
export const gravel = {
  name: 'gravel', title: 'Gravel', family: 'loose', step: { kind: 'gravel', material: 'earth', hard: false },
  world: true, maps: ['gravel', 'gravelNormal'], stones: true, pars: PARS,
  // The map height is a shading detail; feet rest on the mesh
  depth: () => 0,
  relief: .00555,
  glsl: /* glsl */`
void gravelSurface(vec2 p,inout Surface s){
  vec2 n=vec2(0.);
  float r=1.;
  s.colour=gravel(p,gI,gFp,gDist,gV,n,r);
  s.slope=n;
  s.rough=r;
  s.depth=gGravelBed.y;
#ifdef LIVING_WET
  s.pores=.92-.51*gGravelBed.x;
#else
  s.wets=0.;
#endif
}`
}
