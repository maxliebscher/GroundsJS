import test from 'node:test'
import assert from 'node:assert/strict'
import { Raycaster, ShaderLib, Vector3 } from 'three'
import { createStoneField, createSurfaces } from '../src/index.js'

test('laid stone footing meets the rendered crown at arbitrary cuts', () => {
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0))
  for (const pattern of ['rows', 'fan', 'segment', 'yellow', 'walk', 'lanes', 'river', 'crazy']) {
    const ground = createStoneField({ pattern, size: [3, 3] })
    const parts = ground.group.children.filter(m => m !== ground.mesh && !m.isInstancedMesh)
    ground.group.updateMatrixWorld()
    let found = 0
    for (let i = 0; i < 30; i++) {
      const x = Math.sin(23 * i) * 1.46,
        z = Math.cos(5 * i) * 1.45
      ray.ray.origin.set(x, 1, z)
      const hit = ray.intersectObjects(parts, false)[0]
      if (!hit || hit.point.y < ground.layers[0].surface.swell(x, z)) continue
      const step = ground.surfaceAt(x, z)
      assert.equal(step.kind, 'stone')
      assert.equal(step.height, ground.at(x, z))
      assert.ok(Math.abs(step.height - hit.point.y) < 1e-6, pattern)
      found++
    }
    assert.ok(found > 5, pattern)
    assert.equal(ground.at(1.51, 0), null)
    ground.setWetness(1)
    assert.ok(ground.surfaceAt(0, 0).wet > 0.5)
    ground.dispose()
  }
})
test('lighter stone meshes use fewer vertices and release their batches', () => {
  const count = quality => {
    const ground = createStoneField({ pattern: 'fan', size: [2, 2], quality })
    const geometry = ground.group.children[1].geometry
    let disposed = false
    geometry.addEventListener('dispose', () => { disposed = true })
    ground.dispose()
    assert.ok(disposed)
    return geometry.attributes.position.count
  }
  assert.ok(count('low') < count('high'))
  assert.throws(() => createStoneField({ pattern: 'brickwork' }), RangeError)
})
test('failed asphalt supports the kerb above the road and dips into the pothole', () => {
  const ground = createSurfaces({ layers: ['brokenAsphalt'], size: [4, 4] })
  assert.equal(ground.surfaceAt(0, 0).kind, 'asphalt')
  assert.ok(ground.at(0, 0) < -0.035)
  assert.ok(ground.at(0.91, 0) > 0.04)
  ground.dispose()
})

test('the walk drain follows the bed and the guide course covers its strip', () => {
  const river = createStoneField({pattern: 'river', size: [3,3]})
  let exposed = 0
  for (let i = 0; i < 80; i++) {
    const z = i * 0.031 - 1.24
    if (river.at(-0.58, z) > river.layers[0].surface.swell(-0.58, z)) exposed++
  }
  assert.ok(exposed > 32)
  river.dispose()
  const walk = createStoneField({pattern: 'walk', size: [3,3]})
  const x = -0.98 + 0.34 * Math.sin(-0.7 * 0.62)
  assert.ok(Math.abs(walk.at(x, -0.7) - walk.layers[0].surface.swell(x, -0.7) - 0.0125) < 1e-6)
  walk.dispose()
})

test('both flangeways cross the opposite running head', () => {
  const ground = createSurfaces({ layers: ['tramJunction'], size: [8,8] })
  for (const x of [-1,1]) {
    const rail = x * (1.62 - 0.6985)
    assert.equal(ground.surfaceAt(rail,0).depth,-0.012)
    const head = x * (1.62 - 0.7465)
    assert.equal(ground.surfaceAt(head,0).depth,0)
    assert.equal(ground.surfaceAt(head,(1.59 - 0.6985 - 0.28*head)/0.96).depth,-0.012)
  }
  ground.dispose()
})

test('asphalt subsidence clears ironwork and ends outside the wheel strip', () => {
  const ground = createSurfaces({layers:['brokenAsphalt'], size:[4,4]})
  const {swell} = ground.layers[0].surface
  assert.equal(swell(-0.92,-0.03), 0)
  assert.equal(swell(0.48,-0.78), 0)
  assert.equal(swell(-1.6,1), 0)
  assert.ok(swell(0.12,1) < 0)
  ground.dispose()
})

test('reclaimed courses keep their datum across plot sizes', () => {
  const small = createStoneField({pattern:'rows',size:[2,2]})
  const wide = createStoneField({pattern:'rows',size:[5,5]})
  for (let i=0;i<60;i++) {
    const x=0.56*Math.sin(7*i), z=0.5*Math.cos(i)
    assert.ok(Math.abs(small.at(x,z)-wide.at(x,z)) < 0.0001)
  }
  small.dispose()
  wide.dispose()
})

test('fan stones and footing descend into the same local hollow', () => {
  const field = createStoneField({pattern:'fan',size:[5,5]})
  const floor = field.layers[0].surface.swell
  assert.ok(floor(1.06,-1.32) < floor(1.06,-0.26)-0.022)
  assert.ok(field.at(1.06,-1.32) < field.at(1.06,-0.26)-0.015)
  field.dispose()
})

test('rain fills low fan joints without moving the footing and drains on drying', () => {
  const ground=createStoneField({pattern:'fan',size:[6,6]})
  const y=ground.at(1.06,-1.32), dry=ground.group.children.length
  ground.setWetness(0.6)
  assert.ok(ground.group.children.length > dry)
  assert.equal(ground.surfaceAt(1.06,-1.32).wet,1)
  assert.equal(ground.at(1.06,-1.32),y)
  ground.setWetness(0)
  assert.equal(ground.group.children.length,dry)
  assert.equal(ground.surfaceAt(1.06,-1.32).wet,0)
  ground.dispose()
})

test('carriageway courses start at the kerb regardless of street width', () => {
  const narrow=createStoneField({pattern:'fan',size:[7,6]})
  const wide=createStoneField({pattern:'fan',size:[14,8]})
  for (let i=0;i<36;i++) {
    const x=(i%2 ? 1 : -1)*(1.96+i*.031), z=Math.sin(i*21)
    assert.ok(Math.abs(narrow.at(x,z)-wide.at(x,z))<1e-5)
  }
  narrow.dispose()
  wide.dispose()
})

test('the roundel has a solid centre tessera with joints on both sides', () => {
  const ground=createSurfaces({layers:['romanMosaic'],size:[2,2]})
  const {depth}=ground.layers[0].surface
  assert.ok(depth(0,0)>-0.001)
  for (const x of [-0.0105,0.0105]) assert.equal(depth(x,0),-0.004)
  ground.dispose()
})

test('flagged footways step down at the crossing on both sides', () => {
  const field=createStoneField({pattern:'fan',size:[12,16]})
  for (const sign of [-1,1]) {
    const rise=z=>field.at(sign*4.74,z)-field.at(sign*4.44,z)
    assert.ok(rise(0)>.085)
    assert.ok(rise(-7)<.05)
  }
  field.dispose()
})

test('rotated pools use their own basin index, radii and waterline', () => {
  const field = createStoneField({ pattern: 'fan', size: [6, 6], wetness: .8 })
  try {
    field.group.position.set(50, 2, 5)
    field.group.rotation.y = Math.PI / 2
    field.group.updateMatrixWorld()
    const pools = field.group.children.filter(m => m.geometry.type === 'CircleGeometry')
    assert.ok(pools.length > 1)
    for (const [i, pool] of pools.entries()) {
      const shader = { ...ShaderLib.standard, uniforms: {} }
      pool.material.onBeforeCompile(shader)
      assert.doesNotMatch(shader.vertexShader, /modelMatrix\[\d\]/)
      assert.ok(pool.geometry.attributes.poolIndex.array.every(v => v === i))
      assert.ok(Math.abs(shader.uniforms.waterline.value[i] - pool.position.y) < 1e-6)
      assert.ok(shader.fragmentShader.includes('poolFrame'))
    }
    const shader = { ...ShaderLib.standard, uniforms: {} }
    field.group.children[1].material.onBeforeCompile(shader)
    assert.ok(shader.vertexShader.includes('vPave = pavePoint.xyz;'))
  } finally { field.dispose() }
})

test('stone pools light their sediment and bank through the standard dielectric material', () => {
  const field = createStoneField({ pattern: 'fan', size: [5, 5], wetness: .8 })
  try {
    const pool = field.group.children.find(m => m.geometry.type === 'CircleGeometry')
    const shader = { ...ShaderLib.standard, uniforms: {} }
    pool.material.onBeforeCompile(shader)
    assert.equal(pool.material.metalness, 0)
    assert.match(shader.fragmentShader, /\.02\+\.98\*pow\(angle,5\.\)/)
    assert.doesNotMatch(shader.fragmentShader, /outgoingLight=mix\(|mix\(outgoingLight,vec3/)
    assert.match(shader.fragmentShader, /diffuseColor.rgb=mix\(sediment/)
  } finally { field.dispose() }
})

test('rain switching preserves the local reflection map and releases it on disposal', () => {
  const field=createStoneField({pattern:'fan',size:[6,6]})
  function bank() {
    const pool=field.group.children.find(m=>m.geometry.type==='CircleGeometry')
    const shader={uniforms:{},vertexShader:'',fragmentShader:''}
    pool.material.onBeforeCompile(shader)
    return shader.uniforms.bankHeight.value
  }
  field.setWetness(.4)
  const map=bank()
  assert.ok(map.image.data.some(x=>x>0))
  field.setWetness(0)
  field.setWetness(.8)
  assert.equal(bank(),map)
  let released=false
  map.addEventListener('dispose',()=>{released=true})
  field.dispose()
  assert.ok(released)
})

test('river socket occlusion is populated only at high quality', () => {
  for (const quality of ['low','high']) {
    const field=createStoneField({pattern:'river',quality,size:[3,3]})
    const map=field.uniforms.gSockets?.value
    if (quality==='high') {
      assert.ok(map.image.data.some(x=>x>140))
      assert.ok(map.image.data.some(x=>x<60))
    } else assert.equal(map,undefined)
    field.dispose()
  }
})

test('yellow lines remain on the carriageway below the raised footway', () => {
  const field=createStoneField({pattern:'yellow',size:[4,4]})
  for (const z of [-1.4,-.23,.3,1.3]) {
    const road=field.at(.125,z)
    assert.ok(field.at(.55,z)-road>.07)
    assert.ok(field.at(.94,z)-road>.07)
    assert.ok(field.at(.32,z)<.025)
  }
  field.dispose()
})

test('crossing kerbs drop between the painted bars on both approaches', () => {
  const street=createSurfaces({layers:['zebraCrossing'], size:[10,10]})
  for (const x of [-4.6,4.6]) {
    assert.ok(street.at(x,3.8)-street.at(x,0)>.07)
    assert.ok(street.at(x,0)<.025)
  }
  street.dispose()
})

test('tram footways turn back at all four exits', () => {
  const ground=createSurfaces({layers:['tramJunction'],size:[18,18]})
  for (const x of [-7,7]) for (const z of [-8,8]) {
    assert.ok(ground.at(x,z) > ground.at(x,-.28*x/.96)+.045)
    assert.ok(ground.at(x,z) > ground.at(0,z)+.045)
  }
  ground.dispose()
})

test('tram running heads rise above the road and leave both channels clear', () => {
  const ground=createSurfaces({layers:['tramJunction'],size:[8,8]})
  const mesh=ground.group.children.find(m=>m!==ground.mesh && m.isMesh && m.material.metalness===.78)
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0))
  function head(x,q) {
    ray.ray.origin.set(x,1,(q-.28*x)/.96)
    return ray.intersectObject(mesh,false)[0]
  }
  for(const sign of [-1,1]) {
    assert.ok(head(sign*.8735,0))
    assert.ok(head(0,sign*.8435))
    assert.equal(head(sign*.8735,.8915),undefined)
    assert.equal(head(.9215,sign*.8435),undefined)
  }
  ground.dispose()
})

test('granite joints stay fixed when the walk is cropped', () => {
  const close=createStoneField({pattern:'walk',size:[4,4]})
  const wide=createStoneField({pattern:'walk',size:[10,10]})
  for (const x of [-.32,.37]) for(let i=-25;i<=25;i++) {
    const z=i*.042
    assert.ok(Math.abs(close.at(x,z)-wide.at(x,z))<.001)
  }
  close.dispose()
  wide.dispose()
})

test('basket weave rotates the joint and retains its pitch across the origin', async () => {
  const { getSurface } = await import('../src/index.js')
  const brick = getSurface('clinker')
  for (const offset of [-.42, 0, .42]) {
    assert.equal(brick.depth(offset + .05, .105), -.008)
    assert.ok(brick.depth(offset + .105, .05) === 0)
    assert.equal(brick.depth(offset + .315, .05), -.008)
    assert.ok(brick.depth(offset + .26, .105) === 0)
  }
})

test('polygon debris sits on the mesh and releases its instance attributes', () => {
  const ground=createSurfaces({layers:['polygonSlabs'],size:[4,4]})
  const debris=ground.group.children.find(o=>o.isInstancedMesh)
  assert.ok(debris.count>0 && debris.count<=debris.instanceMatrix.count)
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0))
  const data=debris.instanceMatrix.array
  for(let i=0;i<debris.count;i++){
    const offset=i*16+12
    ray.ray.origin.set(data[offset],1,data[offset+2])
    const hit=ray.intersectObject(ground.mesh,false)[0]
    assert.ok(hit && Math.abs(hit.point.y+.0005-data[offset+1])<.0001)
  }
  let released=false
  debris.addEventListener('dispose',()=>{released=true})
  ground.dispose()
  assert.ok(released)
})

test('camera culling can reject distant batches without moving interior joints', () => {
  for(const pattern of ['rows','river','crazy','lanes','yellow']){
    const small=createStoneField({pattern,size:[4,4]})
    const large=createStoneField({pattern,size:[17,17]})
    let batches=0
    for(const o of large.group.children){
      if(!o.material?.customProgramCacheKey().startsWith("laid-granite-")) continue
      o.geometry.computeBoundingBox()
      const box=o.geometry.boundingBox
      // The central guide is intentionally continuous along z.
      if(pattern==='yellow' && box.min.x>.12) continue
      if(pattern==='river' && box.max.x-box.min.x<.3) continue
      batches++
      assert.ok(box.max.x-box.min.x<8 && box.max.z-box.min.z<8,pattern)
    }
    assert.ok(batches>1,pattern)
    for(let i=0;i<30;i++){
      const x=Math.sin(13*i)*1.32,z=Math.cos(7*i)*1.31
      assert.ok(Math.abs(small.at(x,z)-large.at(x,z))<.0001,pattern)
    }
    small.dispose()
    large.dispose()
  }
})

test('cast concrete settles independently at the edges of adjoining pours', async () => {
  const { getSurface } = await import('../src/index.js')
  const { swell }=getSurface('oldConcrete')
  const steps=[]
  for(let i=-5;i<=5;i++){
    const x=i*1.48-.122
    const step=swell(x-.001,.8)-swell(x+.001,.8)
    assert.ok(Math.abs(step)<.04)
    steps.push(step)
  }
  assert.ok(Math.min(...steps)<-.002 && Math.max(...steps)>.002)
})

test('paver cushion roots follow displaced interlocking joints', async () => {
  const { getSurface } = await import('../src/index.js')
  const { keyGrowth } = await import('../examples/paving-bank.js')
  const { depth } = getSurface('pavers')
  let mesh
  keyGrowth({at:()=>0,group:{add(m){mesh=m}}},[3,3])
  assert.ok(mesh.count>100)
  for(let i=0;i<mesh.count;i+=4){
    const data=mesh.instanceMatrix.array
    assert.ok(depth(data[i*16+12],data[i*16+14])<-.01)
  }
  mesh.geometry.dispose()
  mesh.material.dispose()
  mesh.dispose()
})

test('row moss follows local stone batches and releases all instance buffers', () => {
  const ground=createStoneField({pattern:'rows',quality:'high',size:[16,16]})
  const patches=ground.group.children.filter(m=>m.isInstancedMesh)
  assert.ok(patches.length>2)
  let disposed=0
  for(const patch of patches){
    patch.computeBoundingBox()
    const size=patch.boundingBox.getSize(new Vector3())
    assert.ok(size.x<8 && size.z<8)
    patch.addEventListener('dispose',()=>{disposed++})
  }
  ground.dispose()
  assert.equal(disposed,patches.length)
})
