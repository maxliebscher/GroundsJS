// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { DataTexture, DataUtils, FloatType, HalfFloatType, LinearFilter, MeshDepthMaterial, RGBADepthPacking, PlaneGeometry, RGBAFormat, Vector3 } from 'three'
import { LINEAR_FIELD } from '../shading.js'
import { clodNormal, clodProjection, flatGrit } from '../scatter.js'
import { surfaceDetails } from '../surfaces.js'
import { ownerOf } from '../ownership.js'
import { qualitySettings } from '../quality.js'
import { terrainSky, scatterSky } from './horizon.js'
import { fracture } from './fracture.js'
import { jointSprigs } from './sprigs.js'
import { profiles } from './structure.js'
import { cache } from './cache.js'

// Keep the original terrain and footing state in world space while changing
// mesh density. The regular grid produced by buildMesh visits corners in
// triangle order, so recover the indices from position, not buffer order.
function terrain(geometry, box) {
  const {position:p,normal,groundState:s}=geometry.attributes
  let w=0
  for(let i=0;i<p.count;i++) if(p.getZ(i)===p.getZ(0)) w++
  const h=p.count/w
  if(w<2 || !Number.isInteger(h) || h<2) throw new Error('Depth requires a regular surface mesh')
  const data=new Float32Array(w*h*4), state=new Uint16Array(w*h*4)
  for(let i=0;i<p.count;i++){
    const x=Math.round((p.getX(i)-box.x)/box.z*(w-1)), z=Math.round((p.getZ(i)-box.y)/box.w*(h-1))
    const j=4*(x+z*w)
    data[j]=p.getY(i)
    data[j+1]=normal.getX(i)
    data[j+2]=normal.getZ(i)
    for(let k=0;k<4;k++) state[j+k]=DataUtils.toHalfFloat(s.array[i*4+k])
  }
  terrainSky(data,w,h,box.z/(w-1),box.w/(h-1))
  function texture(bytes,type){
    const map=new DataTexture(bytes,w,h,RGBAFormat,type)
    if(type===HalfFloatType) map.minFilter=map.magFilter=LinearFilter
    map.needsUpdate=true
    return map
  }
  return {map:texture(data,FloatType),state:texture(state,HalfFloatType)}
}

const common = `
uniform sampler2D dPaint0,dPaint1,dPaint2;
uniform vec3 dEye;
uniform float dAltitude;
float ring(vec2 p){vec2 q=abs(p-dEye.xz)/SPAN;return length(q);}
vec3 levelsAt(vec2 p,float fp){
  float r=max(max(ring(p),fp*.16/.001),dAltitude*.55);
  return smoothstep(vec3(.26,1.04,4.16),vec3(.45,1.8,7.2),vec3(r));
}
float heightAt(vec2 p,vec3 t){
  float h=textureLod(dPaint2,p/(16.*SPAN),0.).a;
  if(t.y<1.) h=mix(textureLod(dPaint1,p/(4.*SPAN),0.).a,h,t.y);
  if(t.x<1.) h=mix(textureLod(dPaint0,p/SPAN,0.).a,h,t.x);
  return h;
}
float displaced(vec2 p){return 1.-smoothstep(.42,1.7,max(ring(p),dAltitude*.55));}
`

const vertex = `
${LINEAR_FIELD}
uniform vec4 gBox;
uniform sampler2D dTerrain,dState;
vec2 focus(vec2 unit){
  vec2 center=clamp(dEye.xz,gBox.xy,gBox.xy+gBox.zw);
  vec2 side=abs(gBox.xy+step(vec2(0.),unit)*gBox.zw-center);
  vec2 f=abs(unit);
  return center+sign(unit)*mix(min(side,vec2(.95))*f,side*f,f*f*f);
}
vec2 terrainUv(vec2 p){
  vec2 n=vec2(textureSize(dTerrain,0));
  return ((p-gBox.xy)/gBox.zw*(n-1.)+.5)/n;
}
vec4 baseAt(vec2 p){
  return linearField(dTerrain,terrainUv(p));
}
`

const fragment = `
uniform sampler2D dTerrain;
uniform sampler2D dShape0,dShape1,dShape2;
uniform mat4 projectionMatrix;
uniform int dRaySteps;
float dPool=0.,dFilm=0.;
void readDepth(vec2 p, vec3 V, float fp, inout Surface s){
  gl_FragDepth=gl_FragCoord.z;
  vec3 t=levelsAt(p,fp);
  vec3 wash=gTex(mat2(.071,.019,-.015,.057)*p,.075);
  s.colour*=.82+.36*wash.b;
  if(t.z>=1.) return;
  float fade=1.-t.z;
  float relief=1.-displaced(p);
  vec2 ray=V.xz/max(.16,V.y);
  if(relief>0.){
    float above=0.;
    for(int i=0;i<=dRaySteps;i++){
      float y=.008-float(i)*.004;
      float delta=y-heightAt(p+ray*y,levelsAt(p+ray*y,fp));
      if(delta<=0.){
        float hit=y;
        if(i>0) hit+=.004*delta/(delta-above);
        hit*=relief*fade;
        p+=ray*hit;
        vec4 clip=projectionMatrix*vec4(-vViewPosition+normalize(vViewPosition)*hit*length(modelViewMatrix[0].xyz)/max(.16,V.y),1.);
#ifdef USE_REVERSED_DEPTH_BUFFER
        gl_FragDepth=clip.z/clip.w;
#else
        gl_FragDepth=.5+.5*clip.z/clip.w;
#endif
        p=clamp(p,gBox.xy,gBox.xy+gBox.zw);
        t=levelsAt(p,fp);
        break;
      }
      above=delta;
    }
  }
  vec4 c=texture(dPaint2,p/(16.*SPAN)), b=texture(dShape2,p/(16.*SPAN));
  if(t.y<1.){
    c=mix(texture(dPaint1,p/(4.*SPAN)),c,t.y);
    b=mix(texture(dShape1,p/(4.*SPAN)),b,t.y);
  }
  if(t.x<1.){
    c=mix(texture(dPaint0,p/SPAN),c,t.x);
    b=mix(texture(dShape0,p/SPAN),b,t.x);
  }
  float e=.001+.003*t.x+.012*t.y;
  vec2 d=vec2(e,0.);
  vec4 neighbours=vec4(heightAt(p-d,t),heightAt(p+d,t),heightAt(p-d.yx,t),heightAt(p+d.yx,t));
  vec2 slope=(neighbours.xz-neighbours.yw)/(.00001+2.*e);
  // Pair opposing horizons so a tilted plane sees open sky. Only
  // positive curvature hides the hemisphere around the local normal.
  vec2 gaps=neighbours.xz+neighbours.yw-2.*c.a;
  float occlusion=dot(max(vec2(0.),gaps),vec2(.25))/e;
  vec2 wide=d*4.;
  vec4 walls=vec4(heightAt(p-wide,t),heightAt(p+wide,t),heightAt(p-wide.yx,t),heightAt(p+wide.yx,t));
  float cavity=dot(max(vec2(0.),walls.xz+walls.yw-2.*c.a),vec2(.0625))/e;
  // Rotated pairs pick up oblique joints and the lee of loose crumbs.
  // Keep the same opposing-horizon cancellation on an open slope.
  vec2 a=vec2(1.5*e),h=vec2(a.x,-a.y);
  vec2 diagonals=vec2(heightAt(p-a,t)+heightAt(p+a,t),
                      heightAt(p-h,t)+heightAt(p+h,t))-2.*c.a;
  float corner=dot(max(vec2(0.),diagonals),vec2(.118))/e;
  occlusion=.61*occlusion+.47*cavity+.52*corner;
  float shade=0.;
#if NUM_DIR_LIGHTS > 0
  for(int j=1;j<=dRaySteps/2;j++){
    float u=float(j*j)*.0025;
    float rise=heightAt(p+gSun.xz*u,levelsAt(p+gSun.xz*u,fp))-c.a-gSun.y*u;
    shade=max(shade,smoothstep(.0004,.001+.07*u,rise));
  }
#endif
  float moisture=clamp(gWet+gI.g,0.,1.);
  float soaked=smoothstep(.15,.76,moisture);
#ifndef LIVING_WET
  dFilm=fade*smoothstep(.38,.95,moisture-.12*s.pores+.11*wash.r);
#endif
  float level=mix(-.029,-.002,smoothstep(.61,1.,moisture));
  level-=clamp(gWp.y-c.a*displaced(p),-.012,.028);
  level+=.014*(wash.g-.5);
  float water=max(0.,level-c.a);
  dPool=fade*soaked*smoothstep(.0,.003,water);
#ifdef LIVING_WET
  // Let the wetted bed own absorption. Applying the old pool tint here
  // would feed already darkened pigment back into the pore calculation.
  gPool=dPool*gLevel;
#else
  c.rgb*=mix(vec3(1.),exp(-vec3(32.,21.,17.)*water),dPool);
  b.z=mix(b.z,.49,dFilm);
#endif
  s.depth=mix(s.depth,c.a,fade);
  s.colour=mix(s.colour,c.rgb*(.82+.36*wash.b),fade);
  s.slope=mix(s.slope,.34*b.xy+.72*clamp(slope,-1.4,1.4),fade);
  s.rough=mix(s.rough,max(b.z,.42*t.y),fade);
#ifndef LIVING_WET
  s.slope*=1.-.94*dPool;
#endif
  // Blend a soft skylight floor into crevices instead of multiplying
  // the source AO, local horizon and direct visibility down to black.
  float sky=b.w/(1.+occlusion*1.32);
  float bounce=(1.-sky)*clamp(cavity*1.6,0.,1.);
  s.ao=mix(s.ao,sky+.29*bounce,fade);
  s.lit=mix(s.lit,1.-.83*shade,fade);
  s.colour+=fade*bounce*(.35+.65*shade)*vec3(.048,.033,.019);
}
`

/** Attach after createSurfaces and call update after the normal ground update. */
export function createGroundDepth(ground,options){
  return attachDepth(ground,options,mat=>mat)
}

function checkDepth(renderer) {
  if (renderer?.capabilities?.logarithmicDepthBuffer)
    throw new Error('GroundsJS: ground depth requires a non-logarithmic depth buffer')
}

export function attachDepth(ground,{quality='high'}={},sourceOf,changed,prepareGeometry){
  qualitySettings(quality)
  const n=quality==='high'?1024:quality==='medium'?768:512
  const mesh=ground.mesh, details=surfaceDetails.get(mesh), material=sourceOf(mesh.material)
  const owner=ownerOf(material)
  if(ground.grid || !details || details.owner!==owner || owner.released)
    throw new Error('Depth requires a regular surface mesh with its live material')
  owner.depth?.dispose()
  let source=mesh.geometry
  const {map,state}=terrain(details.nearGeometry,ground.uniforms.gBox.value)
  // Ground.update charges the active mesh against a shared 495k budget
  // before submitting scatter. Leave at least 200k for bodies and shadows.
  const segments=Math.min(n/2,mesh.castShadow ? 256 : 384)
  const grid=new PlaneGeometry(2,2,segments,segments)
  const pages=cache(ground,n,map,state,details), eye=new Vector3()
  const header='\n#define SPAN '+(n*.001).toFixed(5)+'\n'+common
  const uniforms={...pages.uniforms,dRaySteps:{value:12},dEye:{value:eye},dAltitude:{value:0},dTerrain:{value:map},dState:{value:state}}
  // One material may serve several batches. Keep its original shader hook.
  const scatter=new Map(),casters=[]
  const terrainShadow=new MeshDepthMaterial({depthPacking:RGBADepthPacking})
  const originalShadow=mesh.customDepthMaterial
  terrainShadow.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms,{gBox:ground.uniforms.gBox})
    shader.vertexShader=header+vertex+shader.vertexShader.replace('#include <begin_vertex>',`
      vec2 point=focus(vec2(position.x,-position.y));
      vec3 transformed=vec3(point.x,baseAt(point).x+heightAt(point,levelsAt(point,0.))*displaced(point),point.y);`)
  }
  terrainShadow.customProgramCacheKey=()=>'ground-terrain-cast-'+n
  const litterShadow=new MeshDepthMaterial({depthPacking:RGBADepthPacking})
  const shadow=new MeshDepthMaterial({depthPacking:RGBADepthPacking})
  const shapes=new Map(), clods=[], skyBatches=new WeakSet()
  const soil=ground.layers.some(l=>l.surface.clods?.soil)
    && !ground.layers.some(l=>l.surface.clods && !l.surface.clods.soil)
  function collect(obj){
    if(!obj.isMesh) return
    const blades=obj.parent.name==='grounds-blades'
    const litter=obj.name==='grounds-litter' || obj.name==='grounds-moss'
    const stones=obj.isInstancedMesh && (obj.parent.name==='grounds-clods' || obj.name==='grounds-stones')
    if(stones && obj.userData.staticBed && !skyBatches.has(obj)){
      scatterSky(map.image,ground.uniforms.gBox.value,obj)
      skyBatches.add(obj)
      map.needsUpdate=true
    }
    if(!stones && !blades && !litter) return
    if(!blades) casters.push([obj,obj.customDepthMaterial,stones?shadow:litterShadow])
    const src=obj.geometry
    if(stones && src.index && src.attributes.fragmentKind?.getX(0)===2){
      prepareGeometry?.(src)
      if(!shapes.has(src)) shapes.set(src,fracture(src))
      clods.push([obj,src,shapes.get(src)])
    }
    hook(sourceOf(obj.material),stones,blades)
  }
  function hook(mat,stones,blades){
    if(scatter.has(mat)) return
    const patch=mat.onBeforeCompile, oldKey=mat.customProgramCacheKey
    function shift(shader){
      Object.assign(shader.uniforms,uniforms)
      shader.vertexShader=header+shader.vertexShader.replace('#include <project_vertex>',blades?`
        vec2 anchor=root.xz;
        transformed.y+=heightAt(anchor,levelsAt(anchor,0.))*displaced(anchor);
        #include <project_vertex>`:!stones?`
        // Shoots and flat deposits share both materials. Undo the
        // instance scale and lean so the lift stays vertical in bed space.
        #ifdef USE_INSTANCING
        vec2 anchor=instanceMatrix[3].xz;
        float lift=heightAt(anchor,levelsAt(anchor,0.))*displaced(anchor);
        transformed+=inverse(mat3(instanceMatrix))*vec3(0.,lift,0.);
        #else
        vec2 anchor=position.xz;
        transformed.y+=heightAt(anchor,levelsAt(anchor,0.))*displaced(anchor);
        #endif
        #include <project_vertex>`:`
        vec2 anchor=instanceMatrix[3].xz;
        // Erode corners in object space, identically in the colour and depth passes.
        // Correlate adjacent vertices on large aggregates. High frequency
        // changes on a sparse cap make isolated spikes along the rim.
        float broad=smoothstep(.024,.068,length(instanceMatrix[0].xyz));
        vec3 phase=position*mix(6.4,2.7,broad)+instanceMatrix[3].xyz*13.7;
        transformed*=.94+mix(.17,.097,broad)*sin(phase.x)*cos(phase.y+phase.z);
        ${soil ? `// Each aggregate loses a different wedge along a tilted plane.
        // Keep its buried half fixed so the contact footprint stays put.
        float angle=dot(anchor,vec2(13.7,31.9));
        vec2 axis=vec2(cos(angle),sin(angle));
        float cut=dot(position.xz,axis);
        float cap=.43+.19*sin(anchor.x*23.+anchor.y*17.)-.37*cut;
        float chip=max(0.,transformed.y-max(.06,cap))*broad;
        transformed.y-=chip*.84;
        transformed.xz-=.16*chip*axis;` : ''}
        float coverage=1.-levelsAt(anchor,0.).z;
        float sink=heightAt(anchor,levelsAt(anchor,0.))*coverage;
        sink-=coverage*.26*length(instanceMatrix[1].xyz);
        transformed+=inverse(mat3(instanceMatrix))*vec3(0.,sink,0.);
        #include <project_vertex>`)
    }
    function seat(shader,r){
      patch.call(mat,shader,r)
      shift(shader)
      if(!stones) return
      // Compare each displaced vertex to the bed under that vertex, not
      // the centre of its instance. This also darkens the uphill side.
      Object.assign(shader.uniforms,{gBox:ground.uniforms.gBox,dSoil:ground.uniforms.gNoise})
      shader.vertexShader=shader.vertexShader
        .replace(header,header+vertex+'varying float bedClearance;\n')
        .replace('#include <project_vertex>',`
          vec3 pointOnRock=(instanceMatrix*vec4(transformed,1.)).xyz;
          vec2 foot=pointOnRock.xz;
          vec3 lod=levelsAt(foot,0.);
          float bed=baseAt(foot).x+heightAt(foot,lod)*(1.-lod.z);
          bedClearance=(pointOnRock.y-bed)/max(.004,length(instanceMatrix[1].xyz));
          #include <project_vertex>`)
      shader.fragmentShader='uniform mat4 modelViewMatrix; uniform sampler2D dSoil; varying float bedClearance;\n'+shader.fragmentShader
        .replace(clodNormal,`
          // A powder crust adheres to the broken face above the damp foot.
          vec3 crustSite=gritPoint*3.46;
          vec3 flake=texture2D(dSoil,crustSite.zy).rgb*weights.x+
            texture2D(dSoil,crustSite.xz).rgb*weights.y+
            texture2D(dSoil,crustSite.xy).rgb*weights.z;
          vec3 grains=texture2D(dSoil,crustSite.zy*4.7).rgb*weights.x+
            texture2D(dSoil,crustSite.xz*4.7).rgb*weights.y+
            texture2D(dSoil,crustSite.xy*4.7).rgb*weights.z;
          float dry=step(1.5,pieceKind)*smoothstep(-.21,.26,bedClearance+.37*(flake.b-.5));
          float fissure=1.-smoothstep(.012,.091,abs(flake.r-.5+.17*(grit.b-.5)));
          vec3 dust=vec3(.236,.186,.155)*(.65+.71*flake.g)*(.54+.83*grit.b);
          diffuseColor.rgb=mix(diffuseColor.rgb,dust*(1.-.53*fissure)*(.36+1.28*grains.g),.74*dry);
          // Differentiate a physical crust height in the tangent plane.
          // A view rotation must not rotate the grain relative to the clod.
          // Exposed crumb pores bite into the surface, even down the shaded
          // faces where direct light and the powder layer disappear.
          vec3 fineSite=gritPoint*43.;
          float gritBed=dot(weights,vec3(texture2D(dSoil,fineSite.zy).r,
            texture2D(dSoil,fineSite.xz).r,texture2D(dSoil,fineSite.xy).r));
          float pore=smoothstep(.57,.74,gritBed+.19*(grains.g-.5));
          float crustHeight=.0026*grains.g+.0043*flake.b-.0019*fissure
            +.0019*(gritBed-.5)-.0011*pore;
          float scale=length(modelViewMatrix[0].xyz);
          vec3 dx=-dFdx(vViewPosition)/scale, dy=-dFdy(vViewPosition)/scale;
          vec3 tx=cross(dy,normal), ty=cross(normal,dx);
          float det=dot(dx,tx);
          vec3 ds=tx*dFdx(crustHeight)+ty*dFdy(crustHeight);
          float limit=max(1.e-10,abs(det)+1.85*length(ds));
          normal=normalize(normal-(.45*step(1.5,pieceKind)+.71*dry)*sign(det)*ds/limit);
          float dampFoot=step(1.5,pieceKind)*(1.-dry);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.054,.031,.019)*(.64+.7*grains.r),.66*dampFoot);
          diffuseColor.rgb*=1.+step(1.5,pieceKind)*(.79*(gritBed-.46)-.54*pore);
          roughnessFactor=mix(roughnessFactor,.64,dampFoot);
          `)
        .replace(flatGrit,clodProjection)
        .replace('#include <color_fragment>',`#include <color_fragment>
          float openSky=smoothstep(-.08,.46,bedClearance);
          diffuseColor.rgb*=mix(vec3(.29,.25,.21),vec3(1.),openSky);`)
    }
    if(!blades){
      const caster=stones?shadow:litterShadow
      caster.onBeforeCompile=shift
      caster.customProgramCacheKey=()=>'ground-cast-'+stones+n+'-'+soil
    }
    scatter.set(mat,{patch,oldKey,seat,caster:blades?null:stones?shadow:litterShadow,
      key:()=>oldKey.call(mat)+'-seat-'+n+'-'+soil})
  }
  ground.group.traverse(collect)
  let blades=details.blades
  if(blades) hook(blades,false,true)
  const sprigs=jointSprigs(ground,uniforms,header,vertex,n)
  const profileCode=profiles(ground.layers)
  // These built-ins use LEVEL 2 for an additional short-range parallax
  // and shadow march. The depth pass already traces the composite relief.
  // Keep the original gradient fallback and other materials' quality modes.
  const traced=ground.layers.every(l=>
    ['slabs','cobbles','rammedEarth','sand','tilth'].includes(l.surface.name))
  const culling=mesh.frustumCulled
  const sand = ground.layers.some(l => l.surface.step.kind === 'sand')
  let enabled=true, disposed=false
  function compile(shader,renderer){
    checkDepth(renderer)
    // The visibility march already includes the openings in this material.
    shader.fragmentShader=shader.fragmentShader.replace('#define LIVING_CAVITIES\n','')
    if(traced) {
      // As in the cache, an opaque upper mask replaces every lower
      // channel. Preserve the full stack for fractional coverage.
      const above=i=>ground.layers.slice(i+1).map((_,k)=>'mask['+(i+k)+'] < 1.').join(' && ')
      shader.fragmentShader=shader.fragmentShader.replace('#define LEVEL 2','#define LEVEL 1')
      if(ground.layers.length>1){
        shader.fragmentShader=shader.fragmentShader.replace('{ Surface t = blank;', 'if ('+above(0)+') { Surface t = blank;')
        for(let i=1;i<ground.layers.length-1;i++){
          const mask='float m = mask['+(i-1)+']; if (m > .002'
          shader.fragmentShader=shader.fragmentShader.replace(mask,mask+' && '+above(i))
        }
      }
    }
    Object.assign(shader.uniforms,uniforms)
    shader.vertexShader=header+vertex+shader.vertexShader
      .replace('attribute vec4 groundState;', '')
      .replace('#include <beginnormal_vertex>',`
        vec2 point=focus(vec2(position.x,-position.y));
        vec4 field=baseAt(point);
        vec3 objectNormal=normalize(vec3(field.y,sqrt(max(0.,1.-dot(field.yz,field.yz))),field.z));`)
      .replace('#include <begin_vertex>',`
        vec3 transformed=vec3(point.x,field.x+heightAt(point,levelsAt(point,0.))*displaced(point),point.y);
        vec4 groundState=textureLod(dState,terrainUv(point),0.);`)
    if(sand){
      // The shared mixer owns drift coverage, including the legacy depth option.
      shader.fragmentShader='#define GROUND_DEPTH\n'+shader.fragmentShader
    }
    shader.fragmentShader=header+shader.fragmentShader
      .replace('void main() {',fragment+profileCode+'\nvoid main() {')
      .replace('/* ground-depth */',`
        // Preserve terrain normals beyond the dense part of the focus mesh.
        vec2 dimsDepth=vec2(textureSize(dTerrain,0));
        vec2 terrainCoord=((p-gBox.xy)/gBox.zw*(dimsDepth-1.)+.5)/dimsDepth;
        vec4 terrainSample=linearField(dTerrain,terrainCoord);
        vec2 horizontalDepth=terrainSample.yz;
        wn=normalize(vec3(horizontalDepth.x,sqrt(max(0.,1.-dot(horizontalDepth,horizontalDepth))),horizontalDepth.y));
        readDepth(p,V,min(fp,1.65*min(fx,fy)),s);
        s.ao*=terrainSample.a;
        s.colour*=.57+.43*terrainSample.a;`)
  }
  // Geometry-identical layers can have different depth-only finishes.
  const suffix='-depth-'+n+'-'+traced+'-'+sand+'-'+profileCode
  function setEnabled(on){
    if(disposed) return
    if(on && mesh.geometry!==grid) source=mesh.geometry
    for(const [mat,hooks] of scatter){
      mat.onBeforeCompile=on?hooks.seat:hooks.patch
      mat.customProgramCacheKey=on?hooks.key:hooks.oldKey
      mat.needsUpdate=true
      changed?.(mat,on?hooks.caster:null)
    }
    for(const [obj,old,caster] of casters) obj.customDepthMaterial=on?caster:old
    for(const [obj,src,shape] of clods) obj.geometry=on?shape:src
    mesh.customDepthMaterial=on?terrainShadow:originalShadow
    if(sprigs) sprigs.mesh.visible=on
    enabled=on
    mesh.geometry=on?grid:source
    mesh.frustumCulled=on?false:culling
    owner.depth.enabled=on
    owner.updateHooks()
    changed?.(material,on?terrainShadow:null)
  }
  details.onQuality=(stones,clods)=>{
    if(blades) scatter.delete(blades)
    blades=details.blades
    if(blades) hook(blades,false,true)
    if(stones) collect(stones)
    if(clods) clods.traverse(collect)
    pages.setQuality()
    if(stones || clods || blades) setEnabled(enabled)
  }
  const api={
    setEnabled,
    invalidate:pages.invalidate,
    prepare(renderer){
      checkDepth(renderer)
      return pages.prepare(renderer)
    },
    update(renderer,camera){
      if(!enabled) return 0
      mesh.geometry=grid
      camera.getWorldPosition(eye)
      ground.group.worldToLocal(eye)
      sprigs?.update(eye,camera)
      const box=ground.uniforms.gBox.value, image=map.image
      const x=Math.round(Math.max(0,Math.min(1,(eye.x-box.x)/box.z))*(image.width-1))
      const z=Math.round(Math.max(0,Math.min(1,(eye.z-box.y)/box.w))*(image.height-1))
      uniforms.dAltitude.value=Math.abs(eye.y-image.data[4*(x+image.width*z)])
      return pages.update(renderer,eye,uniforms.dAltitude.value)
    },
    dispose(){
      if(disposed) return
      delete details.onQuality
      setEnabled(false)
      disposed=true
      owner.depth=null
      sprigs?.dispose()
      terrainShadow.dispose()
      litterShadow.dispose()
      shadow.dispose()
      pages.dispose()
      for(const shape of shapes.values()) shape.dispose()
      grid.dispose()
      state.dispose()
      map.dispose()
    }
  }
  owner.depth={apply:compile,suffix,dispose:api.dispose,enabled:true}
  setEnabled(true)
  return api
}
