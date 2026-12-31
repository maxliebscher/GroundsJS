// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated coverage for focused moss captures.
// Check the modified bark and plant inputs in the demo and comparison.
// Check the release timing limit across plots, backends and view filters.
// Check the open soil, needle bed and subdued puddles beside the oak.
import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Vector3, WebGPUCoordinateSystem } from 'three'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { localFile } from '../../tools/serve.mjs'
import * as nodes from '../../src/nodes/index.js'
import { needleMap } from '../../src/mineral.js'
import { triangleLimit } from '../../src/quality.js'
import { build } from './build.mjs'
import { mossBudget, mossInstances, mossPlots, mossScene, mossViews, viewsForMoss } from '../../examples/compare-nodes/moss.js'
import { mossAllowance, mossAudit, mossChecks, mossGallery, mossPlan, mossReference, referenceModules } from '../../tools/moss-report.mjs'

test('the published comparison reads exact local blobs including non-ASCII text', () => {
  const sources = ['src/index.js','src/nodes/index.js']
  const text = 'export const size = "1 cm²"\n'
  const blob = 'a0b1 blob ' + Buffer.byteLength(text) + '\n' + text + '\n'
  function read(args, input) {
    if (args.includes('ls-tree')) return Buffer.from([...sources, 'src/a.png', ''].join('\0'))
    assert.deepEqual(args, ['cat-file','--batch'])
    assert.equal(input, sources.map(file => mossReference + ':' + file + '\n').join(''))
    return Buffer.from(blob+blob)
  }
  const modules = referenceModules(read)
  assert.equal(modules.size, 2)
  for (const file of sources) assert.equal(modules.get('/moss-reference/' + file).toString(), text)
  assert.throws(() => referenceModules((args, input) =>
    input ? Buffer.from(blob + blob.slice(0,-2)) : read(args)), /Truncated/)
})

test('the fixed forest capture uses public defaults and moves at four heights in both states', () => {
  let options, level
  const fixture = mossScene({
    createGrounds: o => o,
    createSurfaces(o) {
      options = o
      return { group: new Group(), update() {}, setWetness(w) { level = w } }
    },
  }, 'forestFloor')
  assert.equal(options.quality, 'high')
  assert.equal(options.weather, undefined)
  assert.equal(options.litter, undefined)
  assert.deepEqual(mossViews.map(v => v.height), [.3, .3, 1.5, 1.5, 4, 4, 10, 10])
  assert.deepEqual(mossViews.map(v => v.wet), [0, .78, 0, .78, 0, .78, 0, .78])
  for (const view of mossViews) {
    fixture.select(view)
    assert.equal(view.wet, level)
    fixture.pose(0)
    const start = fixture.camera.position.clone()
    fixture.pose(1)
    assert.equal(start.y, view.height)
    assert.equal(fixture.camera.position.y, start.y)
    assert.ok(start.distanceTo(fixture.camera.position) > .05)
  }
  fixture.unlit()
  assert.ok(fixture.scene.children.filter(c => c.isLight).every(light => !light.intensity))
})

test('the demo serves the node entry, the shared cameras and an explicit fallback notice', () => {
  const page = readFileSync(localFile('/examples/moss.html'),'utf8')
  const { imports } = JSON.parse(page.match(/<script type="importmap">([^<]+)<\/script>/)[1])
  for (const key of ['three','three/webgpu','three/tsl','three/addons/','groundsjs/nodes',
    'weedsjs/geometry','weedsjs/trees','weedsjs/grove','weedsjs/grove-nodes']) {
    const url = imports[key]+(key==='three/addons/' ? 'utils/BufferGeometryUtils.js' : '')
    const file = localFile(new URL(url,'http://localhost/examples/moss.html').pathname)
    assert.ok(file && existsSync(file),key)
  }
  assert.match(page,/new WebGPURenderer/)
  assert.match(page,/WebGL 2 fallback/)
  assert.match(page,/redrawOnRestore/)
  assert.match(page,/onDemand/)
  for (const name of mossPlots) assert.ok(page.includes(name))
})

test('both moss pages serve the plant dependency graph without exposing package internals', () => {
  const seen = new Set()
  function follow(url) {
    if (seen.has(url.pathname)) return
    seen.add(url.pathname)
    const file = localFile(url.pathname)
    assert.ok(file,url.pathname)
    const source = readFileSync(file,'utf8')
    for (const [,name] of source.matchAll(/\bfrom\s*['"](\.\.?\/[^'"]+)['"]/g)) follow(new URL(name,url))
  }
  for (const page of ['/examples/moss.html','/examples/compare-nodes/index.html']) {
    const html = readFileSync(localFile(page),'utf8')
    const { imports } = JSON.parse(html.match(/<script type="importmap">([^<]+)<\/script>/)[1])
    for (const key of ['weedsjs/geometry','weedsjs/trees','weedsjs/grove','weedsjs/grove-nodes'])
      follow(new URL(imports[key],'http://localhost'+page))
  }
  assert.ok(seen.has('/node_modules/weedsjs/src/geometry.js'))
  assert.ok(!seen.has('/node_modules/weedsjs/src/surface-cover.js'))
  assert.ok(seen.has('/node_modules/weedsjs/src/trunk-flare.js'))
  assert.equal(localFile('/node_modules/weedsjs/package.json'),null)
  assert.equal(localFile('/node_modules/weedsjs/src/trees.d.ts'),null)
})

function checkBark(study, tree, options) {
  const { ground, scene, camera, shoots } = study
  const { weather, grounds } = options
  assert.equal(tree.children.length,0)
  assert.ok(tree.geometry.hasAttribute('barkBed'))
  assert.equal(options.litter.bedType,'forest')
  assert.ok(weather.litter > 0 && weather.puddles > 0)
  let pocket = 0, path = 0, np = 0, nw = 0
  for (let i=-32; i<=32; i++) for (let j=-32; j<=32; j++) {
    const x = .05*i, z = .05*j, distance = weather.treeFoot(x,z)
    if (distance>.04 && distance<.15) { pocket+=options.litter.deposit(x,z); np++ }
    if (weather.wear(x,z)>.8) { path+=options.litter.deposit(x,z); nw++ }
  }
  assert.ok(pocket/np>.55 && path/nw<.25,'more leaves at the roots than on the paths')
  // Sample the earth left of the trunk in the close camera, in bed metres.
  const {width,height,data} = ground.uniforms.gDeposit.value.image
  let exposed = 0, shootsOverSoil = 0, samples = 0
  for (let j=0; j<height; j++) for (let i=0; i<width; i++) {
    const x = (i+.5)*10/width-5, z = (j+.5)*10/height-5
    if (x<-.34 || x>-.1 || z<-.36 || z>-.15) continue
    const k = 4*(i+width*j)
    if (data[k]<.11 && data[k+2]>.37) exposed++
    if (data[k]>.48) shootsOverSoil++
    samples++
  }
  assert.ok(exposed>.15*samples && shootsOverSoil>.15*samples,'needle pockets alternate with moss')
  const pine = needleMap(false,true)
  try { assert.ok(ground.uniforms.gNeedles.value.image.data===pine.image.data) }
  finally { pine.dispose() }
  const anchors = new Map()
  let peak = 0, windward = 0, lee = 0, near = 0
  for (const site of weather.barkSites) {
    const { at:[x,y,z], normal, cover } = site
    const h = y-grounds.height(x,z)
    peak = Math.max(peak,h)
    if (h>.15) {
      if (-.89*normal[0]+.38*normal[2]>0) windward+=cover
      else lee+=cover
    }
    if (Math.abs(y-ground.at(x,z))<.035) near++
    assert.ok(Math.abs(Math.hypot(...normal)-1)<1e-6)
    anchors.set(site.at.map(Math.fround).join(),site)
  }
  assert.ok(peak>.25 && peak<=.32)
  assert.ok(windward>100 && windward>3*lee && near>100)
  const normal = new Vector3(), axis = new Vector3()
  camera.coordinateSystem = WebGPUCoordinateSystem
  for (const height of [.3,1.5,10]) {
    study.select({height,wet:.78})
    scene.updateMatrixWorld(true)
    const forms = new Set()
    let active = 0, cost = 0, climb = 0, overlap = 0
    scene.traverseVisible(m => {
      if (!m.isMesh) return
      const g = m.geometry, count = g.isInstancedBufferGeometry ? g.instanceCount : m.count ?? 1
      cost += count*Math.min(g.drawRange.count,g.index?.count ?? g.attributes.position.count)/3*(m.castShadow ? 2 : 1)
    })
    assert.ok(cost<=triangleLimit,height+' m, '+cost+' triangles including casters')
    for (const mesh of shoots) if (mesh.visible) {
      const data = mesh.instanceMatrix.array
      for (let i=0; i<mesh.count; i++) {
        const site = anchors.get(data.subarray(16*i+12,16*i+15).join())
        if (!site) continue
        active++
        const [x,y,z] = site.at
        climb = Math.max(climb,y-grounds.height(x,z))
        if (Math.abs(y-ground.at(x,z))<.045) overlap++
        forms.add(mesh.userData.form)
        axis.fromArray(data,16*i+4).normalize()
        assert.ok(axis.dot(normal.fromArray(site.normal))>.99999)
        assert.ok(Math.abs(mesh.geometry.attributes.mossRank.getY(i)-site.moisture)<1e-6)
      }
    }
    if (height===10) {
      assert.equal(active,0)
      assert.equal(mossInstances(scene,camera),0)
    } else {
      assert.deepEqual(forms,new Set(['cushion','feathery','carpet']))
      assert.ok(active>200 && active<mossInstances(scene,camera))
      assert.ok(climb>.2 && overlap>50,'drawn tufts span the soil and trunk')
    }
  }
  study.select({height:.3,wet:.78})
  const tile = ground.uniforms.gMossTile.value
  for (const backend of ['webgpu','webgl']) {
    const { builder, vertex, fragment } = build(tree,backend)
    assert.match(vertex,/barkBed/)
    assert.ok(builder.uniforms.fragment.some(u=>u.node.value===tile))
    assert.doesNotMatch(fragment,/NaN|undefined|Infinity/)
    const controls = builder.uniforms.fragment.map(u=>u.node)
      .filter(node=>node.updateType==='object' && typeof node.value==='number')
    for (const wet of [0,.78]) {
      study.select({height:.3,wet})
      for (const node of controls) node.update({object:tree})
      assert.ok(controls.some(node=>node.value===wet),'live bark moisture on '+backend)
    }
    const soil = build(ground.mesh,backend)
    assert.doesNotMatch(soil.fragment,/NaN|undefined|Infinity/)
    assert.match(soil.fragment,/1\.953125\b/,'millimetre pine texture')
    assert.match(soil.fragment,/0\.46 .*0\.105 .*0\.092/,'soil roughness under the film')
    assert.ok(soil.builder.uniforms.fragment.filter(u=>u.node.value?.isTexture).length<=16)
  }
}

test('tree, stone and cobble studies use distinct public placement inputs', () => {
  for (const plot of mossPlots) {
    let options
    const study = mossScene({
      createGrounds: o => o,
      createSurfaces(o) {
        options = o
        if (plot==='treeFoot') return nodes.createSurfaces({ ...o, grounds:nodes.createGrounds(o.grounds) })
        return { group:new Group(), quality:o.quality, at:o.grounds.height, update(){}, setWetness(){}, dispose(){} }
      },
    },plot)
    try {
      study.select({height:10,wet:.78})
      assert.ok(study.camera.projectionMatrix.elements.every(Number.isFinite))
      if (plot === 'treeFoot') {
        assert.equal(options.layers[0],'forestFloor')
        assert.equal(options.outcrops,undefined)
        assert.ok(options.weather.treeFoot(.205,-.054)<0 && options.weather.treeFoot(1,1)>0)
        const tree = study.scene.getObjectByName('Oak buttresses')
        assert.ok(tree.material.isNodeMaterial && tree.geometry.hasAttribute('rind'))
        assert.ok(tree.geometry.hasAttribute('uv'))
        const height = options.grounds.height
        assert.ok(height(.54,-.068)>.025)
        const p = tree.geometry.attributes.position
        let out = 0, under = 0
        for (const i of new Set(tree.geometry.index.array)) {
          if (Math.hypot(p.getX(i)-.54,p.getZ(i)+.068)<.32) continue
          const gap = p.getY(i)-height(p.getX(i),p.getZ(i))
          if (gap<-.005) under++
          if (gap>.02) out++
        }
        assert.ok(out>50 && under>50)
        for (const name of ['moisture','shade','wear','age']) assert.equal(typeof options.weather[name],'function')
        // The two paths cross this transect separately before joining.
        const cuts = Array.from({length:121},(_,i) => options.weather.wear(-1,(i-60)*.05)>.8)
        assert.equal(cuts.filter((worn,i)=>worn && !cuts[i-1]).length,2)
        checkBark(study,tree,options)
      } else if (plot === 'slabs') {
        assert.equal(options.weather.growth,'joints')
        const plants = study.scene.getObjectByName('Plantain in open joints')
        assert.ok(plants.material.isNodeMaterial && plants.geometry.hasAttribute('organ'))
        assert.ok(options.weather.age(.123,0)<.1 && options.weather.age(0,0)>.9)
      } else if (plot === 'wildCobbles') {
        assert.equal(options.weather.wear,options.wear)
        assert.equal(options.wear(0,.71),1)
        assert.equal(options.wear(0,-.71),1)
        assert.ok(options.wear(0,0)<.1)
      } else assert.equal(options.weather,undefined)
    } finally { study.dispose() }
  }
})

function report(plan = mossPlan()) {
  const results = []
  const gpu = () => ({ p95:2, count:mossBudget.batches })
  const run = () => ({ triangles:500, calls:8, instances:123, image:'i.png', strip:'s.png', firstDrawMs:200, gpu:gpu() })
  const backends = ['webgl','webgpu']
  for (const backend of backends)
    for (const plot of plan.forestOnly ? ['forestFloor'] : mossPlots)
      for (const view of viewsForMoss(plot,plan.changed))
        results.push({ ...view, plot, path:'nodes', backend, before:run(), after:run(),
          difference:{ mae:2 }, shoots:{ calls:4, triangles:120, hidden:gpu(), visible:gpu() }, darkPeak:0 })
  return { failures:[], results, backends, moss:plan }
}

test('moss reports require every view, the movement strips, paired timers and a dark unlit pass', () => {
  const good = report()
  for (const row of good.results) row.after.gpu.p95 += .1
  assert.deepEqual(mossAudit(good), { expected:64, passed:true, problems:[] })
  const gallery = mossGallery({ ...good, audit:mossAudit(good) })
  assert.ok(gallery.includes('+0.1 ms at p95'))
  for (const row of good.results) {
    row.after.gpu.p95 = row.before.gpu.p95 + mossAllowance(row.backend,row.plot) + .001
    const { problems } = mossAudit(good)
    assert.equal(problems.length,1)
    assert.match(problems[0].reason,row.backend === 'webgl' && row.plot === 'treeFoot' ? /0\.2 ms p95 budget/ : /0\.1 ms p95 budget/)
    row.after.gpu.p95 = row.before.gpu.p95 + .1
  }
  assert.equal(gallery.match(/<img /g).length,256)
  assert.ok(gallery.includes('123 instances · 500 triangles'))
  assert.ok(gallery.includes('10.0m-wet') && gallery.includes('WebGL 2 fallback'))
  for (const backend of good.backends) {
    const target = backend+'-forestFloor-1.5m-wet'
    assert.ok(gallery.includes('href="#'+target+'"') && gallery.includes('id="'+target+'"'))
  }
  for (const damage of [
    rows => rows.pop(),
    rows => rows.push(rows[1]),
    rows => { rows[0].after.firstDrawMs += 1 },
    rows => { rows[0].before.gpu.count-- },
    rows => { rows[0].before = null },
    rows => { rows.at(-1).darkPeak = 2 },
    rows => { rows.at(-1).after.strip = null },
    rows => { rows.at(-1).difference = null },
    rows => { rows[0].wet = .87 },
    rows => { rows[3].shoots.hidden = null },
    rows => { rows[3].shoots.triangles = 0 },
    rows => { rows[3].path = 'classic' },
  ]) {
    const bad = report()
    damage(bad.results)
    assert.ok(!mossAudit(bad).passed,damage.toString())
  }
})

test('focused runs keep the same reference and enforce the full wet forest p95 budget', () => {
  assert.equal(mossReference.slice(0,7),'a845bbe')
  for (const only of [false,true]) {
    const subset = report(mossPlan(true,only))
    assert.equal(subset.moss.reference,mossPlan().reference)
    assert.deepEqual(mossAudit(subset),{ expected:only ? 12 : 24, passed:true, problems:[] })
    if (!only) for (const plot of mossPlots.slice(1)) {
      const row = subset.results.find(r=>r.plot===plot)
      row.after.gpu.p95 += mossAllowance(row.backend,plot)
      assert.equal(mossAudit(subset).passed,true)
      row.after.gpu.p95 += .001
      assert.equal(mossAudit(subset).passed,false)
      row.after.gpu.p95 = row.before.gpu.p95
    }
    const walk = subset.results.find(row => row.height===1.5 && row.wet && row.backend==='webgpu')
    assert.equal(walk.plot,'forestFloor')
    walk.after.gpu.p95 += .101
    assert.equal(mossAudit(subset).passed,false)
    subset.results.splice(subset.results.indexOf(walk),1)
    assert.equal(mossAudit(subset).passed,false)
  }
})

test('the capture bridge routes local modules, writes unique frames and closes on bad input', async t => {
  const folder = await mkdtemp(join(tmpdir(),'grounds-moss-'))
  t.after(() => rm(folder,{ recursive:true, force:true }))
  t.mock.method(console,'log',()=>{})
  const origin = 'http://localhost', backend = 'webgpu', plot = 'forestFloor'
  const path = '/moss-reference/src/nodes/index.js', modules = new Map([[path,Buffer.from('export {}')]])
  const plan = mossPlan(true,true)
  // Only the transport header is under test. No renderer or canvas here.
  function header(width, height) {
    const bytes = Buffer.alloc(33)
    bytes.write('89504e470d0a1a0a',0,'hex')
    bytes.writeUInt32BE(width,16)
    bytes.writeUInt32BE(height,20)
    return 'data:image/png;base64,'+bytes.toString('base64')
  }
  for (const bad of [false,true]) {
    const run = { moss:plan, backends:[backend], failures:[], results:[] }
    let send, saved = 0, closed = 0
    const page = {
      async route(pattern, handle) {
        assert.equal(pattern,origin+'/moss-reference/src/**')
        await handle({request:()=>({url:()=>origin+path}), fulfill:({body})=>assert.equal(body,modules.get(path))})
        assert.equal(handle({request:()=>({url:()=>origin+path+'.missing'}),abort:()=>true}),true)
      },
      exposeFunction(name, callback) { assert.equal(name,'saveMoss'); send = callback },
      async evaluate(fn, options) {
        assert.deepEqual(options,{ plot,changed:true })
        for (const {backend:side,...row} of report(plan).results) if (side===backend) {
          for (const data of [row.before,row.after]) {
            data.image = header(bad ? 1 : 1920,1080)
            data.strip = header(2816,276)
          }
          await send(row)
        }
        return { warnings:[] }
      },
      close() { closed++ },
    }
    await mossChecks({ backend,folder,report:run,modules,origin,save:()=>saved++,open:()=>({page,errors:[]}) })
    assert.equal(closed,1)
    if (bad) {
      assert.match(run.failures[0].reason,/image dimensions/)
      assert.equal(run.results.length,0)
      assert.equal(saved,1)
    } else {
      assert.deepEqual(mossAudit(run),{ expected:6,passed:true,problems:[] })
      assert.equal(saved,6)
      assert.equal((await readdir(join(folder,backend))).length,24)
      for (const row of run.results) for (const data of [row.before,row.after])
        for (const file of [data.image,data.strip]) assert.ok(existsSync(join(folder,file)))
    }
  }
})
