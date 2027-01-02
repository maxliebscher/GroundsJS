// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {packX,packZ} from '../../tools/story.mjs'
import {reliefGLSL,posterLight} from './poster.js'

// The crane moves between two fixed parts of one field. Keep the depression in ground coordinates.
export const winter=/* glsl */`
const vec2 pickup=vec2(${packX},${packZ});
float driftNoise(vec2 p){vec2 f=fract(p);return texture2D(grain,(floor(p)+f*f*(3.-2.*f)+.5)/256.).r;}
vec3 trench(vec2 p){
  // Bury the pickup groove as the camera rises. The same drift removes
  // its relief, packed floor and shadow before the view turns overhead.
  if(local>=3.5)return vec3(0.);
  float x=p.x-pickup.x,d=pickup.y-p.y;
  float left=mix(-.962-.163*sq(max(0.,2.34-d)),-1.34+.064*sq(d-3.54),smoothstep(2.26,3.54,d));
  left=mix(left,-.495+.39*(d-7.)+.007*sq(d-7.),smoothstep(5.1,7.1,d));
  float right=-1.092+d*(.537-d*(.006+.00292*d));
  right=mix(right,.824+.078*sq(d-7.35),smoothstep(6.11,7.25,d));
  right=min(right,left+2.86);
  float inside=min(x-left,right-x);
  // The farther hollow lies beyond the bend.
  float farBank=min(x+4.855-.34*d,.377*d-4.02-x);
  inside=max(inside,min(farBank,min(d-3.,18.7-d)));
  float fade=smoothstep(-1.9,-.6,d)*(1.-smoothstep(14.,21.,d));
  // Widen the rounded shoulder with the grid footprint to avoid faceting as the camera recedes.
  float reach=max(0.,d);
  float blur=.051+.016*reach;
  float lip=.24*exp(-sq((inside+.044)/(.044+.013*reach)));
  #ifdef SNOW_GRID
  blur=.17+.025*reach;
  lip=.17*exp(-sq((inside+.067)/(.096+.037*reach)));
  #endif
  if(local>3.){
    float drift=smoothstep(3.,3.2,local);
    inside+=.29*drift*noiseAt(p*vec2(1.1,2.4)).r;
    blur+=.41*drift;
    lip*=1.-smoothstep(3.,3.1,local);
    fade*=1.-smoothstep(3.,3.5,local);
  }
  return vec3(smoothstep(-blur,blur,inside),lip,0.)*fade;
}
float snowLevel(vec2 p) {
  float slope=p.y+.27*p.x+.73*sin(.45*p.x+.32*p.y);
  float nearBank=smoothstep(.39,2.44,distance(p,pickup));
  vec2 q=vec2(p.x*.27,slope*.64);
  float ridge=driftNoise(q)*.68+.24*driftNoise(q*2.7)+.08*driftNoise(q*5.2);
  float wind=driftNoise(vec2(p.x*3.,slope*17.));
  float field=(ridge-.49)*.066*nearBank+(.00031+.00054*nearBank)*(wind-.51);
  float distant=smoothstep(20.,59.,-p.y);
  return field+distant*(1.17+.59*sin(p.x*.246+p.y*.038)+1.15*ridge);
}
float pickupHeight(vec2 p) {
  vec3 m=contact(p),trail=trench(p);
  float seat=exp(-sq(distance(p,pickup)*28.));
  return snowLevel(p)-.038*m.r+.009*m.g-.009*seat-.08*trail.r+.034*trail.g;
}
float fieldWeight(vec2 p) {
  return smoothstep(3.,3.54,local)*bedWeight(p);
}
float snowHeight(vec2 p){
  float w=fieldWeight(p);
  if(local<=3.)return pickupHeight(p);
  if(w>=1.)return bedHeight(p);
  // Continue the same snow beyond the finely sampled bed. The changing
  // camera never reveals a rectangular change in surface or illumination.
  float reach=smoothstep(3.,4.18,local)*(1.-smoothstep(2.4,4.3,distance(p,card)));
  float h=pickupHeight(p);
  if(reach>0.){
    vec3 m=contact(p);
    float apron=windHeight(p-card)+.0028*m.g-.015*m.r-.08*trench(p).r;
    h=mix(h,apron,reach);
  }
  return mix(h,bedHeight(p),w);
}
`

export const twilight=/* glsl */`
vec3 twilight(vec3 ray,vec3 sun) {
  float angle=atan(ray.x,-ray.z),y=ray.y;
  float radial=distance(ray,sun);
  vec3 horizon=mix(vec3(.547,.647,.769),vec3(1.,.693,.396),exp(-radial*1.72));
  vec3 col=mix(horizon,vec3(.221,.384,.591),smoothstep(.0,.357,y));
  float cloud=n(vec2(angle*3.,y*37.))*.65+.35*n(vec2(angle*11.,y*110.));
  col=mix(col,vec3(.989,.716,.514),.34*smoothstep(.44,.846,cloud)*smoothstep(.006,.17,y));
  for(int i=0;i<5;i++){
    float j=float(i);
    vec2 p=vec2(angle*4.,j*27.);
    float ridge=(n(p)*.075+n(p*3.1)*.025+.015*n(p*13.)+.004*n(p*61.))*(1.-.134*j)-.004*j;
    float face=n(vec2(39.*angle+31.*y,41.*y+3.*j));
    vec3 hill=mix(vec3(.147,.243,.352),horizon,.75-.119*j);
    hill+=.053*(face-.47)+vec3(.146,.087,.031)*(1.-smoothstep(.0,.021,ridge-y));
    col=mix(col,hill,1.-smoothstep(ridge-.0016,ridge+.0016,y));
  }
  col=mix(horizon*.92,col,smoothstep(-.075,.061,y));
  col+=vec3(.87,.488,.195)*(.52*exp(-radial*7.)+.64*exp(-radial*31.));
  col+=vec3(1.,.966,.771)*(1.-smoothstep(.015,.017,radial));
  return col;
}
`

export const winterLight=/* glsl */`
vec3 winterLight(vec3 world){
  vec2 p=world.xz;
  float weight=fieldWeight(p);
  if(weight>=1.)return rakedSnow(world);
  float dist=length(world-cameraPosition),delta=clamp(dist*.001,.0011,.147);
  vec2 u=vec2(delta,0.);
  vec3 trail=trench(p),foot=contact(p);
  vec3 norm=normalize(vec3(snowHeight(p-u)-snowHeight(p+u),delta*2.,snowHeight(p-u.yx)-snowHeight(p+u.yx)));
  float dune=p.y+.17*p.x+.47*sin(.77*p.x+.52*p.y);
  float wind=driftNoise(vec2(p.x*1.2,dune*6.));
  vec3 spark=texture2D(grain,p*1.93).rgb;
  float flake=pow(smoothstep(.72,.989,spark.r),3.);
  vec3 view=normalize(cameraPosition-world);
  float height=snowHeight(p);
  float lit=smoothstep(-.17,.302,dot(norm,sun)+.026*(wind-.5));
  vec2 sunward=normalize(sun.xz);
  float blocked=.0,horizon=.0;
  for(int i=0;i<6;i++) {
    float stepSize=.017*exp2(float(i))*clamp(.17*dist,1.,4.);
    float top=snowHeight(p+sunward*stepSize);
    horizon=max(horizon,(top-height-.00014)/stepSize);
    blocked=max(blocked,smoothstep(.0008,.011+.054*stepSize,top-height-sun.y*stepSize));
  }
  float shadowBall=shadow(p,ball.xz,ball.w,ball.y-world.y);
  float direct=lit*(1.-.77*blocked)*shadowBall;
  direct*=.87+.28*driftNoise(p*.64);
  float sunlight=pow(max(0.,dot(-view,sun)),24.);
  float compressed=clamp(.98*trail.r+.72*foot.r,.0,1.);
  vec3 snow=mix(vec3(.454,.584,.754),vec3(.132,.249,.433),compressed);
  snow+=vec3(.709,.493,.244)*direct*(1.-.848*compressed);
  snow+=vec3(1.,.751,.312)*sunlight*.287;
  snow*=.973+.036*wind+.077*(spark.g-.5);
  snow=mix(snow,vec3(.854,.866,.898),.42*smoothstep(9.,14.,p.y));
  snow*=.83+.17*shadowBall;
  snow*=1.-.18*foot.b-.16*exp(-sq(distance(p,pickup)*27.));
  snow+=vec3(.38,.282,.116)*(trail.g*.48+foot.g*.47+flake*.79)*lit;
  float veil=driftNoise(vec2(.226*p.x+.087*local,dune*3.23));
  snow+=vec3(.975,.832,.642)*.094*smoothstep(.43,.88,veil)*smoothstep(2.,11.,dist);
  float mist=smoothstep(35.,92.,dist);
  snow=mix(snow,vec3(.809,.764,.703),.68*mist);
  if(local>3.){
    float change=smoothstep(3.13,4.12,local);
    vec3 fresh=lightSnow(p,height,norm,horizon,.015*foot.r,noiseAt((p-card)*328.).r);
    snow=mix(snow,fresh,change);
  }
  return weight>0.?mix(snow,rakedSnow(world),weight):snow;
}
`

const shared=`
uniform sampler2D marks,grain;
uniform vec3 sun,fog;
uniform vec4 ball;
uniform float local;
uniform vec2 centre,span,focus;
varying vec3 world;
float sq(float x){return x*x;}
vec3 contact(vec2 p){
  vec2 q=(p-centre)/span+.5;
  vec2 f=smoothstep(vec2(0.),vec2(.09),min(q,1.-q));
  return texture2D(marks,q).rgb*f.x*f.y;
}
`+reliefGLSL+winter
export const winterVertex='#define SNOW_GRID\n'+shared+`
void main(){
  vec2 uv=position.xy;
  float slide=smoothstep(3.,4.18,local);
  if(local>3.){
    float k=float(gl_InstanceID);
    vec2 cell=vec2(mod(k,36.),floor(k/36.));
    vec2 fine=(cell+position.xy+.5)/vec2(36.,22.);
    vec2 coarse=vec2(810.,494.);
    // At handover the extra vertices coincide with the old vertices.
    // Subdivide and move the apron outside the final picture in one lift.
    uv=mix(floor(fine*coarse+.5)/coarse,fine,smoothstep(3.,3.32,local))*2.-1.;
  }
  vec2 close=vec2(.89,.84)+2.*smoothstep(vec2(.52),vec2(.9),abs(uv))*smoothstep(.66,1.9,local);
  vec2 p=mix(focus+uv*close,card+uv*vec2(1.152,.704),slide);
  float edge=mix(.65,.864,slide);
  vec2 t=max(vec2(0.),(abs(uv)-edge)/(1.-edge));
  // Reserve more rows for the bend at the lift. The poster uses its
  // original coordinates once the pickup trench is under the drifts.
  vec2 apron=pow(t,vec2(3.2))*97.;
  if(local<3.5)apron=mix(8.*t*t*t+89.*pow(t,vec2(11.)),apron,smoothstep(3.,3.5,local));
  p+=sign(uv)*apron;
  world=vec3(p.x,snowHeight(p),p.y);
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`
export const winterFragment=shared+`
float shadow(vec2 p,vec2 origin,float r,float y){
  vec2 d=normalize(sun.xz);
  vec2 diff=p-origin;
  float ray=dot(diff,-d);
  float nearShade=exp(-dot(diff,diff)/sq(.92*r))*exp(-max(.0,y-r)*45.);
  float gap=length(vec2(ray*sun.y-y,dot(diff,vec2(d.y,-d.x))))/r;
  float blur=.12+max(.0,ray)*.63;
  return (1.-.78*nearShade)*mix(.24,1.,smoothstep(1.-blur,1.+blur,gap));
}
`+posterLight+winterLight+`
void main(){gl_FragColor=vec4(winterLight(world),1.);}
`
