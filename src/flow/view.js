// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { groundLighting } from '../lighting.js'
import { aggregate } from './grain.js'
import { contactMap } from './contact.js'
import { fineChannel } from './channel.js'
import { debrisShape, debrisMaterial, followSurface } from './debris.js'
import * as T from 'three'

const kernel = `
uniform sampler2D state, discharge;
uniform bool channel;
uniform vec4 params;
float flow(vec3 a,vec3 b){
  float drop=dot(a-b,vec3(1));
  float force=9.81*a.x*(drop/params.x-params.y)-params.z/1650.;
  if(force<=0.)return 0.;
  float speed=min(params.x*15.,min(sqrt(2.*force),force*a.x/(3.*params.w+.000001)));
  return min(a.x*.25,min(drop*.24,a.x*speed/(60.*params.x)));
}
void main(){
  ivec2 i=ivec2(gl_FragCoord.xy),end=textureSize(state,0)-1;
  vec4 a=texelFetch(state,i,0);
  if(channel){
    vec2 outflow=texelFetch(discharge,i,0).xy;
    float l=i.x==0?0.:texelFetch(discharge,i-ivec2(1,0),0).x;
    float t=i.y==0?0.:texelFetch(discharge,i-ivec2(0,1),0).y;
    gl_FragColor=vec4(max(0.,a.x+(l-outflow.x+t-outflow.y)/(60.*params.x)),a.yzw);
    return;
  }
  float h=a.x;
  ivec2 d=ivec2(1,0);
  for(int j=0;j<4;j++){
    vec3 b=texelFetch(state,clamp(i+d,ivec2(0),end),0).xyz;
    h+=flow(b,a.xyz)-flow(a.xyz,b);
    d=ivec2(-d.y,d.x);
  }
  gl_FragColor=vec4(max(h,0.),a.yzw);
}`

import { vertex, fragment, reconstruct } from './skin.js'
export function createFlowView(f, renderer, options = f.resolution) {
  const side = options && typeof options === 'object' ? options.side ?? f.resolution : options
  if (!Number.isInteger(side) || side < f.resolution || side > 1024)
    throw new RangeError('Invalid render grid')
  const n = f.resolution,
    group = new T.Group(),
    params = new T.Vector4()
  if (
    !renderer.extensions.has('EXT_color_buffer_float') ||
    !renderer.extensions.has('OES_texture_float_linear')
  )
    throw Error('Float targets and linear sampling required')
  function texture() {
    const t = new T.DataTexture(new Float32Array(n * n * 4), n, n, T.RGBAFormat, T.FloatType)
    t.minFilter = t.magFilter = T.LinearFilter
    t.needsUpdate = true
    return t
  }
  const discharge = texture(),
    state = texture(),
    offsets = texture()
  offsets.image.data = f.offsets
  const target = new T.WebGLRenderTarget(n, n, {
    type: T.FloatType,
    depthBuffer: false,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
  })
  const pass = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: {
        channel: { value: false },
        discharge: { value: discharge },
        state: { value: state },
        params: { value: params },
      },
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: kernel,
    }),
  )
  const camera = new T.Camera()
  pass.frustumCulled = false
  const forcing = texture()
  const fine =
    f.channel && side > n ? fineChannel(f, side, state, forcing, discharge, params, renderer, camera) : null
  let output = target
  const pixels = Math.max(193, side * 2 + 1)
  const skin = new T.WebGLRenderTarget(pixels, pixels, {
    type: T.FloatType,
    depthBuffer: false,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
  })
  const contact = contactMap(f, side)
  const grainMap = aggregate()
  const uniforms = {
    aggregateMap: { value: grainMap },
    contact: { value: contact.map },
    skin: { value: skin.texture },
    pixels: { value: pixels },
    extent: { value: f.size },
    elapsed: { value: 0 },
    ...T.UniformsUtils.clone(T.UniformsLib.lights),
    spacing: { value: f.size / (pixels - 1) },
    field: { value: state },
    offsets: { value: offsets },
    phase: { value: (Math.max(0, f.stats.ticks - 1) % 72) / 72 },
  }
  const light = groundLighting(group, uniforms, options?.light, new T.Vector3(.93, .72, -.48),
    [1.12, 1.05, .95], [.58, .65, .79])
  const surfacePass = new T.Mesh(
    pass.geometry,
    new T.ShaderMaterial({
      defines: f.channel ? { CHANNEL: 1 } : {},
      uniforms,
      vertexShader: pass.material.vertexShader,
      fragmentShader: reconstruct,
    }),
  )
  surfacePass.frustumCulled = false
  let rendered = -1, stale = false, lastInput, lastFaces
  // A restored context returns empty targets. The last solver inputs are still
  // on the CPU; the fine grid restarts from the coarse liquid they describe.
  const restored = () => { stale = true }
  renderer.domElement?.addEventListener?.('webglcontextrestored', restored)
  function recover() {
    stale = false
    rendered = -1
    if (!lastInput) return
    if (fine) {
      // Seed the fine grid from the liquid as it is now, not as it began.
      state.image.data = lastInput
      state.needsUpdate = true
      fine.reset()
      output = target
    }
    solve(lastInput, lastFaces)
  }
  // Keep the PCF sample pattern stationary. Per-pixel rotations in the
  // stock shadow chunk otherwise show up as a screen-door on wet slopes.
  const shadowFilter = T.ShaderChunk.shadowmap_pars_fragment.replaceAll(
    /interleavedGradientNoise\(\s*gl_FragCoord\.xy\s*\)/g,
    '0.37',
  )
  // Bound display geometry independently of the simulation and skin textures.
  const segments = Math.min(1024, 4 * side)
  const mesh = new T.Mesh(
    new T.PlaneGeometry(f.size, f.size, segments, segments),
    new T.ShaderMaterial({
      lights: true,
      defines: light.defines,
      uniforms,
      vertexShader: vertex,
      fragmentShader: fragment.replace('#include <shadowmap_pars_fragment>', () => shadowFilter),
    }),
  )
  mesh.onBeforeRender = light.prepare
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  group.add(mesh)
  const kinds = ['branch', 'trunk', 'stone', 'twig'],
    dummy = new T.Object3D(),
    color = new T.Color()
  const parts = kinds.map((kind, k) => {
    const m = new T.InstancedMesh(debrisShape(kind), debrisMaterial(kind), f.capacity)
    if (k !== 2) followSurface(m, uniforms.skin, f.size, kind)
    m.castShadow = k !== 3
    m.receiveShadow = true
    m.count = 0
    m.frustumCulled = false
    group.add(m)
    return m
  })
  const roll = new Float32Array(f.capacity * 2)
  for (let i = 0; i < f.capacity; i++) {
    roll[2 * i] = Math.cos(i * 2.39996)
    roll[2 * i + 1] = Math.sin(i * 2.39996)
  }
  const rocks = [0xbfb5a4, 0xe0d5be, 0xb8b3ab, 0xcac0b1, 0xd4c3a9]
  const wood = [0x968573, 0x746558, 0x625448, 0x514535, 0xa69882]
  const coat = new T.Color(0x49392c)
  const palette = [...rocks, ...wood].map((hex) => new T.Color(hex))
  // Small clasts ride a deterministic subset of the cheap tracers.
  const clasts = new T.InstancedMesh(
    debrisShape('stone', 1),
    debrisMaterial('stone'),
    Math.ceil(f.capacity / 9),
  )
  followSurface(clasts, uniforms.skin, f.size, 'clast')
  clasts.frustumCulled = false
  clasts.receiveShadow = true
  group.add(clasts)
  function update() {
    light.orient()
    if (stale) recover()
    if (rendered !== f.stats.ticks) {
      rendered = f.stats.ticks
      uniforms.elapsed.value = rendered / 60
      const old = renderer.getRenderTarget()
      renderer.setRenderTarget(skin)
      renderer.render(surfacePass, camera)
      renderer.setRenderTarget(old)
    }
    contact.draw(renderer, camera)
    clasts.count = 0
    for (let j = 0; j < 4; j++) parts[j].count = 0
    for (let j = 0; j < f.bodies.length; j++) {
      const b = f.bodies[j],
        k = kinds.indexOf(b.kind),
        m = parts[k]
      if (k === 3 && j % 9 === 0 && f.depth[f.index(b.x, b.z)] > 0.09) {
        const r = 0.045 + 0.012 * (j % 8)
        dummy.position.set(b.x, b.y - b.stack - r * 0.35, b.z)
        dummy.rotation.set(0, -b.angle, b.pitch)
        dummy.scale.set(r * 1.25, r * 0.9, r)
        dummy.updateMatrix()
        clasts.setMatrixAt(clasts.count, dummy.matrix)
        clasts.setColorAt(clasts.count++, color.setHex(j % 2 ? 0x695343 : 0x584232))
      }
      if (k === 3) {
        // Reuse the contact axes. The shader fits twig pitch to the
        // surface, so only horizontal yaw and fixed roll are needed.
        const c = contact.axes.getZ(j),
          s = contact.axes.getW(j)
        const u = roll[j * 2] * b.radius,
          v = roll[j * 2 + 1] * b.radius
        dummy.matrix.set(
          c * b.length,
          -s * v,
          -s * u,
          b.x,
          0,
          u,
          -v,
          b.y,
          s * b.length,
          c * v,
          c * u,
          b.z,
          0,
          0,
          0,
          1,
        )
      } else {
        dummy.position.set(b.x, b.y + (k === 2 ? 0.095 * b.radius : 0), b.z)
        dummy.rotation.set(
          k === 2 ? 0 : j * 2.39996,
          -b.angle,
          Math.max(-0.55, Math.min(0.55, b.pitch || 0)),
          'YZX',
        )
        dummy.scale.set(b.length, b.radius, k === 2 ? b.radius * (0.66 + 0.055 * (j % 6)) : b.radius)
        dummy.updateMatrix()
      }
      if (k !== 2) m.geometry.attributes.support.setXYZ(m.count, b.stack, b.held ? 1 : 0, b.dirt)
      m.setMatrixAt(m.count, dummy.matrix)
      color
        .copy(palette[(k === 2 ? 0 : 5) + (j % 5)])
        .lerp(coat, b.dirt * (k === 2 ? 0.35 : 0.4))
        .multiplyScalar(k === 2 ? 1 - 0.19 * b.dirt : (1 - 0.18 * b.dirt) * (0.65 + 0.07 * (j % 9)))
      m.setColorAt(m.count++, color)
    }
    clasts.instanceMatrix.needsUpdate = true
    if (clasts.instanceColor) clasts.instanceColor.needsUpdate = true
    for (let j = 0; j < 4; j++) {
      const m = parts[j]
      if (j !== 2) m.geometry.attributes.support.needsUpdate = true
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
  }
  function solve(input, faces) {
    lastInput = input
    lastFaces = faces
    if (faces && (!fine || output === target)) {
      pass.material.uniforms.channel.value = true
      discharge.image.data = faces
      discharge.needsUpdate = true
    }
    const s = f.settings,
      t = f.stats.ticks % 72
    params.set(f.cell, s.friction, s.yieldStress, s.viscosity)
    const old = renderer.getRenderTarget()
    if (fine) output = fine.step(input)
    else {
      state.image.data = input
      state.needsUpdate = true
      renderer.setRenderTarget(target)
      renderer.render(pass, camera)
    }
    renderer.setRenderTarget(old)

    uniforms.field.value = output.texture
    uniforms.phase.value = t / 72
    offsets.needsUpdate = true
  }
  for (let i = 0; i < f.depth.length; i++) {
    state.image.data[i * 4] = f.depth[i]
    state.image.data[i * 4 + 1] = f.ground[i]
    state.image.data[i * 4 + 2] = f.block[i]
    state.image.data[i * 4 + 3] = f.wet[i]
  }
  forcing.image.data = state.image.data
  const unbind = f.bindPass(solve)
  update()
  function dispose() {
    unbind()
    renderer.domElement?.removeEventListener?.('webglcontextrestored', restored)
    group.removeFromParent()
    for (const m of [...parts, clasts, mesh, pass]) {
      m.geometry.dispose()
      m.customDepthMaterial?.dispose()
      m.material.dispose()
      m.dispose?.()
    }
    grainMap.dispose()
    skin.dispose()
    surfacePass.material.dispose()
    contact.dispose()
    target.dispose()
    fine?.dispose()
    forcing.dispose()
    discharge.dispose()
    state.dispose()
    offsets.dispose()
  }
  return {
    group,
    update,
    dispose,
    surfaceMap: skin.texture,
    get target() {
      return output
    },
  }
}
