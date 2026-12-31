// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to insert the native moss finish and shared shoot taper.
// Bound wet leaf reflectance after the tissue and veins have been coloured.
import { BufferAttribute, InstancedInterleavedBuffer, MeshStandardNodeMaterial, WebGPUCoordinateSystem } from 'three/webgpu'
import * as T from 'three/tsl'
import { ownMaterial, ownerOf } from '../ownership.js'
import { preferSun } from '../lighting.js'
import { readRecipe } from './recipe.js'
import { stage } from './graph.js'
import { mossFunctions, packMoss, shadeShoot, taperShoot } from './moss.js'
import { shootState } from '../moss-shoots.js'

// Both recipes declare a float. Three's GL fallback infers an integer shader
// input for a raw byte but binds it with vertexAttribPointer, which fails at
// draw time. WebGPU also lacks scalar unorm8. getX preserves normalization
// for wear and the exact 0/1/2 codes for grit. Shared shapes expand once.
function floatChannel(geometry, name) {
  const channel = geometry.getAttribute(name)
  if (channel?.itemSize !== 1 || !(channel.array instanceof Uint8Array)) return
  const values = new Float32Array(channel.count)
  for (let i = 0; i < values.length; i++) values[i] = channel.getX(i)
  geometry.setAttribute(name, new BufferAttribute(values, 1))
}

export function prepareGeometry(geometry) {
  floatChannel(geometry, 'fragmentKind')
  floatChannel(geometry, 'wearMask')
}

// Ask the existing factories to assemble their *own* statements, without
// expanding Three's shader library. These anchors never go to a renderer.
// Keep the original material private so later cover/quality changes and
// chained hooks (e.g. clay contacts) use the same closures and uniforms.
const vertex = [
  '#include <common>', 'void main() {', '#include <beginnormal_vertex>',
  '#include <begin_vertex>', '#include <project_vertex>', '}',
].join('\n')
const fragment = [
  '#include <common>', 'void main() {', '#include <color_fragment>',
  '#include <alphamap_fragment>', '#include <roughnessmap_fragment>',
  '#include <metalnessmap_fragment>', '#include <normal_fragment_begin>',
  '#include <normal_fragment_maps>', 'groundLights();', '#include <lights_fragment_end>',
  '#include <aomap_fragment>', 'groundOutput();', '#include <opaque_fragment>', '}',
].join('\n')
const anchors = /#include <(?:common|beginnormal_vertex|begin_vertex|project_vertex|color_fragment|alphamap_fragment|roughnessmap_fragment|metalnessmap_fragment|normal_fragment_begin|normal_fragment_maps|lights_fragment_end|aomap_fragment|opaque_fragment)>/g
const frames = new WeakMap()

function collect(source) {
  const shader = { uniforms: {}, vertexShader: vertex, fragmentShader: fragment }
  source.onBeforeCompile(shader)
  packMoss(shader.uniforms)
  // positionWorld already includes displacement, batching and instancing.
  // Never apply the instance matrix a second time to that position.
  let v = shader.vertexShader
    .replace(/\{\s*vec4 q = vec4\(transformed, 1\.\);[^{}]*gWp = \(modelMatrix\*q\).xyz; \}/, '')
    // Floating debris has already applied its instance transform when
    // fitting to the surface. Three supplies the view and projection.
    .replace(/mvPosition=modelViewMatrix\*mvPosition;\s*gl_Position=projectionMatrix\*mvPosition;/, '')
    .replace(anchors, '')
  if (v.includes('vPave = (modelMatrix * pavePoint).xyz;')) {
    v = v.replace('vec4 pavePoint = vec4(transformed, 1.);', '')
      .replace('pavePoint = instanceMatrix * pavePoint;', '')
      .replace('vPave = (modelMatrix * pavePoint).xyz;', '')
  }
  // Declare the fitted position on the outer stack. Writing positionLocal
  // only inside the guards lets Three initialize it again from the raw
  // template before projection. Culled instances keep a zero-area triangle.
  if (v.includes('gl_Position=vec4(2.,2.,2.,1.);')) {
    v = v.replaceAll('gl_Position=vec4(2.,2.,2.,1.);', '')
      .replace('vec3 transformed = vec3(', 'transformed = vec3(')
      .replace('void main() {', 'void main() { vec3 transformed = vec3(0.);')
  }
  const f = shader.fragmentShader.replace(anchors, '')
    .replace('.5+.5*clip.z/clip.w', 'groundDepth(clip)')
  return { uniforms: shader.uniforms, v, f }
}

function parse({ uniforms, v, f }, instanced, sun, single) {
  // The recipe distinguishes no sun, a single sun and a mixed direct
  // light set. Preserve the first directional light for transmission.
  const defines = { NUM_DIR_LIGHTS: !sun ? 0 : single ? 1 : 2 }
  // WebGLProgram defines USE_INSTANCING only in the vertex prefix. The
  // weather fragment still applies its grain and rib highlights to shoots.
  const vs = readRecipe(v, instanced ? { ...defines, USE_INSTANCING: 1 } : defines)
  if (uniforms.gMossBed) defines.NODE_MOSS = 1
  if (uniforms.gMossWindow) defines.LITTER_ATLAS = 1
  const fs = readRecipe(f, defines)
  const body = fs.functions.get('main').body
  const marker = name => body.findIndex(s => s.op === 'execute' && s.target.name === name)
  const lights = marker('groundLights'), output = marker('groundOutput')
  if (lights < 0 || output < lights) throw new Error('GroundsJS nodes: missing material stage')
  return {
    uniforms, vs, fs, localGround: v.includes('gWp = transformed;') || v.includes('vPave = pavePoint.xyz;'),
    surface: body.slice(0, lights),
    lights: body.slice(lights + 1, output), output: body.slice(output + 1),
    matrix: /\binstanceMatrix\b/.test(v) && instanced, depth: f.includes('gl_FragDepth'),
  }
}

export function instanceMatrix(object) {
  if (T.referenceAttribute) return T.referenceAttribute('instanceMatrix', 'mat4')
  // r185 and r186 expose the interleaved buffer form only. The view and
  // its dirty version track the same storage as the InstancedMesh.
  const matrix = object.instanceMatrix
  const view = new InstancedInterleavedBuffer(matrix.array, 16, 1)
  Object.defineProperty(view, 'version', { get: () => matrix.version })
  const columns = [0, 4, 8, 12].map(offset => T.instancedBufferAttribute(view, 'vec4', 16, offset))
  return T.mat4(...columns)
}

export function connections(vs, localGround = false) {
  const varyings = Object.create(null)
  for (const { storage, type, name } of vs.globals) {
    if (storage !== 'varying') continue
    varyings[name] = !localGround && (name === 'gWp' || name === 'vPave') ? T.positionWorld : T.varyingProperty(type, 'ground_' + name)
  }
  return varyings
}

// Shadow overrides in WebGPURenderer accept a position node after the
// standard instance transform. Evaluate the shared caster in object space.
export function casterPosition(source, shoots) {
  const { v, uniforms } = collect(source)
  return T.Fn(builder => {
    const { object } = builder
    const matrix = object.isInstancedMesh ? instanceMatrix(object) : null
    const vs = readRecipe(v, matrix ? { USE_INSTANCING: 1 } : {})
    const position = shoots ? taperShoot(shoots, matrix, T.positionGeometry) : T.positionGeometry
    const program = stage(vs, uniforms, {
      ...connections(vs), transformed: position.toVar(),
      normal: T.normalGeometry, instanceMatrix: matrix,
    }, { texture2D: (tex, uv) => tex.sample(uv).level(T.float(0)) })
    program.run()
    if (program.scope.mvPosition) return program.scope.mvPosition.xyz
    const p = program.scope.transformed
    return matrix ? matrix.mul(T.vec4(p, 1)).xyz : p
  })()
}

function copyInputs(material) {
  const { normal, roughness, metalness, caster } = ownerOf(material)
  const copy = new MeshStandardNodeMaterial().copy(material)
  copy.normalNode = normal
  copy.roughnessNode = roughness
  copy.metalnessNode = metalness
  copy.castShadowPositionNode = caster
  return copy
}

// The tissue atlas shares a draw with bark and pebbles. Only pages 7–12
// are leaf blades. Their material colour is the live water attenuation.
function fallenLeaf(blade, roughness) {
  T.If(blade.greaterThan(6.5).and(blade.lessThan(12.5)), () => {
    // Roll the brightest veins towards the same limit as the membrane.
    // One scale for all three channels preserves the stain and its hue.
    const colour = T.diffuseColor.rgb
    const peak = T.max(colour.r,T.max(colour.g,colour.b))
    const water = T.materialColor.r
    const ceiling = water.mul(.54)
    const excess = T.max(0,peak.sub(water.mul(.33)))
    T.diffuseColor.rgb.mulAssign(ceiling.div(T.max(.001,ceiling.add(excess))))
    // A thin film follows the ribs. It narrows the dry highlight without
    // giving the whole sheet the smooth reflection of open water.
    roughness.assign(T.mix(roughness,.95,.35))
  })
}

class GroundMaterial extends MeshStandardNodeMaterial {
  clone() {
    // Keep the factory uniforms (and the caller's original node inputs),
    // but give the copy its own stack, properties and disposal listener.
    const owner = ownerOf(this), copy = owner.clone()
    if (owner.shoots) shootState.set(copy, owner.shoots)
    return nodeMaterial(copy, copyInputs(this))
  }

  customProgramCacheKey() {
    // Each factory owns distinct uniform references, even for equal recipes.
    return super.customProgramCacheKey() + ':' + this.id + ':' + this.version
  }

  setup(builder) {
    const { statements, recipes, shoots } = ownerOf(this)
    const instanced = !!builder.object.isInstancedMesh
    let sun
    const lights = (shoots || statements.f.includes('NUM_DIR_LIGHTS') || statements.f.includes('directionalLights[')) && builder.lightsNode?.getLights()
    if (lights) for (const light of lights) if (preferSun(light, sun)) sun = light
    const single = sun && lights.every(light => light === sun || light.isAmbientLight || light.isHemisphereLight || light.isLightProbe)
    const key = Number(instanced) + (single ? 4 : sun ? 2 : 0)
    if (!recipes.has(key)) recipes.set(key, parse(statements, instanced, sun, single))
    const recipe = recipes.get(key)
    // Keep the ground and its details in the same camera-relative frame.
    builder.context.modelViewMatrix ??= T.highpModelViewMatrix
    frames.set(builder, { ...recipe, sun, single, shoots, varyings: connections(recipe.vs, recipe.localGround) })
    super.setup(builder)
  }

  setupPosition(builder) {
    const { vs, uniforms, varyings, matrix, shoots } = frames.get(builder)
    const transform = matrix || shoots ? instanceMatrix(builder.object) : null
    if (shoots) T.positionLocal.assign(taperShoot(shoots, transform, T.positionGeometry))
    const program = stage(vs, uniforms, {
      ...varyings, normal: T.normalGeometry, transformed: T.positionLocal,
      uv: builder.geometry.hasAttribute('uv') ? T.attribute('uv', 'vec2') : T.vec2(0),
      instanceMatrix: transform,
      stoneState: builder.geometry.hasAttribute('stoneState') ? T.attribute('stoneState', 'vec2') : T.vec2(0),
    }, { texture2D: (tex, uv) => tex.sample(uv).level(T.float(0)) })
    program.run()
    if (Object.hasOwn(program.scope, 'objectNormal')) T.normalLocal.assign(program.scope.objectNormal)
    if (Object.hasOwn(program.scope, 'transformed')) T.positionLocal.assign(program.scope.transformed)
    // Three applies the full inverse transpose to instanced normals here.
    // The correction for WebGL's orthogonal-column shortcut must stay out.
    const p = super.setupPosition(builder)
    if (program.scope.mvPosition) p.assign(program.scope.mvPosition.xyz)
    return p
  }

  setupDiffuseColor(builder) {
    super.setupDiffuseColor(builder)
    const frame = frames.get(builder)
    const { fs, uniforms, varyings, surface } = frame
    const host = ownerOf(this)
    this.normalNode.assign(T.subBuild(host.normal ?? T.materialNormal, 'NORMAL', 'vec3'))
    this.roughnessNode.assign(host.roughness ?? T.materialRoughness)
    this.metalnessNode.assign(host.metalness ?? T.materialMetalness)
    if (frame.depth && builder.renderer.logarithmicDepthBuffer)
      throw new Error('GroundsJS nodes: ground depth requires a non-logarithmic depth buffer')
    const depth = frame.depth ? T.depth.toVar() : null
    const zeroToOne = builder.renderer.coordinateSystem === WebGPUCoordinateSystem || builder.renderer.reversedDepthBuffer
    let colour = this.vertexColors && builder.geometry.hasAttribute('color') ? T.vertexColor().rgb : T.vec3(1)
    if (builder.object.instanceColor) colour = colour.mul(T.instanceColor)
    const calls = {
      groundDepth: clip => zeroToOne ? clip.z.div(clip.w) : clip.z.div(clip.w).mul(0.5).add(0.5),
    }
    const program = stage(fs, uniforms, {
      ...varyings,
      directionalLights: frame.single ? { element: () => ({ direction: T.lightTargetDirection(frame.sun) }) } : null,
      diffuseColor: T.diffuseColor, normal: this.normalNode, vNormal: T.normalViewGeometry,
      gl_FrontFacing: T.frontFacing,
      vViewPosition: T.positionView.negate(), vColor: colour,
      roughnessFactor: this.roughnessNode, metalnessFactor: this.metalnessNode,
      gl_FragDepth: depth, gl_FragCoord: T.vec4(T.screenCoordinate, T.depth, 1),
    }, calls, builder.renderer.backend.isWebGLBackend)
    if (uniforms.gMossBed) Object.assign(calls, mossFunctions(program.scope, uniforms, builder, frame.sun))
    program.run(surface)
    if (uniforms.litterTissue) fallenLeaf(varyings.vBlade,this.roughnessNode)
    if (frame.shoots)
      frame.fresh = shadeShoot(frame.shoots, T.diffuseColor, this.roughnessNode, builder.renderer.backend.isWebGPUBackend)
    if (depth) T.depth.assign(depth).toStack()
    if (Object.hasOwn(program.scope, 'normal')) this.normalNode.assign(program.scope.normal)
    frame.fragment = program
    // Lighting nodes build lazily, and a scene can have no lights at all.
    // Keep the puddle reflection available to the final colour stage in
    // either case without relying on evaluation order between TSL stacks.
    if (frame.output.length) frame.reflection = T.vec3(0).toVar()
  }

  setupLightingModel(builder) {
    const model = super.setupLightingModel(builder)
    const { fragment, lights, reflection, sun, single, fresh } = frames.get(builder)
    const start = model.start.bind(model)
    model.start = context => {
      start(context)
      if (sun) {
        // Node lights can be sorted by id. Match the chosen light by identity.
        const node = context.lightsNode.getLightNodes(context).find(n => n.light === sun)
        fragment.scope.directionalLights = { element: () => ({
          direction: T.lightTargetDirection(node.light), color: node.baseColorNode ?? node.colorNode,
        }) }
      }
      fragment.scope.reflectedLight = context.context.reflectedLight
      fragment.run(lights)
      if (fresh && single) {
        const light = fragment.scope.directionalLights.element()
        const back = T.max(0,T.dot(this.normalNode,light.direction).negate())
        context.context.reflectedLight.indirectDiffuse.addAssign(
          T.diffuseColor.rgb.mul(T.vec3(.17,.21,.067)).mul(light.color).mul(back).mul(fresh))
      }
      if (reflection) reflection.assign(context.context.reflectedLight.indirectSpecular)
    }
    return model
  }

  setupLighting(builder) {
    const outgoing = super.setupLighting(builder)
    const { fragment, output, reflection } = frames.get(builder)
    if (!output.length) return outgoing
    return T.Fn(() => {
      const colour = outgoing.toVar()
      fragment.scope.outgoingLight = colour
      fragment.scope.reflectedLight = { indirectSpecular: reflection }
      fragment.run(output)
      return colour
    })()
  }
}

export function sourceOf(material) {
  return ownerOf(material)?.source ?? material
}

export function refresh(material) {
  const entry = ownerOf(material)
  if (!entry?.node) return
  entry.statements = collect(entry.source)
  entry.recipes.clear()
  material.needsUpdate = true
}

export function validateHost(host) {
  if (!host?.isMeshStandardMaterial || host.isMeshPhysicalMaterial)
    throw new TypeError('GroundsJS nodes: material must be a standard material')
  if (host.isNodeMaterial && (!host.isMeshStandardNodeMaterial || host.fragmentNode || host.vertexNode))
    throw new TypeError('GroundsJS nodes: expected a MeshStandardNodeMaterial without a custom vertex or fragment stage')
}

const methods = Object.getOwnPropertyNames(GroundMaterial.prototype).filter(key => key !== 'constructor')
const inputs = [...methods, 'normalNode', 'roughnessNode', 'metalnessNode', 'castShadowPositionNode']

export function nodeMaterial(source, host, borrowed = false) {
  if (source.isNodeMaterial) return source
  const existing = ownerOf(source)?.node
  if (existing) return existing
  validateHost(source)
  if (host) validateHost(host)
  if (borrowed && ownerOf(host)) return nodeMaterial(source, copyInputs(host))
  const statements = collect(source)
  const material = host ?? new GroundMaterial().copy(source)
  const owner = ownMaterial(source)
  const shoots = shootState.get(source)
  if (shoots) material.castShadowPositionNode = casterPosition(source, shoots)
  owner.bind(material, borrowed, inputs)
  Object.assign(owner, {
    node: material, statements, shoots, recipes: new Map(), refresh: () => refresh(material),
    normal: material.normalNode, roughness: material.roughnessNode, metalness: material.metalnessNode,
    caster: material.castShadowPositionNode,
  })
  if (host) {
    for (const name of methods) Object.defineProperty(host, name, Object.getOwnPropertyDescriptor(GroundMaterial.prototype, name))
    host.needsUpdate = true
  }
  material.normalNode = T.property('vec3', 'groundNormal')
  material.roughnessNode = T.property('float', 'groundRoughness')
  material.metalnessNode = T.property('float', 'groundMetalness')
  return material
}
