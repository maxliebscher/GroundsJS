// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { Color, Vector3 } from 'three'
import { createGround, createSurfaces, createSurfaceMaterial, createLitter, createReactiveGround, createSnowSurface } from 'groundsjs'
import { maps } from './nodes/build.mjs'

const options={size:[.5,.5], layers:['slabs']}

function rejects(make, options, pattern) {
  assert.throws(()=>make(options).dispose(),pattern)
}

test('invalid ground extents fail before sampling or texture creation', () => {
  const textures=maps()
  try {
    for (const make of [createGround,createSurfaceMaterial,createSurfaces]) {
      for (const size of [[0,1],[1,-1],[NaN,1],[1,Infinity],[1]]) {
        rejects(make,{...options,textures,size},/size/i)
      }
      for (const centre of [[1], [1,NaN],[Infinity,0]]) {
        rejects(make,{...options,textures,centre},/centre/i)
      }
    }
    for (const key of ['cell','holeDepth','bedHeight']) {
      rejects(createGround,{...options,textures,[key]:Infinity},new RegExp(key,'i'))
    }
  } finally { for(const t of Object.values(textures)) t.dispose() }
})

test('non-finite controls cannot poison ground materials or change valid uniforms', () => {
  const textures=maps()
  try {
    for(const make of [createGround,createSurfaceMaterial,createSurfaces]) {
      const plain=make===createGround
      const opts={...options,textures,wetness:.38}
      for(const key of plain ? ['patches','wetness'] : ['patches','wetness','wear','drops']) {
        rejects(make,{...opts,[key]:NaN},new RegExp(key,'i'))
      }
      rejects(make,{...opts,sun:new Vector3(0,0,0)},/sun/i)
      const g=make(opts)
      try {
        const { gSun,gWet,gWearAll }=g.uniforms
        const before=gSun.value.clone()
        assert.throws(()=>g.setSun(new Vector3(0,Infinity,1)),/sun/i)
        assert.ok(before.equals(gSun.value))
        assert.throws(()=>g.setWetness(NaN),/wetness/i)
        assert.equal(gWet.value,.38)
        if (!plain) {
          const wear=gWearAll.value
          assert.throws(()=>g.setWear(NaN),/wear/i)
          assert.equal(gWearAll.value,wear)
          for (const key of ['wear','dust','damp','looseness']) {
            rejects(make,{...opts,[key]:()=>NaN},new RegExp(key,'i'))
          }
        }
      } finally { g.dispose() }
    }
  } finally { for(const t of Object.values(textures)) t.dispose() }
})

test('invalid litter directions and callback results stop before fitting', () => {
  const opts={...options,density:10,deposit:()=>1}
  for(const wind of [NaN,Infinity]) rejects(createLitter,{...opts,wind},/wind/i)
  for(const transport of [()=>[NaN,0],()=>[0,-Infinity],()=>[1]]) {
    rejects(createLitter,{...opts,transport},/transport/i)
  }
  for(const key of ['pressure','deposit']) {
    rejects(createLitter,{...opts,[key]:()=>NaN},new RegExp(key,'i'))
  }
})

test('invalid weather fields are rejected before reaching the terrain', () => {
  for(const make of [createSurfaces,createSurfaceMaterial]) {
    const bad=weather=>rejects(make,{...options,weather:{moss:.6,...weather}},/weather/i)
    bad({wind:[Infinity,0]})
    bad({wind:[1]})
    for(const key of ['moisture','moss','sand','snow','mud','ice','frost','litter','weeds','soil','puddles','algae','seed']) bad({[key]:NaN})
    for(const key of ['moisture','slope','age','shade','drainage','wear','litterBed']) bad({[key]:()=>NaN})
  }
})

test('snow rejects sun directions whose length overflows or underflows', () => {
  const snow=createSnowSurface({facets:0})
  try {
    for (const n of [1e200,1e-200]) {
      assert.throws(()=>snow.setSun(n,n,0),/sun/i)
      rejects(createSnowSurface,{sunlight:[n,n,0],facets:0},/sun/i)
    }
    snow.setSun(0,1,0)
  } finally { snow.dispose() }
})

test('linear sun and sky triples override scene lighting atomically', () => {
  const g=createReactiveGround({light:'scene',size:4,resolution:128})
  try {
    const sun=new Vector3(1,1,0)
    g.setSun(sun,[2,1.8,1.5],[.2,.3,.4])
    const {sunlight,skylight}=g.uniforms
    assert.deepEqual(sunlight.value.toArray(),[2,1.8,1.5])
    assert.deepEqual(skylight.value.toArray(),[.2,.3,.4])
    assert.throws(()=>g.setSun(sun,0,[.1,NaN,.2]),/colour/i)
    assert.throws(()=>g.setSun(sun,NaN),/colour/i)
    assert.throws(()=>g.setSun(sun,0,new Color(1,Infinity,.5)),/colour/i)
    assert.deepEqual(sunlight.value.toArray(),[2,1.8,1.5])
    assert.deepEqual(skylight.value.toArray(),[.2,.3,.4])
    assert.throws(()=>g.setSun(new Vector3(1e200,1,0)),/sun/i)
    g.setSun(sun,0,0)
    assert.equal(sunlight.value.r,0)
    assert.equal(skylight.value.g,0)
  } finally { g.dispose() }
})
