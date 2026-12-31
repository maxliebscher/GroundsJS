// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to advance the node frame for the moss camera strips.
import { gpuTimer } from './gpu-timer.js'
import { profileCompilation } from './compilation.js'

export const benchmarkCases = [
  'benchmark-empty', 'surface-gravel', 'preset-tractorTrack', 'terrain-relief', 'reactive-snow', 'flow-channel',
  'benchmark-heavy',
]
export const benchmarkDefaults = {
  width: 1920, height: 1080, frames: 1, batches: 10, batchMs: 100, warmup: 10, rounds: 2,
}
// Exactly twice the pixels. Keep the original camera projection in both runs.
export const doublePixels = { width: 2700, height: 1536 }

export function nextBatchSize(frames, elapsedMs, minMs = benchmarkDefaults.batchMs) {
  const maxFrames = 131072
  if (!Number.isSafeInteger(frames) || frames < 1 || frames > maxFrames ||
      !Number.isFinite(elapsedMs) || elapsedMs < 0 || !Number.isFinite(minMs) || minMs < 100)
    throw new Error('Invalid batch calibration')
  if (elapsedMs >= minMs) return frames
  if (frames === maxFrames) throw new Error('Batch too short at the frame limit')
  // Leave headroom for JIT warmup and bound growth on quantized clocks.
  return Math.min(maxFrames, Math.ceil(frames * Math.min(8, 1.3 * minMs / Math.max(elapsedMs, 0.01))))
}

export function statistics(samples) {
  if (!samples.length || !samples.every(n => Number.isFinite(n) && n >= 0))
    throw new Error('Expected finite, non-negative durations')
  const sorted = [...samples].sort((a, b) => a - b)
  const n = sorted.length
  return {
    count: n, median: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
    p95: sorted[Math.ceil(n * 0.95) - 1],
  }
}

function distribution(batches) {
  const gpu = batches.filter(b => b.gpuMs != null).map(b => b.gpuMs / b.frames)
  return {
    framesPerBatch: statistics(batches.map(b => b.frames)),
    throughputMsPerFrame: statistics(batches.map(b => b.elapsedMs / b.frames)),
    cpuSubmissionMsPerFrame: statistics(batches.map(b => b.cpuSubmissionMs / b.frames)),
    gpuMsPerFrame: gpu.length ? statistics(gpu) : null,
  }
}

export function summarize(trials) {
  const result = {}
  for (const side of ['classic', 'nodes']) {
    const samples = trials.map(trial => trial[side])
    const summary = distribution(samples.flatMap(s => s.batches))
    for (const metric of ['setupMs', 'compileMs', 'firstDrawMs'])
      summary[metric] = statistics(samples.map(s => s[metric]))
    for (const metric of ['nodeBuildMs', 'builderYieldMs', 'pipelinePendingMs']) {
      const values = samples.map(s => s.compilation?.[metric])
      if (values.every(Number.isFinite)) summary[metric] = statistics(values)
    }
    if (samples.some(s => s.doublePixels))
      summary.doublePixels = distribution(samples.flatMap(s => s.doublePixels))
    result[side] = summary
  }
  return result
}

function memory(renderer) {
  const { memory, programs } = renderer.info
  const snapshot = Object.fromEntries(Object.entries(memory).filter(([, value]) => Number.isFinite(value)))
  if (Array.isArray(programs)) snapshot.programs = programs.length
  return snapshot
}

function completion(renderer) {
  const device = renderer.backend?.device
  if (device) return () => device.queue.onSubmittedWorkDone()
  const gl = renderer.getContext()
  const pixel = new Uint8Array(4)
  // Read synchronously while the drawn canvas is still current, before
  // yielding to the compositor. Applies to classic and Three's GL backend.
  return () => gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1,
    1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
}

function check(renderer) {
  if (renderer.backend?.isWebGPUBackend) return
  const gl = renderer.getContext()
  const code = gl.getError()
  if (code !== gl.NO_ERROR) throw new Error('WebGL error 0x' + code.toString(16))
  if (gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) !== null)
    throw new Error('Expected the drawn canvas as the WebGL read framebuffer')
}

// Three normally advances this clock from requestAnimationFrame. Its
// shadow nodes cache by camera and frame ID even if the camera moved.
// r188 exposes updateFrame. Mirror Animation.update on r185–187 only
// inside this dedicated benchmark renderer.
export function frameClock(renderer) {
  if (!renderer.isWebGPURenderer) return null
  if (renderer.updateFrame) {
    renderer.frameAutoUpdate = false
    return () => renderer.updateFrame()
  }
  const frame = renderer._nodes?.nodeFrame
  if (!frame?.update) throw new Error('Cannot advance the Three.js node frame for batched draws')
  return () => {
    frame.update()
    renderer.info.frame = frame.frameId
  }
}

function resize(renderer, { width, height }) {
  renderer.setSize(width, height, false)
  const { domElement } = renderer
  const gl = renderer.backend?.isWebGPUBackend ? null : renderer.getContext()
  if (domElement.width !== width || domElement.height !== height ||
      (gl && (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height)))
    throw new Error('Unexpected benchmark drawing buffer size')
}

// Each side follows the same small circle, with one lap per batch even if
// calibration chose different frame counts. No scheduling inside the loop.
async function draw(state, frames, phase, timed) {
  const { renderer, fixture, x, z, complete, advance, now } = state
  const { scene, camera } = fixture
  const timer = timed ? state.timer : null
  const shadows = fixture.shadowPasses?.()
  renderer.info.reset()
  timer?.begin()
  const start = now()
  try {
    for (let i = 0; i < frames; i++) {
      // Stagger laps and sample at midpoints so adjacent batches and
      // calibration retries never share an endpoint, even for one frame.
      if (fixture.pose) fixture.pose((i + .5) / frames)
      else {
        const angle = 2 * Math.PI * (phase * Math.SQRT2 + (i + 0.5) / frames)
        camera.position.x = x + 0.012 * Math.cos(angle)
        camera.position.z = z + 0.012 * Math.sin(angle)
      }
      advance?.()
      renderer.render(scene, camera)
    }
  } catch (error) { timer?.end(); throw error }
  const cpuSubmissionMs = now() - start
  timer?.end()
  await complete()
  const elapsedMs = now() - start
  const { drawCalls, calls, triangles } = renderer.info.render
  const workload = { drawCalls: (drawCalls ?? calls) / frames, triangles: triangles / frames }
  if (shadows !== undefined) {
    workload.shadowPasses = (fixture.shadowPasses() - shadows) / frames
    if (workload.shadowPasses !== 1) throw new Error('Expected one heavy-scene shadow pass per frame')
  }
  if (!state.empty && !(workload.drawCalls > 0 && workload.triangles > 0))
    throw new Error('No triangles drawn')
  const gpuMs = await timer?.read()
  check(renderer)
  return { workload, frames, elapsedMs, cpuSubmissionMs, gpuMs: Number.isFinite(gpuMs) && gpuMs > 0 ? gpuMs : null }
}

async function sample(states, order, options, key, pace) {
  const { warmup, frames, batchMs, batches } = options
  const sizes = {}
  for (const side of order) {
    const state = states[side]
    state.stats[key] = []
    sizes[side] = frames
    if (warmup) {
      await pace()
      const pilot = await draw(state, warmup, -0.5, false)
      sizes[side] = Math.max(frames, nextBatchSize(warmup, pilot.elapsedMs, batchMs))
    }
  }
  for (let i = 0; i < batches; i++) {
    for (const side of i % 2 ? [order[1], order[0]] : order) {
      const state = states[side]
      // Reject short pilots and re-calibrate if the device speeds up.
      for (;;) {
        await pace()
        const { workload, ...batch } = await draw(state, sizes[side], i / (batches + 1), true)
        sizes[side] = nextBatchSize(batch.frames, batch.elapsedMs, batchMs)
        if (sizes[side] !== batch.frames) continue
        state.stats.workload ??= workload
        state.stats[key].push(batch)
        break
      }
    }
  }
}

// A trial owns one page and one set of maps. Reverse AB/BA between
// batches, the initial order and heavy resolution order between trials.
export async function benchmark(sides, empty, textures, options, {
  pace = () => new Promise(resolve => requestAnimationFrame(resolve)), now = () => performance.now(),
} = {}) {
  const config = { ...benchmarkDefaults, ...options }
  const order = config.nodesFirst ? ['nodes', 'classic'] : ['classic', 'nodes']
  const heavy = config.id === 'benchmark-heavy'
  const result = { order: order.join(' then ') }
  const states = {}
  try {
    for (const side of order) {
      const { renderer, create } = sides[side]
      const complete = completion(renderer)
      const state = states[side] = {
        renderer, complete, now, advance: frameClock(renderer), empty: config.id === 'benchmark-empty',
      }
      renderer.render(empty.scene, empty.camera)
      await complete()
      check(renderer)
      const before = memory(renderer)
      const start = now()
      const setup = await profileCompilation(renderer, create, now)
      const { scene, camera } = state.fixture = setup.value
      state.x = camera.position.x
      state.z = camera.position.z
      // Depth and flow can leave a floating-point FBO bound until the
      // next draw. Return to the canvas before an RGBA8 completion read.
      renderer.render(empty.scene, empty.camera)
      await complete()
      const setupMs = now() - start
      check(renderer)
      const compile = now()
      const { detail } = await profileCompilation(renderer, () => renderer.compileAsync(scene, camera), now)
      const compileMs = now() - compile
      const firstDrawMs = (await draw(state, 1, -0.25, false)).elapsedMs
      state.timer = gpuTimer(renderer)
      result[side] = state.stats = {
        setupMs, setupCompilation: setup.detail, compileMs, compilation: detail, firstDrawMs,
        gpuTimer: state.timer?.name ?? null, memory: { before },
      }
    }
    const resolutions = heavy ? ['batches', 'doublePixels'] : ['batches']
    if (config.nodesFirst) resolutions.reverse()
    for (const key of resolutions) {
      if (heavy) for (const side of order) resize(states[side].renderer, key === 'batches' ? config : doublePixels)
      await sample(states, order, config, key, pace)
    }
    for (const side of order) {
      const { renderer } = states[side]
      if (heavy) resize(renderer, config)
      result[side].memory.live = memory(renderer)
    }
  } finally {
    try {
      for (const state of Object.values(states)) state.timer?.dispose()
    } finally {
      try { states.classic?.fixture?.dispose() }
      finally {
        try { states.nodes?.fixture?.dispose() }
        finally { textures.dispose() }
      }
    }
  }
  // Release scene references before checking counters. Disposing the
  // renderer itself would reset its counters and hide leaks.
  for (const side of order) {
    const { renderer, complete } = states[side]
    renderer.render(empty.scene, empty.camera)
    await complete()
    check(renderer)
    const m = result[side].memory
    m.afterDispose = memory(renderer)
    m.retained = Object.fromEntries(Object.keys(m.afterDispose).map(k => [k, m.afterDispose[k] - (m.before[k] ?? 0)]))
  }
  return result
}
