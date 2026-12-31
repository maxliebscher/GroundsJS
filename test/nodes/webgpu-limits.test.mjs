// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import test from 'node:test'
import { WebGPUCoordinateSystem } from 'three'
import * as nodes from 'groundsjs/nodes'
import { triangleLimit } from '../../src/quality.js'
import { mossHeights, mossPlots, mossScene } from '../../examples/moss-scene.js'
import { checkScene } from './build.mjs'

const levels = ['high','medium','low']

for (const plot of mossPlots) test('WebGPU pipeline limits for '+plot, () => {
  const study = mossScene(nodes,plot)
  const { ground, scene, camera } = study
  camera.coordinateSystem = WebGPUCoordinateSystem
  try {
    for (const quality of levels) {
      ground.setQuality(quality)
      const seen = new Set()
      // Include distances where both settled litter levels are visible.
      for (const height of [...mossHeights,.65,2.4]) {
        study.select({height,wet:.78})
        for (const t of [0,1,.5]) {
          study.pose(t)
          let triangles = 0
          scene.traverseVisible(mesh => {
            if (!mesh.isMesh) return
            const g = mesh.geometry
            const size = g.index?.count ?? g.attributes.position.count
            const count = Math.min(size-g.drawRange.start,g.drawRange.count)
            const instances = g.isInstancedBufferGeometry ? g.instanceCount : mesh.count ?? 1
            assert.ok(count*instances>0,[plot,quality,height,t,mesh.name,'empty draw'].join(' '))
            triangles += count*instances/3*(mesh.castShadow ? 2 : 1)
          })
          assert.ok(triangles<=triangleLimit,[plot,quality,height,t,triangles,'including casters'].join(' '))
        }
        checkScene(scene,camera,seen,plot+' '+quality)
      }
      assert.ok(seen.size>0,plot+' '+quality)
    }
    if (plot==='forestFloor') {
      // Leaving a tile with less than one piece must not hide it forever.
      ground.setQuality('high')
      const tiles = scene.getObjectsByProperty('name','grounds-litter')
      const ranges = height => {
        study.select({height,wet:.78})
        return tiles.map(m=>m.visible ? m.geometry.drawRange.count : 0)
      }
      const close = ranges(.3)
      assert.ok(close.some(Boolean))
      assert.ok(ranges(10).every(n=>n===0))
      assert.deepEqual(ranges(.3),close)
    }
  } finally { study.dispose() }
})

test('woodland litter opened directly at medium and low quality', () => {
  // Switching quality keeps the existing leaf meshes and pigment atlas.
  // The initial bake selects the scrap layer and omits live leaves on low.
  const api = { ...nodes, createSurfaces: options => nodes.createSurfaces({ ...options, size:[2,2] }) }
  for (const plot of ['forestFloor','treeFoot']) for (const quality of ['medium','low']) {
    const study = mossScene(api,plot,quality)
    try {
      study.camera.coordinateSystem = WebGPUCoordinateSystem
      study.select({height:.3,wet:.78})
      assert.equal(study.ground.group.children.some(m=>m.isLOD),quality!=='low')
      checkScene(study.scene,study.camera,new Set(),plot+' initial '+quality)
    } finally { study.dispose() }
  }
})
