// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera } from 'three'
import { createGroundDepth, createSurfaces, getSurface } from '../src/index.js'
import * as nodes from '../src/nodes/index.js'
import * as standard from '../src/index.js'
import { catalogueChecks, shotList, livingScene, livingShots } from '../examples/compare-nodes/living.js'
import * as landscape from '../examples/depth-landscape.js'
import { createBlades } from '../src/blades.js'
import { cell } from '../src/surfaces/bake.js'
import { profiles } from '../src/depth/structure.js'
import { surfaceNames } from '../src/surfaces/index.js'
import { readRecipe } from '../src/nodes/recipe.js'
import { build, maps } from './nodes/build.mjs'

const source = material => {
  const sh = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n}' }
  material.onBeforeCompile(sh)
  return sh
}

test('rotated and scaled river pieces sit on their own crowns at a displaced origin', () => {
  const out = { normal: [0, 0, 0] }
  for (const [angle, scale] of [[.72, .81], [-.47, 1.41]]) {
    const g = createSurfaces({ size: [1.31, .88], centre: [-1.6, 2.3], layers: [{ surface: 'pebbles', angle, scale }] })
    let checked = 0
    try {
      g.setWetness(.78)
      for (const object of g.group.getObjectByName('grounds-clods').children) {
        const a = object.instanceMatrix.array
        for (let i = 0; i < a.length; i += 16) {
          const x = a[i + 12], z = a[i + 14]
          assert.equal(g.surfaceAt(x, z, out), out)
          assert.ok(Math.abs(out.depth) < 1e-7, [x, z, out.depth].join(', '))
          checked++
        }
        const shader = source(object.material)
        assert.equal(shader.uniforms.gritWetness, g.uniforms.gWet)
        assert.equal(shader.uniforms.gritWetness.value, .78)
        assert.match(shader.fragmentShader, /texture2D\(gMineral,site.zy\)/)
      }
      assert.ok(checked > 25)
    } finally { g.dispose() }
  }
})

test('a pebble sample survives replacement of the same ring slots and adjacent columns', () => {
  const bed = getSurface('pebbles'), pitch = bed.clods.cell
  const samples = []
  for (let i = 0; i < 80; i++) {
    const x = .29 * Math.sin(i * 83), z = .31 * Math.cos(i * 49)
    samples.push({ x, z, height: bed.swell(x, z), paint: bed.paint(x, z) })
  }
  for (const { x, z, height, paint } of samples) {
    bed.swell(x, z)
    for (const [u, v] of [[512, 8], [513, -8], [-1, 8], [1, -8]]) {
      bed.paint(x + u * pitch, z + v * pitch)
      assert.equal(bed.swell(x, z), height)
      assert.deepEqual(bed.paint(x, z), paint)
    }
  }
})

test('shading the raised river pieces with depth uses one set of material projections', () => {
  const g = nodes.createSurfaces({ layers: ['pebbles'], size: [.71,.71] })
  const depth = nodes.createGroundDepth(g, { quality: 'low' })
  try {
    const rock = g.group.getObjectByName('grounds-clods').children[0]
    for (const backend of ['webgl','webgpu']) {
      const { fragment } = build(rock,backend)
      assert.doesNotMatch(fragment, /undefined|\bNaN\b/)
      assert.match(fragment, /groundRoughness/)
    }
  } finally { depth.dispose(); g.dispose() }
})

test('wood and crumb recipes share helpers and use the reveal weights only where present', () => {
  for (const names of [['bed','tilth','asphalt','terrazzo'],['floorboards','planks','parquet','sand']]) {
    const layers=names.map((surface,i)=> i ? {surface, mask: () => .41} : surface)
    const g=createSurfaces({ layers, size: [.44,.38] })
    try {
      const { fragmentShader: shader }=source(g.mesh.material)
      if (names[0] === 'bed') {
        assert.equal(shader.split('float tilthLumps(').length,2)
        assert.equal(shader.split('float castChip(').length,2)
        assert.doesNotMatch(shader, /#define WOOD_GRAIN/)
      } else {
        assert.equal(shader.split('vec3 gWood(').length,2)
        assert.match(shader, /gTimber=mix\(gTimber,0\.,a\)/)
        assert.match(shader, /vec2 dx=along\?gDx:gDx.yx/)
      }
    } finally { g.dispose() }
  }
})

test('raked earth has bounded crumb relief and deterministic support', () => {
  const bed = getSurface('bed'), g = createSurfaces({ layers: ['bed'], size: [1,1] })
  const out = { normal: [0,0,0] }, camera = new PerspectiveCamera()
  let high = -Infinity, low = Infinity
  try {
    for(let i=0;i<200;i++){
      const x=.466*Math.sin(i*17.27), z=.471*Math.cos(i*1.63)
      g.surfaceAt(x,z,out)
      assert.ok(out.depth>=-bed.relief && out.depth<=0)
      assert.equal(out.depth,bed.depth(x,z))
      assert.equal(out.height,g.at(x,z))
      low=Math.min(low,out.depth)
      high=Math.max(high,out.depth)
    }
    assert.ok(high-low>.008)
    for(const level of ['medium','low','high']){
      g.setQuality(level)
      g.update(camera)
      assert.equal(g.group.getObjectByName('grounds-clods').visible,level!=='low')
    }
  } finally { g.dispose() }
})

test('the trowelled lip is 3 m apart and shares its profile with the shallow CPU step', () => {
  const bed = getSurface('asphalt')
  for (const [x,z] of [[0,.76],[3,-.24],[-3,1.22],[1.84,0]]) {
    assert.ok(bed.depth(x,z) <= -.00085)
    assert.ok(bed.depth(x,z) >= -bed.relief)
    assert.ok(bed.depth(x+.026,z+.026) > -.0003)
  }
  const g = createSurfaces({ size: [.6,.6], layers: ['asphalt',{surface:'terrazzo',mask:()=>.51}] })
  try {
    assert.equal(source(g.mesh.material).fragmentShader.split('float castChip(').length,2)
  } finally { g.dispose() }
})

test('interfering sand ridges break and rejoin without exceeding their nominal relief', () => {
  const bed=getSurface('sand')
  let high=-1, low=0, steep=0, gentle=0
  for(let i=0;i<5000;i++) {
    const x=i*.037, z=(i%57)*.009
    const h=bed.depth(x,z)
    const slope=(bed.depth(x,z+.0002)-h)/.0002
    high=Math.max(high,h)
    low=Math.min(low,h)
    if(slope<-.19)steep++
    if(slope>.19)gentle++
  }
  assert.ok(high<=0 && high>-.0007 && low>=-bed.relief && low<-.0063)
  assert.ok(steep>gentle*1.5)
})

test('sand grain uses revealed coverage and one profile on the screen and depth pages', () => {
  const layers=['planks',{surface:'sand', mask:()=>.6},{surface:'slabs',mask:()=>.19}]
  const g=createSurfaces({ size: [.6,.6], layers })
  const depth=createGroundDepth(g,{quality:'low'})
  const renderer={
    getRenderTarget() {}, setRenderTarget() {}, getActiveCubeFace() {}, getActiveMipmapLevel() {},
    compile(quad) { this.page=quad.material.fragmentShader },
  }
  try {
    depth.prepare(renderer)
    const screen=source(g.mesh.material).fragmentShader
    for(const text of [screen,renderer.page]){
      assert.equal(text.split('float sandDepth(').length,2)
      assert.doesNotMatch(text,/windRipples/)
      assert.match(text,/float a = driftCover\(p,m,s.depth,t\)/)
    }
    assert.match(screen,/gSand=mix\(gSand,1\.,a\)/)
    assert.match(screen,/gSand=mix\(gSand,0\.,a\)/)
    assert.match(screen,/sampleMineral\(p\*3.35/)
  } finally { depth.dispose(); g.dispose() }
})

test('switching wetness keeps the same dry gravel roughness before the mineral pass', () => {
  const values = defs => readRecipe(getSurface('gravel').pars + 'void main(){}', { RELIEF: 0, ...defs })
    .functions.get('gravel').body.filter(s => s.target?.name === 'rough').map(s => s.value)
  assert.deepEqual(values({})[0], values({ LEVEL: 0 })[0])
  for (const LEVEL of [1, 2]) {
    const off = values({ LEVEL })
    const on = values({ LEVEL, LIVING_WET: 1 })
    assert.deepEqual(on, [off[0]])
    assert.equal(off[1].args[0].args[0].name, 'rough')
  }
})

test('gravel uses the shared wet stage once and can reuse dry pages while the moisture changes', () => {
  const g=createSurfaces({layers:['gravel'],size:[1,1],textures:maps()})
  const depth=createGroundDepth(g,{quality:'low'})
  const camera=new PerspectiveCamera()
  camera.position.set(0,.4,0)
  const renderer={
    getRenderTarget(){},setRenderTarget(){},getActiveCubeFace(){},getActiveMipmapLevel(){},
    render(quad){ this.page=quad.material.fragmentShader },
  }
  try{
    for(const quality of ['high','low','medium']){
      g.setQuality(quality)
      g.update(camera)
      assert.ok(depth.update(renderer,camera)>0)
      const active=quality!=='low'
      assert.equal(renderer.page.includes('#define LIVING_WET'),active)
      assert.equal(source(g.mesh.material).fragmentShader.includes('#define LIVING_WET'),active)
      g.setWetness(active ? .43 : .86)
      assert.equal(depth.update(renderer,camera)===0,active)
    }
    const stones=g.group.getObjectByName('grounds-stones')
    assert.match(source(stones.material).vertexShader,/smoothstep\(5\.,7\.,distanceToStone\)/)
    for(const x of [24,0]){
      camera.position.x=x
      g.update(camera)
      assert.equal(stones.visible,x===0)
      assert.equal(g.uniforms.gStones.value,Number(stones.visible))
    }
  } finally { depth.dispose();g.dispose() }
})

test('the ten catalogue controls have three views, with the longer far bed and a separate route', async () => {
  assert.equal(new Set(catalogueChecks).size,10)
  const jobs=shotList()
  for(const name of catalogueChecks)
    assert.deepEqual(jobs.filter(j=>j.id==='catalogue-'+name).map(j=>j.view),['Walk','Close','Far'])
  const shot=livingShots.find(s=>s.id==='catalogue-asphalt')
  const s=await livingScene(standard,null,null,shot,true,'Far')
  try {
    assert.deepEqual(s.camera.position.toArray(),[-10,1.65,.071])
    const mesh=s.scene.getObjectByName('grounds-surface')
    assert.deepEqual(source(mesh.material).uniforms.gBox.value.toArray(),[-5,-4,22,8])
  } finally { s.dispose() }
  const route=await livingScene(standard,null,maps(),livingShots.find(s=>s.id==='profile'),false,'Close')
  try {
    const p=route.scene.getObjectByName('grounds-surface').geometry.attributes.position
    let low=0
    for(let i=0;i<p.count;i++)low=Math.min(low,p.getY(i))
    assert.ok(low<-.04)
  } finally { route.dispose() }
})

test('a custom wet layer beside gravel still invalidates its colour pages', () => {
  const surface={
    name:'wetPaint', family:'paved', depth:()=>0, step:{ kind:'stone',material:'stone',hard:true },
    glsl:`void wetPaintSurface(vec2 p,inout Surface s){
      s.colour=vec3(gWet);
#ifdef LIVING_WET
      s.pores=.73;
#else
      s.pores=.5;
#endif
    }`,
  }
  const g=createSurfaces({ layers:['gravel',{surface,mask:()=>.5}], size:[1,1],textures:maps() })
  const depth=createGroundDepth(g,{quality:'low'}), eye=new PerspectiveCamera()
  const renderer={
    getRenderTarget(){},setRenderTarget(){},getActiveCubeFace(){},getActiveMipmapLevel(){},render(){},
  }
  try {
    eye.position.y=.32
    assert.ok(depth.update(renderer,eye)>0)
    assert.equal(depth.update(renderer,eye),0)
    g.setWetness(.6)
    assert.ok(depth.update(renderer,eye)>0)
    assert.equal(depth.update(renderer,eye),0)
  } finally { depth.dispose();g.dispose() }
})

test('point probes do not overwrite retained pigment, site or runner-up samples', () => {
  const a = cell(.24, -.1, .49)
  const expected = structuredClone(a)
  const out = cell(.1, -.34, .49)
  const { h, runner } = out
  for (const name of surfaceNames()) {
    const s = getSurface(name)
    if (!s.paint) continue
    const saved = s.paint(.24, -.1, .01)
    const value = { ...saved }
    s.depth(.77, -1.23)
    const next = s.paint(.32, -.18, .01)
    assert.notEqual(saved, next, name)
    assert.deepEqual(saved, value, name)
  }
  assert.equal(cell(.24, -.1, .49, .86, out), out)
  assert.equal(h, out.h)
  assert.equal(runner, out.runner)
  assert.deepEqual(out, expected)
  cell(-2, 1, .28, .98, out)
  assert.deepEqual(a, expected)
})

test('the compacted trail retains its original grain projection in both modes', () => {
  const g=createSurfaces({ layers:['duneTrail'],size:[1,1] })
  let depth
  try {
    const active=()=>readRecipe(source(g.mesh.material).fragmentShader.replaceAll(/#include <[^>]+>/g,''),{})
      .functions.get('main').body[0].body
    const weight=body=>body.flatMap(s=>s.op==='block'?weight(s.body):
      s.target?.name==='gSand'?[Number(s.value.value)]:[])
    assert.deepEqual(weight(active()),[0])
    depth=createGroundDepth(g,{quality:'low'})
    assert.deepEqual(weight(active()),[1])
  } finally { depth?.dispose();g.dispose() }
})

test('camera motion reuses occupied and empty fields until they are discarded', () => {
  const camera = new PerspectiveCamera()
  const up = [0, 1, 0]
  let heights = 0, sites = 0
  const fields = createBlades({
    centre: [0, 0], size: [3, 1.5], uniforms: {}, range: 4, density: 4,
    at(x) { heights++; return .17 * x },
    normal: () => up,
    turf(x) { sites++; return x < 0 },
  })
  try {
    camera.position.set(0, .22, 0)
    fields.update(camera)
    assert.equal(fields.fields, 2)
    assert.equal(fields.group.children.length, 1)
    const [mesh] = fields.group.children
    const count = mesh.geometry.instanceCount
    assert.ok(heights && sites && count)
    heights = sites = 0
    camera.position.z = 9
    fields.update(camera)
    assert.equal(mesh.visible, false)
    camera.position.z = 0
    fields.update(camera)
    assert.equal(mesh.visible, true)
    assert.equal(mesh.geometry.instanceCount, count)
    assert.equal(heights, 0)
    assert.equal(sites, 0)
  } finally { fields.dispose() }
})

test('the depth landscape finishes wrap entry points that exist', () => {
  const finishes=[['sand',landscape.trail],['slabs',landscape.blownSand],['cobbles',landscape.sandOnSetts('r')],
    ['tilth',landscape.fieldMargin],['rammedEarth',landscape.tyreBed]]
  for(const [name,finish] of finishes){
    const recipe={...getSurface(name),verge:true,depthFinish:finish}
    const code=recipe.glsl+profiles([{surface:recipe}])
    const calls=[...finish.matchAll(/^\s*(\w+)\(\w+,\s*s\);/gm)].map(m=>m[1])
    assert.ok(calls.length,name)
    for(const call of calls) assert.match(code,new RegExp(`void ${call}\\s*\\(`),`${name} calls ${call}`)
  }
})
