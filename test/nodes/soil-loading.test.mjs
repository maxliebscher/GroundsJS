// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Check the study worker, synchronous fallback and timeline without a clock.
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { soilStudy,loadSoilStudy,soilFrames } from '../../examples/soil-scene.js'
import { soilTrace } from '../../examples/soil-load.js'
import { soilChannel } from './soil-channel.mjs'
import { build } from './build.mjs'

test('the soil worker graph resolves without a document import map',()=>{
  const seen = new Set()
  function visit(url) {
    if (seen.has(url.href)) return
    seen.add(url.href)
    const source = readFileSync(url,'utf8')
    for (const [,path] of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      assert.ok(path.startsWith('.'),path)
      visit(new URL(path,url))
    }
  }
  visit(new URL('../../examples/soil-worker.js',import.meta.url))
  assert.ok(seen.size>8)
})

test('the soil worker transfers the exact samples and the page reuses each expensive step',async()=>{
  for (const variant of ['summer','autumn','mown','long']) {
    const kind = variant==='summer' || variant==='autumn' ? 'beech' : 'meadow'
    const options = {size:3,seed:87}
    const direct = soilStudy(kind,variant,options), worker = soilChannel()
    const stages = []
    const trace = { begin:name=>stages.push(name),end(){},count(){},merge(){} }
    const ready = await loadSoilStudy(kind,variant,{...options,trace,
      createWorker:()=>worker,onFallback:e=>{throw e}})
    try {
      assert.ok(worker.transfers>=9 && worker.detached && worker.ended)
      assert.ok(stages.includes('textures') && stages.includes('meshes'))
      assert.ok(!stages.some(name=>['site','survey','drifts'].includes(name)))
      const maps = study=>{
        study.pose('eye')
        study.ground.update(study.camera)
        const { builder } = build(study.ground.mesh)
        return new Map(builder.getBindings().flatMap(g=>g.bindings)
          .filter(b=>b.isSampledTexture).map(({texture:t})=>[t.name,t.image.data]))
      }
      const a = maps(direct), b = maps(ready)
      assert.ok(a.size===b.size && a.size>=10)
      for (const [name,data] of a) {
        const bytes = x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength)
        assert.ok(b.has(name) && bytes(data).equals(bytes(b.get(name))),variant+' '+name)
      }
      for (const [x,z] of [[-.27,.93],[.71,-.84],[0,0]]) {
        const p = direct.ground.surfaceAt(x,z), q = ready.ground.surfaceAt(x,z)
        assert.ok(p.height===q.height && p.moss===q.moss && p.wet===q.wet)
      }
    } finally { ready.dispose(); direct.dispose() }
  }
})

test('soil fallback builds once and worker marks share the navigation timeline',async()=>{
  const starts = [], measures = []
  let tick = 0, fallback = 0
  const clock = {
    timeOrigin:20,
    mark(name,{startTime=++tick}={}) { starts.push({name,startTime}); return {startTime} },
    measure(name,span) { measures.push({name,...span}) }
  }
  const trace = soilTrace(clock)
  trace.merge({origin:24,stages:[{name:'remote',start:3,stop:9}]})
  const study = await loadSoilStudy('meadow','long',{size:2,trace,
    createWorker(){ throw new Error('offline') },onFallback(){ fallback++ }})
  study.pose('eye')
  study.ground.update(study.camera)
  const {ms,work} = trace.finish()
  study.dispose()
  assert.ok(fallback===1 && ms.remote===6 && starts[0].startTime===7)
  for (const k of ['build','detail maps','textures','meshes','site','survey','pages','instances']) {
    assert.ok(ms[k]>0 && measures.filter(m=>m.name==='soil:'+k).length===1,k)
  }
  assert.ok(work['survey pixels']===(2*96)**2)
})

test('the initial photograph expands once per larger footprint and keeps its maps and wetness',async()=>{
  for (const [kind,variant] of [['beech','summer'],['meadow','long']]) {
    const trace = soilTrace()
    let builds = 0
    const study = await loadSoilStudy(kind,variant,{trace,view:'close',
      createWorker(){ builds++; return soilChannel() },
      onFallback(error){ throw error }})
    const sampled = (name)=>{
      const {builder} = build(study.ground.mesh)
      return builder.getBindings().flatMap(g=>g.bindings)
        .find(b=>b.isSampledTexture && b.texture.name===name)?.texture
    }
    const grain = sampled('Mineral and fibre')
    let released = 0
    grain.addEventListener('dispose',()=>{released++})
    try {
      study.pose('close')
      assert.ok(!study.ensure() && builds===1)
      const close = study.ground
      const {height} = close.surfaceAt(.2,-.4)
      assert.ok(!close.surfaceAt(5,0))
      study.pose('eye')
      const pending = study.ensure()
      assert.ok(pending && pending===study.ensure())
      study.setWetness(1)
      await pending
      assert.ok(!study.ensure() && builds===2)
      const eye = study.ground
      assert.ok(eye!==close && !close.group.parent && eye.group.parent===study.scene)
      const field = eye.surfaceAt(.2,-.4)
      assert.ok(field.height===height && field.wet===1 && !!eye.surfaceAt(5,0))
      assert.ok(sampled('Mineral and fibre')===grain && !released)
      study.pose('close')
      assert.ok(!study.ensure() && study.ground===eye)
      const {work} = trace.finish()
      assert.ok(work['survey pixels']===(8*8+12*12)*96**2 && !work['drift pixels'])
    } finally { study.dispose(); study.dispose() }
    assert.ok(released===1)
  }
})

test('the first overhead frame reports all load stages without making detail maps',async()=>{
  let tick = 0, submitted, next, result
  const marks = new Map(), measures = new Map()
  const clock = {
    timeOrigin:10,
    mark(name,{startTime=++tick}={}) { marks.set(name,startTime); return {startTime} },
    measure(name,span) { measures.set(name,span) }
  }
  const trace = soilTrace(clock)
  const study = await loadSoilStudy('meadow','long',{trace,view:'far',aspect:.4,
    createWorker:()=>soilChannel({...clock,timeOrigin:12}),onFallback:e=>{throw e}})
  try {
    study.resize(.4)
    study.pose('far')
    const frames = soilFrames({compileAsync(){},render(){}},study,{
      clear(){},drawn(at){ submitted = at },ready(){ result = trace.finish() },fail(e){ throw e }
    },{requestAnimationFrame(fn){ next = fn; return 1 }})
    frames.request()
    await next(0)
    assert.ok(trace.active && submitted===marks.get('soil:first draw:end') && !result)
    await next(20)
    const {ms} = result
    for (const part of ['build','site','survey','textures','meshes','compile','first draw']) {
      const key = 'soil:'+part
      assert.ok(ms[part]>0 && measures.has(key),key)
      assert.ok(marks.get(key+':end')-marks.get(key+':start')===ms[part],key)
    }
    assert.ok(!trace.active && !('detail maps' in ms))
    const after = tick
    study.ground.update(study.camera)
    assert.ok(tick===after)
  } finally { study.dispose() }
})

test('a woodland overhead shot keeps just the climate and drift maps and can be revisited',async()=>{
  let builds = 0
  const trace = soilTrace()
  const study = await loadSoilStudy('beech','autumn',{trace,view:'far',
    createWorker(){ builds++; return soilChannel() },
    onFallback(error){ throw error }})
  try {
    study.pose('far')
    assert.ok(!study.ensure() && builds===1)
    const high = study.ground
    high.update(study.camera)
    assert.ok(high.group.children.length===1)
    const {work} = trace.finish()
    assert.ok(!work['page pixels'] && !work['survey pixels'] && work['drift pixels']===28*18*96**2)
    assert.ok(work['coverage pixels']===work['drift pixels'])
    for (const backend of ['webgpu','webgl']) {
      const {builder} = build(high.mesh,backend)
      const names = builder.getBindings().flatMap(g=>g.bindings)
        .filter(b=>b.isSampledTexture && b.texture.name!=='DFG_LUT').map(b=>b.texture.name)
      assert.ok(names.length===2 && names.includes('Woodland drifts') &&
        names.includes('Sun, pore water, moss and sky loss'),names.join())
    }
    study.pose('close')
    await study.ensure()
    const near = study.ground
    assert.ok(near.group.children.length>1 && builds===2)
    study.setWetness(1)
    study.pose('far')
    assert.ok(!study.ensure() && study.ground===high && high.surfaceAt(0,0).wet===1)
    study.pose('close')
    assert.ok(!study.ensure() && study.ground===near && builds===2)
  } finally { study.dispose() }
})

test('visible soil instances grow in whole batches and retain edits between draws',()=>{
  const trace = soilTrace()
  const study = soilStudy('meadow','mown',{trace,size:6})
  const {ground,camera} = study
  try {
    let retired = 0, grew = 0, changes = 0
    const batches = ground.group.children.filter(m=>m!==ground.mesh)
    const previous = new Map()
    for (const mesh of batches) {
      previous.set(mesh,mesh.geometry)
      mesh.geometry.addEventListener('dispose',()=>{retired++})
    }
    for (const view of ['close','eye','close','far','eye']) {
      study.pose(view)
      ground.update(camera)
      for (const mesh of batches) {
        const g = mesh.geometry, attr = g.attributes.soil_axis, a = attr.data
        const before = previous.get(mesh)
        if (before!==g) {
          changes++
          if (before.attributes.soil_axis.data.count===16) grew++
          previous.set(mesh,g)
        }
        assert.ok(g.instanceCount<=a.count && !!g.index && !!g.attributes.position)
        if (!mesh.visible) continue
        assert.ok(a.updateRanges.length===1)
        const [{start,count}] = a.updateRanges
        assert.ok(start>=0 && count>0 && start+count<=a.array.length)
        for (let i=0; i<g.instanceCount; i++) {
          const {soil_life:life} = g.attributes
          const y = ground.at(attr.getZ(i),attr.getW(i))
          assert.ok(Math.abs(y-life.getZ(i))<1e-5)
        }
      }
    }
    const {work} = trace.finish()
    assert.ok(grew>4 && changes>grew && grew===retired)
    assert.ok(work['instance bytes']<4*work['used instance bytes'])
  } finally { study.dispose() }
})
