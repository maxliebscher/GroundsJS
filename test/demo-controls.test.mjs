// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { onDemand } from '../examples/frames.js'
import { resize, TIERS } from '../examples/study-scene.js'
import { bedFragments } from '../examples/depth-breakout.js'
import { createSurfaces } from '../src/surfaces.js'

const root = new URL('../examples/', import.meta.url)
const read = file => readFileSync(new URL(file, root), 'utf8')

test('each example supplies its own inline icon, including nested pages', () => {
  for (const file of readdirSync(root, { recursive: true }).filter(f => f.endsWith('.html'))) {
    assert.match(read(file.replaceAll('\\', '/')), /<link rel="icon" href="data:/, file)
  }
})

test('every demo page ends its bar with the start page and the source code', () => {
  const source = 'href="https://github.com/maxliebscher/GroundsJS" target="_blank" rel="noopener" aria-label="Source code on GitHub"'
  for (const name of readdirSync(root, { recursive: true }).map(f => f.replaceAll('\\', '/')).filter(f => f.endsWith('.html'))) {
    const html = read(name)
    if (name === 'launch.html') { assert.ok(html.includes(source), name); continue }
    const links = html.match(/<div class="links">[\s\S]*?<\/div>/)?.[0] ?? ''
    const up = '../'.repeat(name.split('/').length)
    assert.ok(links.includes(`href="${up}index.html" aria-label="Start page"`), name)
    assert.ok(links.indexOf(source) > links.indexOf('Start page'), name)
    assert.ok(html.includes(`href="${up.slice(3) || './'}links.css"`), name)
  }
})

test('both ground-depth sheets work without a loose-stone batch at low quality', () => {
  for (const [layer, north] of [['rammedEarth', true], ['tilth', false]]) {
    const ground = createSurfaces({ quality: 'low', size: [2, 2], layers: [layer] })
    try {
      assert.equal(ground.group.getObjectByName('grounds-clods'), undefined)
      assert.deepEqual(bedFragments(ground, north), [])
    } finally { ground.dispose() }
  }
})

test('the demo index and full-screen controls work from a subdirectory', () => {
  const overview = read('library.html').match(/<nav id="demos"[\s\S]*?<\/nav>/)[0]
  const links = Array.from(overview.matchAll(/href="([^"?]+).*?"/g), m => m[1])
  for (const link of links) {
    assert.ok(link.startsWith('./'), link)
    assert.ok(statSync(new URL(link.endsWith('/') ? link + 'index.html' : link, root)).isFile())
  }
  for (const name of ['beech', 'meadow']) {
    assert.ok(links.includes('./' + name + '.html'), name)
    const page = read(name + '.html')
    for (const view of ['close', 'eye', 'far']) assert.ok(page.includes(`data-view="${view}"`))
    assert.ok(page.includes('src="./soil-demo.js"') && page.includes('href="./soil.css"'))
  }
  for (const name of ['ways', 'litter', 'moss', 'paving', 'earth', 'ground-depth', 'index', 'paths']) {
    const file = name + '.html', html = read(file)
    assert.ok(links.includes(name === 'index' ? './' : './' + file), name)
    assert.match(html, /name="viewport" content="width=device-width/, name)
    assert.match(html, /href="\.\/controls\.css"/, name)
    assert.match(html, /class="bar\b/, name)
    assert.match(html, /<(?:form|nav)\b[^>]*aria-label=/, name)
    assert.match(html, /href="\.\/library\.html#demos"/, name)
    for (const [select] of html.matchAll(/<select\b[^>]*>/g)) assert.match(select, /aria-label="/, file)
  }
  const css = read('controls.css')
  assert.match(css, /:focus-visible/)
  assert.match(css, /flex-wrap:\s*wrap/)
  assert.match(css, /@media \(max-width: 600px\)/)
})

test('redraws combine simultaneous input, cap movement at 60 Hz and stop at rest', t => {
  const queue = [], draws = []
  const previous = globalThis.requestAnimationFrame
  t.after(() => {
    if (previous) globalThis.requestAnimationFrame = previous
    else delete globalThis.requestAnimationFrame
  })
  globalThis.requestAnimationFrame = callback => queue.push(callback)
  const request = onDemand(now => draws.push(now) < 3)
  for (let i = 0; i < 10; i++) request()
  for (const time of [0, 8, 16.67, 25, 33.33]) {
    assert.equal(queue.length, 1)
    queue.shift()(time)
  }
  assert.deepEqual(draws, [0, 16.67, 33.33])
  assert.equal(queue.length, 0)
  request()
  queue.shift()(840)
  assert.equal(draws.at(-1), 840)
  assert.equal(queue.length, 0)
})

test('render budgets preserve CSS aspect on a phone and cap the backing store on large screens', t => {
  const previous = globalThis.devicePixelRatio
  t.after(() => {
    if (previous == null) delete globalThis.devicePixelRatio
    else globalThis.devicePixelRatio = previous
  })
  globalThis.devicePixelRatio = 3
  for (const [tier, { pixels, dpr }] of Object.entries(TIERS)) {
    for (const [w, h] of [[375, 812], [1280, 720], [3840, 2160]]) {
      const camera = { updateProjectionMatrix() {} }
      let scale
      resize({ domElement: { clientWidth: w, clientHeight: h }, setDrawingBufferSize(x, y, ratio) {
        assert.deepEqual([x, y], [w, h])
        scale = ratio
      } }, camera, tier)
      assert.equal(camera.aspect, w / h)
      assert.ok(scale > 0 && scale <= dpr && w * h * scale ** 2 <= pixels + 1, tier)
    }
  }
})
