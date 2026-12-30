// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, MeshStandardMaterial, Vector3 } from 'three'
import { createGrounds, createSurfaces, getSurface, groundPresets } from 'groundsjs'
import { debris } from '../src/surfaces/earth-debris.js'

const angle=.73, scale=1.45, cos=Math.cos(angle), sin=Math.sin(angle)
const xz=(x,z)=>[scale*(cos*x-sin*z),scale*(sin*x+cos*z)]
const local=(x,z)=>[(cos*x+sin*z)/scale,(cos*z-sin*x)/scale]
const height=(x,z)=>.16*x-.13*z+.31
const grounds=createGrounds({height})
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-5, x+' vs '+y)

test('turned rail heads follow their layer and the actual support instead of the plot axes', () => {
  const centre=xz(.8735,.16), size=[.62,.49]
  const surface={...getSurface('tramJunction'),swell:()=>0}
  const ground=createSurfaces({layers:[{surface,angle,scale}],size,centre,grounds,cell:.04,quality:'low'})
  try {
    const rails=ground.group.children.find(m=>m.isMesh && m!==ground.mesh)
    assert.ok(rails)
    const {position:p,uv}=rails.geometry.attributes
    assert.ok(p.count>16)
    let top=0, first=Infinity, last=-Infinity
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),z=p.getZ(i),[u,v]=local(x,z)
      assert.ok(Math.abs(x-centre[0])<=size[0]/2+1e-6 && Math.abs(z-centre[1])<=size[1]/2+1e-6)
      first=Math.min(first,z)
      last=Math.max(last,z)
      const offset=uv.getX(i)
      near(u,.8735-offset)
      if(Math.abs(Math.abs(offset)-.012)<1e-6) {
        const [cx,cz]=xz(.8735,v-.28*offset/.96)
        near(p.getY(i),height(cx,cz)+.0037*scale)
        top++
      }
    }
    assert.ok(top>0)
    near(first,centre[1]-size[1]/2)
    near(last,centre[1]+size[1]/2)
  } finally { ground.dispose() }
})

test('layer rotation and scale move embedded pieces and their contact texture together', () => {
  const surface={...getSurface('slabs'),dress:debris(()=>1,true)}
  const centre=xz(.72,.12), size=[2.5,1.9]
  const g=createSurfaces({layers:[{surface,angle,scale}],size,centre,grounds,cell:.07})
  try {
    const p=g.group.children.find(m=>m.isMesh&&m!==g.mesh).geometry.attributes.position
    const shader={vertexShader:'',fragmentShader:'',uniforms:{}}
    g.mesh.material.onBeforeCompile(shader)
    const {width:w,height:h,data}=shader.uniforms.earthContact.value.image
    const plain=new MeshStandardMaterial()
    const reference=surface.dress([4,4],[.72,.12],(x,z)=>height(...xz(x,z))/scale,false,null,'high',plain)
    try {
      const expected=reference.geometry.attributes.position
      const points=new Set()
      for(let i=0;i<expected.count;i++) points.add([expected.getX(i),expected.getY(i),expected.getZ(i)].map(n=>n.toFixed(3)).join('/'))
      let matches=0, contacts=0
      for(let i=0;i<p.count;i++){
        const x=p.getX(i),z=p.getZ(i),[u,v]=local(x,z)
        const a=(x-centre[0])/size[0]+.5, b=(z-centre[1])/size[1]+.5
        assert.ok(a>=0&&a<=1&&b>=0&&b<=1)
        if(data[Math.floor(a*w)+w*Math.floor(b*h)]>0)contacts++
        if(points.has([u,p.getY(i)/scale,v].map(n=>n.toFixed(3)).join('/'))) matches++
      }
      assert.ok(p.count>0 && matches>.98*p.count)
      assert.ok(contacts>.72*p.count)
    } finally { reference.geometry.dispose(); reference.material.dispose(); plain.dispose() }
  } finally { g.dispose() }
})

test('rotated and scaled instanced chips stay in the plot and retain their layer size', () => {
  const size=[2,2.4], centre=xz(.4,-.23)
  const surface={...getSurface('polygonSlabs'),swell:()=>0}
  const g=createSurfaces({layers:[{surface,angle,scale}],size,centre,grounds,quality:'low'})
  try {
    const chips=g.group.children.find(m=>m.isInstancedMesh)
    const a=new Matrix4(), v=new Vector3()
    assert.ok(chips.count>5)
    for(let i=0;i<chips.count;i++){
      chips.getMatrixAt(i,a)
      v.setFromMatrixPosition(a)
      assert.ok(Math.abs(v.x-centre[0])<=1 && Math.abs(v.z-centre[1])<=1.2)
      near(v.y,height(v.x,v.z)+scale*.0005)
    }
  } finally { g.dispose() }
})

test('a folded ledge follows a transformed first concrete layer in a stack',()=>{
  const surface=groundPresets.fieldRoad.layers[0].surface
  const centre=xz(-.87,1.2)
  const g=createSurfaces({layers:[{surface,angle,scale},{surface:'slabs',mask:()=>0}],
    size:[1.6,1.5],centre,cell:.04,quality:'low'})
  try {
    const ledge=g.group.getObjectByName('grounds-slab-edge')
    assert.ok(ledge)
    const p=ledge.geometry.attributes.position
    assert.ok(p.count>0)
    for(let i=0;i<p.count;i++){
      const [x]=local(p.getX(i),p.getZ(i))
      assert.ok(x>=-1.381&&x<=-.429)
    }
  } finally { g.dispose() }
})

test('the grate stays in its socket when a broken road turns through a right angle', () => {
  const scale = .8
  const centre = [.78 * scale, .48 * scale]
  const surface = { ...getSurface('brokenAsphalt'), swell: () => 0 }
  const ground = createSurfaces({ size: [.64, .48], centre, quality: 'low', weather: null,
    layers: [{ surface, angle: Math.PI / 2, scale }], grounds: createGrounds({ height: () => .15 }) })
  try {
    const grate = ground.group.children.find(m => m.isMesh && m !== ground.mesh)
    const p = grate.geometry.attributes.position
    // Each transverse bar has two narrow polished edges.
    const edges = new Set()
    for (let i=0; i<p.count; i++) {
      const along = (p.getX(i)-centre[0])/scale
      const across = (p.getZ(i)-centre[1])/scale
      if (Math.abs(Math.abs(across)-.337/2)<1e-5 && Math.abs(along)<.21 &&
          Math.abs(p.getY(i)-(.15+.0055*scale))<1e-5) edges.add(Math.round(along*1000))
    }
    assert.equal(edges.size, 16)
  } finally { ground.dispose() }
})
