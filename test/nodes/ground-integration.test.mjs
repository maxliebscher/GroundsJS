// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { DirectionalLight, InstancedInterleavedBuffer, PointLight, REVISION, Matrix3, Matrix4, PerspectiveCamera, ShaderLib, Vector3 } from 'three'
import { fragment as reactive } from '../../src/reactive/shaders.js'
import { fragment as flow } from '../../src/flow/skin.js'
import * as gl from 'groundsjs'
import * as nodes from 'groundsjs/nodes'
import { build, maps } from './build.mjs'
import { createBlades } from '../../src/blades.js'
import { contactMap } from '../../src/depth/contacts.js'
import { gravelContact } from '../../src/litter/gravel-contact.js'
import { scatterSky } from '../../src/depth/horizon.js'

function program(material, renderer) {
  const shader = { ...ShaderLib.standard, uniforms: {} }
  material.onBeforeCompile(shader, renderer)
  return shader
}

test('moss follows relief in bed metres in colour and shadow even when sharing a litter material', () => {
  const opts = { size:[1,1], layers:['slabs'], centre:[3,3],
    weather:{ moss:1, age:1, moisture:1, shade:1, litter:1 } }
  for (const api of [gl,nodes]) {
    const g = api.createSurfaces(opts), depth = api.createGroundDepth(g,{ quality:'low' })
    try {
      const shoot = g.group.getObjectByName('grounds-moss')
      const leaf = g.group.getObjectByName('grounds-litter')
      assert.equal(leaf.material,shoot.material)
      assert.ok(shoot.instanceMatrix.array[12] > 2)
      if (api === gl) {
        for (const material of [shoot.material,shoot.customDepthMaterial]) {
          const code = program(material).vertexShader
          assert.match(code, /#ifdef USE_INSTANCING\s+vec2 anchor=instanceMatrix\[3\].xz/)
          assert.match(code, /inverse\(mat3\(instanceMatrix\)\)/)
          assert.match(code, /#else\s+vec2 anchor=position.xz/)
        }
      } else {
        for (const backend of ['webgl','webgpu']) {
          const { vertex } = build(shoot,backend)
          assert.match(vertex, /inverse/i)
          assert.match(vertex, /\[ 3 \].xz/)
          assert.ok(build(leaf,backend).vertex.includes('position'))
        }
      }
    } finally { depth.dispose(); g.dispose() }
  }
})

test('relief footprints and skylight are independent of the last visible prefix', () => {
  const g=gl.createSurfaces({ layers:['tilth'],size:[1,1],quality:'high' })
  const box=g.uniforms.gBox.value
  const mesh=g.group.getObjectByName('grounds-clods').children.find(m=>m.count>0)
  const sky=()=>{
    const image={width:23,height:23,data:new Float32Array(23*23*4).fill(1)}
    scatterSky(image,box,mesh)
    return image.data
  }
  let full, culled
  try {
    full=contactMap(g)
    const light=sky()
    assert.ok(full.image.data.some(Boolean) && light.some(v=>v<1))
    mesh.count=0
    culled=contactMap(g)
    assert.ok(culled)
    assert.deepEqual(culled.image.data,full.image.data)
    assert.deepEqual(sky(),light)
    assert.equal(mesh.count,0)
  } finally { full?.dispose(); culled?.dispose(); g.dispose() }
})

test('evicting a blade tile cannot invalidate buffers of another tile', () => {
  const blades=createBlades({at:()=>0,turf:()=>1,normal:()=>[0,1,0],size:[6,6],
    centre:[0,0],range:6,density:4,uniforms:{}})
  try {
    blades.update(new PerspectiveCamera())
    const [a,b]=blades.group.children
    for (const attr of ['position','normal']) {
      assert.notEqual(a.geometry.attributes[attr],b.geometry.attributes[attr])
      assert.deepEqual(a.geometry.attributes[attr].array,b.geometry.attributes[attr].array)
    }
    assert.notEqual(a.geometry.index,b.geometry.index)
  } finally { blades.dispose() }
})

test('both entries export the documented procedural relief helper', () => {
  assert.equal(typeof gl.reliefGLSL,'function')
  assert.equal(nodes.reliefGLSL,gl.reliefGLSL)
  const shader=gl.reliefGLSL('inlay',{relief:.012,feature:.21,mean:.004})
  assert.match(shader,/void inlayRelief\(/)
  assert.match(shader,/inlayDepth\(/)
  assert.doesNotMatch(shader,/NaN|Infinity/)
})

for (const name of ['leafMud','meadowTrack']) test('roots reuse the ground contact field on '+name, () => {
  const opts={ ...gl.groundPresets[name],size:[2,2],bedType:'roots',density:0 }
  const g=gl.createLitter(opts)
  try {
    const s=program(g.mesh.material)
    assert.equal(s.fragmentShader.match(/uniform sampler2D gritContact;/g)?.length,1)
    assert.equal(s.fragmentShader.match(/float shadeUnderGrit=/g)?.length,1)
    assert.ok(s.uniforms.gritContact.value.image.data.some(Boolean))
    assert.equal(s.uniforms.gritSpan.value,2)
  } finally { g.dispose() }
  const n=nodes.createLitter(opts)
  try {
    for(const backend of ['webgl','webgpu']) assert.ok(build(n.mesh,backend).fragment)
  } finally { n.dispose() }
})

test('classic relief selects the reverse depth range and rejects logarithmic rendering', () => {
  const g=gl.createSurfaces({size:[1,1],layers:['slabs']})
  const depth=gl.createGroundDepth(g,{quality:'low'})
  try {
    const log={capabilities:{logarithmicDepthBuffer:true}}
    assert.throws(()=>program(g.mesh.material,log),/non-logarithmic/)
    assert.throws(()=>depth.prepare(log),/non-logarithmic/)
    const shader=program(g.mesh.material).fragmentShader
    assert.match(shader,/#ifdef USE_REVERSED_DEPTH_BUFFER\s+gl_FragDepth=clip.z\/clip.w;/)
    assert.match(shader,/#else\s+gl_FragDepth=.5\+.5\*clip.z\/clip.w;/)
    depth.setEnabled(false)
    assert.doesNotThrow(()=>program(g.mesh.material,log))
  } finally { depth.dispose(); g.dispose() }
})

test('sheared litter uses exactly one inverse transpose on each renderer', () => {
  const options={ size:[.5,.5], layers:['slabs'], bedType:'autumn', species:['beech'],
    deposit:()=>1, grounds:gl.createGrounds({height:(x,z)=>.56*x-.31*z}) }
  const a=gl.createLitter(options), b=nodes.createLitter(options)
  try {
    const mesh=g=>g.group.children.find(m=>m.isLOD).children[0]
    const m=new Matrix4()
    mesh(a).getMatrixAt(0,m)
    const nodeMatrix=new Matrix4()
    mesh(b).getMatrixAt(0,nodeMatrix)
    assert.ok(nodeMatrix.equals(m))
    const e=m.elements
    const sx=Math.hypot(e[0],e[2]),sy=e[5],sz=Math.hypot(e[8],e[10])
    const l=e[1]/sx,r=e[9]/sz
    assert.ok(Math.abs(l)+Math.abs(r)>.2)
    // Apply the classic correction followed by the built-in division
    // by squared column lengths. Compare to the node transform directly.
    const normal=new Matrix3().getNormalMatrix(m)
    for (const n of [new Vector3(0,1,0), new Vector3(.31,.9,-.47)]) {
      const ny=n.y/sy,nx=n.x/sx-l*ny,nz=n.z/sz-r*ny
      const input=new Vector3(sx*(1+l*l)*nx,sy*(ny-l*nx-r*nz),sz*(1+r*r)*nz)
      const column=new Vector3()
      for (let i=0;i<3;i++) {
        input.setComponent(i,input.getComponent(i)/column.setFromMatrixColumn(m,i).lengthSq())
      }
      const classic=input.transformDirection(m)
      assert.ok(classic.distanceTo(n.applyNormalMatrix(normal))<1e-6)
    }
    const shader=program(mesh(a).material).vertexShader
    assert.match(shader,/objectNormal=vec3\(sx\*\(1\.\+l\*l\)/)
    for (const backend of ['webgl','webgpu']) {
      const {vertex}=build(mesh(b),backend)
      assert.equal(vertex.match(/normalLocal = normalize\(.*transpose\(\s*(?:tsl_)?inverse.*\* normalLocal/g)?.length, 1)
    }
  } finally { a.dispose(); b.dispose() }
})

test('reactive fog follows the built-in output order and signed readback exits first', () => {
  const order=s=>s.match(/#include <(?:tonemapping_fragment|colorspace_fragment|fog_fragment)>/g)
  assert.deepEqual(order(reactive),order(ShaderLib.standard.fragmentShader))
  assert.ok(reactive.indexOf('debugView == 5')<reactive.indexOf('#include <tonemapping_fragment>'))
})

test('seams and screw heads keep a finite filter width on a vertical face', () => {
  for (const surface of ['slabs','treadPlate']) {
    const g=gl.createSurfaceMaterial({ layers:[{surface,scale:3}],upOnly:false })
    try {
      const code=program(g.material).fragmentShader
      assert.match(code,/fp = max\(1e-7, min\(max\(fx, fy\)/)
      assert.match(code,/gFp = max\(1e-7, fp\/frame.z\)/)
    } finally { g.dispose() }
  }
})

test('collapsed derivative pairs have a finite upright fallback on soil and moss', () => {
  for (const surface of ['slabs','hotEarth','desert','ironMud','volcanic','washedSilt']) {
    const g=gl.createSurfaceMaterial({size:[.2,.2], layers:[surface], weather:{growth:'carpet',moss:1}})
    try {
      const code=program(g.material).fragmentShader
      assert.doesNotMatch(code,/normalize\(cross\((?:dFdx\(gWp\)|du,dv|facetDx,facetDy|dx,dy)/)
      assert.match(code,/n.y=max\(n.y,1e-15\)/)
      assert.ok(code.includes('gFace('))
    } finally { g.dispose() }
  }
})

test('opposing light and view directions yield a zero half vector', () => {
  for (const shader of [reactive,flow]) {
    assert.doesNotMatch(shader,/normalize\((groundSun|L)\s*\+\s*(eye|V)\)/)
    assert.match(shader,/h\s*\*\s*inversesqrt\(max\(dot\(h,h\),1e-12\)\)/)
  }
})

test('furrow colour and normals follow the base finish even with zero balk width', () => {
  for (const api of [gl,nodes]) for (const create of [api.createSurfaces, api.createGround]) {
    const textures=maps()
    const g=create({ size:[.35,.35],layers:['slabs'],textures,quality:'low' })
    try {
      api.ploughMaterial(g.mesh.material,{balk:0,amount:2})
      if(api===gl) {
        const {fragmentShader:s,uniforms}=program(g.mesh.material)
        const paint=s.indexOf('diffuseColor.rgb = mix(diffuseColor.rgb, earth')
        const base=s.indexOf(create===gl.createGround?'diffuseColor.rgb = col':'diffuseColor.rgb = s.colour')
        assert.ok(base>0 && paint>base)
        assert.ok(s.indexOf('normal = normalize(normal -')>paint)
        assert.equal(uniforms.fieldAmount.value,1)
        assert.match(s,/if \(fieldStrip.w > 0\.\) fieldOn \*= smoothstep/)
      } else {
        for(const backend of ['webgl','webgpu']) assert.match(build(g.mesh,backend).fragment,/grounds_fieldNoise/)
      }
    } finally { g.dispose(); for (const t of Object.values(textures)) t.dispose() }
  }
})

test('ordinary snow publishes new crystal ranges before r185 uploads its private instance view', () => {
  const g = nodes.createSurfaces({ size: [.76, .54], quality: 'high', layers: ['snow'] })
  try {
    const camera = new PerspectiveCamera()
    camera.position.set(0, .21, 0)
    g.update(camera)
    const meshes = g.group.getObjectByName('grounds-crystals').children
    for (const mesh of meshes) {
      const { builder } = build(mesh)
      const source = mesh.instanceMatrix
      assert.ok(source.updateRanges.length > 0)
      assert.equal(mesh.material, meshes[0].material)
      if (REVISION !== '185') {
        assert.equal(Object.hasOwn(mesh.material, 'setupObserver'), false)
        continue
      }
      const view = new InstancedInterleavedBuffer(source.array, 16, 1)
      const item = { object: mesh, getVertexBuffers: () => [view] }
      builder.observer.hasNode = true
      for (let frame = 0; frame < 2; frame++) {
        builder.observer.needsRefresh(item, {})
        assert.equal(view.version, source.version)
        assert.deepEqual(view.updateRanges, source.updateRanges)
        mesh.onAfterRender()
        source.addUpdateRange(16, 16)
        source.needsUpdate = true
      }
    }
  } finally { g.dispose() }
})

function customGround(pars, body) {
  const surface = {
    name: 'customTile', step: { kind: 'stone', material: 'tile', hard: true }, depth: () => 0,
    pars, glsl: 'void customTileSurface(vec2 p, inout Surface s){' + body + '}',
  }
  return nodes.createSurfaces({ layers: [{ surface }], size: [.3, .3] })
}

test('custom helpers reading the current footprint stay local, including indirect reads', () => {
  const g = customGround(
    'float hash(vec2 p){return gFp + .01763 + p.x;} float noise(vec2 p){return hash(p);}',
    's.colour=vec3(noise(p));')
  try {
    for (const backend of ['webgl', 'webgpu']) {
      const { fragment } = build(g.mesh, backend)
      assert.ok(!/grounds_(hash|noise)\b/.test(fragment))
      assert.ok(fragment.includes('0.01763'))
    }
  } finally { g.dispose() }
})

test('three-argument mat2 preserves all four components in column order', () => {
  const g = customGround('', `
    s.colour=vec3((mat2(vec2(.121,.122),.123,.124)*p).x,
      (mat2(.221,vec2(.222,.223),.224)*p).y,(mat2(.321,.322,vec2(.323,.324))*p).x);`)
  try {
    for (const backend of ['webgl', 'webgpu']) {
      const { fragment } = build(g.mesh, backend)
      for (const x of [1, 2, 3]) {
        const pattern = [1, 2, 3, 4].map(y => '0\\.' + x + '2' + y).join('.*')
        assert.ok(new RegExp(pattern).test(fragment), pattern)
      }
    }
  } finally { g.dispose() }
})

test('invalid quality cannot replace an attached depth pass', () => {
  for (const api of [gl, nodes]) {
    const g = api.createSurfaces({ size: [.5, .5], layers: ['slabs'] })
    const depth = api.createGroundDepth(g, { quality: 'low' })
    try {
      const grid = g.mesh.geometry
      for (const quality of ['ultra', 'constructor', 'toString']) {
        assert.throws(() => api.createGroundDepth(g, { quality }).dispose(), RangeError)
        assert.equal(g.mesh.geometry, grid)
        assert.throws(() => g.setQuality(quality), RangeError)
        assert.throws(() => api.createSurfaceMaterial({ layers: ['slabs'], quality }).dispose(), RangeError)
      }
    } finally { depth.dispose(); g.dispose() }
  }
})

test('a point light alone cannot cast a relief shadow along the default sun direction', () => {
  const textures = maps()
  const ground = nodes.createGround({ textures, size: [1, 1], quality: 'high' })
  const stone = nodes.createSurfaces({ size: [1, 1], layers: ['cobbles'], quality: 'high' })
  let depth
  try {
    function compare(g) {
      for (const backend of ['webgl', 'webgpu']) {
        const sample = light => build(g.mesh, backend, null, false, null, { sceneLights: [light] })
        const sun = sample(new DirectionalLight()), lamp = sample(new PointLight())
        const bound = s => s.builder.uniforms.fragment.some(u => u.node.value === g.uniforms.gSun.value)
        assert.ok(bound(sun))
        assert.ok(!bound(lamp))
        const loops = s => s.fragment.match(/\bfor\s*\(/g)?.length ?? 0
        assert.ok(loops(lamp) < loops(sun))
      }
    }
    compare(ground)
    compare(stone)
    depth = nodes.createGroundDepth(stone, { quality: 'low' })
    compare(stone)
  } finally {
    depth?.dispose()
    ground.dispose()
    stone.dispose()
    for (const map of Object.values(textures)) map.dispose()
  }
})

test('late root stamps survive switching between captured stem densities', () => {
  const g = gl.createSurfaces({ size: [2, 2], quality: 'low', layers: ['slabs'] })
  const stems = gravelContact(g, 0, 0, 2)
  try {
    stems.stamp(-.4, 0, .04)
    stems.capture('low')
    stems.stamp(.4, 0, .04)
    const roots = gravelContact(g, -.5, 0)
    roots.stamp(0, 0, .04)
    roots.dispose()
    const texture = program(g.mesh.material).uniforms.gritContact.value
    const read = x => texture.image.data[256 * 512 + Math.round(256 * (x + 1))]
    for (const level of ['low', 'high', 'low']) {
      stems.select(level)
      assert.ok(read(-.4) > 0 && read(0) > 0)
      assert.equal(read(.4) > 0, level === 'high')
    }
  } finally { stems.dispose(); g.dispose() }
})
