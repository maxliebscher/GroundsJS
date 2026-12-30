// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {DataTexture,RedFormat,LinearFilter,LinearMipmapLinearFilter,Vector2} from 'three'
import {ownerOf} from '../ownership.js'

const fields = new WeakMap()

// Millimetre contact footprints near the collar. Keep this local to
// the tree rather than increasing the map resolution of the whole bed.
export function gravelContact(ground,cx,cz,span=4){
  const material=ground.mesh.material
  const owner=ownerOf(material)
  const keyObject=owner ?? material
  const existing=fields.get(keyObject)
  if(existing) return existing
  const n=ground.quality==='high'?1024:512
  const pixels=new Uint8Array(n*n)
  const levels=new Map()
  const texture=new DataTexture(pixels,n,n,RedFormat)
  texture.magFilter=LinearFilter
  texture.minFilter=LinearMipmapLinearFilter
  texture.generateMipmaps=true
  texture.needsUpdate=true
  owner?.keep(texture)
  const compile=material.onBeforeCompile,key=material.customProgramCacheKey
  const centre=new Vector2(cx,cz)
  material.customProgramCacheKey=()=>key.call(material)+'-gravel-contact'
  material.onBeforeCompile=(shader,renderer)=>{
    compile.call(material,shader,renderer)
    shader.uniforms.gritContact={value:texture}
    shader.uniforms.gritCentre={value:centre}
    shader.uniforms.gritSpan={value:span}
    shader.fragmentShader='uniform sampler2D gritContact; uniform vec2 gritCentre; uniform float gritSpan;\n'+
      shader.fragmentShader.replace('#include <aomap_fragment>',`#include <aomap_fragment>
        float shadeUnderGrit=texture2D(gritContact,(gWp.xz-gritCentre)/gritSpan+.5).r;
        #ifdef LEAF_MUD
          shadeUnderGrit*=1.-smoothstep(1.7,3.8,gDist);
        #endif
        reflectedLight.indirectDiffuse*=1.-.72*shadeUnderGrit;
        reflectedLight.directDiffuse*=1.-.46*shadeUnderGrit;`)
  }
  function imprint(target,x,z,r,strength=1){
    const u=(x-cx)*n/span+n/2-.5,v=(z-cz)*n/span+n/2-.5
    const extent=Math.max(1.5,r*n*1.6/span)
    for(let j=Math.max(1,Math.ceil(v-extent));j<=Math.min(n-2,v+extent);j++){
      for(let i=Math.max(1,Math.ceil(u-extent));i<=Math.min(n-2,u+extent);i++){
        const d=((i-u)**2+(j-v)**2)/(extent*extent)
        if(d<1) target[j*n+i]=Math.max(target[j*n+i],255*strength*(1-d)**2)
      }
    }
  }
  const field = {
    stamp(x,z,r,strength){imprint(pixels,x,z,r,strength)},
    // Keep only one texture resident. Swapping detail does not require
    // retracing the stems or uploading the contact field every frame.
    capture(level){levels.set(level,pixels.slice())},
    select(level){
      const data=levels.get(level)??pixels
      if(texture.image.data===data)return
      texture.image.data=data
      texture.needsUpdate=true
    },
    dispose(){
      fields.delete(keyObject)
      levels.clear()
      if(!owner) texture.dispose()
    }
  }
  // Later users share this footprint in bed coordinates. Root contacts
  // remain present when a quality change selects an earlier stem snapshot.
  fields.set(keyObject,{
    ...field,
    stamp(x,z,r,strength){
      imprint(pixels,x,z,r,strength)
      for(const saved of levels.values()) imprint(saved,x,z,r,strength)
    },
    dispose(){}
  })
  return field
}
