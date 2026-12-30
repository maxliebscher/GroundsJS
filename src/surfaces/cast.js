// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { smooth } from './base.js'

// The same diagonal marks the fracture in the finish and the corner
// that settles on the supporting mesh. The panel coordinates are centred.
export function cornerFault(t, w, d) {
  const u = w * .5 - Math.sign(t.h[2] - .5) * t.u
  const v = d * .5 - Math.sign(t.h[3] - .5) * t.v
  return u * (.61 + .82 * t.h[0]) + v - .14 - .29 * t.h[1]
}

export function slabLevel(t, w, d, road) {
  const sink = road && t.h[0] > .52 ? .024 * (1 - smooth(-.067, .023, cornerFault(t, w, d))) : 0
  return -sink + (road ? .036 : .008) * (-.7 * t.h[1] + (t.h[2] - .5) * t.u / w + (t.h[3] - .5) * t.v / d)
}

// Red is the paste tone, blue the share of eroded paste. The two
// mineral fractions use different orientations and millimetre scales.
export const fieldMix = `
  vec2 q=p*4.13+.053*stain.gb+.039*(grit.rg-.5);
  vec4 chip=textureGrad(gWashed,q,gDx*4.13,gDy*4.13);
  mat2 turn=mat2(.8,.6,-.6,.8);
  vec4 pin=textureGrad(gMineral,turn*p*2.83,turn*gDx*2.83,turn*gDy*2.83);
  float aggregate=smoothstep(.04,.31,chip.a)*bakedPixel.b;
  float pit=(1.-smoothstep(.082,.20,pin.r))*smoothstep(.33,.68,grit.b);
  vec3 cement=vec3(.439,.422,.405)*(.70+.52*bakedPixel.r+.10*(stain.b-.5));
  vec3 quartz=mix(vec3(.092,.083,.073),vec3(.69,.66,.61),smoothstep(.19,.79,chip.r));
  s.colour=mix(cement,quartz,aggregate)*(1.-.67*pit);
  s.slope=bakedSlope*.48+(chip.gb-.502)*aggregate*.94+(pin.gb-.5)*.25;
  s.rough=.88-.18*aggregate+.07*pit;
  s.ao=1.-.42*pit-.32*bakedPixel.a; s.lit=1.-.16*bakedPixel.a;
  s.pores=.38;
`
// Expose a second, finer fraction of the mix between the large chips.
export const washedFinish = `
  vec4 fines=textureGrad(gMineral,p*2.7,gDx*2.7,gDy*2.7);
  float exposedGrit=smoothstep(.57,.74,fines.r)*(1.-.86*chip.a);
  s.colour=mix(s.colour,vec3(.61,.59,.56),face*exposedGrit*.74);
  s.slope=s.slope*.67+face*(fines.gb-.5)*.24;
`

// A shrinkage line with a wandering centre and tapering branches.
export const concreteFinish = `
  vec3 dust=gTex(p*4.83,4.83);
  float centre=p.x+.048*(grit.b-.5)+.011*(dust.r-.5)+.061*sin(p.y*2.);
  float line=abs(mod(centre+1.6,3.2)-1.6);
  float side=abs(mod(p.y+centre*.63+.014*dust.b+.44,.91)-.455);
  float cut=max(gSeam(line,.00085),gSeam(side,.00048)*(1.-smoothstep(.0,.24,line)));
  s.colour=mix(s.colour,vec3(.318,.309,.29)*(.62+.52*stain.r+.24*grit.b),.42);
  s.colour*=1.-.68*cut;
  s.slope*=.54;
  s.ao=mix(1.,s.ao,.52);
  s.depth=min(s.depth,-.002*cut);
  // Successive pours meet along interrupted saw cuts. Water wicks
  // out of the joints, carrying rust from old fixing holes.
  vec2 pitch=vec2(1.48,2.38);
  vec2 pour=p+vec2(.122,-.077);
  vec4 batch=hash4(ivec2(floor(pour/pitch)),630u);
  vec2 panel=mod(pour,pitch)-.5*pitch;
  vec2 edge=.5*pitch-abs(panel);
  float distanceToCut=min(edge.x,edge.y)+.004*(dust.r-.5);
  // A later pour can bridge the end of an earlier cut. Opposing
  // arrises shed different sized fragments under the same wheel.
  float along=edge.x<edge.y ? pour.y : pour.x;
  vec3 slurry=gTex(vec2(along*.69,distanceToCut*5.2),5.2);
  float seal=smoothstep(.43,.64,.59*slurry.r+.41*stain.g);
  // Integrate the narrow opening across the projected pixel. An intact
  // strip of old filler should close a run, not punctuate every few cm.
  vec2 footprint=.5*(abs(gDx)+abs(gDy));
  float span=max(.0004,edge.x<edge.y ? footprint.x : footprint.y);
  float kerf=.0023+.0017*slurry.g;
  float openCut=clamp((kerf-distanceToCut+span)/(2.*span),0.,1.)
    -clamp((-kerf-distanceToCut+span)/(2.*span),0.,1.);
  float saw=openCut*(1.-.67*seal);
  float shoulder=1.-smoothstep(.001,.012+span,distanceToCut);
  s.colour*=1.-.28*shoulder*(1.-seal);
  float seep=1.-smoothstep(.0,.11,distanceToCut+.063*(grit.b-.5));
  vec2 fixing=edge-vec2(.086,.093);
  float radius=length(fixing);
  float socket=(1.-smoothstep(.005,.009+gFp,radius))*step(.28,batch.b)*(.009/(.009+gFp));
  float rust=1.-smoothstep(.004,.064,length(fixing*vec2(1.32,.56))+.029*(dust.b-.5));
  float stainEdge=smoothstep(.34,.61,grit.g+.46*(stain.b-.5));
  // Stains follow the same downhill corner as the tilted pour.
  vec2 downhill=sign(.5-batch.rb);
  vec2 corner=.5*pitch-panel*downhill;
  float head=dot(corner,abs(batch.rb-.5)+.095);
  float runoff=head+.081*(grit.b-.5)+.022*(dust.g-.5);
  float pool=1.-smoothstep(.082,.122,runoff);
  float tide=1.-smoothstep(.003,.017,abs(runoff-.108));
  float wick=seep*smoothstep(.32,.68,slurry.b+.31*(dust.g-.5));
  float oil=max(smoothstep(.59,.75,.65*stain.r+.35*grit.b+.14*seep),
    max(.87*pool+.12*tide,wick)*(1.-smoothstep(.15,.55,head)));
  s.colour*=1.-.28*tide*stainEdge;
  s.slope*=1.-.41*oil;
  s.colour*=.82+.31*batch.r;
  s.colour*=1.-.44*saw-.32*seep*stainEdge;
  s.colour*=mix(vec3(1.),vec3(.47,.403,.34),oil);
  s.colour=mix(s.colour,vec3(.166,.072,.037),rust*stainEdge*.65);
  s.colour*=1.-.91*socket;
  s.rough=mix(s.rough,.39,oil);
  s.ao*=1.-.54*socket-.24*saw;
  s.depth=min(s.depth,-.007*max(saw,socket));
  s.slope+=.46*shoulder*sign(panel)*step(edge,edge.yx)*(1.-smoothstep(.002,.012,span));
  // A chipped arris exposes aggregate. Follow the actual pour edge,
  // with shallow islands extending farther where the skin is weak.
  vec4 sand=textureGrad(gMineral,p*5.2,gDx*5.2,gDy*5.2);
  float fracture=.46*grit.b+.28*dust.g+.26*sand.r;
  float flake=smoothstep(.51,.68,.55*slurry.b+.31*grit.r+.14*batch.g);
  float lip=distanceToCut-.046*flake*(.43+.75*dust.b)-.009*(sand.b-.5);
  float cavity=(1.-smoothstep(-.001,.006+min(.004,gFp),lip))*flake*
    (1.-smoothstep(.004,.019,gFp));
  float debris=smoothstep(.49,.67,.67*sand.r+.33*dust.g);
  s.depth-=.004*cavity*(1.-.78*debris);
  s.colour=mix(s.colour,mix(vec3(.134,.111,.094),vec3(.39,.337,.26),debris),cavity);
  s.ao*=1.-.29*cavity*(1.-debris);
  s.slope+=cavity*(sand.gb-.5)*.62;
  float spall=1.-smoothstep(.0,.006+min(.004,gFp),distanceToCut-.035*(fracture-.52));
  spall*=smoothstep(.46,.61,fracture)*(1.-smoothstep(.012,.049,gFp));
  float shell=gSeam(abs(radius-.011+.002*(sand.r-.5)),.002)*step(.28,batch.b);
  float gravel=smoothstep(.47,.68,sand.r);
  vec3 core=mix(vec3(.073,.057,.044),vec3(.49,.426,.36),gravel);
  s.colour=mix(s.colour,core,spall);
  s.colour+=vec3(.21,.191,.17)*shell;
  s.slope+=spall*((sand.gb-.5)*.81+sign(panel)*step(edge,edge.yx)*.35);
  s.slope+=shell*sign(panel)*fixing/max(.001,radius)*.47;
  s.depth=min(s.depth,-.0028*spall);
  s.ao*=1.-.32*spall;
  s.rough=mix(s.rough,.86,spall);
`

export const castGLSL = `
// A broken stone clipped by four pairs of planes. The centre has enough
// clearance to turn the flake inside its cell without cutting it at a seam.
float castChip(vec2 p,float pitch,float load,uint salt,out vec4 seed,out float arris){
  vec2 lattice=p/pitch;
  lattice.y+=.21*sin(.87*lattice.x+.31*lattice.y);
  lattice.x+=hash4(ivec2(int(floor(lattice.y)),0),salt).w;
  seed=hash4(ivec2(floor(lattice)),salt);
  float size=(.079+.217*seed.z*seed.z)*load*mix(.32,1.,smoothstep(.096,.23,seed.w));
  vec2 local=fract(lattice)-.5-(.91-2.95*size)*(seed.xy-.5);
  vec2 axis=vec2(cos(seed.w*6.28),sin(seed.w*6.28));
  vec2 grain=mat2(axis,vec2(-axis.y,axis.x))*local;
  grain.y*=.87+.34*seed.y;
  grain.x+=.38*grain.y*(seed.x-.5);
  float d=max(max(abs(grain.x),abs(grain.y)*1.32),abs(grain.x+.84*grain.y)*.86)-size;
  d=max(d,dot(grain,vec2(-.83,.77))-size*(.52+.58*seed.y));
  float aa=max(.009,.5*gFp/pitch);
  float visible=1.-smoothstep(.17,.61,gFp/pitch);
  arris=(1.-smoothstep(.007,.038+aa,abs(d)))*visible;
  return (1.-smoothstep(-aa,aa,d))*visible;
}
`

// Resolve lost chips below the baked texel size.
export const polishedFinish = `
  // Pale screenings remain in the paste under several cuts of marble.
  vec4 bits=textureGrad(gMineral,p*2.4,gDx*2.4,gDy*2.4);
  vec4 flour=textureGrad(gMineral,p*8.6,gDx*8.6,gDy*8.6);
  float small=1.-smoothstep(.002,.012,gFp);
  float powder=1.-smoothstep(.00054,.0034,gFp);
  vec3 cement=mix(s.colour,vec3(.397,.317,.234),.59);
  cement=mix(cement,vec3(.08,.069,.055),.73*small*(1.-smoothstep(.23,.38,bits.r)));
  cement=mix(cement,vec3(.71,.64,.56),.68*small*smoothstep(.57,.74,bits.r));
  // Clip two stone sizes in different directions. An older batch
  // has a higher proportion of iron-rich stone than the next one.
  float divider=abs(fract((p.y+.053)/1.73+.5)-.5)*1.73;
  vec4 pour=hash4(ivec2(0,int(floor((p.y+.053)/1.73))),913u);
  float rust=.11+.23*pour.b+.14*(stain.r-.5);
  vec4 grain,seed;
  float arris,edge;
  vec2 q=mat2(.8,.6,-.6,.8)*p;
  float chip=castChip(q+.0023*(grit.gb-.5),.024,1.04,916u,seed,arris);
  float gritFace=castChip(mat2(.38,.93,-.93,.38)*q+.0011*(bits.gb-.5),.0072,.97,943u,grain,edge);
  vec3 fine=mix(vec3(.033,.039,.037),vec3(.81,.758,.666),smoothstep(.24,.76,grain.w));
  cement=mix(cement,fine,gritFace);
  float dark=smoothstep(.06,.68,seed.x);
  vec3 flake=mix(vec3(.036,.054,.047),vec3(.18,.196,.181),dark);
  if(seed.y<rust)flake=mix(vec3(.189,.078,.043),vec3(.382,.199,.092),seed.x);
  if(seed.y>.59)flake=mix(vec3(.607,.53,.398),vec3(.84,.80,.72),seed.x);
  vec2 uv=fract(q/.024)-.5;
  float vein=abs(uv.x+.58*uv.y-.18*(grit.g-.5)+.19*(seed.x-.5));
  flake*=.86+.25*bits.b+.26*(1.-smoothstep(.01,.058,vein))*powder;
  // Carry the mean cut and a coarse, filtered sample into the distance
  // as the individual analytic chips fall below the filter width.
  vec4 fragments=textureGrad(gMineral,p*.397+.027*stain.bg,gDx*.397,gDy*.397);
  vec3 average=vec3(.309,.271,.233)*(.88+.21*pour.x+.39*(stain.r-.5));
  average*=.46+1.07*fragments.r;
  // A thin brass divider is rubbed bright along the walk.
  float polish=clamp(.19+.76*gWear+.74*(stain.b-.5),0.,1.);
  float metal=gSeam(divider,.00165);
  float edgeDust=gSeam(divider,.0031)*(1.-metal);
  vec3 stone=mix(cement,flake,chip)*(.94+.13*pour.x);
  stone*=1.+.49*(flour.r-.5)*powder-.21*arris-.12*edge;
  stone=mix(stone,average,smoothstep(.0041,.017,gFp));
  stone*=1.-edgeDust*(.57-.29*polish);
  s.colour=mix(stone,mix(vec3(.146,.093,.041),vec3(.61,.402,.163),polish),metal);
  s.metal=.84*metal;
  s.ao=.99-.12*edgeDust;
  s.lit=1.;
  s.slope=.013*bakedSlope+(.068-.033*chip)*(bits.gb-.5)+.034*(flour.gb-.5);
  s.rough=.52-.19*polish-(.04+.067*seed.w)*chip+.082*arris+.078*edgeDust;
  s.pores=.49-.36*chip-.11*metal;
`

// A damp seam colonises the recesses first. The highest clasts stay bare.
export const seamMoss = `
  vec3 tuft=gTex(p*3.1,3.1);
  vec3 colony=gTex(p*.19,.19);
  vec4 leaf=textureGrad(gMineral,p*5.7,gDx*5.7,gDy*5.7);
  // Local dampness determines established moss. Transient water only
  // changes the surface finish in the shared wet stage.
#ifdef LIVING_WET
  float moisture=gI.g;
#else
  float moisture=clamp(gI.g+gWet,0.,1.);
#endif
  float fringe=1.-smoothstep(.004,.064,mossDistance+.042*(tuft.b-.5));
  float cover=smoothstep(.43,.64,.41*colony.r+.29*tuft.g+.36*fringe+.49*moisture-.24*proud);
  float cushion=cover*smoothstep(.24,.56,leaf.r+.44*tuft.r-.19);
  float habitat=smoothstep(.35,.64,colony.b+.33*moisture+.18*(tuft.g-.5));
  float mat=mix(cover,cushion,.71)*habitat;
  vec3 shoots=mix(vec3(.041,.056,.013),vec3(.183,.216,.041),tuft.g)*(.31+1.35*leaf.r);
  s.colour=mix(s.colour*(1.-.23*cover),shoots,mat);
  s.depth=mix(s.depth,-.0015,mat);
  s.slope=mix(s.slope,(leaf.gb-.5)*.49+(tuft.gb-.5)*.27,mat);
  s.rough=mix(s.rough,.94,mat);
  s.ao=mix(s.ao,.84,mat);
`
