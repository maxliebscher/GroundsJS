// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { revealLayer } from '../surfaces/reveal.js'
import { Camera, DataTexture, GLSL3, HalfFloatType, Mesh, PlaneGeometry, RedFormat, RepeatWrapping, ShaderMaterial, Vector3, WebGLRenderTarget } from 'three'
import { contactMap } from './contacts.js'
import { shaderFields } from '../fields.js'
import { QUALITY } from '../quality.js'
import { profiles } from './structure.js'
import { sampleLayer, surfaceChunks } from '../material.js'
import { TRACK_GLSL } from '../tracks.js'
import { INPUT_GLSL } from '../shading.js'

// A logical rectangle crosses at most one wrap per axis. The physical texel
// address never moves, including across zero and negative world positions.
function box(n, emit, left, bottom, right, top) {
  for (let j = bottom; j < top;) {
    const v = ((j % n) + n) % n, h = Math.min(top - j, n - v)
    for (let i = left; i < right;) {
      const u = ((i % n) + n) % n, w = Math.min(right - i, n - u)
      emit(u, v, w, h, i - u, j - v)
      i += w
    }
    j += h
  }
}

export function strips(n,x,y,a,b,emit) {
  if (Math.abs(a-x) >= n || Math.abs(b-y) >= n) box(n,emit,a,b,a+n,b+n)
  else {
    if (a > x) box(n,emit,x+n,b,a+n,b+n)
    if (a < x) box(n,emit,a,b,x,b+n)
    if (b !== y) box(n,emit,Math.max(a,x), b > y ? y+n : b, Math.min(a,x)+n, b > y ? b+n : y)
  }
}

function layerCode({surface}, i, layers, reveal) {
  // At unit opacity the upper layer owns every cached channel.
  const visible = layers.slice(i+1).map((l,k)=>reveal && l.surface.winterGrass ? '' : ' && weights['+(i+k)+']<1.').join('')
  const point = reveal || surface.world || surface.name === 'cobbles' || surface.name === 'sand'
    ? 'p' : surface.name === 'slabs' ? '(p+.24*warp)' : '(p+warp)'
  const coverage = i === 0 ? 'float a=1.;' :
    reveal ? revealLayer(layers[i-1].surface, surface) :
    surface.name === 'sand' ? 'float a = driftCover(p,m,s.depth,t);' :
    'float a=smoothstep(.22,.78,m+zone*(clamp((t.depth-s.depth)*14.,-.28,.28)+.44*(grain.r-.5)));'
  return `{
    float m=${i ? 'weights['+(i-1)+']' : '1.'};
    if(m>${reveal ? '.002' : '0.'}${visible}){
      Surface t=blank;
      gAo=1.; gLit=1.;
      ${sampleLayer(surface, i, point)}
      #ifdef TRACKS
        ${surface.family==='loose' && !surface.maps ? 'tracks(t);' : ''}
      #endif
      ${surface.world ? `if(t.wets<.5 || ${!!surface.maps}) t.ao=gAo;` : ''}
      t.colour*=gLayerTint${i};
      float zone=m*(1.-m)*4.;
      ${coverage}
      s.colour=mix(s.colour,t.colour,a);
      s.depth=mix(s.depth,t.depth,a);
      s.rough=mix(s.rough,t.rough,a);
      s.slope=mix(s.slope,t.slope,a);
      s.ao=mix(s.ao,t.ao,a);
      margin=max(margin,zone);
      loose=mix(loose,${surface.step.kind==='sand'?'.16':surface.family==='loose'?'1.':'0.'},a);
      gravel=mix(gravel,${surface.clods?.broken?'1.':'0.'},a);
      stone=mix(stone,${surface.step.material==='stone'?'1.':'0.'},a);
    }
  }`
}

function fragment(layers, tracks, reveal, roots, deferredWet, chunks) {
  return `#define LEVEL 1
#define BAKE_GROUND
#define GROUND_DEPTH
${deferredWet ? '#define LIVING_WET' : ''}
${roots ? '#define FOREST_ROOTS' : ''}
${reveal ? '#define LIVING_REVEAL' : ''}
#define RELIEF 0
#define texture2D texture
${INPUT_GLSL.replace('varying vec3 gWp; varying vec4 gState;', 'vec3 gWp; vec4 gState;')}
${tracks ? '#define TRACKS' : ''}
${TRACK_GLSL}
uniform sampler2D dTerrain,dState,dContacts;
uniform sampler2D gMask;
uniform vec3 page;
uniform float gWearAll;
${chunks}
${profiles(layers)}
layout(location=0) out vec4 paintOut;
layout(location=1) out vec4 shapeOut;
void main(){
  float pitch=page.z;
  vec2 wx=vec2(pitch,0.), wy=vec2(0.,pitch);
  vec3 V=vec3(0.,1.,0.);
  float fp=min(pitch,.004);
  gDx=wx; gDy=wy; gFp=fp;
  vec2 p=(gl_FragCoord.xy+page.xy)*pitch;
  vec2 uv=(p-gBox.xy)/gBox.zw;
  vec2 n=vec2(textureSize(dTerrain,0)), sampleAt=(uv*(n-1.)+.5)/n;
  gWp=vec3(p.x,linearField(dTerrain,sampleAt).x,p.y);
  gState=textureLod(dState,sampleAt,0.);
  #ifdef TRACKS
    trackStart(p,vec2(pitch,0.),vec2(0.,pitch));
  #endif
  vec4 weights=texture(gMask,uv), info=texture(gMap,uv);
  gI=info.rgb; gWear=clamp(2.*gWearAll*info.a,0.,1.);
  gDist=1.; gSunL=gSun;
  vec3 grain=textureLod(gNoise,p*.217,0.).rgb;
  ${reveal ? 'vec3 edge=gTex(p*.9,.9);' :
    'vec2 warp=(grain.rg-.5)*.032+(textureLod(gNoise,p*2.83+grain.gb*.11,0.).ba-.5)*.015;'}
  ${reveal && layers[0].surface.name==='fieldConcrete' ? 'if(gState.x<-.5) weights.rg=vec2(0.);' : ''}
  float margin=0., stone=0., loose=0., gravel=0.;
  const Surface blank=Surface(vec3(.5),vec2(0.),1.,0.,1.,1.,0.,.5,1.);
  Surface s=blank;
  ${layers.map((l,i)=>layerCode(l,i,layers,reveal)).join('\n')}
  float low=clamp(-s.depth*85.,0.,1.);
  vec3 dirt=textureLod(gNoise,p*4.73+grain.gb*.15,0.).rgb;
  vec3 bank=textureLod(gNoise,mat2(.042,.013,-.009,.095)*p+.055*grain.gb,0.).rgb;
  float catchment=smoothstep(.33,.66,bank.b+.5*(grain.r-.5));
  float erosion=loose*(1.-.77*gWear);
  s.depth+=erosion*((grain.b-.5)*.021+(dirt.g-.5)*.004);
  s.colour*=1.+erosion*((bank.r-.5)*.65+(grain.b-.5)*.65+(dirt.b-.5)*.44);
  float joint=stone*smoothstep(.008,.015,-s.depth);
  s.depth+=joint*(.002+.008*dirt.g*dirt.g);
  s.colour*=1.-joint*.46;
  float growth=max(joint,margin*low)*smoothstep(.24,.62,grain.g+.33*(dirt.r-.5))*(1.-gWear*.67);
  float matting=smoothstep(.3,.62,dirt.g+.27*(grain.b-.5));
  // Colonies occupy sheltered stretches. Dry chaff accumulates against
  // their exposed lips and the polished lanes stay largely bare.
  vec3 patches=textureLod(gNoise,p*.74+bank.rb*.13,0.).rgb;
  float colony=smoothstep(.37,.61,.41*bank.g+.59*patches.g+.21*(grain.b-.5)+.19*info.g);
  float verge=colony*(1.-smoothstep(.26,.78,gWear));
  growth*=mix(.28+.72*matting,(.46+.54*matting)*verge,stone);
  // Raised cushions colonise sunken sockets even in a dry stretch.
  float cushion=joint*verge*smoothstep(.42,.64,patches.r+.45*(dirt.g-.5));
  growth=max(growth,cushion);
  s.depth+=.004*cushion*(.41+dirt.r);
  float chaff=joint*(1.-verge)*smoothstep(.52,.78,dirt.b+.16*(grain.r-.5));
  s.colour=mix(s.colour,vec3(.21,.158,.077)*(.48+dirt.g),chaff);
  s.depth+=.002*chaff+.003*growth*matting;
  s.colour=mix(s.colour,vec3(.31,.22,.13),margin*(.20+.28*grain.b));
  s.colour=mix(s.colour,mix(vec3(.085,.123,.032),vec3(.146,.201,.057),bank.b)*(.48+1.3*dirt.r),growth);
  s.rough-=margin*low*.18;
  s.colour*=1.-margin*low*.14*(.35+info.g);
  s.depth+=margin*low*(.0005+.002*grain.b);
  float fine=1.-smoothstep(.001,.008,pitch);
  vec2 q=mat2(.8,.6,-.6,.8)*p/.012+grain.rg*3.;
  vec4 h=hash4(ivec2(floor(q)),314u);
  float size=.065+.21*h.w*h.w;
  vec2 shard=abs(fract(q)-.5-(h.xy-.5)*.44);
  float r=mix(length(shard),max(max(shard.x,shard.y),.79*(shard.x+shard.y)),loose);
  float shelter=clamp(.08+erosion*(.28+.92*catchment+.49*(1.-gWear))+margin*.36+joint*.58+.66*(grain.b-.5)-.28*gWear-.19*stone,0.,1.);
  float crumbs=fine*(1.-smoothstep(.0,size+pitch*32.,r))*smoothstep(h.z,h.z+.08,shelter);
  s.depth+=crumbs*.009*size;
  s.colour*=1.-.14*shelter*(1.-fine);
  s.colour=mix(s.colour,vec3(.25,.18,.12)*(.45+h.w),crumbs);
  // Larger inclusions share the height field so both light and view rays hit them.
  vec2 cell=p/.056+grain.gb*1.7;
  vec4 seed=hash4(ivec2(floor(cell)),802u);
  vec2 local=fract(cell)-.5-(seed.xy-.5)*.49;
  float angle=seed.x*21.;
  local=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*local;
  float radius=.047+.198*pow(seed.z,1.42);
  float organic=smoothstep(.22,.62,loose+growth);
  float twig=step(.73,seed.y)*organic, leaf=step(.51,seed.y)*organic-twig;
  local.y+=twig*.018*sin(local.x*19.+seed.w);
  float blade=step(.61,h.w)*growth;
  s.depth+=growth*(.001+.005*dirt.r*dirt.r)+blade*crumbs*.006;
  float dist=length(local*vec2(1.,1.43+twig*9.+leaf*.84))/radius;
  float on=smoothstep(seed.w,seed.w+.12,shelter)*(1.-smoothstep(.004,.016,pitch));
  float body=on*(1.-smoothstep(.72,1.02,dist));
  float lip=on*(1.-smoothstep(.0,.24,abs(dist-1.09)));
  s.depth+=body*radius*(.044-.023*twig-.022*leaf)*sqrt(max(.0,1.-dist*dist))+.00065*lip;
  s.ao*=1.-.33*on*(1.-body)*(1.-smoothstep(.86,1.35,dist));
  vec3 litter=mix(vec3(.18,.15,.13),vec3(.205,.097,.038),twig);
  litter=mix(litter,vec3(.23,.137,.031)*(.9+.32*sign(local.y)),leaf);
  s.colour=mix(s.colour,litter*(.38+seed.x+dirt.b*.52),body);
  float contact=textureLod(dContacts,uv,0.).r;
  // Crushed screenings collect around the larger fragments. Compact the
  // exposed portion under wheels and retain the same bed for shadow rays.
  if(gravel>0.){
    vec2 grid=mat2(.96,-.28,.28,.96)*p/.031+grain.rg*.81;
    float top=0., mineral=0.;
    ivec2 origin=ivec2(floor(grid-.5));
    // Let adjacent sites spill across the cell edge. Only the highest
    // exposed fragment contributes, even where the footprints overlap.
    for(int i=0;i<4;i++){
      ivec2 site=origin+ivec2(i%2,i/2);
      vec4 chip=hash4(site,916u);
      vec2 d=grid-vec2(site)-.5-(chip.xy-.5)*.82;
      d=abs(vec2(d.x+d.y*(chip.w-.5),d.y));
      float rim=max(max(d.x,d.y*1.17),.79*(d.x+d.y));
      float ledge=.06+.44*chip.z;
      float z=clamp((ledge-rim)*6.,0.,1.)*(.44+.56*chip.z);
      if(z>top){top=z; mineral=chip.w;}
    }
    float bar=smoothstep(.17,.79,info.r+.31*(grain.r-.5));
    float deposit=smoothstep(.22,.85,.76*bar+contact+.69*catchment+.35*grain.b-.81*gWear);
    float mask=deposit*gravel*(1.-smoothstep(.004,.016,pitch));
    // Grains below the local silt surface remain soil coloured. Around
    // exposed crowns the compressed collar gathers damp, darker material.
    float silt=.19+.46*dirt.g+.17*grain.r+.12*gWear;
    // Expose imbricated chips above the washed-out fines.
    float crown=top-silt+bar*(.11+.22*mineral);
    s.depth-=.004*bar*gravel;
    s.colour*=1.-.23*bar*gravel;
    float collar=mask*(1.-smoothstep(.0,.22,abs(crown+.055)));
    float face=mask*smoothstep(.0,.24,crown);
    s.depth+=.009*mask*max(crown,0.)+.00064*collar;
    s.ao*=1.-.24*collar;
    vec3 chips=mix(s.colour,vec3(.27,.238,.195)*(.48+mineral+.29*dirt.r),.72);
    s.colour=mix(s.colour*(1.-.17*collar),chips,face);
  }
  float core=contact*contact;
  s.ao*=1.-.74*core;
  s.colour*=1.-.28*core;
  float berm=contact*(1.-contact)*4.;
  s.depth+=berm*(.0007+.0032*dirt.r*dirt.r);
  s.colour*=1.-berm*(.09+.17*dirt.b);
  paintOut=vec4(s.colour,s.depth);
  shapeOut=vec4(s.slope,s.rough,s.ao);
}`
}

export function cache(ground,n,map,state,details) {
  // A low-quality ground can add stones later. Keep the sampler bound
  // so an already compiled page pass also sees the first contact map.
  let contacts, empty = null
  if (ground.layers.some(l => l.surface.stones || l.surface.clods)) {
    empty = new DataTexture(new Uint8Array(1), 1, 1, RedFormat)
    empty.needsUpdate = true
  }
  function footprints(){
    if(empty && !QUALITY[ground.quality].stones) return empty
    if(contacts===undefined) contacts=contactMap(ground)
    return contacts ?? empty
  }
  const page = new Vector3(), camera = new Camera()
  const useReveal = () => details?.reveal && ground.quality !== 'low'
  // The shared wet stage sees the current wetness every draw. Baking it
  // as well would tint exposed gravel twice and leave stale damp pages.
  // Inspect the complete recipe, including shared chunks. Only discard
  // simple legacy branches. Unrecognised or nested uses in custom code
  // conservatively keep the page dependent on the live uniform.
  const chunks = surfaceChunks(ground.layers)
  const wetLayer = /\bgWet\b/.test(chunks)
  const dynamicWet = wetLayer && /\bgWet\b/.test(chunks
    .replace(/#ifndef LIVING_WET\b[^#]*#endif/g, '')
    .replace(/#ifdef LIVING_WET\b([^#]*)#else[^#]*#endif/g, '$1'))
  const usesWet = chunks.includes('LIVING_WET')
  const deferWet = () => details?.wetness && usesWet && ground.quality !== 'low'
  function program(reveal,deferredWet) {
    return new ShaderMaterial({
      glslVersion: GLSL3, uniforms: {...shaderFields(ground.uniforms),dContacts:{value:footprints()},dTerrain:{value:map},dState:{value:state},page:{value:page}},
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: fragment(ground.layers,!!ground.uniforms.gTrack.value,reveal,
        ground.uniforms.gBake0?.value.userData.forestRoots,deferredWet,chunks), depthTest:false, depthWrite:false
    })
  }
  let reveal=useReveal(), deferredWet=deferWet(), material=program(reveal,deferredWet)
  const quad = new Mesh(new PlaneGeometry(2,2),material)
  quad.frustumCulled=false
  const uniforms = {}, levels = [.001,.004,.016].map((pitch,i)=>{
    const target=new WebGLRenderTarget(n,n,{type:HalfFloatType,count:2,depthBuffer:false,wrapS:RepeatWrapping,wrapT:RepeatWrapping})
    target.scissorTest=true
    uniforms['dPaint'+i]={value:target.textures[0]}
    uniforms['dShape'+i]={value:target.textures[1]}
    // Retain a border for oblique rays (40 mm / 0.16), shadows and filtering.
    const box=ground.uniforms.gBox.value, pad=.32
    return {
      target,pitch,x:Infinity,y:Infinity,
      left:Math.floor((box.x-pad)/pitch), right:Math.ceil((box.x+box.z+pad)/pitch),
      bottom:Math.floor((box.y-pad)/pitch), top:Math.ceil((box.y+box.w+pad)/pitch)
    }
  })
  let renderer, level, pixels, wear, wet
  function invalidate(){ for(let i=0;i<3;i++) levels[i].x=Infinity }
  // A restored context returns empty targets, so their pages are stale.
  let canvas
  function watch(next){
    canvas?.removeEventListener?.('webglcontextrestored',invalidate)
    canvas=next
    canvas?.addEventListener?.('webglcontextrestored',invalidate)
  }
  function draw(u,v,w,h,x,y){
    const left=Math.max(u,level.left-x), bottom=Math.max(v,level.bottom-y)
    w=Math.min(u+w,level.right-x)-left
    h=Math.min(v+h,level.top-y)-bottom
    if(w<=0 || h<=0) return
    level.target.scissor.set(left,bottom,w,h)
    page.set(x,y,level.pitch)
    pixels+=w*h
    renderer.setRenderTarget(level.target)
    renderer.render(quad,camera)
  }
  return {
    uniforms,
    invalidate,
    setQuality(){
      // The node adapter translates the page shader once. Replace its
      // source as well as invalidating pages when crossing the low tier.
      if(reveal!==useReveal() || deferredWet!==deferWet()){
        reveal=useReveal()
        deferredWet=deferWet()
        material.dispose()
        quad.material=material=program(reveal,deferredWet)
        invalidate()
        return
      }
      const map=footprints()
      if(map===material.uniforms.dContacts.value) return
      material.uniforms.dContacts.value=map
      invalidate()
    },
    // Queue the MRT variant before generating the remaining CPU geometry.
    // Avoid allocating an unused level when opening at standing height.
    prepare(r){
      const target=r.getRenderTarget(),face=r.getActiveCubeFace(),mip=r.getActiveMipmapLevel()
      try {
        r.setRenderTarget(levels[2].target)
        r.compile(quad,camera)
      } finally {
        r.setRenderTarget(target,face,mip)
      }
    },
    update(r,eye,altitude){
      const old=r.getRenderTarget(), face=r.getActiveCubeFace(), mip=r.getActiveMipmapLevel(), clear=r.autoClear
      const u=ground.uniforms
      if(wear!==u.gWearAll.value || ((dynamicWet || (wetLayer && !deferredWet)) && wet!==u.gWet.value)) invalidate()
      wear=u.gWearAll.value
      wet=u.gWet.value
      // Each renderer holds its own copy of the targets, so pages drawn elsewhere are blank here.
      if(renderer && renderer!==r) invalidate()
      if(renderer!==r) watch(r.domElement)
      renderer=r
      pixels=0
      r.autoClear=false
      try {
        // levelsAt() clamps the entire view, shadow rays and scatter
        // samples by altitude. Resume a parked page before its fade begins.
        const first=altitude*.55>=1.8 ? 2 : altitude*.55>=.45 ? 1 : 0
        for(let i=first;i<3;i++){
          level=levels[i]
          const a=Math.round(eye.x/level.pitch/8)*8-n/2, b=Math.round(eye.z/level.pitch/8)*8-n/2
          if(a===level.x && b===level.y) continue
          strips(n,level.x,level.y,a,b,draw)
          level.x=a
          level.y=b
        }
      } finally {
        r.autoClear=clear
        if(pixels) r.setRenderTarget(old,face,mip)
      }
      return pixels
    },
    dispose(){
      watch()
      empty?.dispose()
      contacts?.dispose()
      quad.geometry.dispose()
      material.dispose()
      for(const l of levels) l.target.dispose()
    }
  }
}
