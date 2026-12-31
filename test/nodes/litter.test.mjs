// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to isolate the shared forest bed in classic parity checks.
// Check the pale leaf pigment and the water film on both node backends.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DirectionalLight, Matrix4, Vector3, getConsoleFunction, setConsoleFunction } from 'three'
import * as gl from 'groundsjs'
import * as nodes from 'groundsjs/nodes'
import { build, maps } from './build.mjs'
import { sourceOf } from '../../src/nodes/material.js'

test('ivy transmission uses the same directional key as classic lighting', () => {
  const ground = nodes.createLitter({ bedType: 'ivy', layers: ['slabs'], size: [2,2], density: 60 })
  const mesh = ground.group.children.find(child => child.isLOD).children[0]
  const fill = new DirectionalLight(0xff0000), sun = new DirectionalLight(0x0000ff)
  try {
    for (const backend of ['webgl', 'webgpu']) for (const shadow of [true, false]) {
      sun.castShadow = shadow
      const sceneLights = shadow ? [fill, sun] : [sun, fill]
      const { fragment, builder } = build(mesh, backend, null, false, null, { sceneLights })
      builder.context.materialLightings = []
      const key = builder.lightsNode.getLightNodes(builder).find(n => n.light === sun)
      const binding = builder.uniforms.fragment.find(u => u.node.value === key.color)
      const transmission = fragment.split('\n').find(line => line.includes('0.18, 0.13, 0.035'))
      assert.ok(transmission.includes(binding.name), backend + ' chose the fill for ivy')
    }
  } finally { ground.dispose() }
})

test('pressed leaves share a material with moss shoots without reading absent leaf data', () => {
  const ground = nodes.createSurfaces({ size: [1, 1], layers: ['slabs'],
    weather: { age: 1, moisture: 1, shade: 1, moss: 1, litter: 1, leafPressure: .8 } })
  const previous = getConsoleFunction(), warnings = []
  try {
    const shoot = ground.group.getObjectByName('grounds-moss')
    const leaves = ground.group.getObjectByName('grounds-litter')
    assert.ok(!shoot.geometry.hasAttribute('leafState') && leaves.geometry.hasAttribute('leafState'))
    setConsoleFunction((level, message) => { if (level !== 'log') warnings.push(message) })
    for (const backend of ['webgl', 'webgpu']) {
      assert.match(build(leaves, backend).vertex, /leafState/)
      assert.doesNotMatch(build(shoot, backend).vertex, /leafState/)
    }
    assert.deepEqual(warnings, [])
  } finally { setConsoleFunction(previous); ground.dispose() }
})

test('deposited litter filters the pores and bark cracks at their pixel footprint', () => {
  const options = { layers: ['slabs'], size: [1, 1], weather: { litter: 1 } }
  const a = gl.createSurfaces(options), b = nodes.createSurfaces(options)
  try {
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <color_fragment>' }
    a.group.getObjectByName('grounds-litter').material.onBeforeCompile(shader)
    assert.match(shader.fragmentShader, /fwidth\(localPoint.xz\)/)
    assert.match(shader.fragmentShader, /fwidth\(litterUV\)/)
    for (const backend of ['webgl', 'webgpu']) {
      const { fragment } = build(b.group.getObjectByName('grounds-litter'), backend)
      assert.ok(fragment.match(/fwidth\(/g)?.length >= 2)
    }
  } finally { a.dispose(); b.dispose() }
})

// r185 and r186 emit temporary assignments for terms that later versions
// inline. Follow only the assignments feeding the requested output.
function inputsOf(shader, output) {
  const wanted = new Set([output]), values = []
  for (const [, name, value] of [...shader.matchAll(/\b(\w+) = ([^;\n]+);/g)].reverse()) {
    if (!wanted.delete(name)) continue
    values.push(value)
    for (const input of value.match(/\bnode(?:Var|Const)\d+\b/g) ?? []) wanted.add(input)
  }
  return values.join('\n')
}

test('node litter grain coordinates include each LOD offset in the moved ground frame', () => {
  const ground=nodes.createLitter({bedType:'autumn',layers:['slabs'],size:[12,8],density:60,textures:maps()})
  try {
    ground.group.position.set(-6,3,9)
    ground.group.rotation.y=-.47
    ground.group.scale.setScalar(1.45)
    ground.group.updateMatrixWorld(true)
    const tiles=ground.group.children.filter(child=>child.isLOD)
    const tile=tiles.find(child=>Math.abs(child.position.x)>1||Math.abs(child.position.z)>1)
    assert.ok(tile,'expected a litter batch away from the origin tile')
    const mesh=tile.children[0], matrix=new Matrix4()
    mesh.getMatrixAt(0,matrix)
    const vertex=new Vector3().fromBufferAttribute(mesh.geometry.attributes.position,0)
    const vBed=vertex.clone().applyMatrix4(matrix)
    const groundPoint=vBed.clone().add(tile.position).add(mesh.position)
    assert.ok(groundPoint.distanceTo(vBed)<1e-8,
      `LOD ${tile.position.x}, ${tile.position.z} is missing from node vBed`)
    const worldVisual=vBed.clone().applyMatrix4(mesh.matrixWorld)
    const worldBed=vBed.clone().applyMatrix4(ground.group.matrixWorld)
    assert.ok(worldVisual.distanceTo(worldBed)<1e-8,
      'tile cancellation must keep node vBed aligned under ground translation, rotation and uniform scale')
    for(const backend of ['webgl','webgpu']){
      const {vertex:code}=build(mesh,backend)
      assert.doesNotMatch(code,/tileOffset|bedOrigin/)
      const point = inputsOf(code, 'ground_vBed')
      assert.match(point,/^\( (?:node(?:Const|Var)\d+|mat4(?:x4<f32>)?\( nodeAttribute[^)]+\)) \* vec4(?:<f32>)?\( position, 1\.0 \)/,
        'grain mapping must use the existing instance transform')
      assert.match(point, /mat4(?:x4<f32>)?\( nodeAttribute/)
    }
  } finally { ground.dispose() }
})

test('all litter beds retain settled positions, both LODs, root support and wet response', () => {
  for (const bedType of ['ivy', 'drift', 'autumn', 'mulch', 'needles', 'verge', 'wall', 'roots', 'crossing']) {
    const options = { bedType, size: [1.15, 0.85], density: 48, quality: 'high', textures: maps() }
    const a = gl.createLitter(options), b = nodes.createLitter(options)
    try {
      a.setWetness(0.75)
      b.setWetness(0.75)
      const tiles = ground => ground.group.getObjectsByProperty('isLOD', true)
      const original = tiles(a), pieces = tiles(b)
      assert.ok(pieces.length > 0, bedType)
      assert.equal(pieces.length, original.length)
      for (const [i, tile] of pieces.entries()) {
        for (const [j, item] of tile.children.entries()) {
          const ref = original[i].children[j]
          assert.ok(item.material.isMeshStandardNodeMaterial)
          assert.deepEqual(item.instanceMatrix.array, ref.instanceMatrix.array)
          assert.deepEqual(item.instanceColor.array, ref.instanceColor.array)
          assert.equal(item.material.roughness, ref.material.roughness)
          assert.ok(item.material.color.equals(ref.material.color))
        }
      }
      for (let k = -4; k <= 4; k++) assert.equal(b.at(k / 10, 0.05), a.at(k / 10, 0.05))
      if (bedType === 'ivy') {
        const root = b.group.children.find(o => o.geometry?.attributes.blade)
        const shader = { vertexShader: '#include <begin_vertex>', fragmentShader: '' }
        original[0].children[0].material.onBeforeCompile(shader, { isWebGLRenderer: true })
        assert.match(shader.vertexShader, /vBlade=blade;/)
        assert.doesNotMatch(shader.vertexShader, /leafState/)
        for (const mesh of [root, pieces[0].children[0]]) {
          assert.ok(!mesh.geometry.hasAttribute('leafState'))
          for (const backend of ['webgl', 'webgpu']) {
            const { vertex, fragment } = build(mesh, backend, null, true)
            assert.doesNotMatch(vertex, /\bleafState\b/)
            assert.match(vertex, /ground_vBlade = (?:\w+\.)?blade\b/)
            assert.match(fragment, /grounds_rootGrain/)
            assert.match(fragment, /front_facing|gl_FrontFacing/)
            assert.match(fragment, /indirectDiffuse .+0\.18, 0\.13, 0\.035/)
          }
        }
      }
    } finally { a.dispose(); b.dispose() }
  }
})

test('the forest vertex table is fetched once per corner and retained by clones', () => {
  const g=nodes.createLitter({ bedType:'forest', layers:['forestFloor'], seed:815, size:[6,.38],
    density:64, deposit:()=>1, quality:'high' })
  const tiles=g.group.children.filter(t=>t.isLOD)
  const mesh=tiles[0].children[0]
  const clone=mesh.material.clone()
  try {
    assert.ok(tiles.length <= 5)
    assert.ok(Object.keys(mesh.geometry.attributes).length + 3 <= 8)
    for (const backend of ['webgl','webgpu']) {
      const {vertex,fragment}=build(mesh,backend,null,false,null,{float32Filterable:false})
      assert.equal(vertex.match(/texelFetch\(|textureLoad\(/g)?.length,3)
      assert.match(vertex,/vertex_index|gl_VertexID/)
      assert.match(vertex,/litterForm/)
      assert.match(fragment,/ground_vLitterColour/)
      assert.match(fragment,/ground_vTissue/)
      const ground=build(g.mesh,backend).fragment
      assert.match(ground,/textureSampleGrad|textureGrad/)
    }
    const src = { vertexShader:'', fragmentShader:'', uniforms:{} }
    sourceOf(clone).onBeforeCompile(src)
    const form=src.uniforms.litterForms.value
    let disposed=0
    form.addEventListener('dispose',()=>disposed++)
    g.dispose()
    assert.equal(disposed,0)
    clone.dispose()
    assert.equal(disposed,1)
  } finally { clone.dispose(); g.dispose() }
})

test('pale beech leaves stay grey-beige and darken as the surface gets glossier', () => {
  const ground = nodes.createLitter({ bedType:'autumn', species:['beech'], size:[1.5,1.5], density:120 })
  try {
    let pale = 0, first
    for (const tile of ground.group.children) if (tile.isLOD) {
      const mesh = tile.children[0]
      first ??= mesh
      const colour = mesh.instanceColor, state = mesh.geometry.attributes.litterState
      for (let i=0; i<mesh.count; i++) {
        const r = colour.getX(i), g = colour.getY(i), b = colour.getZ(i)
        assert.ok(Math.max(r,g,b)<.55)
        if (state.getY(i)<2/3) continue
        assert.ok(r>g && g>b && b>.43*r,'bleached beech retains a warm neutral tint')
        pale++
      }
    }
    assert.ok(pale>5)
    const m = first.material
    let previous = 1.01, roughness = 1
    for (const wet of [0,.45,.78,1]) {
      ground.setWetness(wet)
      assert.ok(m.color.r<previous && m.roughness<roughness)
      previous = m.color.r
      roughness = m.roughness
    }
    // Both passes use the live material tint to limit even the veins.
    // The branch excludes wood and stone in the same instanced draw.
    for (const backend of ['webgpu','webgl']) {
      const {fragment} = build(first,backend)
      assert.match(fragment,/ground_vBlade > 6\.5.*ground_vBlade < 12\.5/)
      assert.match(fragment,/\.x \* 0\.54\b/)
      assert.match(fragment,/mix\( groundRoughness, 0\.95, 0\.35 \)/)
    }
  } finally { ground.dispose() }
})

test('the common forest bed uses the same fitted solids, tissue and distance bands on both renderers', () => {
  const opts = { layers:['forestFloor'], living:{ moss:false }, size:[1.2,1.2], litter:{ density:56, deposit:()=>1, seed:528 } }
  const a=gl.createSurfaces(opts), b=nodes.createSurfaces(opts)
  const eye={ position:new Vector3(0,.35,0) }
  const solids=g=>g.group.children.filter(t=>t.isLOD)
  try {
    const plain=solids(a), converted=solids(b)
    assert.ok(plain.length>0)
    const first = converted[0].children[0]
    for (const backend of ['webgl','webgpu']) {
      const {vertex,fragment} = build(first,backend,null,true)
      assert.match(vertex,/litterState/)
      assert.match(vertex,/ground_vBand/)
      assert.match(fragment,/ground_vTissue/)
      const light = inputsOf(fragment, 'indirectDiffuse')
      assert.match(light, /indirectDiffuse \+/)
      assert.match(light, /0\.22, 0\.15, 0\.058/)
      assert.ok(fragment.match(/discard/g)?.length>=2)
      const distant=converted[0].children[2]
      assert.ok(distant.material.transparent && distant.material.forceSinglePass && distant.material.depthWrite)
      const fade=build(distant,backend).fragment
      assert.match(fade,/DiffuseColor\.[wa].*1\.0 - ground_vBand\.x/)
      const floor=build(b.mesh,backend).fragment
      assert.match(floor,/textureGrad|textureSampleGrad/)
    }
    for (const [d,wet] of [[.5,0],[1,.54],[2,1],[3,.24],[5.3,.8],[10,0],[.5,1]]) {
      eye.position.y=d
      a.setWetness(wet); b.setWetness(wet)
      a.update(eye); b.update(eye)
      for (let i=0;i<plain.length;i++) for (let j=0;j<3;j++) {
        const u=plain[i].children[j],v=converted[i].children[j]
        assert.equal(u.visible,v.visible)
        assert.equal(u.count,v.count)
        assert.deepEqual(u.instanceMatrix.array,v.instanceMatrix.array)
        assert.deepEqual(u.instanceColor.array,v.instanceColor.array)
        assert.deepEqual(u.geometry.attributes.litterState.array,v.geometry.attributes.litterState.array)
        assert.equal(u.material.roughness,v.material.roughness)
        assert.ok(u.material.color.equals(v.material.color))
      }
    }
  } finally { a.dispose(); b.dispose() }
})

test('all growth modes retain substrate textures and moss geometry', () => {
  assert.equal(nodes.growthModes, gl.growthModes)
  for (const growth of nodes.growthModes) {
    const options = {
      layers: ['slabs'], size: [1, 1], quality: 'high', living: { moss: false },
      weather: { growth, moss: 1, age: 1, moisture: 1, shade: 1 },
    }
    const a = gl.createSurfaces(options), b = nodes.createSurfaces(options)
    try {
      assert.deepEqual(b.uniforms.gWeather.value.image.data, a.uniforms.gWeather.value.image.data, growth)
      assert.deepEqual(b.uniforms.gGrowth.value, a.uniforms.gGrowth.value)
      const shoots = ground => ground.group.getObjectByName('grounds-moss')
      const mesh = shoots(b)
      assert.deepEqual(mesh?.geometry.attributes.position.array, shoots(a)?.geometry.attributes.position.array, growth)
      for (const backend of ['webgl', 'webgpu']) {
        const { fragment } = build(b.mesh, backend)
        assert.match(fragment, /groundNormal/)
        if (backend === 'webgl' && ['round', 'mint', 'gold', 'rust'].includes(growth)) {
          // Both the plates and larger colonies need a fresh hash for
          // each neighbour. Older Three versions use a single 9-site loop.
          const scoped = fragment.match(/for \( int groundLoop\d+ = \( - 1 \)[^{]*\{\s*vec2 nodeVar\d+ =/g)
          const flat = fragment.match(/groundLoop\d+ % 3 [^;]*groundLoop\d+ \/ 3 /g)
          assert.ok((scoped ?? flat)?.length >= 2, growth)
        }
        if (mesh) {
          const shoot = build(mesh, backend)
          assert.match(shoot.vertex, /ground_localPoint = position/)
          assert.match(shoot.fragment, /52\.982/)
          assert.match(shoot.fragment, /ground_litterUV\.y/)
        }
      }
    } finally { a.dispose(); b.dispose() }
  }
})
