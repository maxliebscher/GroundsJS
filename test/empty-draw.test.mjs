// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera } from 'three'
import * as gl from 'groundsjs'
import * as nodes from 'groundsjs/nodes'

// WebGPU warns about every draw without a vertex. Three.js skips zero instances by itself.
test('no visible mesh has an empty draw at any distance', () => {
  for (const { createSurfaces } of [gl, nodes]) for (const [surface, weather] of [
    ['cobbles', { moss: .55, litter: .1, weeds: .02, moisture: .6 }], ['forestFloor'], ['slabs', { litter: .6, leafPressure: .4, moisture: .5 }],
  ]) {
    const ground = createSurfaces({ layers: [surface], size: [5, 5], weather }), camera = new PerspectiveCamera(50, 1.6, .1, 200)
    let shown = 0
    for (const far of [0, 1, 2, 3, 4, 5, 6, 8, 11, 20, 60]) {
      camera.position.set(far, 1.6, .3); camera.lookAt(0, 0, 0); camera.updateMatrixWorld()
      ground.update(camera, 1)
      ground.group.traverseVisible(o => {
        if (!o.isMesh) return
        const g = o.geometry, n = Math.min(g.drawRange.count, (g.index ?? g.attributes.position).count)
        assert.ok(n > 0, surface + ' ' + o.name + ' is empty at ' + far + ' m')
        shown++
      })
    }
    assert.ok(shown > 10)
    ground.dispose()
  }
})
