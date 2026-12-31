// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated dry and wet view selection, CPU timings and instance reporting.
// Apply the release timing limit to every moss pair.
import { Frustum, Matrix4, PerspectiveCamera, Scene } from 'three'
import { mossHeights, mossPlots, mossScene } from '../moss-scene.js'
import { benchmark, frameClock, summarize } from './benchmark.js'
import { comparePixels, darkPeak } from './metrics.js'

export { mossPlots, mossScene }
export const mossViews = mossHeights.flatMap(height => [0, .78].map(wet => ({
  height, wet, id: height.toFixed(1) + 'm-' + (wet ? 'wet' : 'dry'),
})))
export const mossBudget = { width: 1920, height: 1080, gpuMs: .1, firstDrawMs: 200, batches: 20 }

export function viewsForMoss(plot, changed) {
  if (!changed) return mossViews
  if (plot === 'forestFloor') return mossViews.filter(view => view.height < 10)
  return mossViews.filter(view => view.height === (plot === 'slabs' ? 1.5 : .3))
}

function canvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas.getContext('2d', { willReadFrequently: true })
}

// Read the centre pose after rendering, outside the timed frames. Litter
// can be fading between levels, both of which contribute to the draw.
export function mossInstances(scene, camera) {
  const clip = new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
  const frustum = new Frustum().setFromProjectionMatrix(clip,camera.coordinateSystem,camera.reversedDepth)
  let instances = 0
  scene.traverseVisible(mesh => {
    if (!mesh.isMesh || !mesh.material.visible || !mesh.layers.test(camera.layers)) return
    const g = mesh.geometry
    if (!(mesh.isInstancedMesh || g.isInstancedBufferGeometry) || !g.drawRange.count) return
    if (mesh.frustumCulled && !frustum.intersectsObject(mesh)) return
    instances += g.isInstancedBufferGeometry ? g.instanceCount : mesh.count
  })
  return instances
}

function capture(renderer, fixture, frame, advance) {
  const { scene, camera, pose } = fixture
  const strip = canvas(8*352, 276)
  for (let i = 0; i < 8; i++) {
    pose(i/7)
    advance?.()
    renderer.render(scene, camera)
    // Keep source pixels one-to-one so flicker is visible in the strip.
    strip.drawImage(renderer.domElement, 784, 402, 352, 276, i*352, 0, 352, 276)
  }
  pose(.5)
  advance?.()
  renderer.info.reset()
  renderer.render(scene, camera)
  frame.drawImage(renderer.domElement, 0, 0)
  const { triangles, calls, drawCalls } = renderer.info.render
  return { triangles, calls: drawCalls ?? calls, instances: mossInstances(scene,camera),
    image: frame.canvas.toDataURL(), strip: strip.canvas.toDataURL() }
}

// Both timed slots use one WebGPURenderer, device, timer implementation
// and camera path. The benchmark's slot names only determine AB/BA order.
export async function mossCapture({ renderer, api }, selection, save) {
  const { plot, changed } = selection
  const views = viewsForMoss(plot, changed)
  const { width, height, batches } = mossBudget
  const empty = { scene: new Scene(), camera: new PerspectiveCamera() }
  const pixels = canvas(width, height)
  const advance = frameClock(renderer)
  const published = await import('/moss-reference/src/nodes/index.js')
  const measure = (a,b,wet) => benchmark({ classic: a, nodes: b }, empty, { dispose() {} },
    { id: 'moss', frames: 4, batches, nodesFirst: !!wet })
  let before, after
  renderer.info.autoReset = false
  try {
    for (const view of views) {
      const side = old => ({ renderer, create() {
        const fixture = old ? (before ??= mossScene(published, plot)) : (after ??= mossScene(api, plot))
        fixture.select(view)
        return { ...fixture, dispose() {} }
      } })
      const trial = await measure(side(true), side(false), view.wet)
      const stats = summarize([trial])
      const record = (key, fixture) => {
        const { setupMs, compileMs, firstDrawMs, gpuTimer, batches } = trial[key]
        return { setupMs, compileMs, firstDrawMs, gpuTimer, batches,
          cpu: stats[key].cpuSubmissionMsPerFrame, gpu: stats[key].gpuMsPerFrame,
          ...capture(renderer, fixture, pixels, advance) }
      }
      const baseline = record('classic',before)
      const data = pixels.getImageData(0,0,width,height).data
      const current = record('nodes',after)
      // The RGB difference is informational. A different moss bed should
      // change the picture. Reject blank frames on either side.
      const row = { path: 'nodes', plot, ...view, before: baseline, after: current }
      try { row.difference = comparePixels(data,pixels.getImageData(0,0,width,height).data) }
      catch (error) {
        // Retain bad frames for diagnosis. The final audit fails the run
        // after the remaining views and movement strips are on disk.
        row.difference = { error:error.message }
      }
      if (plot === 'forestFloor' && view.height === 1.5 && view.wet) {
        // Isolate submission and rasterisation of shoots at the problem
        // distance without giving their reserved triangles to the litter.
        const draws = after.shoots.filter(m => m.visible && m.count)
        const triangles = draws.reduce((n,m) => n + m.count *
          (m.geometry.index?.count ?? m.geometry.attributes.position.count)/3, 0)
        const without = { renderer, create() {
          after.select(view)
          return { ...after, dispose() {}, pose(t) {
            after.pose(t)
            for (const mesh of after.shoots) mesh.visible = false
          } }
        } }
        const probe = summarize([await measure(without,side(false),view.wet)])
        row.shoots = { calls:draws.length, triangles,
          hidden:probe.classic.gpuMsPerFrame, visible:probe.nodes.gpuMsPerFrame }
      }
      if (view === views.at(-1)) {
        after.select(views[1])
        after.unlit()
        advance?.()
        renderer.render(after.scene, after.camera)
        pixels.drawImage(renderer.domElement, 0, 0)
        row.darkPeak = darkPeak(pixels.getImageData(0,0,width,height).data,false)
      }
      await save(row)
    }
  } finally {
    before?.dispose()
    after?.dispose()
  }
}
