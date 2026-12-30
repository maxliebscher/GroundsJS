// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { HalfFloatType, NearestFilter, PerspectiveCamera, ShaderLib } from 'three'
import { createGroundDepth, createGrounds, createSurfaces, getSurface } from '../src/index.js'
import { strips } from '../src/depth/cache.js'

test('depth converts a local relief hit to view metres before projection', () => {
  const g = createSurfaces({ layers: ['slabs'], size: [.5,.5] })
  const d = createGroundDepth(g, { quality: 'low' })
  try {
    g.group.scale.setScalar(2)
    const s = { ...ShaderLib.standard, uniforms: {} }
    g.mesh.material.onBeforeCompile(s)
    assert.ok(s.fragmentShader.includes('hit*length(modelViewMatrix[0].xyz)/max(.16,V.y)'))
  } finally { d.dispose(); g.dispose() }
})

test('the first depth interval brackets positive relief using two sampled heights', () => {
  const ground = createSurfaces({ size: [.5, .5], layers: ['sand'] })
  const depth = createGroundDepth(ground, { quality: 'low' })
  try {
    const shader = { ...ShaderLib.standard, uniforms: {} }
    ground.mesh.material.onBeforeCompile(shader)
    const ray = shader.fragmentShader.split('if(relief>0.){')[1].split('above=delta;')[0]
    // At 6 mm the first bracket must be [+2, -2] mm. Assuming an
    // empty first sample instead puts the hit at 4.8 mm.
    const first = Number(ray.match(/for\(int i=(\d+);/)[1])
    assert.equal(.008 - first * .004 - .006, .002)
    assert.match(ray, /float delta=y-heightAt\(p\+ray\*y,/)
    assert.match(ray, /if\(i>0\) hit\+=\.004\*delta\/\(delta-above\)/,
      'a hit at the very top has no previous sample to interpolate with')
  } finally { depth.dispose(); ground.dispose() }
})

test('switching quality removes and restores the depth footprints of loose stones', () => {
  const ground = createSurfaces({ size: [1, 1], layers: ['ploughed'], quality: 'low' })
  const depth = createGroundDepth(ground, { quality: 'low' })
  const camera = new PerspectiveCamera()
  let contacts
  const renderer = {
    getRenderTarget() {}, getActiveCubeFace() {}, getActiveMipmapLevel() {}, setRenderTarget() {},
    render(quad) { contacts = quad.material.uniforms.dContacts.value },
  }
  try {
    for (const quality of ['low', 'medium', 'low', 'high']) {
      ground.setQuality(quality)
      assert.ok(depth.update(renderer, camera) > 0, 'refresh cached contacts on ' + quality)
      assert.equal(contacts.image.data.some(Boolean), quality !== 'low')
    }
  } finally { depth.dispose(); ground.dispose() }
})

test('relief preserves float terrain heights without float linear filtering', () => {
  const ground = createSurfaces({ size: [.5, .5], layers: ['slabs'] })
  const depth = createGroundDepth(ground, { quality: 'low' })
  try {
    const s = { ...ShaderLib.standard, uniforms: {} }
    ground.mesh.material.onBeforeCompile(s)
    assert.equal(s.uniforms.dTerrain.value.minFilter, NearestFilter)
    assert.equal(s.uniforms.dTerrain.value.magFilter, NearestFilter)
    assert.equal(s.uniforms.dState.value.type, HalfFloatType)
    for (const code of [s.vertexShader, s.fragmentShader]) {
      assert.match(code, /texelFetch\(/)
      assert.doesNotMatch(code, /textureLod\(dTerrain/)
    }
  } finally { depth.dispose(); ground.dispose() }
})

test('clod gradients follow the two ground axes in view space before and after depth', () => {
  const ground = createSurfaces({ size: [1, 1], layers: ['ploughed'] })
  const clod = ground.group.getObjectByName('grounds-clods').children[0]
  function shader() {
    const s = { ...ShaderLib.standard, uniforms: {} }
    clod.material.onBeforeCompile(s)
    return s
  }
  const plain = shader()
  assert.match(plain.vertexShader, /gritX=normalize\(modelViewMatrix\[0\]\.xyz\)/)
  assert.match(plain.vertexShader, /gritZ=normalize\(modelViewMatrix\[2\]\.xyz\)/)
  assert.match(plain.fragmentShader, /gritX\*bump.x\+gritZ\*bump.y/)
  const depth = createGroundDepth(ground, { quality: 'low' })
  assert.match(shader().fragmentShader, /dFdx\(crustHeight\)/)
  depth.dispose()
  assert.equal(shader().fragmentShader, plain.fragmentShader)
  ground.dispose()
})

test('relief is tangent even without growth and depth restores a steep unit normal', () => {
  const ground = createSurfaces({ size: [.5, .5], layers: ['slabs'], grounds: createGrounds({ height: x => 2*x }) })
  const depth = createGroundDepth(ground, { quality: 'low' })
  try {
    const s = { ...ShaderLib.standard, uniforms: {} }
    ground.mesh.material.onBeforeCompile(s)
    assert.match(s.fragmentShader, /#endif\s+reliefNormal-=wn\*dot\(wn,reliefNormal\);/)
    const [, x, z] = s.uniforms.dTerrain.value.image.data
    assert.ok(Math.abs(Math.sqrt(1 - x*x - z*z) - 1 / Math.sqrt(5)) < 1e-5)
    assert.match(s.vertexShader, /objectNormal=.*sqrt\(max\(0\.,1\.-dot\(field.yz,field.yz\)/)
  } finally { depth.dispose(); ground.dispose() }
})

test('terrain horizon cancels a tilted plane and occludes a trench', async () => {
  const {terrainSky}=await import('../src/depth/horizon.js')
  const data=new Float32Array(4*17*9)
  for(let i=0;i<153;i++) data[4*i]=i%17+2*Math.floor(i/17)
  terrainSky(data,17,9,1,2)
  for(let i=0;i<153;i++) assert.equal(data[4*i+3],1)
  data[76*4]-=2
  terrainSky(data,17,9,1,2)
  assert.ok(data[76*4+3]<.5)
  assert.equal(data[75*4+3],1)
})

test('layer placement changes uniforms but leaves both ground programs reusable', () => {
  function programs(layer) {
    const ground = createSurfaces({ size: [.5, .5], layers: [layer] })
    const mat = ground.mesh.material
    const shader = { ...ShaderLib.standard, uniforms: {} }
    mat.onBeforeCompile(shader)
    const key = mat.customProgramCacheKey()
    const depth = createGroundDepth(ground, { quality: 'low' })
    let cache
    depth.prepare({ getRenderTarget() {}, setRenderTarget() {}, getActiveCubeFace() {}, getActiveMipmapLevel() {},
      compile(quad) { cache = quad.material.fragmentShader } })
    depth.dispose()
    ground.dispose()
    return { key, source: shader.fragmentShader, cache, uniforms: shader.uniforms }
  }
  for (const surface of ['slabs', 'clinker']) {
    const a = programs(surface), b = programs({ surface, angle: .37, scale: 3, tint: [.2,.3,.4] })
    assert.ok(a.source === b.source && a.key === b.key, surface)
    assert.ok(a.cache === b.cache, surface + ' depth')
    assert.ok(Object.keys(a.uniforms).some(k => a.uniforms[k].value?.isVector3 &&
      !a.uniforms[k].value.equals(b.uniforms[k].value)))
  }
})

test('a rotated bake reads in ground space and shades in its own frame in both passes', () => {
  const ground = createSurfaces({ size: [.6, .6], layers: [{ surface: 'clinker', scale: 3, angle: Math.PI / 2 }] })
  const s = { ...ShaderLib.standard, uniforms: {} }
  ground.mesh.material.onBeforeCompile(s)
  let page
  const depth = createGroundDepth(ground, { quality: 'low' })
  try {
    depth.prepare({ getRenderTarget() {}, setRenderTarget() {}, getActiveCubeFace() {}, getActiveMipmapLevel() {},
      compile(quad) { page = quad.material.fragmentShader } })
    for (const code of [s.fragmentShader, page]) {
      const start = code.indexOf('readBake(gBake0')
      const layer = code.slice(start, code.indexOf('t.colour', start)).replace(/\s/g, '')
      assert.match(layer, /readBake\(gBake0,p,[\d.]+\*frame.z\)/)
      assert.match(layer, /bakedSlope=R\*bakedSlope/)
      assert.match(layer, /gDx=R\*wx\/frame.z/)
      assert.match(layer, /gSunL=vec3\(R\*gSun.xz/)
      assert.match(layer, /clinkerSurface.*t.slope=t.slope\*R/)
      assert.match(layer, /t.depth\*=frame.z/)
    }
    assert.match(s.fragmentShader, /gV = vec3\(R\*V.xz/)
  } finally { depth.dispose(); ground.dispose() }
})

test('different custom surface functions cannot reuse a WebGL program', () => {
  const source = getSurface('slabs')
  const a = createSurfaces({ layers: [{ surface: source }], size: [.5, .5] })
  const b = createSurfaces({ layers: [{ surface: { ...source, glsl: 'void slabsSurface(vec2 p,inout Surface s){ s.rough=.9; }' } }], size: [.5, .5] })
  try { assert.ok(a.mesh.material.customProgramCacheKey() !== b.mesh.material.customProgramCacheKey()) }
  finally { a.dispose(); b.dispose() }
})

test('a far group and camera move together without shifting cached texels', () => {
  const ground = createSurfaces({ size: [2,2], layers: ['cobbles'] })
  const depth = createGroundDepth(ground, { quality: 'low' })
  const camera = new PerspectiveCamera()
  const renderer = { getRenderTarget() {}, setRenderTarget() {}, getActiveCubeFace() {}, getActiveMipmapLevel() {}, render() {} }
  try {
    camera.position.set(0,.35,.25)
    const expected = depth.update(renderer, camera)
    assert.ok(expected > 0)
    ground.group.position.set(10000, 30, -10000)
    camera.position.add(ground.group.position)
    depth.invalidate()
    assert.equal(depth.update(renderer, camera), expected)
    const s = { ...ShaderLib.standard, uniforms: {} }
    ground.mesh.material.onBeforeCompile(s)
    assert.ok(s.uniforms.dEye.value.distanceTo({x:0,y:.35,z:.25}) < 1e-10)
    assert.ok(!s.fragmentShader.includes('viewMatrix*vec4(gWp+V'))
  } finally { depth.dispose(); ground.dispose() }
})

test('plain and walked sand cannot share a depth program', async () => {
  const { trail } = await import('../examples/depth-landscape.js')
  function key(depthFinish) {
    const ground = createSurfaces({ size: [1,1], layers: [{ surface: { ...getSurface('sand'), depthFinish } }] })
    const material = ground.mesh.material
    const base = material.customProgramCacheKey()
    const depth = createGroundDepth(ground, { quality: 'low' })
    const code = material.customProgramCacheKey()
    depth.dispose()
    assert.equal(material.customProgramCacheKey(), base)
    ground.dispose()
    return code
  }
  assert.notEqual(key(trail), key(undefined))
})

test('high depth keeps nearby clods after the shared triangle budget', () => {
  const ground = createSurfaces({ size:[3,3], layers:['tilth'] })
  const depth = createGroundDepth(ground)
  const eye = new PerspectiveCamera()
  eye.position.set(0,.4,0)
  ground.update(eye)
  const clods = ground.group.getObjectByName('grounds-clods')
  assert.ok(clods.children.some(m => m.visible && m.count > 0))
  depth.dispose()
  ground.dispose()
})

test('rolling pages update each exposed world texel exactly once', () => {
  const n = 16
  for (const [x,y] of [[-8,-8],[13,15],[-19,7]]) {
    for (const dx of [-20,-16,-7,0,1,16,19]) for (const dy of [-16,-4,0,9,23]) {
      const expected = new Set()
      for (let i=x+dx;i<x+dx+n;i++) for(let j=y+dy;j<y+dy+n;j++) {
        if (i<x || i>=x+n || j<y || j>=y+n) expected.add(i+','+j)
      }
      strips(n,x,y,x+dx,y+dy,(u,v,w,h,ox,oy)=>{
        assert.ok(u>=0 && v>=0 && u+w<=n && v+h<=n)
        assert.ok(ox%n===0 && oy%n===0)
        for(let i=u;i<u+w;i++) for(let j=v;j<v+h;j++) assert.ok(expected.delete((ox+i)+','+(oy+j)))
      })
      assert.equal(expected.size,0)
    }
  }
})

test('depth preserves footing, restores the old shader and skips stationary work', () => {
  const ground=createSurfaces({size:[10,10],layers:['cobbles',{surface:'sand',mask:x=>.5+x}]})
  const mesh=ground.mesh, geometry=mesh.geometry, compile=mesh.material.onBeforeCompile
  const footing=ground.surfaceAt(.1,.2)
  const camera=new PerspectiveCamera(), old={}
  let target=old
  const renderer={
    autoClear:true,
    getRenderTarget:()=>target,
    getActiveCubeFace:()=>0,
    getActiveMipmapLevel:()=>0,
    setRenderTarget:t=>{target=t},
    render(){assert.equal(target.textures.length,2)}
  }
  const depth=createGroundDepth(ground,{quality:'low'})
  const shader={...ShaderLib.standard,uniforms:{}}
  mesh.material.onBeforeCompile(shader,renderer)
  assert.doesNotMatch(shader.fragmentShader,/#define LEVEL 2/)
  assert.ok(shader.fragmentShader.includes("if (mask[0] < 1.) { Surface t = blank;"))
  assert.ok(shader.fragmentShader.includes("float a = driftCover(p,m,s.depth,t)"))
  assert.match(shader.fragmentShader,/readDepth\(p,V/)
  assert.doesNotMatch(shader.fragmentShader, /outgoingLight=mix\(outgoingLight,vec3/)
  assert.match(shader.vertexShader,/heightAt\(point/)
  assert.equal(depth.update(renderer,camera),3*512**2)
  assert.equal(renderer.autoClear,true)
  assert.equal(target,old)
  assert.equal(depth.update(renderer,camera),0)
  camera.position.x=.008
  assert.equal(depth.update(renderer,camera),8*512)
  depth.invalidate()
  assert.equal(depth.update(renderer,camera),3*512**2)
  assert.deepEqual(ground.surfaceAt(.1,.2),footing)
  camera.position.y=1.7
  depth.invalidate()
  assert.equal(depth.update(renderer,camera),2*512**2)
  camera.position.y=.4
  assert.equal(depth.update(renderer,camera),512**2)
  camera.position.y=0
  camera.position.x=30
  assert.equal(depth.update(renderer,camera),0)
  camera.position.x=0
  assert.equal(depth.update(renderer,camera),3*512**2)
  ground.setWear(.1)
  assert.equal(depth.update(renderer,camera),3*512**2)
  depth.setEnabled(false)
  assert.equal(depth.update(renderer,camera),0)
  assert.equal(mesh.geometry,geometry)
  depth.setEnabled(true)
  depth.dispose()
  assert.equal(mesh.material.onBeforeCompile,compile)
  assert.equal(mesh.geometry,geometry)
  ground.dispose()
})

test('shoots stay on the paved portion and release their geometry when detached', () => {
  const ground = createSurfaces({
    size: [4, 8],
    layers: ['sand', {surface: 'cobbles', mask: (x, z) => z > 0 ? 1 : 0}],
  })
  const depth = createGroundDepth(ground, {quality: 'low'})
  const shoots = ground.group.getObjectByName('grounds-joint-sprigs')
  const camera = new PerspectiveCamera()
  const renderer = {
    getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    setRenderTarget() {}, render() {},
  }
  camera.position.z = -2
  depth.update(renderer, camera)
  assert.equal(shoots.visible, false)
  camera.position.z = 2
  depth.update(renderer, camera)
  assert.equal(shoots.visible, true)
  const full = shoots.geometry.instanceCount
  camera.position.x = 2
  depth.update(renderer, camera)
  assert.ok(shoots.geometry.instanceCount > 0 && shoots.geometry.instanceCount < full)
  depth.setEnabled(false)
  assert.equal(shoots.visible, false)
  let released = false
  const { index, attributes } = shoots.geometry
  assert.equal(index.count, 45)
  assert.equal(attributes.position.count, 21)
  for (const i of index.array) assert.ok(i < attributes.position.count)
  shoots.geometry.addEventListener('dispose', () => { released = true })
  depth.dispose()
  assert.equal(released, true)
  assert.equal(shoots.parent, null)
  ground.dispose()
})

test('study height cache preserves the terrain lattice and both edges', async () => {
  const {studyHeight, landscape}=await import('../examples/depth-landscape.js')
  let north=0,south=0
  const side=sign=>['slabs',{surface:'sand',mask:()=>{ if(sign>0) north++; else south++; return .5 }}]
  const lazy=studyHeight(side(1),side(-1))
  assert.equal(north+south,0)
  lazy(-2,6)
  assert.equal(south,0)
  const visits=north
  assert.ok(visits>0)
  lazy(2,6)
  assert.equal(north,visits)
  const seam=lazy(.32,0)
  lazy(.32,-.01)
  assert.ok(south>0)
  assert.equal(lazy(.32,0),seam)
  const sample=studyHeight()
  for(let i=0;i<=500;i+=25) for(let j=0;j<=500;j+=5){
    const x=i*.08-20,z=j*.08-20
    assert.ok(Math.abs(sample(x,z)-landscape(x,z))<1e-6)
  }
  assert.equal(sample(21,5),landscape(21,5))
  const sand=getSurface('sand')
  const layered=studyHeight(['slabs',{surface:sand,mask:()=>.75,scale:2,angle:Math.PI/2}],['tilth'])
  assert.ok(Math.abs(layered(2,4)-landscape(2,4)-1.5*sand.swell(2,-1))<1e-6)
  assert.ok(Math.abs(layered(2,-4)-landscape(2,-4)-getSurface('tilth').swell(2,-4))<1e-6)
})

test('both study sheets keep a continuous paved crown and an accessible cross bank', async () => {
  const {edge, endBank, drift, landscape, spill} = await import('../examples/depth-landscape.js')
  const road=edge('cobbles',4), dune=edge('sand',-4)
  for(let i=-200;i<=200;i++){
    const x=i*.1
    assert.equal(road.mask(x,.05),1)
    assert.equal(dune.mask(x,-.05), spill(x,-.05))
    assert.equal(dune.mask(x,0),spill(x,0))
    assert.equal(drift(x,0),0)
    assert.ok(Math.abs(spill(x,-.001)-spill(x,.001))<.005)
    assert.ok(Math.abs(landscape(x,-.001)-landscape(x,.001))<.003)
  }
  assert.ok(endBank(19.8,0)>.16)
  assert.equal(landscape(19.8,0),endBank(19.8,0))
})

test('the study wheel bed compresses the high wear lane and deposits rubble elsewhere', async () => {
  const { landscape, wear, rubble, spill } = await import('../examples/depth-landscape.js')
  let lanes = 0, banks = 0
  for (let i = 0; i < 250; i++) {
    const x = .04 * i
    let track = 8
    for (let j = 0; j < 80; j++) {
      const z = 8 + j * .02
      if (wear(x,z) > wear(x,track)) track = z
    }
    assert.ok(landscape(x,track) < landscape(x,8))
    if (rubble.accept(x,track)) lanes++
    if (rubble.accept(x,8)) banks++
    assert.ok(Math.abs(landscape(x,-.0001)-landscape(x,.0001)) < .001)
    for (const sign of [-1,1]) {
      let lane = 0
      for (let k=1;k<31;k++) if (wear(x,sign*k*.05)>wear(x,lane)) lane=sign*k*.05
      assert.ok(landscape(x,lane)-.126*spill(x,lane)**2<-.012 && wear(x,lane)>.7)
    }
  }
  assert.ok(banks > lanes * 3)
  assert.ok(rubble.radius[1] >= 10*rubble.radius[0])
  const { runnel } = await import('../examples/depth-landscape.js')
  let wet = 0, dry = 0, beds = 0, sides = 0
  for (let i=0;i<120;i++) for (let j=-8;j<=8;j++) {
    const x=i*.071, z=8+j*.04
    if (runnel(x,z)>.7) {
      beds++
      if (rubble.accept(x,z)) wet++
    } else {
      sides++
      if (rubble.accept(x,z)) dry++
    }
  }
  assert.ok(wet/beds > 2*dry/sides)
})

test('grass and split straw retain independent, complete tile buffers', async () => {
  const { stems } = await import('../examples/depth-stems.js')
  const ground = { at: () => 0, layers: [null, null, {mask: () => 1}] }
  for(const grass of [true,false]){
    const tiles=stems(ground,grass).children
    assert.equal(tiles.length,10)
    for(let i=0;i<tiles.length;i++){
      const {attributes,index}=tiles[i].geometry
      const {position,color,normal}=attributes
      assert.equal(position.count,color.count)
      assert.equal(position.count,normal.count)
      assert.ok(position.count>0 && index.count%3===0)
      assert.ok(index.array.every(k=>k<position.count))
      assert.ok(normal.array.every(Number.isFinite))
      tiles[i].geometry.computeBoundingBox()
      const box=tiles[i].geometry.boundingBox
      assert.ok(box.min.x>=4*i-20.4 && box.max.x<=4*i-15.6)
    }
  }
})

test('static scatter attenuates only sky and clips at the sheet edge', async () => {
  const { scatterSky }=await import('../src/depth/horizon.js')
  const data=new Float32Array(4*6*4).fill(1)
  const matrix=new Float32Array(16)
  matrix[0]=.08
  matrix[12]=2
  matrix[14]=3
  scatterSky({data,width:6,height:4},{x:2,y:3,z:.5,w:.3},{instanceMatrix:{array:matrix},count:1})
  assert.ok(data[3]<data[7] && data[7]<1)
  assert.equal(data[23],1)
  assert.ok(data.every((v,i)=>i%4===3 ? v>0 && v<=1 : v===1))
})

test('quality-added static clods upload their changed terrain sky map', () => {
  const ground=createSurfaces({size:[1,1],layers:['ploughed'],quality:'low'})
  const depth=createGroundDepth(ground,{quality:'low'})
  let marked=0
  // Mark the new batch synchronously when its group reaches the ground. This
  // runs before details.onQuality collects it, exercising the real collect path.
  ground.group.addEventListener('childadded',({child})=>{
    if(child.name!=='grounds-clods') return
    child.traverse(object=>{
      if(object.isInstancedMesh){object.userData.staticBed=true;marked++}
    })
  })
  const shader={...ShaderLib.standard,uniforms:{}}
  try {
    ground.mesh.material.onBeforeCompile(shader)
    const map=shader.uniforms.dTerrain.value
    const before=Float32Array.from(map.image.data)
    const version=map.version
    ground.setQuality('high')
    assert.ok(marked>0,'the quality-added clods must reach the static scatter branch')
    assert.ok(map.image.data.some((value,index)=>index%4===3 && value<before[index]),
      'collect must attenuate at least one terrain sky sample')
    assert.ok(map.version>version,'a changed terrain buffer needs another texture upload')
    const scattered=Float32Array.from(map.image.data), uploaded=map.version
    ground.setQuality('low')
    ground.setQuality('high')
    assert.equal(map.version,uploaded,'reusing the clod batches must not dirty terrain again')
    assert.deepEqual(map.image.data,scattered,'down-up quality changes must not double-count static scatter')
  } finally { depth.dispose(); ground.dispose() }
})

test('shadow texels stay fixed through a subpixel step under oblique light', async () => {
  const {DirectionalLight}=await import('three')
  const {followSun}=await import('../examples/depth-shadow.js')
  const light=new DirectionalLight()
  light.position.set(-1,.32,-.55)
  const aim=followSun(light)
  const direction=light.position.clone().normalize()
  aim(.001,.001)
  const delta=light.position.clone()
  aim(0,0)
  delta.sub(light.position)
  assert.ok(delta.cross(direction).length()<1e-8)
  aim(11.9,-8.6)
  assert.ok(light.position.clone().sub(light.target.position).normalize().distanceTo(direction)<1e-8)
})

test('both soil sizes close each edge once in each direction', async () => {
  const { fracture }=await import('../src/depth/fracture.js')
  for(const count of [23,35]){
    const shape=fracture({attributes:{position:{count,getY:()=>-.63}}})
    const edges=new Set()
    const ids=shape.index.array
    for(let i=0;i<ids.length;i+=3){
      for(let j=0;j<3;j++){
        const a=ids[i+j], b=ids[i+(j+1)%3]
        assert.notEqual(a,b)
        assert.ok(!edges.has(a+','+b))
        edges.add(a+','+b)
      }
    }
    for(const edge of edges) assert.ok(edges.has(edge.split(',').reverse().join(',')))
    assert.ok(shape.attributes.normal.array.every(Number.isFinite))
  }
})

test('debris tiling preserves instance colour, position and shadow flags', async () => {
  const { tilePieces }=await import('../examples/depth-breakout.js')
  const { InstancedMesh, Color, Matrix4, BoxGeometry }=await import('three')
  const src=new InstancedMesh(new BoxGeometry(),undefined,4)
  src.castShadow=src.receiveShadow=src.userData.staticBed=true
  const x=[-5.01,0,-5,1]
  for(let i=0;i<x.length;i++){
    src.setMatrixAt(i,new Matrix4().makeTranslation(x[i],0,0))
    src.setColorAt(i,new Color(i/4,0,0))
  }
  const tiles=tilePieces(src).children
  assert.equal(tiles.length,3)
  const seen=[]
  for(const tile of tiles){
    assert.ok(tile.castShadow && tile.receiveShadow && tile.userData.staticBed)
    for(let i=0;i<tile.count;i++){
      const id=tile.instanceColor.getX(i)*4
      assert.equal(tile.instanceMatrix.array[16*i+12],Math.fround(x[id]))
      seen.push(id)
    }
  }
  assert.deepEqual(seen.sort(),[0,1,2,3])
})

test('depth preparation restores the active cube face and mip even on a compiler error', () => {
  const ground=createSurfaces({size:[1,1],layers:['slabs']})
  const depth=createGroundDepth(ground,{quality:'low'})
  const saved=[{},3,2]
  let current=saved
  const renderer={
    getRenderTarget:()=>current[0],
    getActiveCubeFace:()=>current[1],
    getActiveMipmapLevel:()=>current[2],
    setRenderTarget(...args){current=args},
    compile(quad){
      assert.equal(current[0].textures.length,2)
      assert.ok(quad.material.isShaderMaterial)
      throw new Error('test compiler failure')
    }
  }
  assert.throws(()=>depth.prepare(renderer),/test compiler failure/)
  assert.deepEqual(current,saved)
  assert.equal(current[0],saved[0])
  depth.dispose()
  ground.dispose()
})

test('scrub reaches the conifers before the instance pool fills', async () => {
  const {surroundings,bankContact}=await import('../examples/depth-sky.js')
  const {Scene,Matrix4}=await import('three')
  const scene=new Scene()
  surroundings(scene,()=>0,{},bankContact())
  const brush=scene.getObjectByName('depth-scrub')
  assert.ok(brush.count<brush.instanceMatrix.count)
  const matrix=new Matrix4()
  let reach=0
  for(let i=0;i<brush.count;i++){
    brush.getMatrixAt(i,matrix)
    reach=Math.max(reach,Math.abs(matrix.elements[12]),Math.abs(matrix.elements[14]))
  }
  assert.ok(reach>42 && reach<=43)
})
