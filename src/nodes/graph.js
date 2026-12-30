// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to share immutable literals and avoid expanding repeated sampling functions.
// Instantiate a recipe on the current TSL stack. Only the called functions
// and enabled branches contribute nodes. Surface is a set of independently
// addressable TSL locals so out/inout work across both backends.
import * as T from 'three/tsl'
import { ConstNode } from 'three/webgpu'

const binary = {
  '+': T.add, '-': T.sub, '*': T.mul, '/': T.div, '%': T.mod,
  '<': T.lessThan, '<=': T.lessThanEqual, '>': T.greaterThan, '>=': T.greaterThanEqual,
  '==': T.equal, '!=': T.notEqual, '&&': T.and, '||': T.or,
  '^': T.bitXor, '|': T.bitOr, '&': T.bitAnd, '>>': T.shiftRight, '<<': T.shiftLeft,
}

const operations = {
  ...Object.fromEntries((
    'bool float int uint vec2 vec3 vec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 mat2 mat3 mat4 ' +
    'abs acos asin atan ceil clamp cos cross dFdx dFdy distance dot exp exp2 floor fract fwidth ' +
    'inverse length log log2 max min mix normalize pow reflect refract round sign sin sqrt step tan tanh ' +
    'transpose uintBitsToFloat any all lessThan greaterThan greaterThanEqual lessThanEqual'
  ).split(' ').map(name => [name, T[name]])),
  inversesqrt: T.inverseSqrt,
  mat2: (...args) => {
    if (args.length !== 3) return T.mat2(...args)
    // The pair of components may occur in any of the three positions.
    const components = T.vec4(...args)
    return T.mat2(components.xy, components.zw)
  },
  // GLSL mod uses floor division, including at negative world coordinates.
  mod: (x, y) => x.sub(y.mul(x.div(y).floor())),
  // Some original masks have descending edges. Define the same cubic for
  // both directions instead of depending on undefined smoothstep behaviour.
  smoothstep: (lo, hi, x) => {
    const t = x.sub(lo).div(hi.sub(lo)).clamp(0, 1)
    return t.mul(t).mul(T.float(3).sub(t.mul(2)))
  },
  inverseTransformDirection: (normal, view) => T.vec4(normal, 0).mul(view).xyz.normalize(),
  textureSize: (tex, level) => T.ivec2(T.textureSize(tex, level)),
  textureGrad: (tex, uv, dx, dy) => tex.sample(uv).grad(dx, dy),
  textureLod: (tex, uv, level) => tex.sample(uv).level(level),
  texture2D: (tex, uv) => tex.sample(uv),
  texture: (tex, uv) => tex.sample(uv),
  texelFetch: (tex, uv, level) => {
    if ((level.value ?? level.node?.value) !== 0) error('only base-level texelFetch is supported')
    return tex.load(uv)
  },
}

function error(detail) {
  throw new Error('GroundsJS nodes: ' + detail)
}

// T.float() and friends create assignable locals in r187. Numeric tokens
// are immutable. Intern them within one stage without adding stack entries.
function literal(text) {
  const type = text.endsWith('u') ? 'uint' : /[.eE]/.test(text) ? 'float' : 'int'
  const value = Number(type === 'uint' ? text.slice(0, -1) : text)
  return T.nodeObject(new ConstNode(value, type))
}

function input({ type, name, count }, uniforms) {
  const ref = uniforms[name]
  if (ref?.value == null) return null // Optional maps may be declared but never read.
  // Basin bounds already occupy consecutive, std140-aligned vec4 slots.
  // Scalar waterlines and the furrow bit table need TSL's array padding.
  if (count && type === 'vec4' && ref.value instanceof Float32Array)
    return T.buffer(ref.value, type, count)
  if (count) return T.uniformArray(ref.value, type)
  if (type.endsWith('sampler2D')) {
    // Sample nodes refer back to this base. Keep the actual texture live
    // across a blur or ping-pong pass without rebuilding the graph.
    // An explicit UV also prevents r185–187 applying the material's
    // automatic UV transform to coordinates the recipe supplies itself.
    const texture = T.texture(ref.value, T.vec2(0))
    Object.defineProperty(texture, 'value', { get: () => ref.value })
    return texture
  }
  return T.uniform(ref.value, ref.value.isColor ? 'color' : type).onObjectUpdate(() => ref.value)
}

function assign(target, value) {
  if (target.isNode) target.assign(value)
  else for (const key of Object.keys(target)) target[key].assign(value[key])
}

function triplet(loop) {
  return loop?.op === 'for' && loop.start.sign === '-' && loop.start.a.value === '1' &&
    ((loop.condition === '<=' && loop.end.value === '1') || (loop.condition === '<' && loop.end.value === '2'))
}

function hasBreak(body) {
  return body.some(s => s.op === 'break' || (s.op === 'block' && hasBreak(s.body)) ||
    (s.op === 'if' && (hasBreak(s.yes) || hasBreak(s.no))))
}

// Emit each of these read-only helpers once per stage. Keep the function
// nodes local to that stage so texture bindings and uniforms stay live on
// the correct material, including when two grounds use identical recipes.
const shared = new Set([
  'hash4', 'gBox2', 'fieldNoise', 'fieldLumps', 'speck', 'grainAt', 'rootGrain', 'noise', 'hash',
  'cobblesDepth', 'sandDepth', 'gHeight', 'gTex',
])
// Names like ring and grit may also occur in custom surface expressions.
// Only lift them in the passes that supply the corresponding maps.
const depthReads = new Set(['ring', 'levelsAt', 'heightAt', 'displaced'])
const bedReads = new Set(['fineAt', 'nearHeight', 'outerHeight', 'distant', 'occluder'])
const gradients = ['gDx', 'gDy'].map(name => ({ name, type: 'vec2', mode: 'in' }))

export function stage(recipe, uniforms, bindings, calls = {}, webgl = false) {
  const globals = Object.assign(Object.create(null), {
    true: T.bool(true), false: T.bool(false),
    cameraPosition: T.cameraPosition, viewMatrix: T.cameraViewMatrix,
    projectionMatrix: T.cameraProjectionMatrix, modelMatrix: T.modelWorldMatrix,
    modelViewMatrix: T.modelViewMatrix, normalMatrix: T.modelNormalMatrix,
    position: T.positionGeometry, uv: T.attribute('uv', 'vec2'), gl_InstanceID: T.int(T.instanceIndex),
    gl_VertexID: T.int(T.vertexIndex),
  }, bindings)
  const { functions, fields } = recipe
  const helpers = new Map()
  // A custom helper may share a name with a built-in one. Only lift it
  // if all its dependencies are available outside the stage's main().
  const stageNames = new Set(['position', 'uv', 'gl_InstanceID', 'gl_VertexID', ...Object.keys(bindings)])
  for (const decl of recipe.globals) if (decl.storage !== 'uniform') stageNames.add(decl.name)
  const localReads = new Map()
  function readsLocal(name) {
    if (localReads.has(name)) return localReads.get(name)
    const fn = functions.get(name)
    function reads(node) {
      if (!node || typeof node !== 'object') return false
      if (node.op === 'name') {
        if (name === 'gTex' && (node.name === 'gDx' || node.name === 'gDy')) return false
        return stageNames.has(node.name) && !fn.parameters.some(p => p.name === node.name)
      }
      if (node.op === 'call' && (node.name === 'gTex' || (functions.has(node.name) && readsLocal(node.name)))) return true
      for (const key in node) if (reads(node[key])) return true
      return false
    }
    const result = reads(fn.body)
    localReads.set(name, result)
    return result
  }
  const constants = new Map()
  let loopIndex = 0
  const scoped = webgl && !!T.VarNode?.prototype.setAssignable
  let siteLoop = false

  function local(type, value) {
    if (type === 'Surface') {
      const result = Object.create(null)
      for (const [field, t] of fields) result[field] = local(t, value?.[field])
      return result
    }
    const make = operations[type]
    if (!make) error('unsupported local type ' + type)
    if (siteLoop) {
      // ANGLE/D3D11 can reuse stale values when TSL puts per-site
      // temporaries outside a nested loop. Force a declaration in the
      // current block and capture the value before any other assignments.
      const variable = make(0).toVar().setAssignable(true)
      variable.assign(make(value ?? 0))
      return variable
    }
    return make(value ?? 0).toVar()
  }

  function call(name, args) {
    if (name === 'Surface') return Object.fromEntries([...fields.keys()].map((key, i) => [key, args[i]]))
    const fn = functions.get(name)
    if (!fn) {
      const op = Object.hasOwn(calls, name) ? calls[name] : Object.hasOwn(operations, name) && operations[name]
      if (!op) error('unsupported shader function ' + name)
      return op(...args)
    }
    if (args.length !== fn.parameters.length) error('invalid arguments for ' + name)
    const reusable = shared.has(name) || (uniforms.dPaint0 && depthReads.has(name)) ||
      (uniforms.bed && bedReads.has(name)) || (uniforms.aggregateMap && name === 'grit')
    if (reusable && fn.parameters.every(p => p.mode === 'in') && !readsLocal(name)) {
      // gTex reads the current layer's rotated gradients, which are locals
      // in the caller. Pass their values explicitly across the function boundary.
      if (name === 'gTex') args.push(globals.gDx, globals.gDy)
      if (!helpers.has(name)) {
        const body = name === 'gTex' ? { ...fn, parameters: fn.parameters.concat(gradients) } : fn
        const inputs = body.parameters.map(({ name, type }) => ({ name, type }))
        helpers.set(name, T.Fn(params => invoke(body, inputs.map(p => params[p.name]))).setLayout({
          name: 'grounds_' + name, type: fn.type, inputs,
        }))
      }
      return helpers.get(name)(...args)
    }
    return invoke(fn, args)
  }

  function invoke(fn, args) {
    const scope = Object.create(globals)
    fn.parameters.forEach(({ name, type, mode }, i) => {
      // GLSL passes ordinary arguments by value, even mutable coordinates.
      scope[name] = mode !== 'in' || type.endsWith('sampler2D') ? args[i] : local(type, args[i])
    })
    const result = fn.type === 'void' ? null : local(fn.type)
    run(fn.body, scope, result)
    return result
  }

  function evaluate(e, scope) {
    const get = item => evaluate(item, scope)
    switch (e.op) {
      case 'number':
        if (!constants.has(e.value)) constants.set(e.value, literal(e.value))
        return constants.get(e.value)
      case 'name': return scope[e.name] ?? error('unbound input ' + e.name)
      case 'member': {
        const object = get(e.a)
        if (object.isNode && !/^(?:[xyzw]{1,4}|[rgba]{1,4})$/.test(e.field)) error('unsupported component ' + e.field)
        return object[e.field] ?? error('missing field ' + e.field)
      }
      case 'index': return get(e.a).element(get(e.index))
      case 'call': return call(e.name, e.args.map(get))
      case 'unary': {
        const a = get(e.a)
        return e.sign === '!' ? T.not(a) : e.sign === '-' ? T.negate(a) : a
      }
      case 'select': return T.select(get(e.a), get(e.yes), get(e.no))
      default: return binary[e.op](get(e.a), get(e.b))
    }
  }

  function declare(names, scope) {
    for (const decl of names) {
      const { name, type, storage, value } = decl
      if (storage === 'uniform') scope[name] ??= input(decl, uniforms)
      else if (storage === 'attribute') scope[name] ??= T.attribute(name, type)
      else if (storage === 'varying' || storage === 'out') {
        if (!scope[name]) error('missing stage connection ' + name)
      } else scope[name] = local(type, value ? evaluate(value, scope) : null)
    }
  }

  function run(list, scope, result) {
    const get = e => evaluate(e, scope)
    const branch = body => { run(body, Object.create(scope), result) }
    for (let i = 0; i < list.length; i++) {
      const s = list[i]
      switch (s.op) {
        case 'empty': break
        case 'declare': declare(s.names, scope); break
        case 'block': branch(s.body); break
        case 'execute': get(s.target); break
        case 'assign': {
          const target = get(s.target), value = get(s.value)
          assign(target, s.assign === '=' ? value : binary[s.assign[0]](target, value))
          break
        }
        case 'if': {
          // A guard return belongs to the inlined helper, never to the
          // fragment function. Move its continuation to the opposite arm.
          const early = s.yes.at(-1)?.op === 'return'
          const test = T.If(get(s.test), () => branch(s.yes))
          if (early) {
            const rest = list.slice(i + 1)
            test.Else(() => { branch(s.no); branch(rest) })
            return
          }
          if (s.no.length) test.Else(() => branch(s.no))
          break
        }
        case 'for': {
          const name = 'groundLoop' + loopIndex++
          // r185–186 lack block-local variables. Visit the same nine
          // neighbours in order, unless a break needs the inner loop.
          const inner = s.body[0]
          if (webgl && !scoped && triplet(s) && s.body.length === 1 && triplet(inner) && !hasBreak(inner.body)) {
            T.Loop({ name, type: 'int', start: 0, end: 9 }, vars => {
              const frame = Object.create(scope)
              frame[s.name] = vars[name].div(T.int(3)).sub(T.int(1))
              frame[inner.name] = vars[name].mod(T.int(3)).sub(T.int(1))
              run(inner.body, frame, result)
            })
            break
          }
          T.Loop({ name, type: 'int', start: get(s.start), end: get(s.end), condition: s.condition }, vars => {
            const frame = Object.create(scope)
            frame[s.name] = vars[name]
            const previous = siteLoop
            siteLoop = scoped && triplet(s)
            run(s.body, frame, result)
            siteLoop = previous
          })
          break
        }
        case 'break': T.Break(); break
        case 'continue': T.Continue(); break
        case 'discard': T.Discard(); break
        case 'return':
          if (s.value) assign(result, get(s.value))
          return
        default: error('unsupported statement ' + s.op)
      }
    }
  }

  declare(recipe.globals, globals)
  const scope = Object.create(globals)
  return {
    scope,
    run(body = functions.get('main').body) { run(body, scope, null) },
  }
}
