// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Wrap registered GLSL entry points after their declarations. Use the same
// coordinates on both sides of the cache boundary, including the distant path.
import { courses } from '../surfaces/cobbles.js'

const slabs = `
void weatheredSlabs(vec2 p, inout Surface s) {
  // Mix narrow border runs with full flags and offcuts.
  float row = course(p.y/.60, -2047, .39);
  float stagger = mod(floor(row),2.)*.5;
  float start = .26*(hash4(ivec2(int(floor(row)),0),615u).g-.5);
  p = vec2(.90*(course(p.x/.90+stagger+start,int(floor(row)),.36)-stagger), .60*row);
  vec2 local;
  vec4 id = slabsCell(p,local);
  vec2 lip = vec2(.45,.30)-abs(local);
  vec3 chip = gTex(p*3.1+id.ba,3.1);
  // A fracture crosses the corner at an angle specific to this flag.
  float fracture = dot(lip,vec2(.65+id.w,.7+id.y))-.055*id.x*id.x;
  float edge = min(min(lip.x,lip.y)-.004,fracture);
  // A soft inclusion can pull a whole flake out of an exposed arris.
  float spall=smoothstep(.58,.8,chip.g+.31*(chip.r-.5));
  edge += (chip.b-.5)*.014-.021*spall;
  float face = smoothstep(-.001,.004+gFp*.7,edge);
  float exposed = 1.-smoothstep(.008,.045,gFp);
  slabsSurface(p,s);
  // Mineral bands run through one flag at a time. Pitting is strongest
  // where softer inclusions meet the surrounding aggregate.
  vec3 strata = gTex(p*.39+id.rb,.39);
  float vein = dot(local,vec2(id.x-.5,.61))+.10*(strata.r-.5)+.016*(chip.g-.5);
  float band = (1.-smoothstep(.0,.014+gFp,abs(vein)))*smoothstep(.25,.68,strata.b);
  vec3 fleck = gTex(p*18.6+chip.rb*.19,18.6);
  float soluble = .56*fleck.g+.28*chip.r+.16*strata.g+.07*band;
  float pits = smoothstep(.56,.73,soluble)*(1.-smoothstep(.004,.012,gFp));
  float material = face*exposed;
  s.depth -= material*(.0017*pits+.0005*band);
  s.colour *= 1.+material*(.39*band-.35*pits+.23*(chip.g-.5)+.35*(fleck.r-.5));
  s.colour *= mix(vec3(1.),vec3(1.09,.93,.81),material*smoothstep(.43,.75,strata.g)*id.z);
  s.rough = mix(s.rough,.9,pits*material);
  // Lost support under one end of a flag tips the whole rigid face.
  // Choose the bearing at its centre so the pitch is constant per slab.
  vec3 supportBed=gTex((p-local)*.19,.19);
  float loose=smoothstep(.55,.84,supportBed.r+.43*(id.b-.5));
  vec2 pitchFlag=(id.zw-.5)*.014+loose*(supportBed.bg-.5)*.071;
  float tilt=dot(local,pitchFlag)+.005*(id.y-.5)-loose*.009;
  tilt=clamp(tilt,-.021,.004);
  vec2 footprint = max(abs(gDx),abs(gDy));
  float width = max(.001,lip.x<lip.y ? footprint.x : footprint.y);
  // Width in the original flag domain can be more than twice the
  // world pitch on the short side of a displaced course boundary.
  float support = 1.58*width;
  float seam = clamp((.005+.5*support-edge)/support,0.,min(1.,.018/support));
  float joint = mix(1.-face,seam,smoothstep(.005,.016,width))*exposed;
  s.depth = mix(s.depth+tilt,-.012+.004*chip.g,joint);
  // Carry the integrated dirt line through the height fade. Resolve
  // both axes independently when the view grazes the long joints.
  vec2 pixel=max(vec2(.001),.79*(abs(gDx)+abs(gDy)));
  vec2 strip=min(vec2(.008)/pixel,clamp((.008+pixel-lip)/(2.*pixel),0.,1.));
  float distant=(strip.x+strip.y-strip.x*strip.y)*(1.-exposed);
  s.colour *= 1.-.33*joint-.79*distant;
  float stain=(1.-smoothstep(.0,.037+gFp,edge))*smoothstep(.39,.71,chip.g+.25*(strata.r-.5));
  s.colour*=1.-stain*exposed*.26;
  s.colour = mix(s.colour,vec3(.075,.054,.032)*(.48+chip.r),joint*.84);
  s.slope -= pitchFlag*face;
  s.ao*=1.-.24*loose*(1.-smoothstep(.0,.046,edge));
  s.ao *= 1.-.28*joint;
  vec3 fines = gTex(p*9.8+id.zw,9.8);
  float grit = joint*smoothstep(.43,.72,fines.g+.36*(chip.r-.5));
  s.depth += grit*.004;
  s.colour = mix(s.colour,vec3(.183,.14,.088)*(.53+fleck.g),grit);
  // Fine roots spread over trapped grit and climb the ragged lip.
  float shade=smoothstep(.45,.7,strata.b+.38*(chip.b-.5));
  float fringe=1.-smoothstep(.0,.011+.012*fleck.g,edge);
  float moss=shade*fringe*exposed*smoothstep(.28,.65,fines.g+.36*(fleck.r-.5));
  s.depth=mix(s.depth,max(s.depth,-.002+.008*fleck.b),moss);
  s.colour=mix(s.colour,vec3(.091,.134,.033)*(.54+.83*fleck.g),moss);
  s.ao=mix(s.ao,.83,moss);
  s.rough = mix(s.rough,.98,joint);
  // A corner loses its support, cracks across the face and pitches down.
  // Leave the intact side in place. Dust darkens the lower fragment.
  float weak=step(.82,id.b);
  vec2 toward=local*sign(id.rg-.5);
  float fault=dot(toward,vec2(.34+.75*id.w,.88))-.085-.29*id.r
    +.096*(strata.b-.5)+.049*(chip.r-.5)+.033*abs(sin(toward.x*21.+id.w*6.));
  float split=weak*face*(1.-smoothstep(.002,.006+.57*gFp,abs(fault)))
    *min(1.,.008/max(.001,gFp));
  float sunk=weak*face*smoothstep(-.004,.006+gFp,fault);
  float drop=sunk*(.004+.021*max(0.,fault));
  s.depth-=drop+.009*split;
  s.ao*=1.-.56*split-.19*sunk;
  s.colour*=1.-.76*split-.105*sunk;
  s.rough=mix(s.rough,1.,split);
  vec3 batch=mix(vec3(.71,.81,.94),vec3(1.19,1.02,.89),id.g);
  s.colour*=mix(vec3(1.),batch*(.73+.54*id.r),1.-joint);
}
#define slabsSurface weatheredSlabs
`

const tilth = `
// Intersect a sloping cap with three pairs of fracture planes. Neighbouring
// clods may overlap, but each footprint ends inside its four-site search.
float fragments(vec2 p,uint salt) {
  ivec2 base=ivec2(floor(p-.5));
  float height=0.;
  for(int i=0;i<4;i++){
    ivec2 site=base+ivec2(i%2,i/2);
    vec4 h=hash4(site,salt);
    vec2 d=p-vec2(site)-.5-.56*(h.xy-.5);
    float a=6.283*h.w;
    d=mat2(cos(a),sin(a),-sin(a),cos(a))*d;
    float rim=max(max(abs(d.x),abs(d.y)*1.24),abs(d.x+.79*d.y)*.96);
    float cap=.15+.16*h.y+dot(d,h.zw-.5)*.49;
    height=max(height,min(cap,1.45*(.23+.28*h.z-rim)));
  }
  return height;
}
void roughTilth(vec2 p, inout Surface s) {
  float footprint = gFp;
  gFp = min(footprint,.006+.11*footprint);
  tilthSurface(p,s);
  gFp = footprint;
  float farSoil = smoothstep(.011,.046,footprint);
  // Two intersecting shear planes split the swollen bed. The contour
  // follows the warped field, including across cache page boundaries.
  vec3 shear = gTex(p*.86,.86);
  vec3 debris = gTex(p*3.46+shear.gb*.06,3.46);
  vec2 cuts = abs(shear.rg-.5 + .21*(debris.gb-.5));
  float intact = smoothstep(.008,.113,min(cuts.x,cuts.y));
  float block = min(.0,.018*(shear.b-.6)+.012*(debris.r-.6));
  float resolved = 1.-smoothstep(.004,.023,footprint);
  vec2 brokenBed=p+.012*(shear.gb-.5)+.004*(debris.bg-.5);
  float large=fragments(brokenBed/.105,307u);
  float small=fragments(brokenBed/.034,308u);
  float crust=-.027+.068*large+.033*small+block*.41-.004*(1.-intact);
  s.depth=mix(s.depth,crust,.78*resolved);
  s.ao=mix(s.ao,.79+.6*small,resolved);
  // Dry fractured faces scatter skylight even in shadow. Powder gathers
  // on the flatter caps and leaves deep cavities cooler and less saturated.
  float dust=smoothstep(.04,.31,large+.47*small)*resolved;
  s.colour=mix(s.colour,vec3(.236,.186,.155)*(.65+.71*debris.g),.36*dust);
  s.colour+=vec3(.025,.024,.026)*(1.-intact*.58);
  s.colour*=1.+resolved*(.8*small+.45*large);
  s.colour *= 1.+resolved*(.61*(debris.r-.5)-.24*(1.-intact));
  // Ragged, bleached stubble trapped in the opened furrow.
  vec2 bed=mat2(.96,-.28,.28,.96)*p/.157;
  vec4 stem=hash4(ivec2(floor(bed)),617u);
  vec2 twig=fract(bed)-.5-(stem.xy-.5)*.24;
  float angle=stem.z*2.7;
  twig=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*twig;
  twig.y+=.49*twig.x*twig.x+.013*(debris.b-.5);
  float aa=max(.005,footprint/.157);
  float fibre=(1.-smoothstep(.006,.006+aa,abs(twig.y)))*min(1.,.017/aa);
  fibre*=step(.58,stem.w)*smoothstep(.08,.27,.39-abs(twig.x))*resolved;
  fibre*=smoothstep(.19,.62,debris.g+.32*intact);
  s.depth+=.0019*fibre;
  s.colour=mix(s.colour,vec3(.46,.309,.126)*(.72+debris.b),fibre);
  s.slope *= .73-.54*farSoil;
  s.ao = mix(s.ao,.82,farSoil);
  float moisture=smoothstep(.04,.67,gI.g+.14*(debris.b-.5));
  s.colour*=mix(vec3(1.),vec3(.58,.47,.42),moisture);
  s.rough=mix(s.rough,.72,moisture);
}
#define tilthSurface roughTilth
`

const verge = `
void trackVerge(vec2 p,inout Surface s){
  rammedEarthSurface(p,s);
  vec3 bank=gTex(p*.18,.18);
  vec3 speck=gTex(p*1.6+bank.rb*.13,1.6);
  float cover=(1.-smoothstep(.15,.43,gWear))*
    smoothstep(.56,.73,bank.g+.53*(speck.g-.5));
  float pocket=smoothstep(.056,.213,gI.g+.085*(speck.g-.5))*
    (1.-smoothstep(.14,.34,gWear));
  // Loose shoulder material slides back over the compacted edge.
  float slide=smoothstep(.22,.53,gWear)*(1.-smoothstep(.58,.93,gWear))
    *smoothstep(.34,.69,speck.b+.45*(bank.r-.5));
  s.depth+=slide*(.004+.009*speck.r);
  s.colour=mix(s.colour,vec3(.18,.127,.081)*(.6+.65*speck.g),slide*.63);
  s.rough=mix(s.rough,.94,slide);
  float root=pocket*smoothstep(.26,.64,speck.r+.24*(bank.g-.5));
  float leaf=max(root,cover*smoothstep(.18,.56,speck.b));
  s.ao*=1.-.33*pocket;
  s.depth+=.004*pocket;
  s.colour*=1.-.29*pocket;
  s.colour=mix(s.colour,vec3(.074,.141,.032)*(.49+.94*speck.r),leaf);
  s.depth+=leaf*(.002+.004*speck.r);
  s.rough=mix(s.rough,.89,leaf);
}
#define rammedEarthSurface trackVerge
`

export function profiles(layers) {
  const names = new Set(layers.map(l => l.surface.name))
  let code = names.has('slabs') && !layers.some(l => l.surface.chunks?.includes(courses)) ? courses : ''
  if (names.has('slabs')) code += slabs
  if (names.has('tilth')) code += tilth
  if (layers.some(l => l.surface.name === 'rammedEarth' && l.surface.verge)) code += verge
  for (const layer of layers) {
    const finish = layer.surface.depthFinish
    if (finish && !code.includes(finish)) code += finish
  }
  return code
}
