// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'

// Independent fine grid. The host supplies bed, displaced head and source
// thickness per tick. Only initialization samples the coarse liquid state.
const header = /* glsl */ `
uniform sampler2D previous, momentum, forcing, rates, host, coarseFlux;
uniform vec4 params;

uniform bool first;
uniform int side;
vec2 coord(ivec2 i){
 float n=float(textureSize(host,0).x);
 return (vec2(i)*((n-1.)/float(side-1))+.5)/n;
}
vec4 readCell(ivec2 i){
 vec4 bed=texture2D(forcing,coord(i));
 vec4 a=first?texture2D(host,coord(i)):texelFetch(previous,i,0);
 return vec4(max(0.,a.x+texture2D(rates,coord(i)).r),bed.yz,a.w);
}
`
const predict =
  header +
  /* glsl */ `
float face(vec3 a,vec3 b,float q){
 float h=max(0.,min(max(a.x,b.x),max(a.x+a.y,b.x+b.y)-max(a.y,b.y)));
 if(h<.001)return 0.;
 float drive=q+.1*h*dot(a-b,vec3(1))/params.x;
 float loss=(6.*h*params.y+params.z/1650.)/60.;
 float damp=1.+(3.*params.w/(h*h)+.097*abs(q)/(h*h)+5.*(a.z+b.z))/60.;
 return sign(drive)*max(0.,abs(drive)-loss)/damp;
}
void main(){
 ivec2 i=ivec2(gl_FragCoord.xy);
 vec3 a=readCell(i).xyz;
 vec2 q=first?texture2D(coarseFlux,coord(i)).xy:texelFetch(momentum,i,0).xy;
 // Mix the previous discharge with adjacent faces to damp short
 // transverse oscillations without filtering the conserved depth.
 if(!first){
   ivec2 end=ivec2(side-1);
   vec2 nearFlux=texelFetch(momentum,min(end,i+ivec2(1,0)),0).xy+
     texelFetch(momentum,max(ivec2(0),i-ivec2(1,0)),0).xy+
     texelFetch(momentum,min(end,i+ivec2(0,1)),0).xy+
     texelFetch(momentum,max(ivec2(0),i-ivec2(0,1)),0).xy;
   q=mix(q,.25*nearFlux,.28);
 }
 float x=i.x==side-1?0.:face(a,readCell(i+ivec2(1,0)).xyz,q.x);
 float z=i.y==side-1?a.x*2.8:face(a,readCell(i+ivec2(0,1)).xyz,q.y);
 gl_FragColor=vec4(x,z,a.x,0.);
}`
const limit =
  header +
  /* glsl */ `
uniform sampler2D predicted;
float donor(ivec2 i){
 vec3 q=texelFetch(predicted,i,0).xyz;
 float outflow=max(0.,q.x)+max(0.,q.y);
 if(i.x>0)outflow+=max(0.,-texelFetch(predicted,i-ivec2(1,0),0).x);
 if(i.y>0)outflow+=max(0.,-texelFetch(predicted,i-ivec2(0,1),0).y);
 return min(1.,q.z*60.*params.x/(outflow+1e-10));
}
void main(){
 ivec2 i=ivec2(gl_FragCoord.xy);
 vec2 q=texelFetch(predicted,i,0).xy;
 float d=donor(i);
 gl_FragColor=vec4(q.x*(q.x<0.?donor(i+ivec2(1,0)):d),q.y*(q.y<0.?donor(i+ivec2(0,1)):d),0.,0.);
}`
const gather =
  header +
  /* glsl */ `
uniform float drying;
void main(){
 ivec2 i=ivec2(gl_FragCoord.xy);
 vec4 a=readCell(i);
 vec2 q=texelFetch(momentum,i,0).xy;
 float l=i.x==0?0.:texelFetch(momentum,i-ivec2(1,0),0).x;
 float t=i.y==0?0.:texelFetch(momentum,i-ivec2(0,1),0).y;
 float h=max(0.,a.x+(l-q.x+t-q.y)/(60.*params.x));
 gl_FragColor=vec4(h,a.yz,h>.002?1.:max(0.,a.w-drying/6.));
}`

export function fineChannel(f, side, state, forcing, coarseFlux, params, renderer, camera) {
  const n = f.resolution
  const rates = new T.DataTexture(f.supply, n, n, T.RedFormat, T.FloatType)
  rates.minFilter = rates.magFilter = T.LinearFilter
  const target = () =>
    new T.WebGLRenderTarget(side, side, {
      type: T.FloatType,
      depthBuffer: false,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
    })
  const depth = [target(), target()],
    predicted = target(),
    momentum = target()
  const uniforms = {
    host: { value: state },
    previous: { value: null },
    forcing: { value: forcing },
    coarseFlux: { value: coarseFlux },
    momentum: { value: momentum.texture },
    predicted: { value: predicted.texture },
    rates: { value: rates },
    side: { value: side },
    first: { value: true },
    params: { value: params },
    drying: { value: 0 },
  }
  const geo = new T.PlaneGeometry(2, 2)
  function pass(fragmentShader) {
    const mesh = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms,
        fragmentShader,
        vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      }),
    )
    mesh.frustumCulled = false
    return mesh
  }
  const a = pass(predict),
    b = pass(limit),
    c = pass(gather)
  let current = 0
  function step(input) {
    params.x = f.size / (side - 1)
    uniforms.drying.value = f.settings.drying
    rates.needsUpdate = true
    forcing.image.data = input
    forcing.needsUpdate = true
    uniforms.previous.value = depth[current].texture
    renderer.setRenderTarget(predicted)
    renderer.render(a, camera)
    renderer.setRenderTarget(momentum)
    renderer.render(b, camera)
    current = 1 - current
    renderer.setRenderTarget(depth[current])
    renderer.render(c, camera)
    uniforms.first.value = false
    return depth[current]
  }
  function reset() {
    uniforms.first.value = true
  }
  function dispose() {
    geo.dispose()
    rates.dispose()
    for (const mesh of [a, b, c]) mesh.material.dispose()
    for (const t of [...depth, predicted, momentum]) t.dispose()
  }
  return { step, reset, dispose }
}
