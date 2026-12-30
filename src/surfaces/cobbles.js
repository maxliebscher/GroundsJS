// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { hash4, hashWord } from '../hash.js'
import { box, clamp, floor, mix, reliefGLSL, smooth } from './base.js'

const A = .14, B = .115, shape = { relief: .016, feature: .075, mean: .0065 }
const stoneHash = [0, 0, 0, 0]
const draw = (i, j, salt) => (hashWord(i, j, salt) & 65535) / 65536
function course(x, row, spread) {
  const k = floor(x + .5)
  const delta = (draw(k, row, 611) - .5) * spread, side = x - k - delta
  return k + .5 * side / (.5 - Math.sign(side) * delta)
}

export const courses = `
// Move each shared joint by less than half a pitch. Map either side
// back to the original cell so the material still owns its bevel.
float course(float x, int row, float spread){
  float k = floor(x+.5);
  float delta = (hash4(ivec2(int(k),row),611u).x-.5)*spread;
  float side = x-k-delta;
  return k+.5*side/(.5-sign(side)*delta);
}
`

// Project a drifting row to regular sockets once, before the short
// visibility march. Pair repairs retain their two original outer seams.
function depth(x, z) {
  x += .061 * Math.sin(.86 * z) + .023 * Math.sin(2.37 * z + .37 * x)
  z += .073 * Math.sin(.74 * x) + .029 * Math.sin(1.73 * x + .59 * z)
  const y = z / B, line = floor(y + .5)
  const run = x / .43 + draw(line, 3, 924), start = floor(run)
  const jog = .32 * (mix(draw(start, line, 925), draw(start + 1, line, 925), run - start) - .5)
  const side = y - line - jog, row = course(line + .5 * side / (.5 - Math.sign(side) * jog), -911, .29)
  const r = floor(row), offset = draw(r, 0, 21)
  const raw = (x + .047 * Math.sin(3.21 * x + offset * 12) * (offset - .5)) / A + offset
  let column = course(raw, r, .54)
  const first = 2 * floor(column / 2)
  if (draw(first / 2, r, 724) >= .858) {
    const left = first + .54 * (draw(first, r, 611) - .5)
    const span = first + 2 + .54 * (draw(first + 2, r, 611) - .5) - left
    if (span < 2.08) column = first + (raw - left) / span
  }
  const i = floor(column), h = hash4(i, r, 22, stoneHash)
  const u = (column - i - .5) * 2, v = (row - r - .5) * 2
  const lx = u * .07 + (1 - Math.abs(u)) * (v * (h[2] - .5) * .023 + (h[0] - .5) * .009 * (1 - v * v))
  const lz = v * .0575 + (1 - Math.abs(v)) * (u * (h[3] - .5) * .023 + (h[1] - .5) * .009 * (1 - u * u))
  const hx = .067 - .004 * h[0], hz = .055 - .004 * h[1]
  const fault = .066 + .062 * h[2] - (.81 * lx * Math.sign(h[0] - .5) + lz * Math.sign(h[1] - .5))
  const edge = Math.min(fault, box(lx, lz, hx, hz, .009 + .014 * h[2]))
  const crown = -.0013 - .0041 * h[2] - .0031 * ((lx / hx) ** 2 + (lz / hz) ** 2) +
    .071 * ((h[3] - .5) * lx + (h[0] - .5) * lz)
  return clamp(mix(-.016, crown, smooth(0, .011, edge)), -.016, 0)
}

/** Granite setts, occasional double replacements and a bed of fine sand. */
export const cobbles = {
  name: 'cobbles', title: 'Cobblestones', family: 'paved', step: { kind: 'stone', material: 'stone', hard: true },
  relief: shape.relief, depth, chunks: [courses],
  settle: (wear, fines) => .005 * fines - .009 * wear,
  glsl: /* glsl */`
vec4 cobblesCell(vec2 p, out vec2 l){
  float r=floor(p.y/.115);
  float u=p.x/.14+hash4(ivec2(int(r),0),21u).x;
  l=vec2((fract(u)-.5)*.14,(p.y/.115-r-.5)*.115);
  return hash4(ivec2(int(floor(u)),int(r)),22u);
}
float settDepth(vec2 p){
  vec2 l;
  vec4 h=cobblesCell(p,l);
  vec2 hs=vec2(.067,.055)-.004*h.xy;
  vec2 e=l/hs;
  float fault=.066+.062*h.z-dot(vec2(.81,1.)*l,sign(h.xy-.5));
  float edge=min(fault,gBox2(l,hs,.009+.014*h.z));
  float crown=-.0013-.0041*h.z-.0031*dot(e,e)+.071*dot(h.wx-.5,l);
  return clamp(mix(-.016,crown,smoothstep(0.,.011,edge)),-.016,0.);
}
${reliefGLSL('sett', shape)}
vec2 cobblesFrame(vec2 p,out vec4 repair,out float extent,out float replaced){
  vec2 q=p;
  q.x+=.061*sin(.86*q.y)+.023*sin(2.37*q.y+.37*q.x);
  q.y+=.073*sin(.74*q.x)+.029*sin(1.73*q.x+.59*q.y);
  float y=q.y/.115;
  float lineId=floor(y+.5);
  float run=q.x/.43+hash4(ivec2(int(lineId),3),924u).r;
  ivec2 start=ivec2(int(floor(run)),int(lineId));
  float jog=.32*(mix(hash4(start,925u).r,hash4(start+ivec2(1,0),925u).r,fract(run))-.5);
  float side=y-lineId-jog;
  float row=course(lineId+.5*side/(.5-sign(side)*jog),-911,.29);
  int r=int(floor(row));
  float offset=hash4(ivec2(r,0),21u).x;
  float rawColumn=(q.x+.047*sin(3.21*q.x+offset*12.)*(offset-.5))/.14+offset;
  float column=course(rawColumn,r,.54);
  float pair=floor(column*.5);
  repair=hash4(ivec2(int(pair),r),724u);
  int first=int(pair)*2;
  float left=2.*pair+.54*(hash4(ivec2(first,r),611u).x-.5);
  extent=2.*pair+2.+.54*(hash4(ivec2(first+2,r),611u).x-.5)-left;
  replaced=step(.858,repair.x)*(1.-step(2.08,extent));
  column=mix(column,pair*2.+(rawColumn-left)/extent,replaced);
  q=vec2(.14*(column-offset),.115*row);
  vec2 local;
  vec4 id=cobblesCell(q,local);
  vec2 edge=local/vec2(.07,.0575);
  return q+(1.-abs(edge))*(edge.yx*(id.ba-.5)*.023+(id.rg-.5)*.009*(1.-edge.yx*edge.yx));
}
// Height probes start in the layer frame. The ray only marches the
// local socket, so the course transform runs once per fragment.
float cobblesDepth(vec2 p){
  vec4 repair;
  float extent, replaced;
  vec2 q=cobblesFrame(p,repair,extent,replaced);
  return settDepth(q);
}
void cobblesSurface(vec2 p,inout Surface s){
  vec4 repair;
  float extent, replaced;
  vec2 q=cobblesFrame(p,repair,extent,replaced);
  float footprint=gFp;
  gFp=min(gFp,.012+.18*gFp);
  gV.x/=mix(1.,extent,replaced);
  settRelief(q,s);
  gFp=footprint;
  vec2 local;
  vec4 stone=cobblesCell(q,local);
  vec2 edge=local/vec2(.07,.0575);
  float nearGrain=1.-smoothstep(.0012,.009,footprint);
  float farJoint=smoothstep(.011,.043,footprint);
  vec3 bank=gTex(p*.174,.174);
  vec3 fill=gTex(p*3.7,3.7);
  vec3 chip=gTex(q*1.77+stone.rg,1.77);
  vec3 crumbs=gTex(p*10.7+.047*fill.rb,10.7);
  float face=smoothstep(-.014,-.008,s.depth+.003*(fill.b-.5));
  float polish=face*smoothstep(.26,.97,gWear+.23*(bank.r-.5))*(.62+.38*chip.g);
  float shoulder=4.*face*(1.-face);
  float scale=smoothstep(.52,.92,length(edge));
  float spall=scale*smoothstep(.49,.81,chip.b+.27*(fill.g-.5))*(1.-farJoint);
  float quartz=abs(edge.y+edge.x*(repair.g-.5)+.19*(chip.r-.5)+repair.w-.5);
  float vein=(1.-smoothstep(.012,.065+footprint*13.,quartz))*(1.-farJoint);
  vec3 rock=mix(vec3(.097,.107,.123),vec3(.385,.375,.344),stone.a);
  rock=mix(rock,vec3(.294,.202,.152),step(.79,stone.z)*.53);
  rock=mix(rock,mix(vec3(.237,.159,.112),vec3(.423,.417,.352),repair.b),replaced*.86);
  rock*=.71+.28*chip.r+.29*bank.r+.52*vein*(replaced+.17)+.29*spall;
  rock*=1.-.19*polish+.31*nearGrain*(crumbs.r-.5);
  // Pale feldspar in a fine dark matrix. Keep the inclusions on a
  // polished face, where the normal detail is almost completely worn off.
#if LEVEL > 0
  if(nearGrain>.001){
    vec4 fleck=textureGrad(gMineral,p*1.13+stone.xy,gDx*1.13,gDy*1.13);
    float crystal=smoothstep(.58,.79,.74*fleck.r+.26*crumbs.r);
    float mica=1.-smoothstep(.17,.36,.78*fleck.r+.22*crumbs.b);
    rock*=1.+nearGrain*(.64*crystal-.49*mica);
    s.slope+=face*nearGrain*(fleck.gb-.5)*(.37+.62*crystal);
  }
#endif
  // A low meniscus of loose sand lies against the exposed arris.
  float fines=clamp(.17+.71*gI.r+.38*(bank.g-.5)+.29*(fill.r-.5)-.12*gWear,0.,1.);
  vec3 sand=mix(vec3(.108,.083,.061),vec3(.321,.242,.151),fines);
  sand*=(.48+1.04*crumbs.g)*(.71+.52*fill.r);
  vec2 grit=(crumbs.rb-.5)*.52;
#if LEVEL > 0
  if(face<.998 && footprint<.004){
    vec2 grid=p*257.+.21*fill.rb;
    vec4 seed=hash4(ivec2(floor(grid)),1577u);
    vec2 v=fract(grid)-.21-.58*seed.xy;
    float diameter=length(v*vec2(.89,1.21));
    float speck=(1.-smoothstep(.043+.12*seed.z,.149+.09*seed.z+91.*footprint,diameter))
      *(1.-smoothstep(.0005,.0039,footprint))*smoothstep(.31,.67,seed.w+.32*fines);
    sand=mix(sand,mix(vec3(.047,.031,.023),vec3(.516,.414,.273),seed.z),speck);
    grit+=speck*v*3.8;
  }
#endif
  s.colour=mix(sand,rock,face);
  s.slope+=(1.-face)*grit*nearGrain+face*(crumbs.rb-.5)*(.17+.45*spall)*nearGrain;
  s.slope*=1.-.44*polish;
  s.rough=mix(.97,.79+.14*(chip.g-.5),face)-.36*polish;
  s.pores=mix(.91,.42-.21*polish,face);
  s.ao=mix(s.ao,.72+.16*fines,(1.-face)*fines);
  s.colour*=1.-.23*shoulder;
#if defined(SUN_JOINTS) && LEVEL == 1
  s.lit=jointLight((1.-face)*(1.-.44*fines),s.lit);
#endif
  // Integrate the two seam families separately at a grazing angle.
  vec2 width=max((abs(gDx)+abs(gDy))*.5,vec2(.001));
  width.x/=mix(1.,extent,replaced);
  vec2 distanceToBed=vec2(.07,.0575)-abs(local);
  vec2 pitch=vec2(.14,.115);
  vec2 fadeJoint=smoothstep(.42*pitch,1.05*pitch,width);
  vec2 across=clamp((.010+width-distanceToBed)/(2.*width),0.,1.);
  across=mix(min(across,.010/width),.020/pitch,fadeJoint);
  float mortar=across.x+across.y-across.x*across.y;
  vec3 crown=mix(rock,vec3(.232,.227,.216)*(.71+.54*bank.r),max(fadeJoint.x,fadeJoint.y));
  s.colour=mix(s.colour,mix(crown,sand*.56,mortar),farJoint);
  s.ao=mix(s.ao,.94-.31*mortar,farJoint);
  s.slope*=1.-.91*farJoint;
}
`
}
