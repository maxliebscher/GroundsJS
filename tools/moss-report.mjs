// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Updated reference loading, per-view GPU checks and instance counts.
// Check every view against the same p95 limit, including focused runs.
import { execFileSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { mossBudget, mossPlots, viewsForMoss } from '../examples/compare-nodes/moss.js'

// Common base with context recovery, tiled draws and the current exports.
// Keep the benchmark independent of the branch name and working tree.
export const mossReference = 'a845bbe925d8762b4543da4daca487c36063b546'

export function mossPlan(changed = false, forestOnly = false) {
  return { ...mossBudget, changed, forestOnly, reference: mossReference }
}

const plots = plan => plan?.forestOnly ? ['forestFloor'] : mossPlots
// The tree foot shows far more soil detail than before. The fallback pays more for it.
export const mossAllowance = (backend, plot) => backend === 'webgl' && plot === 'treeFoot' ? .2 : mossBudget.gpuMs
const overBudget = (before,after,backend,plot) =>
  after?.gpu && before?.gpu && after.gpu.p95 > before.gpu.p95 + mossAllowance(backend,plot)

// Use ordinary files for the two Git streams, also on Windows hosts that
// restrict child-process pipes. No checkout or modification of the index.
export function loadReference(folder, reference = mossReference) {
  const tmp = mkdtempSync(join(folder, 'reference-'))
  const src = join(tmp, 'request'), dest = join(tmp, 'blobs')
  try {
    return referenceModules((args, input = '') => {
      writeFileSync(src, input)
      const read = openSync(src, 'r'), write = openSync(dest, 'w')
      try {
        execFileSync('git', ['--no-optional-locks', ...args], { windowsHide: true,
          stdio: [read, write, 'inherit'], env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } })
      } finally { closeSync(read); closeSync(write) }
      return readFileSync(dest)
    }, reference)
  } finally { rmSync(tmp, { recursive: true, force: true }) }
}

// Serve the published modules from memory with the same Three.js import
// map as the candidate. Both sides use one canvas and one GPU timer.
export function referenceModules(git, reference = mossReference) {
  const names = git(['ls-tree', '-r', '-z', '--name-only', reference, '--', 'src'])
    .toString().split('\0').filter(name => /^src\/[A-Za-z0-9_./-]+\.js$/.test(name))
  const bytes = git(['cat-file', '--batch'], names.map(name => reference + ':' + name + '\n').join(''))
  const modules = new Map()
  let cursor = 0
  for (const name of names) {
    const end = bytes.indexOf(10, cursor)
    const header = /^\w+ blob (\d+)$/.exec(bytes.toString('ascii', cursor, end))
    if (!header) throw new Error('Missing published source for ' + name)
    cursor = end + 1 + Number(header[1])
    if (bytes[cursor] !== 10) throw new Error('Truncated published source for ' + name)
    modules.set('/moss-reference/' + name, bytes.subarray(end + 1, cursor))
    cursor++
  }
  if (!modules.has('/moss-reference/src/nodes/index.js')) throw new Error('Missing published node entry point')
  return modules
}

export function mossAudit(report) {
  const { changed } = mossPlan(report.moss?.changed)
  const expected = new Set(), problems = [...report.failures]
  const duration = x => Number.isFinite(x) && x >= 0
  for (const backend of report.backends)
    for (const plot of plots(report.moss)) for (const view of viewsForMoss(plot, changed))
      expected.add([backend, 'nodes', plot, view.id].join('/'))
  const count = expected.size
  for (const row of report.results) {
    const { backend, plot, path, before, after } = row
    const id = [backend, path, plot, row.id].join('/')
    const fail = reason => problems.push({ backend, id, reason })
    if (!expected.delete(id)) fail('Unexpected or duplicate measurement')
    const view = viewsForMoss(plot,changed).find(v => v.id === row.id)
    if (!view || view.height !== row.height || view.wet !== row.wet) fail('Unexpected camera or wetness')
    if (!duration(row.difference?.mae)) fail(row.difference?.error ?? 'Missing image comparison')
    if (plot === 'forestFloor' && row.height === 1.5 && row.wet) {
      if (!(row.shoots?.calls > 0 && row.shoots.triangles > 0)) fail('Empty shoot comparison')
      for (const gpu of [row.shoots?.hidden, row.shoots?.visible])
        if (!(gpu?.count === mossBudget.batches && duration(gpu.p95) && gpu.p95 > 0)) fail('Incomplete shoot timings')
    }
    if (row.id === viewsForMoss(plot, changed).at(-1).id && !(duration(row.darkPeak) && row.darkPeak <= 1))
      fail('Missing or bright unlit view')
    for (const run of [before, after]) {
      if (!(run?.triangles > 0 && run.calls > 0 && run.image && run.strip)) fail('Missing capture or geometry')
      if (!(run?.gpu?.count === mossBudget.batches && Number.isFinite(run.gpu.p95) && run.gpu.p95 > 0))
        fail('Incomplete GPU timings')
    }
    if (!(duration(after?.firstDrawMs) && after.firstDrawMs <= mossBudget.firstDrawMs)) fail('Missing first draw or exceeded 200 ms')
    if (overBudget(before,after,backend,plot)) fail(plot + ' exceeded the +' + mossAllowance(backend,plot) + ' ms p95 budget')
  }
  for (const id of expected) problems.push({ backend: id.split('/')[0], id, reason: 'Missing comparison' })
  return { expected: count, passed: !problems.length, problems }
}

// Keep the full-size PNGs directly accessible when opened from disk.
// Only validated plot names, paths, view ids and numeric values enter here.
export function mossGallery(report) {
  const ms = n => Number.isFinite(n) ? n.toFixed(3) + ' ms' : 'no timestamp'
  const anchor = row => [row.backend,row.plot,row.id].join('-')
  const name = backend => backend === 'webgpu' ? 'WebGPU' : 'WebGL 2 fallback · reduced relief'
  const focus = report.results.filter(row => row.plot === 'forestFloor' && row.height === 1.5 && row.wet)
    .map(row => `<a href="#${anchor(row)}">${name(row.backend)}</a>`).join(' · ')
  const card = (run,label) => `<figure><figcaption>${label} · ${ms(run.gpu?.p95)} p95 · ${run.calls} draws${Number.isInteger(run.instances) ? ' · '+run.instances+' instances' : ''} · ${run.triangles} triangles</figcaption>
<a href="${run.image}"><img loading="lazy" width="1920" height="1080" alt="${label}" src="${run.image}"></a>
<a href="${run.strip}"><img loading="lazy" width="2816" height="276" alt="Camera movement" src="${run.strip}"></a></figure>`
  const sections = report.results.map(row => {
    const { backend, plot, id, deltaMs, before, after, shoots } = row
    const over = overBudget(before,after,backend,plot)
    return `<section id="${anchor(row)}"><h2>${name(backend)} · ${plot} · ${id} <span class="${over ? 'over' : ''}">Δ ${ms(deltaMs)}</span></h2>
    ${shoots ? '<p>Without shoots ' + ms(shoots.hidden?.p95) + ' · with shoots ' + ms(shoots.visible?.p95) +
      ' · shoots add ' + shoots.calls + ' draws and ' + shoots.triangles + ' triangles</p>' : ''}
    <div>${card(before,'Main')}${card(after,'Living moss')}</div></section>`
  })
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>GroundsJS · Living moss</title><style>
body{background:#151b19;color:#f0f3e7;margin:2.4vw;font:16px/1.45 system-ui}a,span{color:#c3dea1}
h2{font-size:1.08rem;margin-bottom:.6em}.over{color:#ffbc83}section{margin:2em 0;border-top:1px solid #53655a}
div{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,480px),1fr));gap:1em}
figure{margin:0}img{width:100%;height:auto;display:block;margin-top:.4em}</style>
<h1>Living moss</h1><p>${sections.length} pairs · ${report.audit.passed ? 'Checks passed' : 'Check the report'} ·
<a href="report.json">GPU timings and checks</a></p>
${focus ? '<nav>Wet forest at 1.5 m · '+focus+'</nav>' : ''}
<p>Open a frame or strip at native size. Each view allows up to +${mossBudget.gpuMs} ms at p95, the tree foot on the WebGL 2 fallback +0.2 ms.</p>
${sections.join('\n')}</html>\n`
}

export async function mossChecks({ backend, folder, report, save, modules, open, origin }) {
  await mkdir(join(folder, backend), { recursive: true })
  for (const plot of plots(report.moss)) {
    const changed = report.moss.changed
    const views = viewsForMoss(plot, changed)
    let page, timeout
    try {
      const session = await open()
      page = session.page
      const { errors } = session
      await page.route(origin + '/moss-reference/src/**', route => {
        const body = modules.get(new URL(route.request().url()).pathname)
        return body ? route.fulfill({ contentType: 'text/javascript', body }) : route.abort()
      })
      await page.exposeFunction('saveMoss', async row => {
        if (row.plot !== plot || row.path !== 'nodes' || !views.some(v => v.id === row.id))
          throw new Error('Unexpected moss view')
        const stem = [row.path, plot, row.id].join('-')
        for (const version of ['before', 'after']) for (const kind of ['image', 'strip']) {
          const file = backend + '/' + stem + '-' + version + (kind === 'image' ? '' : '-strip') + '.png'
          const png = Buffer.from(row[version][kind].split(',')[1], 'base64')
          const strip = kind === 'strip'
          if (png.length < 33 || png.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
              png.readUInt32BE(16) !== (strip ? 2816 : 1920) || png.readUInt32BE(20) !== (strip ? 276 : 1080))
            throw new Error('Unexpected image dimensions for ' + file)
          await writeFile(join(folder, file), png)
          row[version][kind] = file
        }
        const { before, after } = row
        const deltaMs = before.gpu && after.gpu ? after.gpu.p95-before.gpu.p95 : null
        report.results.push({ backend, ...row, deltaMs })
        console.log(backend, stem, 'p95 ms', before.gpu?.p95, after.gpu?.p95, 'delta', deltaMs,
          'submission p95 ms', before.cpu?.p95, after.cpu?.p95, 'calls', before.calls, after.calls,
          'triangles', before.triangles, after.triangles, 'first draw ms', after.firstDrawMs)
        if (row.shoots) console.log(backend, 'wet forest 1.5 m, GPU p95 ms without/with shoots',
          row.shoots.hidden?.p95, row.shoots.visible?.p95)
        await save()
      })
      const { warnings } = await Promise.race([
        page.evaluate(moss => window.groundsComparison.moss(moss), { plot, changed }),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Moss comparison timed out')), 480000) }),
      ])
      if (warnings.length) (report.moss.warnings ??= []).push({ backend, plot, warnings })
      if (errors.length) throw new Error(errors.join('\n'))
    } catch (error) {
      report.failures.push({ backend, id: plot, reason: error.message })
      await save()
    } finally { clearTimeout(timeout); await page?.close() }
  }
}
