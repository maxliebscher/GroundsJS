// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Selection and acceptance rules shared by capture and offline tests.
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { cases, controls } from '../examples/compare-nodes/cases.js'
import { hasHeightProbe, heightTolerance } from '../examples/compare-nodes/heights.js'
import { benchmarkCases, summarize } from '../examples/compare-nodes/benchmark.js'
import { litterList, litterPaths } from '../examples/compare-nodes/litter.js'
import { livingShots, paths } from '../examples/compare-nodes/living.js'

export const motionLimits = { temporalRatio: .75, minMean: .95, maxMean: 1.05 }
const studies = livingShots.filter(shot => shot.motion)

// A native sampling study has no treatment to approve. Any pair, including
// a pair from a saved report, must meet both bounds on both renderers.
export function motionViolations({ id, motion, sampling }) {
  const study = studies.find(s => s.id === id)
  if (!study && !motion && !sampling) return []
  if (sampling && (motion || study?.motion !== 'reference')) return ['Unexpected native sampling result']
  const result = sampling ?? motion
  if (result?.frames !== 12 || typeof result.file !== 'string' || !result.file) return ['Missing or incomplete motion study']
  const errors = []
  for (const side of ['classic', 'nodes']) {
    const row = result[side]
    const base = sampling ? row?.native : row?.off
    const valid = s => Number.isSafeInteger(s?.samples) && s.samples > 0 && Number.isFinite(s.rms) && s.rms >= 0
    if (!valid(base) || !Number.isFinite(base.meanRatio) || base.meanRatio <= 0 ||
        (sampling && (row.off || row.on || row.temporalRatio !== undefined))) {
      errors.push(side + ' invalid motion baseline')
      continue
    }
    if (sampling) continue
    const ratio = row.temporalRatio, mean = row.on?.meanRatio
    if (!valid(row.on) || row.on.samples !== base.samples || !base.rms ||
        !Number.isFinite(ratio) || ratio < 0 || Math.abs(ratio - row.on.rms / base.rms) > 1e-6 ||
        ratio > motionLimits.temporalRatio)
      errors.push(side + ' temporalRatio ' + ratio + ' must be valid and <= ' + motionLimits.temporalRatio)
    if (!Number.isFinite(mean) || mean < motionLimits.minMean || mean > motionLimits.maxMean)
      errors.push(side + ' meanRatio ' + mean + ' outside ' + motionLimits.minMean + '..' + motionLimits.maxMean)
  }
  return errors
}

export function selectCases(filter, timing = false) {
  if (filter === undefined && !timing) return cases
  const catalogue = timing ? [...cases, ...controls] : cases
  const keys = filter === undefined ? benchmarkCases : filter.split(',').map(key => key.trim())
  const selected = new Set(timing ? [controls[0]] : [])
  for (const key of keys) {
    let matches = catalogue.filter(c => c.id === key || c.group === key)
    if (!matches.length) {
      matches = catalogue.filter(c => c.name === key)
      if (matches.length > 1) throw new Error('Ambiguous name, use a case ID for ' + key)
    }
    if (!matches.length) throw new Error('Unknown group or case ' + JSON.stringify(key))
    for (const entry of matches) selected.add(entry)
  }
  if (timing) selected.add(controls[1])
  return [...selected]
}

export function limits(override) {
  const maxMAE = override === undefined ? 1 : Number(override)
  if (!Number.isFinite(maxMAE) || maxMAE < 0 || maxMAE > 255 || String(override).trim() === '')
    throw new Error('Expected --max-mae between 0 and 255')
  // D3D11 can lose the square of a selected grain tint. These two limits
  // are explicit in the report. A CLI limit always replaces the entire set.
  return {
    maxMAE, webgpuMAE: override === undefined ? { 'surface-ashStripes': 2.75, 'surface-volcanic': 2.25 } : {},
    maxHeightMetres: heightTolerance, maxContactMAE: 1 / 255,
  }
}

export function imageFiles(backend, id) {
  return ['classic', 'nodes'].map(side => backend + '/' + id + '-' + side + '.png')
}

export function violations(row, tolerance) {
  const { id, backend, heights } = row
  const errors = []
  function check(name, value, max) {
    if (!Number.isFinite(value) || value < 0) errors.push('Missing or invalid ' + name)
    else if (value > max) errors.push(name + ' ' + value + ' exceeds ' + max)
  }
  const maxMAE = backend === 'webgpu' ? tolerance.webgpuMAE[id] ?? tolerance.maxMAE : tolerance.maxMAE
  check('RGB MAE', row.mae, maxMAE)
  if (id === 'terrain-contacts') check('contact MAE', row.contacts?.mae, tolerance.maxContactMAE)
  const flow = id.startsWith('flow-')
  if (flow || (id.startsWith('surface-') && hasHeightProbe(id.slice(8)))) {
    const keys = flow ? ['nodesVsClassic', 'solverNodesVsClassic'] : ['nodesVsClassic', 'classicVsCPU', 'nodesVsCPU']
    for (const key of keys) check(key + ' max metres', heights?.[key]?.maxMetres, tolerance.maxHeightMetres)
  }
  return errors
}

function completeTrial(sample, settings, heavy) {
  const complete = batches => Array.isArray(batches) && batches.length === settings.batches &&
    batches.every(b => Number.isSafeInteger(b.frames) && b.frames >= settings.frames &&
      Number.isFinite(b.elapsedMs) && b.elapsedMs >= settings.batchMs &&
      Number.isFinite(b.cpuSubmissionMs) && b.cpuSubmissionMs >= 0 && b.cpuSubmissionMs <= b.elapsedMs &&
      (b.gpuMs === null || (Number.isFinite(b.gpuMs) && b.gpuMs > 0)))
  return sample?.memory?.afterDispose && complete(sample.batches) && (!heavy || complete(sample.doublePixels)) &&
    [sample.setupMs, sample.compileMs, sample.firstDrawMs].every(ms => Number.isFinite(ms) && ms >= 0)
}

// Each node backend has its own classic control. A failed control
// invalidates both sides of that comparison, including filtered runs.
export function plausibility(rows, settings) {
  const invalid = reason => ({ valid: false, reason })
  const larger = settings.doublePixels
  if (larger?.width * larger?.height !== 2 * settings.width * settings.height)
    return invalid('Expected exactly twice the pixel count')
  if (!rows.some(row => row.id === 'benchmark-empty')) return invalid('Missing empty baseline')
  const heavy = rows.find(row => row.id === 'benchmark-heavy')
  if (!heavy) return invalid('Missing heavy scene')
  for (const row of rows) {
    if (row.trials?.length !== settings.rounds || row.trials.some(t =>
      ['classic', 'nodes'].some(side => !completeTrial(t[side], settings, row === heavy))))
      return invalid('Incomplete benchmark for ' + row.id)
  }
  const summary = summarize(heavy.trials)
  const scale = {}
  for (const side of ['classic', 'nodes']) {
    const single = summary[side].throughputMsPerFrame.median
    const doubled = summary[side].doublePixels.throughputMsPerFrame.median
    if (!(single > 0 && doubled > single))
      return invalid('Heavy-scene median did not increase at twice the pixels for ' + side)
    scale[side] = doubled / single
  }
  return { valid: true, scale }
}

// Audit identities, not just totals. A duplicate must never hide a missing
// pair. Validate the files on disk even if the page reported success.
async function auditLitter(report, folder) {
  const { backends, litter, tolerance } = report
  const images = new Set(), timings = new Set(), problems = []
  for (const backend of backends) {
    for (const { id, view } of litterList()) images.add(backend + '/litter-' + id + '-' + view + '.png')
    for (const view of Object.keys(litterPaths)) {
      if (backend === backends[0]) timings.add([backend, 'classic', view].join('/'))
      timings.add([backend, 'nodes', view].join('/'))
    }
  }
  const expected = images.size
  for (const { backend, id, view, file, stats, workload } of litter.images) {
    const key = backend + '/litter-' + id + '-' + view + '.png'
    const errors = []
    if (!images.delete(key) || key !== file) errors.push('Duplicate or unexpected sheet')
    else if (!(await stat(join(folder, file)).catch(() => null))?.size) errors.push('Missing sheet')
    if (![stats?.on, stats?.off].every(v => v?.mae >= 0 && v.mae <= tolerance.maxMAE))
      errors.push('Material RGB mismatch')
    if (![stats?.classicChange, stats?.nodesChange].every(v => v?.mae > 0))
      errors.push('Both states rendered identically')
    if (workload?.length !== 4 || workload[1].pieces < 1 ||
        workload.some((p,i) => p.distance !== parseFloat(view) || p.pieces !== workload[i%2].pieces ||
          p.levels.length !== 3 || p.levels.some((n,k) => n !== workload[i%2].levels[k] || (view === '10m' && n))))
      errors.push('Inconsistent instance counts')
    if (errors.length) problems.push({ backend, id, reason: view + ' ' + errors.join(', ') })
  }
  for (const file of images) problems.push({ id: file, reason: 'Missing litter comparison' })
  for (const row of litter.timings) {
    const { backend, timer, view, off, on } = row
    const a = off?.gpuMsPerFrame, b = on?.gpuMsPerFrame
    const ok = timings.delete([backend,timer,view].join('/')) && row.passed &&
      [a,b].every(v => v?.count === 20 && Number.isFinite(v.p95) && v.p95 > 0) &&
      row.delta === b.p95 - a.p95 && row.delta <= .6
    if (!ok) problems.push({ backend, id: timer, reason: view + ' invalid GPU timings or over 0.6 ms' })
  }
  for (const id of timings) problems.push({ id, reason: 'Missing litter timings' })
  return { expected, problems, passed: expected > 0 && !problems.length && !report.failures.length }
}

export async function audit(report, folder) {
  if (report.mode === 'litter') return auditLitter(report, folder)
  const missing = new Set(report.backends.flatMap(b => report.cases.map(id => b + '/' + id)))
  const problems = []
  for (const row of report.results) {
    const { backend, id } = row
    if (!missing.delete(backend + '/' + id)) {
      problems.push({ backend, id, reason: 'Unexpected or duplicate result' })
      continue
    }
    if (report.mode === 'performance') continue
    const errors = violations(row, report.tolerance)
    for (const [index, path] of imageFiles(backend, id).entries()) {
      const file = await stat(join(folder, path)).catch(() => null)
      if (row.files?.[index] !== path || !file?.isFile() || !file.size) errors.push('Missing image ' + path)
    }
    if (errors.length) problems.push({ backend, id, reason: errors.join(', ') })
  }
  for (const key of missing) {
    const [backend, id] = key.split('/')
    problems.push({ backend, id, reason: 'Missing result' })
  }
  if (report.living) {
    const needed = new Set(report.backends.flatMap(b => studies.flatMap(shot =>
      (shot.views ?? Object.keys(paths)).map(view => [b, shot.id, view].join('/')))))
    for (const row of report.living.images) {
      const { backend, id, view } = row
      if (!studies.some(s => s.id === id) && !row.motion && !row.sampling) continue
      const errors = motionViolations(row)
      const strip = (row.motion ?? row.sampling)?.file
      if (typeof strip === 'string' && strip) {
        const image = await stat(join(folder, strip)).catch(() => null)
        if (!image?.isFile() || !image.size) errors.push('Missing motion strip ' + strip)
      }
      if (!needed.delete([backend, id, view].join('/'))) errors.push('Unexpected or duplicate motion study')
      if (errors.length) problems.push({ backend, id, view, reason: view + ' ' + errors.join(', ') })
    }
    for (const key of needed) {
      const [backend, id, view] = key.split('/')
      problems.push({ backend, id, view, reason: 'Missing motion study ' + view })
    }
  }
  const checks = {}
  if (report.mode === 'performance') {
    checks.plausibility = {}
    for (const backend of report.backends) {
      const rows = report.results.filter(row => row.backend === backend)
      const verdict = plausibility(rows, report.settings)
      checks.plausibility[backend] = verdict
      if (!verdict.valid) problems.push({ backend, id: 'performance', reason: 'INVALID. ' + verdict.reason })
    }
  }
  return { ...checks, expected: report.cases.length * report.backends.length, problems,
    passed: !problems.length && !report.failures.length && report.results.length > 0 }
}
