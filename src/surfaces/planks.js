// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { hashWord } from '../hash.js'
import { WOOD_GLSL, box, floor, min, mix, reliefGLSL, smooth } from './base.js'

const T = 0.145, L = 3.2, shape = { relief: 0.012, feature: 0.012, mean: 0.0012 }
/** Outdoor boards along X, 14 cm wide with open joints and paired nails. */
export const planks = {
  name: 'planks', title: 'Planks', family: 'wood', step: { kind: 'wood', material: 'stone', hard: true }, relief: shape.relief,
  depth(x, z) {
    const r = floor(z / T), u = x / L + (hashWord(r, 0, 41) & 65535) / 65536, i = floor(u), h = hashWord(i, r, 42), lx = (u - i - 0.5) * L, lz = (z / T - r - 0.5) * T
    return mix(-shape.relief, min(0, -0.0008 - 0.0016 * ((h & 65535) / 65536) * (lz / T * 2) ** 2 - 0.0012 * ((h >>> 16) / 65536)), smooth(-0.001, 0.003, box(lx, lz, L / 2 - 0.0025, T / 2 - 0.003, 0.003)))
  },
  needs: [], chunks: [WOOD_GLSL],
  glsl: /* glsl */`
vec4 planksCell(vec2 p, out vec2 l){ float r = floor(p.y/.145), u = p.x/3.2 + hash4(ivec2(int(r), 0), 41u).x, i = floor(u); l = vec2((u - i - .5)*3.2, (p.y/.145 - r - .5)*.145); return hash4(ivec2(int(i), int(r)), 42u); }
float planksDepth(vec2 p){ vec2 l; vec4 h = planksCell(p, l); float q = l.y/.0725; return mix(-.012, min(0., -.0008 - .0016*h.x*q*q - .0012*h.y), smoothstep(-.001, .003, gBox2(l, vec2(1.5975, .0695), .003))); }
${reliefGLSL('planks', shape)}
void planksSurface(vec2 p, inout Surface s){ planksRelief(p, s); vec2 l; vec4 h = planksCell(p, l); float f, near = 1. - smoothstep(.0015, .010, gFp), j = max(gSeam(.0725 - abs(l.y), .003), gSeam(1.6 - abs(l.x), .0025));
  vec3 a=gTex(p*.13,.13);
  vec3 c=gWood(l.x, l.y, h.w, .145, true, vec3(.409,.256,.124),vec3(.195,.106,.051),f)*(.71+.56*h.z);
  float worn=clamp(.17+.71*gWear+.91*(a.r-.5),0.,1.);
  // Sun bleaching and water retained at the end grain.
  c=mix(c,dot(c,vec3(.36))*vec3(1.16,1.11,1.02),worn);
  float end=1.6-abs(l.x), side=.0725-abs(l.y);
  float stain=1.-smoothstep(.003,.044+.052*h.x,min(end,side*3.));
  c*=mix(vec3(1.),vec3(.52,.56,.47),stain*(.26+.72*a.b));
  vec2 n=vec2(end-.04,abs(l.y)-.042);
  vec2 m=vec2(mod(l.x+.4,.8)-.4,n.y);
  float pin=min(length(n),length(m));
  float nail=gSeam(pin,.0035);
  float bloom=1.-smoothstep(.002,.011+.006*a.b,pin);
  c=mix(c,vec3(.163,.073,.032),.73*bloom*near);
  c=mix(c,vec3(.067,.064,.057),nail);
  float split=abs(l.y-.041*(h.y-.5)-.003*sin(24.*l.x+h.w*9.)-.00058*(f-.5));
  float crack=gSeam(split,.0012)*(1.-smoothstep(.02,.17+.36*h.z,end));
  crack=max(crack,.53*smoothstep(.77,.85,gTex(vec2(l.x*.93+h.x*9.,l.y*30.+h.y*5.),19.).r)*near);
  s.colour=c*(1.-.77*crack)*(1.-.86*j);
  s.rough=.72-.13*worn+(f-.5)*.19-.24*nail;
  s.slope.y+=(f-.5)*.31*near;
  s.ao*=1.-.3*max(j,crack);
  s.pores=.82-.55*nail;
#if defined(SUN_JOINTS) && LEVEL == 1
  s.lit=jointLight(max(j,crack),s.lit);
#endif
}`
}
