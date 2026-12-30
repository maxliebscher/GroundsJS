// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import * as T from 'three'
import {createSurfaces} from '../../src/surfaces.js'
import {createGrounds} from '../../src/height.js'
import {swellNoise} from '../../src/surfaces/base.js'
import {grove} from '../moss-grove.js'
import {rootBank} from '../moss-roots.js'
import {meshHeight} from '../moss-fringe.js'
import {undergrowth} from './undergrowth.js'
import {bendGLSL} from './road-height.js'
import {cue,ease,fps,impacts,shotAt} from '../../tools/story.mjs'
import {contactGLSL,shadowGLSL} from './relief.js'

// Keep tread detail in the fibre colour, out of the coarse cushion mesh.
export const groveStyle={coverThreshold:.54,dapple:.83,shade:.964,frondHeight:.0067}
const steps=impacts.filter(m=>m.kind==='shoe'&&shotAt(m.frame).name==='grove')
const mossContact=`
  uniform float floorTime;
  float rebound(vec2 p,float weight){
    float age=-1.;
    ${steps.map(b=>`if(abs(p.x-${b.x})<.185)age=floorTime-${((b.frame-cue('grove'))/fps).toFixed(3)};`).join('\n')}
    return 1.-smoothstep(.2,1.58,age)*(.08+.52*(1.-smoothstep(.23,.93,weight)));
  }
  vec3 mossLoad(vec2 p,float r) {
    vec2 d=vec2(r,0.);
    return .4*pressureAt(p)+.15*(pressureAt(p-d)+pressureAt(p+d)
      +pressureAt(p-d.yx)+pressureAt(p+d.yx));
  }
`

// Preserve the library's material, weather and normal code. Displace every layer
// at the same world location, including the small shoots above the cushions.
export function lightSurface(group,uniforms,{press=true,woodland=false,grain=1,road=false}={}) {
  const materials=new Set()
  group.traverse(mesh=>{
    const mat=mesh.material
    if(!mat||materials.has(mat)) return
    materials.add(mat)
    const compile=mat.onBeforeCompile, key=mat.customProgramCacheKey()
    const fronds=mesh.name==='Forest fronds',bark=mesh.name==='Exposed bark'
    const skin=woodland&&mesh.name==='grounds-surface'
    const fallen=!!road.leafy&&!!mesh.geometry.attributes.flight
    const contact=contactGLSL+(woodland&&press?mossContact:'')
    const flags=[press,woodland,!!road,!!road.planted,fronds,bark,skin,fallen].map(Number).join('')
    mat.customProgramCacheKey=()=>key+'-launch-'+flags+'-'+grain
    mat.onBeforeCompile=function(shader,renderer) {
      compile.call(this,shader,renderer)
      for(const name of ['centre','span','marks','ball','cover','shaded','lightMatrix'])
        shader.uniforms[name]=uniforms[name]
      shader.uniforms.cGrain=uniforms.grain
      shader.uniforms.cSun=uniforms.sun
      if(woodland&&press)shader.uniforms.floorTime=uniforms.local
      shader.uniforms.cDepth=uniforms.depth
      if(road) {
        shader.uniforms.cLap=road.lap
        shader.uniforms.cOrigin={value:new T.Vector2(road.dx,road.dz)}
        shader.uniforms.strip={value:new T.Vector4(road.x,road.z,road.response,road.level)}
        shader.uniforms.cGain={value:road.gain}
      }
      shader.vertexShader=contact+`
        ${road?'uniform vec2 cOrigin;uniform float cLap;uniform vec4 strip;'+bendGLSL:''}
        uniform float cDepth;
        varying vec3 cWorld;
      `+shader.vertexShader.replace('#include <project_vertex>',`
        vec4 cp=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          cp=instanceMatrix*cp;
        #endif
        cWorld=(modelMatrix*cp).xyz;
        #include <project_vertex>
        ${road?`
          float border=min(.384-abs(cWorld.x-strip.x-cLap),.312-abs(cWorld.z-strip.y));
          float base=wayY(cWorld.x)-.009*(1.-smoothstep(.0,.014,border))+.006*sin(4.64*cWorld.z);
          cWorld.y=mix(base,cWorld.y,smoothstep(.0,.047,border));
          cWorld.z+=wayZ(cWorld.x);
        `:''}
        ${press?`
          ${woodland?`
            vec3 load=mossLoad(cWorld.xz,.011);
            load*=rebound(cWorld.xz,load.b);
            cWorld.y+=cDepth*(.13*load.g-.33*load.r-.67*load.b);
            #ifdef USE_INSTANCING
              float crush=max(load.b,1.-smoothstep(.015,.043,length(ball.xz-cWorld.xz)));
              cWorld.y-=.94*max(0.,cp.y-instanceMatrix[3].y)*crush;
            #endif
          `:`
            vec3 load=pressureAt(cWorld.xz);
            cWorld.y+=cDepth*(.37*load.g-load.r)${road?'*strip.z':''};
          `}
          gl_Position=projectionMatrix*viewMatrix*vec4(cWorld,1.);
        `:''}
      `)
      if(road)shader.vertexShader=shader.vertexShader.replace('gWp = (modelMatrix*q).xyz;', 'gWp = (modelMatrix*q).xyz;gWp.xz-=cOrigin+vec2(cLap,0.);')
      shader.fragmentShader=contact+shadowGLSL+`
        varying vec3 cWorld;
        ${road?'uniform float cLap;uniform vec4 strip;uniform float cGain;'+bendGLSL:''}
        uniform sampler2D cGrain;
        uniform vec3 cSun;
        float cNoise(vec2 p){return texture2D(cGrain,(p+.5)/256.).r;}
      `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        vec2 cp=cWorld.xz;
        vec3 load=pressureAt(cp);
        float shade=leafShadow(cWorld)${woodland?'':'*sphereShade(cWorld,cSun)'};
        vec3 frameLight=vec3(1.);
        float mist=0.;
        ${woodland?`
          // Project the same canopy along the light ray on the ground and in the mist.
          mat2 canopy=mat2(.825,.565,-.565,.825);
          vec2 upper=canopy*(cp-cWorld.y*cSun.xz/cSun.y);
          vec2 twig=vec2(cNoise(upper*4.3),cNoise(upper*5.2+43.1))-.5;
          float n=.57*cNoise(upper*1.65+twig*.33)+.29*cNoise(upper*4.12)+.14*cNoise(upper*12.);
          float shaft=smoothstep(.549,.753,n);
          // Two small canopy gaps with soft edges at twig and leaf scale.
          vec2 lightPatch=vec2(1.37*cp.x+cp.y*.61,cp.y*1.6-.42*cp.x);
          vec2 drift=.163*twig+.046*(vec2(cNoise(cp*18.),cNoise(cp*17.+3.7))-.5);
          vec2 a=(lightPatch+drift-vec2(20.767,-6.167))/vec2(.427,.294);
          vec2 b=(lightPatch+drift-vec2(21.616,-6.615))/vec2(.293,.228);
          float breaks=exp(-dot(a,a))+exp(-dot(b,b));
          shaft=min(1.,shaft+.96*breaks*(.78+.38*n));
          vec3 slope=normalize(cross(dFdx(cWorld),dFdy(cWorld)));
          float rake=smoothstep(-.19,.67,dot(slope,cSun));
          float clear=shade;
          float opening=${groveStyle.dapple.toFixed(4)}*shaft*mix(.65,1.,clear)*(.69+.31*rake);
          shade=mix(.64,1.,clear)*sphereShade(cWorld,cSun);
          frameLight=vec3(.99,1.,1.045)*${groveStyle.shade.toFixed(4)}+opening*vec3(.51,.428,.269);
          mist=1.-exp(-.129*max(0.,distance(cameraPosition,cWorld)-1.81));
        `:''}
        outgoingLight=pow(max(vec3(.0),1.-exp(-outgoingLight*${grain.toFixed(3)})),vec3(.48));
        ${road?`
          vec2 pigment=cp-vec2(cLap,0.);
          float dist=min(.384-abs(cp.x-strip.x-cLap),.312-abs(cp.y-wayZ(cp.x)-strip.y));
          if(dist<-.004) discard;
          // Keep the tonal range under one continuous exposure as materials change.
          float value=dot(outgoingLight,vec3(.2126,.7152,.0722));
          float midtone=clamp(.439+(value-strip.w)*cGain,.139,.81);
          outgoingLight*=midtone/max(.071,value);
          outgoingLight=mix(vec3(midtone),outgoingLight,1.244);
          ${road.planted?`
            // Only live growth gets the olive pigment. The joints, pebbles
            // and fallen leaves retain the same response as the next bed.
            float blade=smoothstep(-.016,.082,outgoingLight.g-outgoingLight.r)
              *smoothstep(.045,.157,outgoingLight.g-outgoingLight.b);
            vec3 leaf=mix(vec3(.154,.208,.119),vec3(.416,.497,.269),smoothstep(.08,.81,midtone));
            leaf*=.883+.18*cNoise(cp*8.6)+.052*cNoise(cp*116.);
            outgoingLight=mix(outgoingLight,leaf,.84*blade);
            ${fallen?`
              outgoingLight*=vec3(.669,.624,.558)*(.79+.39*cNoise(cp*52.));
            `:''}
          `:''}
          outgoingLight*=.748+.252*smoothstep(-.002,.013,dist);
          outgoingLight*=mix(vec3(1.047,.947,.846),vec3(.978,.995,1.051),.5+.5*sin(.16*pigment.x));
          outgoingLight+=vec3(.033,.023,.011)*cNoise(pigment*.98);
          outgoingLight*=.92+.113*cNoise(pigment*3.1)+.09*cNoise(pigment*42.);
          outgoingLight+=vec3(.041,.062,.083)*smoothstep(3.,21.,distance(cWorld,cameraPosition));
        `:''}
        ${woodland?`
          float mote=cNoise(cp*337.+cWorld.y*65.);
          ${skin?`
            // Preserve a soft floor response where the roots turn away.
            vec3 soil=vec3(.306,.221,.147)*(.64+.55*mote+.18*rake);
            outgoingLight=mix(outgoingLight,soil,.29);
            float coarse=cNoise(64.*cp+cWorld.y*58.);
            outgoingLight*=.66+.39*mote+.27*coarse;
          `:''}
          ${fronds?`
            // Diffuse bounce between short stems keeps their undersides
            // legible. Reserve the highlights for the tips.
            float tip=smoothstep(.22,1.42,vColor.r*8.9);
            vec3 olive=mix(vec3(.179,.234,.104),vec3(.369,.405,.196),tip);
            outgoingLight=mix(outgoingLight,olive*(.81+.38*mote),.57);
          `:''}
          ${bark?`
            float split=cNoise(vec2(cp.x*34.+cp.y*12.,cp.y*118.+cWorld.y*96.)+mote*.67);
            outgoingLight*=.56+.61*split+.42*mote;
          `:''}
          outgoingLight+=vec3(.033,.041,.046)*(.67+.33*rake);
          outgoingLight+=opening*vec3(.105,.092,.057);
        `:''}
        outgoingLight*=frameLight*(.34+.66*shade);
        ${press&&!woodland?`
          float drag=pressureAt(cp+normalize(cSun.xz)*.013).r;
          float wall=pressureAt(cp-normalize(cSun.xz)*.016).r;
          outgoingLight*=1.-.49*load.b-.32*wall+.45*max(0.,load.g)+.24*drag;
          outgoingLight+=vec3(.059,.035,.01)*load.r;
        `:''}
        ${woodland?`
          ${press?`
            // The tips fold over together. Only the deepest bars reach peat.
            vec3 soft=mossLoad(cp,.004);
            soft*=rebound(cp,soft.b);
            vec2 ray=normalize(cSun.xz)*.006;
            float rakeEdge=pressureAt(cp+ray).b-pressureAt(cp-ray).b;
            float fleck=cNoise(cp*193.);
            float peat=smoothstep(.762,.926,load.r)*smoothstep(.35,.91,fleck);
            float ridges=pressureAt(cp+ray*.5).r-pressureAt(cp-ray*.5).r;
            vec3 nap=vec3(.147,.203,.093)*(.71+.65*fleck+.39*opening);
            vec3 pressed=mix(nap,outgoingLight,.14)*(1.19-.5*load.r+.59*ridges);
            pressed=mix(pressed,vec3(.179,.118,.049),.56*peat);
            outgoingLight=mix(outgoingLight,pressed,smoothstep(.057,.74,soft.b));
            outgoingLight+=vec3(.219,.248,.111)*(.81*soft.g+.43*rakeEdge)*shade;
          `:''}
          outgoingLight=mix(outgoingLight,vec3(.487,.608,.634),mist);
          vec3 peaks=max(outgoingLight-.52,vec3(.0));
          outgoingLight=min(outgoingLight,vec3(.52))+.38*(1.-exp(-peaks/.38));
        `:''}
        ${road?`
          // The causeway renders straight to the sRGB canvas. Preserve
          // mineral contrast through the output transfer function.
          outgoingLight=1.13*pow(max(outgoingLight,vec3(.0)),vec3(1.63));
        `:''}
        #include <opaque_fragment>
      `)
    }
    mat.needsUpdate=true
  })
}

// Grow two low mats beneath the boot placements. Retain the
// natural small lobes but remove the steep fall into the gaps between them.
function cushion(x,z) {
  let weight=0
  for(const boot of steps){
    const u=(x-boot.x)/.203,v=(z-boot.z)/.119
    weight+=1-ease(.76,2.69,u*u+v*v)
  }
  return weight
}
// One moist colony field drives the pad, the fine tufts and the gaps
// between needles. The two foot placements are on the broadest cushions.
export function mossCover(x,z){
  const n=swellNoise
  const p=x+.072*n(6.6*x,5.3*z,891), q=z+.06*n(x*7.2,z*8.1,129)
  const patch=.54*n(3.9*p+q,4.1*q-p,141)+.27*n(9*p,12*q,707)
    +.14*n(22*p-17*q,22*q+17*p,156)+.05*n(83*p,71*q,323)
  const threshold=groveStyle.coverThreshold
  return Math.max(ease(threshold-.079,threshold+.073,patch),cushion(x,z))
}

function seatCushions(bed,anchor,width) {
  function level(x,z,y) {
    const w=cushion(x,z)
    const raw=y+w*(.94*(.103-y)+.005*(swellNoise(18*x,21*z,371)-.5))
    // Preserve the rolling survey, including the normal samples on either side.
    const offset=Math.hypot(Math.max(0,15.1-x,x-16.46),z+.025)
    const blend=ease(.014,.194,offset)*(1.-w)
    if(!blend)return raw
    const bank=ease(.68,4.2,Math.abs(z))
    const soil=.062+.036*(swellNoise(1.7*x,z*1.6,167)-.5)
      +.013*(swellNoise(11*x,9*z,619)-.5)+.19*bank
    const height=soil+mossCover(x,z)*(.012+.013*swellNoise(16*x,18*z,382))
    return raw+blend*(height-raw)*.9
  }
  const at=(x,z)=>{
    const y=bed.at(x,z)
    return y===null?null:level(x,z,y)
  }
  const p=bed.mesh.geometry.attributes.position
  for(let i=0;i<p.count;i++)p.setY(i,level(p.getX(i),p.getZ(i),p.getY(i)))
  bed.mesh.geometry.computeVertexNormals()
  const onMesh=meshHeight(bed,width)
  const foot=(x,z)=>onMesh(x-anchor,z)
  // The contact field stays available to the ball. Give the material a
  // separate, shallow growth map in the same world coordinates.
  const source=bed.uniforms.gDeposit.value
  const {data,width:cols,height:rows}=source.image
  const map=Uint16Array.from(data,T.DataUtils.toHalfFloat)
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const x=anchor+width*((i+.5)/cols-.5),z=width*((j+.5)/rows-.5)
    const k=4*(i+j*cols),cover=mossCover(x,z)
    map[k]=T.DataUtils.toHalfFloat(cover*.82)
    map[k+3]=T.DataUtils.toHalfFloat(cover*(.018+.016*swellNoise(x*13,z*17,106)))
  }
  const growth=new T.DataTexture(map,cols,rows,T.RGBAFormat,T.HalfFloatType)
  growth.minFilter=growth.magFilter=T.LinearFilter
  growth.needsUpdate=true
  bed.uniforms.gDeposit.value=growth
  source.addEventListener('dispose',()=>growth.dispose())
  // The forest builder already supplies bark flakes and needles. Reseat
  // these on the new mineral bed, and reserve the close tufts for this shot.
  bed.group.traverse(m=>{
    if(m.name==='grounds-moss')m.visible=false
    if(m.name!=='grounds-litter')return
    const pos=m.geometry.attributes.position
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),z=pos.getZ(i)
      const lift=pos.getY(i)-bed.at(x,z)
      pos.setY(i,foot(x,z)+Math.min(.014,Math.max(-.004,lift)))
    }
    m.geometry.computeVertexNormals()
  })
  return {at,foot}
}

export function groveFloor() {
  const anchor=15.62, width=13.08, size=[width,width]
  const weather={growth:'carpet',moss:.94,moisture:.89,seed:371,shade:(x,z)=>.62+.25*Math.sin(.93*x-z*.67),
    wear:(x,z)=>.63*(1-.96*cushion(x,z))*Math.exp(-11*(z-.03+.054*Math.sin(2*x))**2)}
  // Keep the sheltered needle distribution. Bark now belongs to the
  // exposed roots themselves, so the ground needs no second bark imprint.
  rootBank(weather)
  const ridge=(x,z)=>swellNoise(.84*x+.36*z,.89*z,371)
  const grounds=createGrounds({height:(x,z)=>{
    const bank=Math.min(1,Math.max(0,(Math.abs(z)-.55)*(z>0?.295:.79)))
    return .128*(ridge(x,z)-.48)+.062*(swellNoise(x*3.7,z*2.8,274)-.5)
      +bank*(.28+.28*ridge(x+41,z))+.035*Math.cos(1.76*x-z)
  }})
  const bed=createSurfaces({layers:['forestFloor'],size,centre:[anchor,0],cell:.018,
    weather,grounds,quality:'high',sun:new T.Vector3(-.64,.247,-.736).normalize()})
  const {at:level,foot}=seatCushions(bed,anchor,width)
  const at=(x,z)=>level(x,z)??grounds.at(x,z)
  return {bed,anchor,width,at,foot}
}

export function forest(uniforms) {
  const {bed,anchor,width,at,foot}=groveFloor()
  const set=new T.Group(),woods=new T.Group()
  woods.position.x=anchor
  const local={mesh:bed.mesh,group:woods,uniforms:bed.uniforms,at:(x,z)=>at(anchor+x,z)}
  grove(woods,local,width,'high',371)
  const details=undergrowth(foot,mossCover,cushion,groveStyle.frondHeight)
  lightSurface(woods,uniforms,{press:false,woodland:true,grain:1.08})
  lightSurface(bed.group,uniforms,{woodland:true,grain:1.31})
  lightSurface(details,uniforms,{woodland:true,grain:1.24})
  const casters=new T.Group()
  casters.add(woods,details)
  set.add(bed.group,casters)
  set.userData.casters=casters
  set.userData.at=at
  set.userData.frame=q=>bed.update(null,q.t)
  return set
}
