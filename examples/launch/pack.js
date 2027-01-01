// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import {hash4} from '../../src/hash.js'
import {ease,mix,packX,packZ,poster,fps,packBeats,approach,pickupTime} from '../../tools/story.mjs'

// The crane pivots around the moving ball, then around the snow bed.
export function crane(cam,q) {
  const {ball:b}=q, frame=q.frame-q.shot.from, s=pickupTime(q.s)
  const crouch=ease(-approach/fps,1.08,s), stand=ease(1.02,1.92,s)
  const follow=ease(2.39,3.54,s)
  const hx=packX-.059+.056*crouch+.278*follow
  const hy=.076+.075*crouch+.151*stand
  const hz=packZ+.292+.165*crouch+.357*stand+(b.z-packZ)*.52*follow
  const aim=packX-.036-.085*crouch+.212*follow
  const pitch=Math.atan2(hy-(.044+.026*crouch+.176*stand),hz-b.z)
  const yaw=Math.atan2(aim-hx,Math.max(.18,hz-b.z))
  const {rise,overhead}=packBeats
  const up=ease(rise,overhead,frame)
  cam.fov=mix(33+8*crouch+3*stand,25,up)
  if(frame<=rise) {
    cam.position.set(hx,hy,hz)
    cam.rotation.set(-pitch,-yaw,0,'YXZ')
  } else {
    const followBall=ease(rise,rise+46,frame), compose=ease(rise+56,packBeats.release+19,frame)
    const x=mix(mix(aim,b.x-.078,followBall),poster.x,compose)
    const z=mix(b.z,poster.z,compose)
    const theta=mix(pitch,Math.PI/2,up), direction=yaw*(1-followBall)
    const lift=mix(Math.hypot(aim-hx,hz-b.z)/Math.cos(pitch),1.32,followBall)
    // The last frame retains the approved 88.6 percent word width.
    const settle=ease(packBeats.clear,q.shot.frames-1,frame)
    const push=1-.021*ease(314,599,frame-approach-30*settle)
    const height=poster.width*9/32/Math.tan(25*Math.PI/360)*push
    const radius=mix(lift,height,up), horizontal=radius*Math.cos(theta)
    const target=mix(hy-lift*Math.sin(pitch),0,up)
    cam.position.set(x-horizontal*Math.sin(direction),target+radius*Math.sin(theta),
      z+horizontal*Math.cos(direction))
    cam.rotation.set(-theta,-direction,0,'YXZ')
  }
  cam.updateProjectionMatrix()
  return {camera:cam,x:packX,z:packZ}
}

export function flurry(scene) {
  const mesh=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),new T.MeshBasicMaterial({color:0xe9f4ff}),119)
  mesh.frustumCulled=false
  scene.add(mesh)
  const pose=new T.Object3D()
  return q=>{
    const s=pickupTime(q.s)
    mesh.visible=q.shot.name==='pack'&&s>.985&&s<2.74
    if(!mesh.visible)return
    let count=0
    for(let i=0;i<119;i++){
      const [u,v,w,r]=hash4(i,23,605), release=i<83?1.06+.57*u:1.88+.34*u
      const t=s-release
      const y=.354*ease(.97,1.72,release)+.024-4.905*t*t
      if(t<0||y<0)continue
      pose.position.set(packX+(v-.5)*(.064+.38*t),y,packZ+(w-.5)*(.047+.37*t)-.038)
      pose.scale.setScalar(.00083+.0021*r*r)
      pose.rotation.set(3*r,t*19,u*4)
      pose.updateMatrix()
      mesh.setMatrixAt(count++,pose.matrix)
    }
    mesh.count=count
    mesh.instanceMatrix.needsUpdate=true
  }
}

// Three depth layers of spruce on the far ridge, rooted below the snowline.
export function treeline(scene,uniforms) {
  const geo=new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1,1))
  const trees=[]
  for(let i=0;i<930;i++) {
    const [u,v,w,r]=hash4(i,7,991)
    const x=(u-.5)*122,z=-40-v*18
    const h=(3.27+2.67*r*r+.64*Math.sin(.285*x)+.8*Math.sin(.83*x))*Math.min(1,.73+v)
    trees.push(x,z,h,w)
  }
  geo.setAttribute('tree',new T.InstancedBufferAttribute(new Float32Array(trees),4))
  geo.instanceCount=trees.length/4
  const mesh=new T.Mesh(geo,new T.ShaderMaterial({
    uniforms,
    vertexShader:`
      attribute vec4 tree;
      varying vec3 v;
      varying vec3 world;
      void main(){
        float height=tree.z;
        world=vec3(tree.x+position.x*height*(.34+.32*tree.w),.85+height*uv.y,tree.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
        v=vec3(uv,tree.w);
      }
    `,
    fragmentShader:`
      uniform vec3 sun;
      uniform sampler2D grain;
      varying vec3 v,world;
      void main(){
        float x=abs(v.x-.5),y=v.y;
        float twigs=texture2D(grain,vec2(v.x*.14+v.z,.27*y)).r;
        float radius=(.194+.208*twigs+.168*fract(y*10.+v.z+.1*sin(17.*v.z+x*12.)))*pow(1.-y,.846);
        if(x>radius) discard;
        float layer=clamp((-world.z-40.)/18.,0.,1.);
        float glow=pow(max(0.,dot(normalize(world-cameraPosition),sun)),14.);
        vec3 col=mix(vec3(.139,.225,.309),vec3(.633,.657,.666),.29+.48*layer+.14*twigs);
        col+=vec3(.651,.311,.117)*glow*.78;
        col=mix(col,vec3(.793,.803,.823),.62*(1.-smoothstep(1.31,4.23,world.y)));
        gl_FragColor=vec4(col,1.);
      }
    `
  }))
  mesh.frustumCulled=false
  scene.add(mesh)
  return mesh
}
