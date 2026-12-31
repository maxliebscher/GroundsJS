// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to share the unlit-frame check with the moss captures.
export function compareContacts(a, b) {
  if (!a.length || a.length !== b.length) throw new RangeError('Contact grid sizes differ')
  let max = 0, sum = 0, peakA = 0, peakB = 0
  for (let i = 0; i < a.length; i++) {
    const delta = Math.abs(a[i] - b[i])
    max = Math.max(max, delta)
    sum += delta
    peakA = Math.max(peakA, a[i])
    peakB = Math.max(peakB, b[i])
  }
  if (!(peakA > 0 && peakB > 0)) throw new Error('Empty contact footprint')
  return { samples: a.length, max, mae: sum / a.length }
}

// Both paths can agree on the same unwanted light. Allow one display
// level for rounding when checking the frame with every light off.
export function darkPeak(rgba, strict = true) {
  if (!rgba.length || rgba.length % 4) throw new RangeError('Expected an RGBA frame')
  let peak = 0
  for (let i = 0; i < rgba.length; i += 4) peak = Math.max(peak, rgba[i], rgba[i + 1], rgba[i + 2])
  if (strict && peak > 1) throw new Error('Unlit surface reached RGB level ' + peak)
  return peak
}

// Compare the displayed sRGB bytes, before CSS scales either canvas.
// All scenes have an opaque background. Alpha never dilutes an RGB error.
export function comparePixels(reference, candidate, difference) {
  if (!reference.length || reference.length % 4 || candidate.length !== reference.length ||
      (difference && difference.length !== reference.length)) throw new RangeError('Expected equal RGBA frames')
  const histogram = new Uint32Array(256)
  let sum = 0, squares = 0, max = 0, changed = 0
  let flatA = true, flatB = true
  for (let i = 0; i < reference.length; i += 4) {
    let peak = 0
    for (let c = 0; c < 3; c++) {
      const k = i + c
      const delta = Math.abs(reference[k] - candidate[k])
      if (reference[k] !== reference[c]) flatA = false
      if (candidate[k] !== candidate[c]) flatB = false
      sum += delta
      squares += delta * delta
      peak = Math.max(peak, delta)
      if (difference) difference[k] = Math.min(255, 4 * delta)
    }
    histogram[peak]++
    max = Math.max(max, peak)
    if (peak > 8) changed++
    if (difference) difference[i + 3] = 255
  }
  if (flatA || flatB) throw new Error('Empty or uniform frame from ' + (flatA ? 'WebGLRenderer' : 'WebGPURenderer'))
  const pixels = reference.length / 4
  let p95 = 0, rank = Math.ceil(0.95 * pixels)
  while (rank > histogram[p95]) rank -= histogram[p95++]
  const mae = sum / (pixels * 3)
  return {
    mae, normalizedMAE: mae / 255, rmse: Math.sqrt(squares / (pixels * 3)),
    max, p95, fractionOver8: changed / pixels,
  }
}
