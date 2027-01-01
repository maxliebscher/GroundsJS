// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {
  Color, FloatType, NearestFilter, OrthographicCamera, Vector3, WebGLRenderTarget
} from 'three'

// Changed: diagnostics only. Track placement never reads the GPU.
// Read world XYZ after interpolation by the actual terrain triangles.
// Fractional XZ positions include inclines, the diagonal and the LOD seam.
export function compareHeights(renderer, scene, ground, width = ground.size * 1.4, samples = 256) {
  if (!renderer.getContext().getExtension('EXT_color_buffer_float')) return { supported: false }
  if (!(width > 0 && Number.isFinite(width) && Number.isInteger(samples) && samples > 0 && samples <= 2048))
    throw new RangeError('Expected positive width and 1 to 2048 samples per side')
  const centre = new Vector3(ground.x, ground.at(ground.x, ground.z), ground.z)
  const camera = new OrthographicCamera(-width / 2, width / 2, width / 2, -width / 2, 0.01, 200)
  camera.up.set(0, 0, -1); camera.position.copy(centre); camera.position.y += 100; camera.lookAt(centre)
  const target = new WebGLRenderTarget(samples, samples, { type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter })
  const read = new Float32Array(samples * samples * 4)
  const old = renderer.getRenderTarget(), debug = ground.uniforms.debugView
  const view = debug.value, before = scene.background, clear = renderer.getClearColor(new Color()), alpha = renderer.getClearAlpha()
  const hidden = scene.children.filter(o => o.visible && o !== ground.group && !o.isLight)
  for (const o of ground.group.children) if (o.visible && o !== ground.mesh) hidden.push(o)
  try {
    for (const o of hidden) o.visible = false
    scene.background = null; renderer.setClearColor(0, 0)
    debug.value = 5; renderer.setRenderTarget(target); renderer.render(scene, camera)
    renderer.readRenderTargetPixels(target, 0, 0, samples, samples, read)
  } finally {
    renderer.setRenderTarget(old); target.dispose(); debug.value = view
    renderer.setClearColor(clear, alpha); scene.background = before
    for (const o of hidden) o.visible = true
  }
  let worst = 0, sum = 0, missing = 0, where = null
  for (let i = 0; i < read.length; i += 4) {
    const y = read[i], x = read[i + 1], z = read[i + 2]
    if (read[i + 3] !== 1 || !Number.isFinite(x + y + z)) { missing++; continue }
    const error = Math.abs(ground.at(x, z) - y)
    if (error > worst) { worst = error; where = [x, z] }
    sum += error * error
  }
  const count = samples * samples - missing
  return { supported: true, count, missing, worstMm: worst * 1000, rmsMm: count ? Math.sqrt(sum / count) * 1000 : null, where }
}

// Pair adjacent frames, swap their order on alternating pairs. Never infer
// GPU time from requestAnimationFrame or CPU wall time. Drop disjoint pairs.
export async function timeGround(renderer, scene, camera, ground, pairs = 24, upload = false, advance) {
  if (!(Number.isInteger(pairs) && pairs > 0 && pairs <= 256)) throw new RangeError('Expected 1 to 256 timing pairs')
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const gpu = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
  if (!ext) return { gpu, supported: false }
  const group = ground.group, visible = group.visible, times = [], totals = []
  const crust = group.getObjectByName('grounds-crust')
  const pending = new Set()
  async function frame(show) {
    const q = gl.createQuery(); pending.add(q)
    group.visible = show
    if (show && upload) {
      // Include a full rolling-window upload even when the pose is frozen.
      ground.uniforms.bed.value.needsUpdate = ground.uniforms.apron.value.needsUpdate = true
      ground.uniforms.trail.value.needsUpdate = true
      if (crust?.count) crust.instanceMatrix.needsUpdate = crust.geometry.attributes.chipState.needsUpdate = true
    }
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
    try { renderer.render(scene, camera) } finally { gl.endQuery(ext.TIME_ELAPSED_EXT) }
    gl.flush()
    for (let i = 0; i < 30; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve))
      if (gl.getParameter(ext.GPU_DISJOINT_EXT) || gl.isContextLost()) return null
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6
    }
    return null
  }
  try {
    for (let i = -4; i < pairs; i++) {
      // In motion the pair still sees the same pose, including contacts.
      if (advance) advance()
      const first = Boolean(i & 1), a = await frame(first), b = await frame(!first)
      if (i >= 0 && a !== null && b !== null) {
        times.push(first ? a - b : b - a)
        totals.push(first ? a : b)
      }
      for (const q of pending) gl.deleteQuery(q)
      pending.clear()
    }
  } finally {
    for (const q of pending) gl.deleteQuery(q)
    group.visible = visible; renderer.render(scene, camera)
  }
  const percentile = (a, f) => a.sort((x, y) => x - y)[Math.floor(a.length * f)] ?? null
  return { gpu, supported: true, pairs: times.length, upload, quality: ground.quality, material: ground.material,
    width: gl.drawingBufferWidth, height: gl.drawingBufferHeight,
    medianMs: percentile(times, 0.5), p90Ms: percentile(times, 0.9), totalMedianMs: percentile(totals, 0.5),
    samplesMs: times }
}
