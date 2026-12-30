// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {
  DoubleSide, Float32BufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, Vector3,
  MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking,
} from 'three'
import { HASH_GLSL } from '../hash.js'
import { fieldUpload } from '../fields.js'

// The site window often misses the paving entirely. Scan just the mask
// texels under it (plus the bilinear filter border) before drawing either pass.
function supportsShoots(layer) {
  return layer.surface.name === 'cobbles' || !!layer.surface.verge
}

function pavingVisible(ground, eye, radius) {
  const box = ground.uniforms.gBox.value
  const x = eye.x - box.x, z = eye.z - box.y
  if (x < -radius || x > box.z + radius || z < -radius || z > box.w + radius) return false
  if (ground.layers.length === 1) return true
  const { data, width, height } = fieldUpload(ground.uniforms.gMask.value).image
  const left = Math.max(0, Math.floor((x - radius) * width / box.z) - 1)
  const right = Math.min(width, Math.ceil((x + radius) * width / box.z) + 1)
  const bottom = Math.max(0, Math.floor((z - radius) * height / box.w) - 1)
  const top = Math.min(height, Math.ceil((z + radius) * height / box.w) + 1)
  for (let l = 0; l < ground.layers.length; l++) {
    if (!supportsShoots(ground.layers[l])) continue
    for (let j = bottom; j < top; j++) {
      for (let i = left; i < right; i++) {
        const k = 4 * (j * width + i)
        if (l > 0 && data[k + l - 1] <= 0) continue
        if (l < ground.layers.length - 1 && data[k + l] === 255) continue
        return true
      }
    }
  }
  return false
}

// World-space sites stay fixed while the instance window follows the camera.
// Select roots by the actual settled joint colour and depth, after blending.
export function jointSprigs(ground, uniforms, header, vertex, n) {
  if (!ground.layers.some(supportsShoots)) return null
  const side = n / 4, spacing = .013
  const geometry = new InstancedBufferGeometry()
  const positions = []
  const indices = []
  for (let i = 0; i < 3; i++) {
    const k = positions.length / 3
    positions.push(-.63,0,i, .63,0,i, -1,.37,i, 1,.37,i, -.69,.74,i, .69,.74,i, 0,1,i)
    indices.push(k,k+1,k+2, k+2,k+1,k+3, k+2,k+3,k+4, k+4,k+3,k+5, k+4,k+5,k+6)
  }
  geometry.setIndex(indices)
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.instanceCount = side * side
  const material = new MeshStandardMaterial({side:DoubleSide,roughness:.92})
  const depth = new MeshDepthMaterial({depthPacking:RGBADepthPacking,side:DoubleSide})
  const mesh = new Mesh(geometry,material)
  mesh.name = 'grounds-joint-sprigs'
  mesh.frustumCulled = false
  mesh.receiveShadow = mesh.castShadow = true
  mesh.customDepthMaterial = depth
  // Bound the entire circular window against the same clip planes used
  // by the vertex shader. Skip both passes before compiling the material
  // if even the most favourable root height cannot reach the viewport.
  const heights = uniforms.dTerrain.value.image.data
  let lo=Infinity, hi=-Infinity
  for(let i=0;i<heights.length;i+=4){
    lo=Math.min(lo,heights[i])
    hi=Math.max(hi,heights[i])
  }
  const viewClip = new Matrix4()
  function windowInView(eye) {
    const m=viewClip.elements
    for(let i=0;i<2;i++) for(let sign=-1;sign<=1;sign+=2){
      const x=m[3]+sign*m[i], y=m[7]+sign*m[4+i], z=m[11]+sign*m[8+i]
      const extent=.48*side*spacing*Math.hypot(x,z)
      const best=x*eye.x+z*eye.z+y*(y>0?hi:lo)+m[15]+sign*m[12+i]+extent
      if(best<-.501) return false
    }
    return true
  }
  const windowCells = new Vector3(0,0,side)
  const blades = `
    const int countSide = ${side};
    const float spacing = ${spacing};
    int columns=int(dCells.z);
    ivec2 site = ivec2(dCells.xy) + ivec2(gl_InstanceID%columns, gl_InstanceID/columns);
    vec4 seed = hash4(site,824u);
    vec2 p = (vec2(site)+seed.xy)*spacing;
    float radius = spacing*float(countSide);
    float distanceToEye = length(p-dEye.xz);
    // Cull before reading the three material levels. A guard around the
    // main view keeps off-screen shadow casters near the frame boundary.
    if(distanceToEye >= .48*radius || any(lessThan(p,gBox.xy)) || any(greaterThanEqual(p,gBox.xy+gBox.zw))){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    float bedY=baseAt(p).x;
    vec4 clip=dViewClip*vec4(p.x,bedY,p.y,1.);
    if(any(greaterThan(abs(clip.xy),vec2(clip.w+.5)))){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    vec3 lod = levelsAt(p,0.);
    vec4 coat = mix(textureLod(dPaint1,p/(4.*SPAN),0.),textureLod(dPaint2,p/(16.*SPAN),0.),lod.y);
    coat = mix(textureLod(dPaint0,p/SPAN,0.),coat,lod.x);
    float sprout = smoothstep(-.003,.018,coat.g-coat.r)*smoothstep(.003,.008,-coat.a);
    sprout *= smoothstep(.015,.048,coat.g-coat.b);
    float herb=smoothstep(.024,.056,coat.g-coat.r)*smoothstep(-.004,.0,coat.a);
    // Keep a few mature rosettes among smaller, narrower shoots.
    herb*=smoothstep(.17,.85,seed.w);
    sprout = max(sprout,herb);
    sprout *= 1.-smoothstep(.32,.48,distanceToEye/radius);
    if(sprout <= 0.){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    float angle = seed.z*6.283 + position.z*2.39;
    vec2 dir = vec2(cos(angle),sin(angle));
    float size = (1.+.42*herb)*sprout*(.009+.021*seed.w)*(.58+.42*fract(seed.y*7.+position.z*.43));
    float bend = position.y*position.y*(.46+.47*seed.x+.27*herb);
    dir = normalize(dir+vec2(-dir.y,dir.x)*(seed.w-.5)*position.y);
    float arch = .37*herb*position.y*(1.-position.y);
    vec2 lateral = dir*size*(.09+bend)+vec2(-dir.y,dir.x)*position.x*sprout*(.00185+herb*.0036*position.y);
    float y = bedY+coat.a-.003+size*(1.34*position.y-.62*bend+arch);
    vec3 transformed = vec3(p.x+lateral.x,y,p.y+lateral.y);
    vGrass = mix(vec3(.045,.043,.012),mix(vec3(.19,.32,.052),vec3(.39,.34,.094),seed.z),(.22+.78*position.y));
    vec3 tint=mix(vec3(.045,.15,.035),vec3(.173,.25,.061),seed.y);
    vGrass=mix(vGrass,tint*(.42+.86*position.y+.22*position.x),herb);
    vBlade=vec2(position.x,position.y);
    vec3 curl=vec3(-dir.x*(1.-position.y),bend+.28,-dir.y*(1.-position.y));
    vCurl=normalize(mat3(modelViewMatrix)*curl);
  `
  function compile(shader) {
    Object.assign(shader.uniforms,uniforms,{gBox:ground.uniforms.gBox,dViewClip:{value:viewClip},dCells:{value:windowCells}})
    shader.vertexShader = header + vertex + HASH_GLSL + '\nuniform mat4 dViewClip; uniform vec3 dCells;\nvarying vec3 vGrass; varying vec2 vBlade; varying vec3 vCurl;\n' +
      shader.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);')
        .replace('#include <begin_vertex>',blades)
    shader.fragmentShader = 'varying vec3 vGrass; varying vec2 vBlade; varying vec3 vCurl;\n'+shader.fragmentShader
      .replace('#include <normal_fragment_begin>','#include <normal_fragment_begin>\n normal=normalize(vCurl);')
      .replace('#include <color_fragment>','#include <color_fragment>\n float midrib=1.-smoothstep(.01,.12+fwidth(vBlade.x),abs(vBlade.x)); diffuseColor.rgb*=vGrass*(1.+.22*midrib*vBlade.y-.23*abs(vBlade.x));')
  }
  material.onBeforeCompile = depth.onBeforeCompile = compile
  material.customProgramCacheKey = depth.customProgramCacheKey = () => 'joint-sprigs-'+side
  ground.group.add(mesh)
  return {
    mesh,
    update(eye, camera) {
      viewClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(ground.group.matrixWorld)
      // Clip whole site rows and columns on the CPU. Boundary cells
      // retain the exact half-open world-space test in the vertex shader.
      const box = ground.uniforms.gBox.value
      const x = Math.floor(eye.x/spacing)-side/2
      const z = Math.floor(eye.z/spacing)-side/2
      const left = Math.max(x, Math.floor(box.x/spacing))
      const bottom = Math.max(z, Math.floor(box.y/spacing))
      const cols = Math.min(x+side, Math.ceil((box.x+box.z)/spacing))-left
      const rows = Math.min(z+side, Math.ceil((box.y+box.w)/spacing))-bottom
      mesh.visible = cols>0 && rows>0 && windowInView(eye) && pavingVisible(ground, eye, side * spacing * .5)
      windowCells.set(left,bottom,Math.max(1,cols))
      geometry.instanceCount = mesh.visible ? cols*rows : 0
    },
    dispose() {
      mesh.removeFromParent()
      geometry.dispose()
      depth.dispose()
      material.dispose()
    },
  }
}
