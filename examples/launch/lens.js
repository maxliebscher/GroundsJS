// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import {snowDescent,pickupTime} from '../../tools/story.mjs'

// A thin lens focused at a distance along the optical axis. Keep the end card sharp.
export function lens(renderer) {
  const size=new T.Vector2()
  const target=new T.WebGLRenderTarget(1,1,{
    depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType),
    minFilter:T.LinearFilter,magFilter:T.LinearFilter
  })
  const uniforms={
    colour:{value:target.texture},depth:{value:target.depthTexture},
    focus:{value:1},aperture:{value:1},limits:{value:new T.Vector2()},light:{value:0}
  }
  const screen=new T.Scene(), flat=new T.Camera()
  const material=new T.ShaderMaterial({
    uniforms,depthTest:false,depthWrite:false,
    vertexShader:`
      varying vec2 coord;
      void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      uniform sampler2D colour,depth;
      uniform float aperture,focus,light;
      uniform vec2 limits;
      varying vec2 coord;
      float blurAt(vec2 uv) {
        float invDist=mix(1./limits.x,1./limits.y,texture2D(depth,uv).r);
        return clamp((1.-focus*invDist)*aperture,-.011,.009);
      }
      void main(){
        float blur=blurAt(coord);
        vec3 col=texture2D(colour,coord).rgb;
        if(abs(blur)>.00036) {
          float weight=1.;
          vec2 disc=vec2(1.,0.);
          for(int i=1;i<=16;i++) {
            disc=mat2(-.73737,.67549,-.67549,-.73737)*disc;
            vec2 uv=coord+disc*sqrt(float(i)/16.)*blur*vec2(.5625,1.);
            float v=blurAt(uv);
            float w=blur<0.?1.:smoothstep(-.0008,.0006,v);
            vec3 c=texture2D(colour,uv).rgb;
            float glow=1.+1.8*smoothstep(.83,1.,c.r);
            col+=w*c*glow;
            weight+=w*glow;
          }
          col/=weight;
        }
        col+=light*vec3(.113,.038,.009)*exp(-3.2*distance(coord,vec2(.656,.888)));
        gl_FragColor=vec4(col,1.);
      }
    `
  })
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),material)
  quad.frustumCulled=false
  screen.add(quad)
  return (scene,camera,point,q)=>{
    // The entire causeway stays in focus. Use the multisampled drawing
    // buffer directly so there is no transition between lens passes.
    if(q.shot.name==='run'||q.shot.name==='play'||q.shot.name==='pack'&&pickupTime(q.s)>=4.7)
      return renderer.render(scene,camera)
    renderer.getDrawingBufferSize(size)
    // Cover subpixel stems before focusing. Reuse the depth and colour target at cuts.
    const stems=q.shot.name==='grove'||q.shot.name==='thaw'
    const samples=stems?Math.min(4,renderer.capabilities.maxSamples):0
    if(target.samples!==samples){
      target.dispose()
      target.samples=samples
    }
    target.setSize(size.x,size.y)
    renderer.setRenderTarget(target)
    renderer.render(scene,camera)
    renderer.setRenderTarget(null)
    uniforms.focus.value=-point.applyMatrix4(camera.matrixWorldInverse).z
    // Focus deepens as the lens settles over the boot.
    const dawn=q.shot.name==='snow'?1-snowDescent(q.s):0
    uniforms.aperture.value=q.shot.name==='pack'?Math.min(.014,.0076*(4.7-pickupTime(q.s)))
      :q.shot.name==='track'?.0017:q.shot.name==='snow'?.0035+.0115*dawn:.0042
    uniforms.limits.value.set(camera.near,camera.far)
    uniforms.light.value=q.shot.name==='snow'?.45+.55*dawn:0
    renderer.render(screen,flat)
  }
}
