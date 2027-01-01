// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { layRoad, pathKinds } from '../../src/paths/index.js'
import { sceneryKit } from '../../examples/study-scene.js'
import { gardens } from '../../examples/paths-garden.js'
import { isolated, kinds, neighbourhood, pathView, stops } from '../../examples/paths-plan.js'

function joint(a, b) {
  assert.ok(new T.Vector3().copy(a.position).distanceTo(b.position) < 1e-7)
  assert.ok(new T.Vector3().copy(a.direction).dot(b.direction) < -.999999)
}

for (const detail of ['low', 'full']) test('Paths connects the street, flagstones and court at their sockets · ' + detail, () => {
  const layout = neighbourhood(detail)
  const [approach, junction, lane, garden, court] = layout.paths
  const [south, north, branch] = junction.plan.connectors
  try {
    joint(approach.plan.connectors[0], south)
    joint(lane.plan.connectors[0], north)
    joint(garden.plan.connectors[0], branch)
    joint(court.plan.connectors[0], garden.plan.connectors[1])
    assert.equal(garden.plan.width, branch.width)
    assert.equal(approach.plan.road.overallWidth, junction.plan.junction.streetWidth)
    assert.equal(court.plan.plaza.pattern, 'medallion')
    assert.ok(approach.plan.road.sections.some(row => row.center.x > 3))
    assert.ok(garden.plan.stonePath.sections.some(row => row.center.z < -.8))
    for (const [stop, label] of Object.entries(stops)) {
      for (const portrait of [true, false]) {
        const { eye, target } = pathView(layout, stop, false, portrait)
        const close = pathView(layout, stop, true, portrait)
        assert.ok(eye[1] > .8 && eye[1] < 2 && close.eye[1] < eye[1], label)
        assert.ok(layout.verge(target[0], target[2]) < 0, label)
        assert.ok(layout.verge(eye[0], eye[2]) < 0, label)
      }
    }
    const scenery = gardens(layout, detail === 'low' ? 'low' : 'high',
      sceneryKit({ gravel: new T.Texture() }, new T.Texture()))
    try {
      // The visible bank must not cover the carriageway, joints or court.
      for (const row of [...approach.plan.road.sections, ...lane.plan.road.sections, ...garden.plan.stonePath.sections]) {
        const { x, y, z } = row.center
        assert.ok(scenery.height(x, z) < y - .018)
      }
      for (const { x, y, z } of court.plan.plaza.outline) assert.ok(scenery.height(x, z) < y)
      for (const m of scenery.group.children) {
        assert.ok(m.geometry.attributes.position.array.every(Number.isFinite))
        if (m.isInstancedMesh) assert.ok(m.instanceMatrix.array.every(Number.isFinite))
      }
    } finally { scenery.dispose() }
    const layer = layRoad(junction, { course: .185, length: [.18, .275], gap: .009 })
    try {
      assert.ok(layer.count > 300)
      layer.update(new T.PerspectiveCamera())
    } finally { layer.dispose() }
  } finally { for (const path of layout.paths) path.dispose() }
})

test('all ten ?kind presets still render an individual example with a near camera', () => {
  assert.deepEqual(Object.keys(kinds), pathKinds)
  for (const kind of pathKinds) {
    const layout = isolated(kind, 'low')
    try {
      assert.equal(layout.paths.length, 1)
      assert.equal(layout.paths[0].plan.kind, kind)
      const normal = pathView(layout, kind, false), near = pathView(layout, kind, true)
      assert.ok(normal.eye[1] > near.eye[1])
      assert.ok(layout.verge(normal.target[0], normal.target[2]) < 0)
    } finally { layout.paths[0].dispose() }
  }
})
