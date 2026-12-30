// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import {ridgeHeight} from './sand.js'
import {thawGround} from './thaw.js'
import {courseHeight} from './road-height.js'
import {createGrounds} from '../../src/height.js'
import {swellNoise} from '../../src/surfaces/base.js'
import {getSurface} from '../../src/surfaces/index.js'
import {sole,pressure,lip} from '../../src/sole.js'
import {hash4} from '../../src/hash.js'
import {ballAt,ease,clamp} from '../../tools/story.mjs'

const {sin,cos,hypot,abs,max,min,exp} = Math
export function noiseMap() {
  const size=256, pixels=new Uint8Array(size*size*4)
  for(let i=0;i<size*size;i++) pixels.set(hash4(i%size,i>>8,419).map(x=>x*256),i*4)
  const map=new T.DataTexture(pixels,size,size)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.generateMipmaps=true
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

// The opening descent and the contact map share this fixed landing bed.
// Its height is part of the framing of the shot.
function landing(x,z) {
  return .065*(swellNoise(x*.31,z*.58,761)-.5)+.014*(swellNoise(x*.9,z*1.8,765)-.5)+
    .013*(ease(.19,.81,swellNoise(x*5-2*z,z*7+4*x,1579))-.5)
}

// The physical plane and every contact read this same piece of ground.
export function profile({name,surface}) {
  if(name==='thaw')return thawGround
  if(name==='play'||name==='run')return createGrounds({height:courseHeight})
  const swell=name==='snow'?landing:getSurface(surface).swell ?? (()=>0)
  const flat=name==='pack'
  return createGrounds({
    seed:23,uneven:flat||name==='play'?0:name==='rain'?.001:.009,
    paths:name==='track'?[{points:[[-6,-.58],[-1.42,-.334],[.81,-.402],[3.3,-.357],[9,-1.61]],
      width:2.536,gauge:1.039,rutDepth:.065,rutWidth:.202,wander:.034,slip:.017}]:[],
    height(x,z) {
      if(flat) return 0
      let h=swell(x,z)
      const verge=ease(.53,2.9,abs(z))
      if(name==='track') {
        const grit=swellNoise(11*x,14*z,89)-.5
        const centre=ease(.127,.36,abs(z+.414))
        h+=centre*(.027*grit+.037*(swellNoise(1.91*x,2.38*z,327)-.5))+.19*ease(.738,2.,abs(z+.39))
      }
      if(name==='clay') h+=.074*sin(x*2.88+z*.91)*cos(z*2.98)*(.066+.934*ease(-.23,-.032,z))+.143*verge
      if(name==='dune') h+=ridgeHeight(x,z)
      if(name==='grove') h+=.055*sin(x*3.1+z)*cos(z*2.9)+.25*verge
      if(name==='snow') h+=.092*verge*(1+.47*sin(x*2+z*2))+.009*sin(4*z+x*2)+.004*cos(z*13+x*2.7)
      return h
    }
  })
}

export function field(shot) {
  // Changed the track roll independently of the fixed type bed.
  const mid=shot.name==='pack'?0:shot.name==='track'?.01:ballAt(shot.from+shot.frames/2).x
  const grounds=profile(shot)
  if(['play','run'].includes(shot.name))return {mid,map:null,at:grounds.at,normal:grounds.normal}
  // Changed the thaw to retain the full survey below the snow and water.
  const track=shot.name==='track',mud=shot.name==='mud',thaw=shot.name==='thaw'
  const width=thaw?768:track?704:512, height=thaw?512:track?464:256, stride=track?2:1
  const data=new Uint16Array(width*height*stride), sample={}
  for(let j=0;j<height;j++) for(let i=0;i<width;i++){
    const x=mid+((i+.5)/width-.5)*(track||thaw?4.8:mud?4:24)
    const z=((j+.5)/height-.5)*(track||thaw?3.2:mud?2:12)-(thaw?.36:0)
    const k=(j*width+i)*stride
    if(track){
      grounds.sample(x,z,sample)
      data[k]=T.DataUtils.toHalfFloat(sample.y)
      data[k+1]=T.DataUtils.toHalfFloat(sample.rut)
    } else data[k]=T.DataUtils.toHalfFloat(grounds.at(x,z))
  }
  const map=new T.DataTexture(data,width,height,track?T.RGFormat:T.RedFormat,T.HalfFloatType)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  return {mid,map,at:grounds.at,normal:grounds.normal,sample:grounds.sample}
}

function pad(kind,a,b) {
  if(kind===1) {
    // Metacarpal pad and four slightly splayed toes.
    let d=hypot((a+.074)*1.25,b)-.144
    for(let i=0;i<4;i++) {
      const z=(i-1.5)*.117, x=i===0||i===3?.065:.151
      d=min(d,hypot((a-x)*.72,b-z)-.054)
    }
    return d
  }
  if(kind===3) return hypot((a+.046*sin(8*b))*1.11,b*1.51)-.374-.051*cos(b*14+1.3)
  return hypot(a,b)-.38
}
function impressions(mud=false) {
  const n=192, data=new Uint8Array(n*n*4*4)
  for(let kind=0;kind<4;kind++) for(let j=0;j<n;j++) for(let i=0;i<n;i++) {
    const a=(i+.5)/n-.5, b=(j+.5)/n-.5
    const u=a*1.36,v=b*3.95
    const grit=hash4(i>>1,j>>1,19)[0]-.5
    const d=kind===0?sole(u,v,1)+grit*(mud?.014:.039):pad(kind,a,b)+grit*.008
    const k=kind===0?1:4.7
    const inside=1-ease(-.12,.032,d*k)
    const rim=exp(-(((d*k-.065)/.092)**2))
    let tread=kind===0?ease(.07,.22,abs(u))*(.21*ease(.62,.92,sin(u*102+5*abs(v)))+.11*ease(.8,.96,cos(v*20))):0
    if(mud&&kind===0){
      // Rounded rubber blocks press down. The open grooves between them
      // retain little ridges of soil above the water collecting at the heel.
      const across=abs(v),pitch=(u+.081*across)*8.6
      const bar=1-ease(.047,.186,abs(pitch-Math.round(pitch)))
      const grooves=max(bar,1-ease(.016,.052,across),1-ease(.012,.051,abs(across-.261)))
      tread=.308*grooves*ease(.033,.183,abs(u))*ease(.012,.11,-d)
    }
    const load=kind===0?pressure(u,d,.41)-tread*inside:
      kind===3?.74*exp(-10*a*a-15*b*b)*(1-ease(-.223,.092,d)):kind===2?.56*max(0,1-(a*a+b*b)/.134):1-ease(-.14,.033,d*k)
    const push=kind===0?lip(u,v,1,d):0
    data.set([clamp(load+inside*grit*.067)*255,clamp((kind===3?.094:.36+grit*.37)*rim+push)*255,inside*(kind===2?.32:kind===3?.14:1)*255,255],((kind*n+j)*n+i)*4)
  }
  const map=new T.DataTexture(data,n,n*4)
  map.minFilter=map.magFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}
const footprint={shoe:[0,.394],paw:[1,.152],ball:[2,.092],roll:[2,.105],sit:[3,.301]}
export function printPass(renderer) {
  const target=new T.WebGLRenderTarget(2048,1024,{depthBuffer:false})
  const scene=new T.Scene(), camera=new T.Camera()
  const geo=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1,1))
  const xy=new T.InstancedBufferAttribute(new Float32Array(4*360),4)
  const weights=new T.InstancedBufferAttribute(new Float32Array(4*360),4)
  geo.setAttribute('xy',xy)
  geo.setAttribute('weights',weights)
  const centre=new T.Vector2(),span=new T.Vector2(6,3)
  const material=new T.ShaderMaterial({
    uniforms:{stamps:{value:impressions()},centre:{value:centre},span:{value:span}},
    vertexShader:`
      attribute vec4 xy, weights;
      varying vec3 coord;
      uniform vec2 centre,span;
      void main(){
        float c=cos(xy.z),s=sin(xy.z);
        vec2 p=position.xy;
        p.y*=weights.x;
        vec2 offset=mat2(c,s,-s,c)*p*xy.w;
        coord=vec3(uv.x,(uv.y+weights.y)*.25,weights.z*smoothstep(-.23,.04,weights.w-uv.x*.57));
        gl_Position=vec4((xy.xy+offset-centre)*2./span,0.,1.);
      }`,
    fragmentShader:`
      uniform sampler2D stamps;
      varying vec3 coord;
      void main(){gl_FragColor=vec4(texture2D(stamps,coord.xy).rgb*coord.z,1.);}
    `,
    side:T.DoubleSide,transparent:true,forceSinglePass:true,
    blending:T.AdditiveBlending,depthWrite:false,depthTest:false
  })
  const dryStamp=material.uniforms.stamps.value,mudStamp=impressions(true)
  const quad=new T.Mesh(geo,material)
  quad.frustumCulled=false
  scene.add(quad)
  return {map:target.texture,centre,span,draw({shot,marks,frame,rolling},x,z,w=6,h=3) {
    material.uniforms.stamps.value=shot?.name==='mud'?mudStamp:dryStamp
    span.set(w,h)
    centre.set(Math.round(x*2048/w)*w/2048,Math.round(z*1024/h)*h/1024)
    let i=0
    for(const e of rolling?marks.concat(rolling):marks) {
      if(abs(e.x-x)>w*.5+.3 || abs(e.z-z)>h*.5+.3 || i>=360) continue
      const [id,size]=footprint[e.kind]
      xy.setXYZW(i,e.x,e.z,e.yaw,size*e.size)
      weights.setXYZW(i++,e.side,id,e.force,(frame-e.frame)/(id===1?4:8))
    }
    geo.instanceCount=i
    xy.needsUpdate=weights.needsUpdate=true
    renderer.setRenderTarget(target)
    renderer.render(scene,camera)
    renderer.setRenderTarget(null)
  }}
}
