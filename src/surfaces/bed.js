// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { min, smooth, swellNoise } from './base.js'
import { castGLSL } from './cast.js'
import { heapGLSL, lumps } from './tilth.js'

// Cut banks in createGround use the older edge projection.
const PARS = /* glsl */`
vec3 soil(vec2 p, float y, bool edge, out vec2 n){ vec3 e = texture2D(gNoise, vec2(p.x + p.y, y*3. + p.x*.7)*1.3).rgb, e2 = texture2D(gNoise, p*3.7).rgb; vec3 col = (edge ? vec3(.30,.225,.145) : vec3(.126,.089,.057))*(.39 + .54*e.g + .65*e2.b + .35*smoothstep(.68,.84,e2.r)); n = (e2.rg - .5)*(edge ? .5 : .9); gAo = .6 + .4*e2.g; return col; }
`
/** Raked garden soil. */
export const bed = {
  name: 'bed', title: 'Flower bed', family: 'living', step: { kind: 'soil', material: 'earth', hard: false },
  world: true, pars: PARS, chunks: [heapGLSL, castGLSL], relief: .013,
  depth(x, z) {
    const arc = z + .14 * Math.sin(1.34*x + .71*z) + .022 * Math.sin(4.21*x + 1.73*z)
    const furrow = .5 + .5 * Math.sin(arc * 147 + .42*Math.sin(13*x + 5*z))
    const ridge = furrow * smooth(-.29, .45, Math.sin(x*3.1 + z*6) + .38*Math.sin(z*12.7 + x*1.6))
    return min(0, -.013 + .0044*ridge + .47*lumps(x, z, .055, 634) + .58*lumps(z, x, .015, 636))
  },
  swell: (x, z) => .027 * (swellNoise(x * 2.4, z * 4.7, 632) - .5) +
    .019 * (swellNoise(x * .74, z * 1.81, 633) - .5),
  clods: { cell: .071, share: .38, height: .62, sink: -.052, radius: [.002, .012], soil: true,
    palette: [0x563925, 0x69513d, 0x463428, 0x816348] },
  glsl: /* glsl */`
float bedDepth(vec2 p){
  float arc=p.y+.14*sin(1.34*p.x+.71*p.y)+.022*sin(4.21*p.x+1.73*p.y);
  float furrow=.5+.5*sin(arc*147.+.42*sin(13.*p.x+5.*p.y));
  float ridge=furrow*smoothstep(-.29,.45,sin(p.x*3.1+p.y*6.)+.38*sin(p.y*12.7+p.x*1.6));
  return min(0.,-.013+.0044*ridge+.47*tilthLumps(p,.055,634u)+.58*tilthLumps(p.yx,.015,636u));
}
void bedSurface(vec2 p,inout Surface s){
  vec3 bank=gTex(mat2(.8,.6,-.6,.8)*p*.24,.24);
  vec3 grit=gTex(p*5.7+.26*bank.bg,5.7);
  float resolved=1.-smoothstep(.006,.029,gFp);
  vec2 q=p+.0067*(grit.gb-.5);
  float h=-.008;
  float relief=resolved*(1.-.56*gWear);
  if(resolved>0.){
    h=bedDepth(q);
#if LEVEL > 0
    float e=max(.0014,gFp*.6);
    s.slope=vec2(h-bedDepth(q+vec2(e,0.)),h-bedDepth(q+vec2(0.,e)))*relief/e;
#endif
  }
  float face=clamp(1.+h/.013,0.,1.);
  float dry=mix(.43,face,resolved)+.84*(bank.b-.5)+.47*(grit.r-.5);
  vec3 soilColour=mix(vec3(.052,.031,.018),vec3(.236,.149,.084),smoothstep(.13,.96,dry));
  s.slope+=(grit.rg-.5)*.49*resolved;
  s.ao=.74+.25*mix(.52,face,resolved);
  s.depth=mix(-.008,h,relief);
  // Crumb edges catch light even where a pass has almost flattened them.
  const mat2 skew=mat2(.739,.674,-.674,.739);
  vec4 dust=textureGrad(gMineral,skew*p*.342+.014*bank.rg,skew*gDx*.342,skew*gDy*.342);
  float clay=resolved*smoothstep(.56,.71,dust.r+.15*(grit.r-.5))*smoothstep(.42,.79,bank.g+.36*face);
  float recess=1.-smoothstep(.0,.18,face+.19*(dust.r-.5));
  soilColour*=.58+.88*dust.r;
  soilColour*=1.-.33*resolved*recess;
  s.ao*=1.-.23*resolved*recess;
  soilColour=mix(soilColour,vec3(.286,.202,.154)*(.5+grit.g),.79*clay);
  s.slope+=1.16*(dust.gb-.5)*skew;
#if LEVEL > 0
  // The rake sieves the mix. A wet, broken crust remains in the lows,
  // with pale angular screenings and fibres exposed on the high side.
  if(gFp<.018){
    vec4 chipSeed;
    float rim;
    float chunk=castChip(skew*q+.0016*(dust.rb-.5),.0165,1.08,637u,chipSeed,rim);
    float chalk=smoothstep(.57,.82,chipSeed.w+.37*(grit.r-.5)+.28*(face-.5));
    float speck=1.-smoothstep(.0012,.0048,gFp);
    float voids=1.-smoothstep(.26,.41,dust.r+.23*(grit.g-.5)+.08*face);
    float shell=smoothstep(.45,.66,.72*dust.r+.34*grit.b+.27*(bank.g-.5)+.19*face);
    vec3 crumb=mix(vec3(.051,.025,.013),vec3(.338,.261,.166),chalk);
    crumb*=.54+.43*chipSeed.x+.71*dust.r;
    soilColour=mix(soilColour,crumb,chunk*.97);
    soilColour*=1.+speck*(.21*shell-.51*voids)-.35*rim*(1.-.71*chunk);
    s.ao*=1.-.19*rim-.25*speck*voids;
    s.slope+=.51*chunk*(chipSeed.xy-.5)+1.23*speck*(dust.bg-.5)*skew*(shell+voids);
  }
#endif
  s.rough=.94;
  s.pores=.93;
  // The porous, exposed tops hold less free water than the furrow.
  s.wets=.91-.24*resolved*smoothstep(.05,.55,face);
  // Split scales of dead bark rest at an angle on the crumbs.
  vec2 grid=p/.084;
  vec4 a=hash4(ivec2(floor(grid)),635u);
  vec2 v=fract(grid)-.23-.54*a.xy;
  float angle=a.w*5.7;
  vec2 d=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*v;
  float lengthwise=abs(d.x)/(.09+.11*a.y);
  float edge=d.y+.71*d.x*d.x+.026*(grit.r-.5);
  float flake=max(lengthwise-1.,abs(edge)*23.+.69*lengthwise-.88);
  float hull=(1.-smoothstep(-.04,.07+gFp*155.,flake))*step(a.z,.29+.93*max(0.,bank.g-.49))*(1.-smoothstep(.0022,.0105,gFp));
  float grain=mix(abs(fract(edge*56.)-.5),.25,smoothstep(.00045,.0015,gFp));
  float wing=abs(edge-.038+.026*lengthwise);
  float veil=(1.-smoothstep(.005,.013+gFp*7.,wing))*(1.-smoothstep(.38,1.09,lengthwise));
  float ribs=sin(425.*edge+2.*a.w)*(.29-.29*smoothstep(.00046,.0017,gFp));
  float split=smoothstep(.38,.47,a.z+.46*(bank.g-.5));
  hull=max(hull,veil*split*(1.-smoothstep(.0016,.006,gFp)));
  s.colour=mix(soilColour,vec3(.309,.146,.039)*(.63+grain+.51*a.y+ribs),hull);
  s.ao*=1.-.18*hull;
  // Beyond the crumb fade, keep the broad patches of damp soil.
  s.colour*=1.-(1.-resolved)*.22*smoothstep(.52,.77,bank.r+.6*(bank.g-.5));
}`
}
