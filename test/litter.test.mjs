// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Vector3 } from 'three'
import { createLitter } from '../src/index.js'

const options={size:[2,2],layers:['slabs'],density:40,deposit:()=>1}
for(const bedType of ['autumn','mulch','drift','needles','wall','verge','roots','ivy','crossing']){
  test('litter geometry and footing on '+bedType,()=>{
    const ground=createLitter({...options,bedType})
    const hit=ground.surfaceAt(0,0)
    assert.equal(hit.name,'slabs')
    assert.equal(hit.height,ground.at(0,0))
    const tiles=ground.group.children.filter(child=>child.isLOD)
    assert.equal(tiles.reduce((n,t)=>n+t.levels[0].object.count,0),160)
    for(const tile of tiles){
      const [near,far]=tile.children
      assert.deepEqual(near.instanceMatrix.array,far.instanceMatrix.array)
      assert.deepEqual(near.instanceColor.array,far.instanceColor.array)
      assert.notEqual(near.instanceColor.array,far.instanceColor.array)
      assert.ok(near.instanceMatrix.array.every(Number.isFinite))
      for(const mesh of tile.children){
        assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
        assert.ok(mesh.geometry.index.array.every(i=>i<mesh.geometry.attributes.position.count))
      }
    }
    const mat=tiles[0].children[0].material
    const shader={vertexShader:'#include <begin_vertex>',fragmentShader:'#include <color_fragment>'}
    mat.onBeforeCompile(shader,{isWebGLRenderer:true})
    assert.match(shader.vertexShader,/attribute float blade;/)
    assert.match(shader.vertexShader,/vBlade=blade;/)
    assert.doesNotMatch(shader.vertexShader,/leafState/)
    for (const piece of tiles.flatMap(t=>t.children)) assert.ok(piece.geometry.hasAttribute('blade'))
    const dry=mat.roughness
    ground.setWetness(1)
    assert.ok(mat.roughness<dry)
    assert.equal(ground.surfaceAt(0,0).kind,hit.kind)
    ground.dispose()
    assert.equal(tiles[0].parent,null)
  })
}
test('repeated builds use the same seed sequence',()=>{
  const make=()=>createLitter(options)
  const a=make(),b=make()
  const first=g=>g.group.children.find(c=>c.isLOD).children[0].instanceMatrix.array
  assert.deepEqual(first(a),first(b))
  a.dispose()
  b.dispose()
})

test('grain coordinates include each LOD offset in the moved ground frame',()=>{
  const g=createLitter({...options,size:[12,8],density:60})
  try {
    g.group.position.set(7,2,-5)
    g.group.rotation.y=.63
    g.group.scale.setScalar(1.7)
    g.group.updateMatrixWorld(true)
    const tiles=g.group.children.filter(child=>child.isLOD)
    const offsetTiles=tiles.filter(tile=>Math.abs(tile.position.x)>1||Math.abs(tile.position.z)>1)
    assert.ok(offsetTiles.length>0,'expected litter batches away from the origin tile')
    for(const tile of offsetTiles.slice(0,4)){
      const mesh=tile.children[0], matrix=new Matrix4()
      mesh.getMatrixAt(0,matrix)
      const vertex=new Vector3().fromBufferAttribute(mesh.geometry.attributes.position,0)
      // vBed is the instance-transformed point. It must already be in the
      // ground group's coordinates even though the LOD stores tile-local data.
      const vBed=vertex.clone().applyMatrix4(matrix)
      const groundPoint=vBed.clone().add(tile.position).add(mesh.position)
      assert.ok(groundPoint.distanceTo(vBed)<1e-8,
        `LOD ${tile.position.x}, ${tile.position.z} is missing from vBed`)
      const worldVisual=vBed.clone().applyMatrix4(mesh.matrixWorld)
      const worldBed=vBed.clone().applyMatrix4(g.group.matrixWorld)
      assert.ok(worldVisual.distanceTo(worldBed)<1e-8,
        'tile cancellation must keep vBed aligned under ground translation, rotation and uniform scale')
    }
  } finally { g.dispose() }
})
test('a crossing supports a shoe and keeps its location when scatter changes',()=>{
  const a=createLitter({...options,bedType:'crossing'})
  const b=createLitter({...options,bedType:'crossing',density:0})
  let found=0
  for(let i=-40;i<=40;i++){
    const z=i/50
    const hit=a.surfaceAt(0,z)
    assert.equal(hit.height,b.at(0,z))
    if(hit.kind==='wood'){
      assert.ok(hit.normal[1]>0)
      found++
    }
  }
  assert.ok(found>0)
  assert.equal(a.at(-2,0),null)
  a.dispose()
  b.dispose()
})
test('outflow removes debris and lower quality reduces instance counts',()=>{
  const counts=[]
  for(const settings of [{transport:()=>[3,0]},{quality:'low'},{quality:'medium'},{quality:'high'}]){
    const g=createLitter({...options,...settings})
    counts.push(g.group.children.filter(t=>t.isLOD).reduce((n,t)=>n+t.children[0].count,0))
    g.dispose()
  }
  assert.equal(counts[0],0)
  assert.ok(counts[1]>0 && counts[1]<counts[2] && counts[2]<counts[3])
})

test('ivy foliage and woody runners share a mesh with distinct shading',()=>{
  const g=createLitter({...options,bedType:'ivy'})
  const vine=g.group.children.find(c=>c.isMesh&&c.geometry.attributes.blade)
  const {blade,position}=vine.geometry.attributes
  assert.equal(blade.count,position.count)
  assert.ok(blade.array.includes(2) && blade.array.includes(-1))
  // Both strata must include leaf tissue, not just the trunk mesh.
  let low=0,high=0
  for(let i=0;i<blade.count;i++){
    if(blade.getX(i)!==2) continue
    const y=position.getY(i)
    if(y<.15) low++
    if(y>.8) high++
  }
  assert.ok(low>0 && high>0)
  assert.ok(position.array.every(Number.isFinite))
  assert.ok(vine.geometry.index.array.every(i=>i<position.count))
  g.dispose()
})

test('maple fans retain nonzero triangles at both detail levels',async()=>{
  const {form}=await import('../src/litter/forms.js')
  for(const far of [false,true]) for(let variant=0;variant<6;variant++){
    const geo=form('leaf',far,variant)
    const p=geo.attributes.position.array
    const ix=geo.index.array
    for(let i=0;i<ix.length;i+=3){
      const a=3*ix[i],b=3*ix[i+1],c=3*ix[i+2]
      const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
      const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2]
      assert.ok(Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)>1e-12)
    }
    geo.dispose()
  }
})

test('root and vine surface coordinates cover every vertex',()=>{
  for(const bedType of ['roots','crossing','ivy']){
    const g=createLitter({...options,bedType,density:0})
    const mesh=g.group.children.find(c=>c.isMesh&&c.geometry.attributes.blade)
    const {position,uv,blade}=mesh.geometry.attributes
    assert.equal(uv.count,position.count)
    assert.equal(blade.count,position.count)
    assert.ok(uv.array.every(Number.isFinite))
    assert.ok(mesh.geometry.index.array.every(i=>i<position.count))
    g.dispose()
  }
})

test('refreshing litter contacts stays on the original rows when a size array is reused', () => {
  const size = [1, 1]
  const g = createLitter({ size, layers: ['slabs'], density: 450, deposit: () => 1 })
  try {
    const channel = () => g.uniforms.gMap.value.image.data.filter((_, i) => i % 4 === 2)
    const original = channel()
    assert.ok(original.some(Boolean))
    size[0] = 4
    let right = -Infinity
    g.setContacts([{ shade(x) { right = Math.max(right, x); return 0 } }])
    assert.ok(right <= .5, 'a contact outside this row would read the following row')
    assert.deepEqual(channel(), original)
  } finally { g.dispose() }
})

test('the tree collar carries steps without treating the trunk as a platform',()=>{
  const g=createLitter({...options,bedType:'roots',density:0})
  const trunkX=-.5
  const out={}
  let contacts=0
  for(let i=0;i<36;i++){
    const angle=i*Math.PI/18
    const x=trunkX+.39*Math.cos(angle),z=.39*Math.sin(angle)
    const previous=out.normal, saved=previous?.slice()
    const hit=g.surfaceAt(x,z,out)
    assert.equal(hit.height,g.at(x,z))
    if(hit.kind==='wood'){
      contacts++
      assert.equal(hit,out)
      assert.notEqual(hit.normal,previous)
      assert.deepEqual(previous,saved)
      assert.ok(Math.abs(Math.hypot(...hit.normal)-1)<1e-6)
    }
    assert.ok(hit.height<1)
  }
  assert.ok(contacts>4)
  assert.ok(g.at(trunkX,0)<1)
  g.dispose()
})

test('source bounds limit candidate area before advection',()=>{
  let calls=0, landed=0
  const g=createLitter({...options,sourceBounds:[-2,-1,-.5,1],transport:x=>{
    if(calls++%4===0) {
      assert.ok(x>=-2&&x<=-.5)
      if(x+.5>=-1) landed++
    }
    return [.5,0]
  }})
  assert.equal(calls,120*4)
  assert.ok(landed>40 && landed<120)
  assert.equal(g.group.children.filter(t=>t.isLOD).reduce((n,t)=>n+t.children[0].count,0),landed)
  g.dispose()
  assert.throws(()=>createLitter({...options,sourceBounds:[1,0,-1,1]}),RangeError)
})

test('slab corners trap autumn litter while explicit transport retains control',()=>{
  function seamCount(transport){
    const g=createLitter({...options,density:300,transport})
    let count=0
    for(const tile of g.group.children.filter(child=>child.isLOD)){
      const mesh=tile.children[0]
      const m=mesh.instanceMatrix.array
      for(let i=0;i<mesh.count;i++){
        const x=m[16*i+12]+tile.position.x+mesh.position.x
        const z=m[16*i+14]+tile.position.z+mesh.position.z
        const u=x/.9+.5*(Math.floor(z/.6)&1)
        if(Math.abs(z-.6*Math.round(z/.6))<.035 ||
           .9*Math.abs(u-Math.round(u))<.035) count++
      }
    }
    g.dispose()
    return count
  }
  assert.ok(seamCount()>1.3*seamCount(()=>[0,0]))
})

test('fallen broadleaves have distinct silhouettes and a raised dry edge',async()=>{
  const {form}=await import('../src/litter/forms.js')
  for(const far of [false,true]){
    const outlines=new Set()
    for(const kind of ['oak','lime','beech']){
      const flat=form(kind,far,0),dry=form(kind,far,2)
      flat.computeBoundingBox()
      dry.computeBoundingBox()
      assert.ok(dry.boundingBox.max.y>flat.boundingBox.max.y+.09,kind)
      outlines.add(flat.boundingBox.max.z.toFixed(3))
      for(const geo of [flat,dry]){
        assert.ok(geo.attributes.position.array.every(Number.isFinite))
        assert.ok(geo.attributes.normal.array.every(Number.isFinite))
        assert.ok(geo.index.array.every(i=>i<geo.attributes.position.count))
        geo.dispose()
      }
    }
    assert.equal(outlines.size,3)
  }
})

test('straw follows the settling path at both detail levels',async()=>{
  const {form,strawBend}=await import('../src/litter/forms.js')
  for(const far of [false,true]) for(let variant=0;variant<3;variant++){
    const geo=form('straw',far,variant)
    const p=geo.attributes.position
    const steps=far?2:9,sides=far?3:7
    // The first vertex of each ring lies directly above the shaft.
    for(let i=0;i<=steps;i++){
      assert.ok(Math.abs(p.getZ(i*sides)-strawBend(i/steps,variant))<1e-6)
    }
    geo.dispose()
  }
})

test('wood grain follows the length of every sweep at both levels',async()=>{
  const {form}=await import('../src/litter/forms.js')
  for(const far of [false,true]) for(let variant=0;variant<3;variant++){
    const geo=form('wood',far,variant)
    const {position,uv}=geo.attributes
    assert.equal(uv.count,position.count)
    assert.ok(uv.array.every(Number.isFinite))
    // Branches, split fibres and lifted bark use different ring sizes.
    let start=0
    while(start<uv.count){
      assert.equal(uv.getX(start),0)
      let end=start+1
      while(end<uv.count && uv.getX(end)>=uv.getX(end-1)) end++
      assert.equal(uv.getX(end-1),1)
      let sides=1
      while(uv.getX(start+sides)===0) sides++
      assert.ok(sides>=3)
      assert.equal((end-start)%sides,0)
      for(let i=start;i<end;i+=sides){
        for(let j=1;j<sides;j++) assert.equal(uv.getX(i),uv.getX(i+j))
      }
      start=end
    }
    geo.dispose()
  }
})

test('driftwood bends follow the support curve in both meshes',async()=>{
  const {form,spineBend}=await import('../src/litter/forms.js')
  for(const far of [false,true]) for(let variant=0;variant<3;variant++){
    const geo=form('wood',far,variant)
    const p=geo.attributes.position
    const steps=far?5:18,sides=far?3:7
    for(let i=0;i<=steps;i++){
      assert.ok(Math.abs(p.getZ(i*sides)-spineBend(i/steps,variant,true))<1e-6)
    }
    geo.dispose()
  }
})

test('gravel contact stays local, survives recompilation and releases its map',async()=>{
  const {gravelContact}=await import('../src/litter/gravel-contact.js')
  const material={customProgramCacheKey:()=> 'bed',onBeforeCompile(shader){
    shader.uniforms.original={value:1}
  }}
  const field=gravelContact({quality:'medium',mesh:{material}},11,-8)
  field.stamp(11,-8,.02)
  field.stamp(14,-8,.05)
  const compile=()=>{
    const shader={uniforms:{},fragmentShader:'#include <aomap_fragment>'}
    material.onBeforeCompile(shader)
    assert.equal(shader.uniforms.original.value,1)
    assert.deepEqual(shader.uniforms.gritCentre.value.toArray(),[11,-8])
    assert.match(shader.fragmentShader,/shadeUnderGrit/)
    return shader.uniforms.gritContact.value
  }
  const map=compile()
  assert.equal(compile(),map)
  const {data,width}=map.image
  assert.ok(data[width*width/2+width/2]>180)
  assert.equal(data[width*width/2+width-1],0)
  let disposed=false
  map.addEventListener('dispose',()=>{disposed=true})
  field.dispose()
  assert.ok(disposed)
})

test('wind can carry material from outside the patch in group coordinates',()=>{
  const g=createLitter({...options,centre:[3,-2],sourceBounds:[0,-3,1,-1],transport:()=>[2,0]})
  try {
    let count=0
    for (const tile of g.group.children.filter(t=>t.isLOD)) {
      const m=tile.children[0]
      count+=m.count
      for(let i=0;i<m.count;i++) {
        const x=m.instanceMatrix.array[i*16+12]
        assert.ok(x>=2 && x<=3)
      }
    }
    assert.equal(count,80)
  } finally { g.dispose() }
})

test('surface objects and names select the same forest weather',async()=>{
  const {getSurface}=await import('groundsjs')
  for(const name of ['forestFloor','forestTrack']) {
    const make=surface=>createLitter({size:[.5,.4],density:0,bedType:'autumn',layers:[{surface,angle:.3}]})
    const a=make(name),b=make(getSurface(name))
    try {
      assert.equal(a.uniforms.gWeather,undefined)
      assert.equal(b.uniforms.gWeather,undefined)
      assert.equal(b.at(0,0),a.at(0,0))
    } finally { a.dispose(); b.dispose() }
  }
})
