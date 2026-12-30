// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { LIGHTS } from '../lighting.js'
const common = /* glsl */ `
uniform sampler2D field,offsets;
uniform float spacing,phase,extent;
varying vec3 world;
varying vec2 st;
varying vec4 layer;
float hash(vec2 p){
 vec3 a=fract(p.xyx*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);
}
float noise(vec2 p){
 vec2 a=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y);
}
// Four linear samples integrate a cubic B-spline at the solver scale.
vec4 cubic(sampler2D tex,vec2 uv){
 float n=float(textureSize(tex,0).x);
 vec2 p=uv*n-.5,t=fract(p),s=1.-t;
 vec2 a=s*s*s/6.,b=(4.-6.*t*t+3.*t*t*t)/6.,d=t*t*t/6.;
 vec2 w=a+b,lo=(floor(p)+.5-a/w)/n,hi=(floor(p)+1.5+d/(1.-w))/n;
 return mix(mix(texture2D(tex,hi),texture2D(tex,vec2(lo.x,hi.y)),w.x),
            mix(texture2D(tex,vec2(hi.x,lo.y)),texture2D(tex,lo),w.x),w.y);
}
float weight(){return smoothstep(0.,1.,abs(phase*2.-1.));}
float relief(vec2 p,float pressure){
 float warp=noise(p*vec2(1.33,.68));
 p.x+=.22*warp;
 float cord=abs(noise(p*vec2(3.2,.36))-.48);
 float wrinkle=abs(noise(vec2(p.x*1.1,p.y*4.+warp*3.))-.5);
 float lump=noise(p*3.2);
 return .047*(warp-.5)+.091*(.2-cord)+pressure*.036*(.22-wrinkle)
        +.092*smoothstep(.69,.95,lump)-.012;
}
`
// A single reconstruction for the surface, contact supports and their shadows.
// R = elevation, G = mobile thickness, B = obstacle head, A = wet history.
export const reconstruct =
  common +
  /* glsl */ `
uniform float pixels, elapsed;
void main(){
 vec2 uv=(gl_FragCoord.xy-.5)/(pixels-1.);
 vec2 p=(uv-.5)*extent;
 float n=float(textureSize(field,0).x);
 vec2 center=(uv-.5)*(1.-1./n)+.5;
 vec4 a=cubic(field,center);
 vec2 stepZ=vec2(0.,(1.-1./n)/extent);
 float h=a.x;
 #ifdef CHANNEL
 // A skewed, variable-width kernel spreads the leading face over real
 // horizontal distance. It cannot fold triangles back over one another.
 float behind=texture2D(field,center-stepZ*1.05).x;
 float ahead=texture2D(field,center+stepZ*.96).x;
 float front=smoothstep(.23,1.04,behind-ahead)*(1.-smoothstep(.06,.41,ahead));
 if(front>.001){
   float radius=1.13+.48*noise(vec2(p.x*2.7,p.y*.65));
   float roll=sin(5.*p.x+2.7*p.y-elapsed*6.);
   float shift=.19*(noise(p*vec2(3.2,1.3))-.44)+.073*roll;
   float sum=0.;
   for(int i=-5;i<=5;i++){
     float t=float(i)*.2;
     sum+=(1.-.85*t*t)*texture2D(field,center+stepZ*(radius*t+shift)).x;
   }
   h=mix(h,sum/7.26,front);
   h+=front*smoothstep(.045,.6,h)*(.064*roll+.21*(noise(p*3.9)-.4));
 }
 #endif
 if(h>.0002){
   float m=float(textureSize(offsets,0).x);
   vec4 o=cubic(offsets,(uv-.5)*(1.-1./m)+.5);
   vec4 fore=texture2D(field,center+stepZ*.25);
   float pressure=smoothstep(.09,.47,h-fore.x+fore.z);
   float ridge=mix(relief(p-o.xy,pressure),relief(p-o.zw,pressure),weight());
   float edge=smoothstep(.0,.17,h);
   h=max(0.,h+edge*(ridge+.74*a.z*smoothstep(.04,.27,a.z)+.037*(1.-smoothstep(.15,.55,h))));
 }
 gl_FragColor=vec4(a.y+h,h,a.zw);
}`
export const vertex = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
uniform sampler2D skin;
uniform float spacing;
varying vec3 flowNormal;
varying vec3 world;
varying vec2 st;
varying vec4 layer;
void main(){
 float n=float(textureSize(skin,0).x);
 st=(vec2(uv.x,1.-uv.y)*(n-1.)+.5)/n;
 layer=texture2D(skin,st);
 world=vec3(position.x,layer.x,-position.y);
 #ifdef BANKS
 float lip=smoothstep(.015,.074,layer.y)*(1.-smoothstep(.074,.16,layer.y));
 world.y+=.024*lip-.087*(1.-smoothstep(.012,.063,layer.y));
 #endif
 layer.xy=vec2(layer.y,layer.x-layer.y);
 flowNormal=vec3(0.,1.,0.);
 #ifdef USE_SHADOWMAP
 vec2 e=vec2(1./n,0.);
 float dx=texture2D(skin,st+e).x-texture2D(skin,st-e).x;
 float dz=texture2D(skin,st+e.yx).x-texture2D(skin,st-e.yx).x;
 flowNormal=normalize(vec3(-dx,2.*spacing,-dz));
 #endif
 vec4 worldPosition=modelMatrix*vec4(world,1.),mvPosition=modelViewMatrix*vec4(world,1.);
 vec3 transformedNormal=normalMatrix*flowNormal;
 #include <shadowmap_vertex>
 gl_Position=projectionMatrix*mvPosition;
}`
export const fragment =
  common +
  /* glsl */ `
#include <common>
uniform sampler2D skin;
uniform sampler2D contact, aggregateMap;
uniform mat4 modelViewMatrix;
${LIGHTS}
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
// Two incommensurate scales break up repeated silhouettes. The finest
// grains fade into the film through mip filtering at grazing angles.
vec4 grit(vec2 p){
 vec4 large=texture2D(aggregateMap,p*.219);
 mat2 turn=mat2(.8,.6,-.6,.8);
 vec4 fine=texture2D(aggregateMap,turn*p*.752);
 fine.xy=transpose(turn)*(fine.xy-.5)+.5;
 return mix(large,fine,.29);
}
void main(){
 #ifdef BANKS
 if(layer.x<.012)discard;
 #endif
 // Filter detail before it reaches the pixel scale. A normal in material
 // coordinates avoids quad derivatives of the displaced world position.
 vec4 a=layer;
 vec2 p=world.xz;
 float m=float(textureSize(offsets,0).x);
 vec4 o=cubic(offsets,p/extent*(1.-1./m)+.5);
 float g=noise(p*2.),grain=noise(p*52.);
 vec2 r=p-o.xy,s=p-o.zw;
 float mixPhase=weight();
 vec4 stone=mix(grit(r),grit(s),mixPhase);

 float travel=mix(length(o.xy),length(o.zw),mixPhase);
 float mobile=smoothstep(.04,.81,travel);
 float margin=1.-smoothstep(.035,.38,a.x);
 float tint=mix(noise(r*vec2(1.4,.69)),noise(s*vec2(1.4,.69)),mixPhase);
 // Partially bury aggregate in patches of finer sediment.
 stone=mix(vec4(.5,.5,.5,0.),stone,.23+.77*smoothstep(.24,.66,tint));
 float h=stone.b;
 float mud=smoothstep(.002,.063,a.x+.005*(g-.5));
 float film=smoothstep(.0,.035,a.x+.012*(grain-.85));
 vec3 base=mix(vec3(.47,.32,.18),vec3(.265,.221,.111),smoothstep(.15,.55,abs(p.x)*.1+.36*g-.2));
 base*= (.55+.45*g+.4*grain)*(1.-.56*a.w);
 base=mix(base,vec3(.114,.064,.035),film*.75);
 float wet=(.32+.68*mobile)*(1.-margin*.81);
 vec3 clay=vec3(.096,.071,.050)*(.85+.42*(h-.5)+.23*tint-.24*wet+.36*margin);
 clay=mix(clay,vec3(.134,.111,.09)*(.08+1.48*h),stone.a*.92);
 base=mix(base,clay,mud);
 vec2 e=vec2(1./float(textureSize(skin,0).x),0.);
 float dx=texture2D(skin,st+e).x-texture2D(skin,st-e).x;
 float dz=texture2D(skin,st+e.yx).x-texture2D(skin,st-e.yx).x;
 vec2 slope=vec2(dx,dz)/(2.*spacing);
 vec2 groove=mix(vec2(noise(r*vec2(13.,2.)),noise(r*vec2(5.,3.))),
                 vec2(noise(s*vec2(13.,2.)),noise(s*vec2(5.,3.))),mixPhase)-.5;
 // The same contact silhouettes dragged downstream leave dark furrows.
 vec2 cuv=p/extent+.5;
 float shadow=texture2D(contact,cuv).r;
 float trail=texture2D(contact,cuv-vec2(0.,.21/extent)).r+
             .57*texture2D(contact,cuv-vec2(0.,.48/extent)).r;
 trail*=mobile*(1.-shadow);
 float basin=noise(p*vec2(3.9,5.8))+.17*g;
 float pool=smoothstep(.738,.919,basin+.094*(h-.5))*(1.-smoothstep(.18,.44,length(slope)))
            *(1.-smoothstep(.21,.59,travel))*smoothstep(.025,.11,a.x);
 slope+=groove*vec2(.38,.17)+(stone.xy-.5)*vec2(.94,.82);
 slope.x+=trail*(.32+.35*groove.x);
 base*=1.-.52*trail;
 vec3 N=normalize(vec3(-slope.x,1.,-slope.y));
 vec3 L=groundSun,V=groundEye(world);
 vec3 sceneSky=groundFill(world,N);
 vec3 highlights=sceneActive?sunlight:vec3(1.);
 float spec=max(0.,dot(N,groundHalf(L+V)));
 float steep=smoothstep(.25,.68,length(slope));
 float visibility=getShadowMask();
 vec3 sun=visibility*sunlight*max(0.,dot(N,L));
 float bounce=.77+.39*max(0.,dot(N,normalize(vec3(-.69,.75,.32))));
 vec3 lit=base*(sceneSky*bounce+sun)*(1.-.32*smoothstep(.015,.14,a.z));
 lit+=highlights*film*wet*steep*visibility*.29*pow(spec,175.);
 lit+=highlights*film*wet*visibility*.066*pow(spec,135.);
 vec3 reflected=reflect(-V,normalize(vec3(-.06*groove.x,1.,-.06*groove.y)));
 vec3 sky=mix(vec3(.13,.116,.099),vec3(.32,.425,.553),smoothstep(.05,.29,reflected.y));
 sky+=.066*smoothstep(.55,.78,noise(reflected.xz*17.));
 if(sceneActive) sky*=sceneSky;
 lit=mix(lit,sky*(.58+.42*visibility),pool*(.11+.44*pow(1.-max(V.y,0.),4.)));
 lit*=1.-shadow*.74;
 #ifdef BANKS
 // Let the ground carry the last centimetres of film.
 lit=mix(vec3(.063,.048,.036)*(sceneActive ? sceneSky+sun*.53 : vec3(.61+visibility*.53)),lit,smoothstep(.012,.091,a.x));
 #endif
 gl_FragColor=vec4(lit,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`
