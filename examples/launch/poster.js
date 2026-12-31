// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Changed the final bed to a metre-scale relief shared by geometry, normals
// and occlusion. All the light controls refer to the overhead camera.
import * as T from 'three'
import {packBeats,poster,settleDepth,stop,ease} from '../../tools/story.mjs'
import {dies,snowDie} from './titles.js'

export const snowStyle={
  sunHeight:8,        // degrees above the snow
  sunDirection:31,   // degrees left of the top of the frame
  depth:.0175,        // metres
  exposure:1
}
const radians=Math.PI/180
const elevation=snowStyle.sunHeight*radians,azimuth=snowStyle.sunDirection*radians
const sunVector=new T.Vector3(-Math.sin(azimuth)*Math.cos(elevation),Math.sin(elevation),
  -Math.cos(azimuth)*Math.cos(elevation))
export function rake(sun,frame) {
  sun.lerp(sunVector,ease(packBeats.rise,packBeats.rise+92,frame)).normalize()
}

// A millimetre per sample, with extra space outside the picture for shadows.
// Two bytes preserve sub-grain height through linear filtering on WebGL 2.
const width=2560, height=1536
const grid=/* glsl */`
const vec2 card=vec2(${poster.x},${poster.z});
const vec2 extent=vec2(${width/1000},${height/1000});
const vec2 dotCentre=vec2(${stop.x},${stop.z});
`
const texel=poster.wordWidth/(snowDie.width-2*snowDie.inset)
const windRelief=/* glsl */`
vec3 noiseAt(vec2 p) {
  vec2 u=fract(p);
  return textureLod(grain,(floor(p)+u*u*(3.-2.*u)+.5)/256.,0.).rgb-.5;
}
float windHeight(vec2 p) {
  vec2 q=mat2(.938,.347,-.347,.938)*p;
  q.y+=.043*noiseAt(q*3.1).g+.011*noiseAt(q*9.).r+.058*q.x*q.x;
  float roll=noiseAt(q*vec2(2.53,7.36)).r;
  float curl=noiseAt(q*vec2(4.4,16.3)+roll*.46).g;
  float lace=noiseAt(q*vec2(12.,38.)+.8*curl).r;
  float drift=.5+.5*sin(q.y*73.+roll*9.+curl*2.35);
  float lip=drift*drift*drift*smoothstep(-.28,.36,noiseAt(q*2.6).r);
  return .0078*roll+.0022*curl+.00046*lace+.00021*noiseAt(p*53.).b+.00059*lip;
}
`
const surface=/* glsl */`
${grid}
uniform sampler2D title,grain,marks;
uniform vec2 centre,span;
uniform vec4 ball;
uniform float dent;
varying vec2 point;
${windRelief}
void main() {
  vec2 p=point+card;
  vec3 grit=noiseAt(point*328.),crumb=noiseAt(point*119.);
  float ground=windHeight(point)*smoothstep(.049,.14,distance(p,dotCentre));
  // True size in both axes. The signed distance has 2.5 samples per mm.
  vec2 uv=(point-vec2(${poster.left},${poster.baseline}))/${texel};
  uv=(uv+vec2(${snowDie.inset}.0,${snowDie.baseline}.0))/vec2(${snowDie.width}.0,${snowDie.height}.0);
  float sd=(texture2D(title,clamp(uv,0.,1.)).r-.5)*${64*texel};
  sd+=.00086*grit.y+.00062*crumb.x;
  float wall=smoothstep(-.0008,.0066,sd);
  float berm=exp(-pow(abs(sd+.0021)/.0025,2.));
  float h=ground-wall*(${snowStyle.depth.toFixed(5)}+.00078*crumb.g+.00032*grit.r);
  h+=berm*(.00031+.00074*smoothstep(-.02,.58,grit.r+.64*crumb.b));
  h+=.000087*grit.b;

  vec2 stamp=(p-centre)/span+.5;
  vec2 fade=smoothstep(vec2(0.),vec2(.03),min(stamp,1.-stamp));
  vec3 m=texture2D(marks,stamp).rgb*fade.x*fade.y;
  h+=.0028*m.g-.015*m.r;
  float d=distance(p,ball.xz);
  h+=dent*(.16*exp(-pow(abs(d-.034)/.005,2.))-(1.-smoothstep(.009,.034,d)));

  float level=clamp(.5+8.*h,0.,1.);
  float lo=fract(level*255.);
  gl_FragColor=vec4(level-lo/255.,lo,.5+ground*48.,.5+grit.r);
}`

export const reliefGLSL=/* glsl */`
${grid}
${windRelief}
uniform sampler2D pressed;
vec2 cardUV(vec2 p){return (p-card)/extent+.5;}
float unpackHeight(vec4 sampleAt){return (sampleAt.r+sampleAt.g/255.-.5)*.125;}
float bedHeight(vec2 p){return unpackHeight(textureLod(pressed,cardUV(p),0.));}
float bedWeight(vec2 p){
  vec2 edge=max(vec2(0.),abs(p-card)-vec2(.925,.534));
  return 1.-smoothstep(0.,1.,length(edge/vec2(.352,.231)));
}
`

// A horizon search in world units. The bias is smaller than the narrowest
// berm. The soft edge grows with the distance to the blocker.
export const posterLight=/* glsl */`
vec3 lightSnow(vec2 p,float h,vec3 n,float horizon,float compression,float fleck);
vec3 rakedSnow(vec3 world){
  vec2 p=world.xz;
  vec4 bed=textureLod(pressed,cardUV(p),0.);
  float h=unpackHeight(bed);
  vec2 e=vec2(.0012,0.);
  vec3 n=normalize(vec3(bedHeight(p-e)-bedHeight(p+e),2.*e.x,bedHeight(p-e.yx)-bedHeight(p+e.yx)));
  float compression=(bed.b-.5)/48.-h;
  float spread=74.+143.*smoothstep(.0,.017,compression);
  float horizon=0.;
  for(int i=1;i<=35;i++){
    float j=float(i),r=j*(.0014+.000083*j);
    float lod=log2(1.+r*spread);
    float blocker=unpackHeight(textureLod(pressed,cardUV(p+r*sun.xz),lod));
    float rise=blocker-h-.00014;
    horizon=max(horizon,rise/r);
  }
  return lightSnow(p,h,n,horizon,compression,bed.a-.5);
}
vec3 lightSnow(vec2 p,float h,vec3 n,float horizon,float compression,float fleck) {
  // The actual sphere blocks rays from exactly the same sun. The receiving
  // surface can be a wind ridge, a letter wall or the floor of a footprint.
  vec3 toBall=ball.xyz-vec3(p.x,h,p.y);
  float nearShade=exp(-dot(toBall.xz,toBall.xz)/(.84*ball.w*ball.w))
    *exp(-36.*max(0.,toBall.y-ball.w));
  float t=max(0.,dot(toBall,sun));
  float penumbra=.0012+.064*t;
  float sphere=smoothstep(ball.w-penumbra,ball.w+penumbra,length(toBall-sun*t));
  // Soft skylight reaches into the cut. The near lip occludes more sky
  // than the far wall, even where neither can see the solar disk.
  float depth=smoothstep(.0,.019,compression);
  float sky=(.67+.33*n.y)*(1.-.176*depth-.284*smoothstep(.121,1.05,horizon));
  float incidence=dot(n,sun);
  float facing=smoothstep(-.067,.229,incidence);
  float light=sphere*(1.-smoothstep(sun.y-.05-.05*depth,sun.y+.06+.035*depth,horizon));
  float bounce=sphere*(1.-smoothstep(.048,.51,horizon));
  vec3 scatter=vec3(.306,.535,.793)*sky;
  scatter+=vec3(.078,.087,.073)*bounce*(.62+.38*facing);
  vec3 key=vec3(.792,.452,.106)*(.97*facing+.105*max(0.,incidence));
  key+=vec3(.038,.164,.26)*max(0.,incidence-.2)*depth;
  vec2 q=clamp((p-card)/extent,vec2(-.52),vec2(.52));
  float falloff=1.-.073*q.x-.073*q.y-.12*dot(q,q);
  float glitter=.173*smoothstep(.395,.49,fleck)*smoothstep(.81,.985,n.y);
  vec3 result=(scatter+light*(key+glitter))*(1.-.62*nearShade);
  result*=${snowStyle.exposure.toFixed(5)}*falloff*(1.+(.05+.16*depth)*fleck);
  // A soft shoulder preserves detail in the brightest sun-facing grains.
  vec3 whites=max(vec3(0.),result-.91);
  return min(result,vec3(.91))+.09*(1.-exp(-whites/.09));
}
`

// Only the crane needs the fine grid. Reuse a small indexed patch instead
// of constructing and uploading millions of duplicate indices and normals.
export function snowGrid() {
  const geo=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1,1,64,64))
  geo.instanceCount=36*22
  return geo
}

export function printSnow(uniforms) {
  const target=new T.WebGLRenderTarget(width,height,{depthBuffer:false})
  target.texture.generateMipmaps=true
  target.texture.minFilter=T.LinearMipmapLinearFilter
  uniforms.pressed={value:target.texture}
  const camera=new T.Camera(), scene=new T.Scene()
  const dent={value:0}
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{...uniforms,dent},depthTest:false,depthWrite:false,
    vertexShader:grid+`
      varying vec2 point;
      void main(){point=position.xy*extent*.5;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:surface
  }))
  quad.frustumCulled=false
  scene.add(quad)
  let last=-1
  return {
    // The pressed snow lives only on the card.
    invalidate() { last=-1 },
    prepare() {
      uniforms.title.value??=dies(['GroundsJS'],snowDie.width,snowDie.height)
    },
    update(renderer,q) {
      const frame=q.frame-q.shot.from
      if(frame<=packBeats.rise)return
      // Changed the cache boundary to follow the last boot and its compression.
      const key=Math.min(frame,packBeats.overhead+38)
      if(key===last)return
      dent.value=settleDepth(q.s)
      renderer.setRenderTarget(target)
      renderer.render(scene,camera)
      renderer.setRenderTarget(null)
      last=key
    }
  }
}
