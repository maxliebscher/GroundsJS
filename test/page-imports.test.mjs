// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Follow every import of each example page through its own import map.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { localFile } from '../tools/serve.mjs'

test('the dev server resolves the allowed renderer files even in a linked worktree', () => {
  for (const name of ['core', 'module', 'webgpu', 'tsl'])
    assert.ok(localFile('/node_modules/three/build/three.' + name + '.js'), name)
  for (const path of ['three/package.json', 'three/src/Three.js', 'three/build/../package.json',
    'three/build/%2e%2e/package.json', 'three/build/three.webgpu.js/extra'])
    assert.ok(localFile('/node_modules/' + path) === null, path)
})

const root = fileURLToPath(new URL('..', import.meta.url)), examples = join(root, 'examples')
const pages = readdirSync(examples, { recursive: true }).filter(f => f.endsWith('.html'))
const imports = /(?:^|[;\s])(?:import|export)\s*(?:[\w*{}\s,$]+?\s*from\s*)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g
const strip = code => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

test('every module an example page loads resolves through the import map of that page', () => {
  const missing = []
  let followed = 0
  for (const page of pages) {
    const file = join(examples, page), html = readFileSync(file, 'utf8')
    const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)?.[1] ?? '{}').imports ?? {}
    const seen = new Set()
    const find = (name, from) => {
      if (/^(\.{0,2}\/)/.test(name)) return resolve(dirname(from), name.split('?')[0])
      if (map[name]) return resolve(dirname(file), map[name])
      const prefix = Object.keys(map).filter(k => k.endsWith('/') && name.startsWith(k)).sort((a, b) => b.length - a.length)[0]
      return prefix && resolve(dirname(file), map[prefix], name.slice(prefix.length))
    }
    const follow = (code, from) => {
      for (const [, still, late] of strip(code).matchAll(imports)) {
        const name = still ?? late
        if (/^(https?|data|blob|node):/.test(name)) continue
        // The capture tool serves an older build here while it runs.
        if (name.startsWith('/moss-reference/')) continue
        const path = find(name, from)
        if (!path || !existsSync(path)) { missing.push(page + ': ' + name + ' in ' + from.slice(root.length)); continue }
        followed++
        if (seen.has(path) || path.includes('node_modules') || !/\.m?js$/.test(path)) continue
        seen.add(path)
        follow(readFileSync(path, 'utf8'), path)
      }
    }
    for (const [, attributes, code] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (!/type="module"/.test(attributes)) continue
      const src = attributes.match(/src="([^"]+)"/)?.[1]
      follow(src ? `import '${src.startsWith('.') ? src : './' + src}'` : code, file)
    }
  }
  assert.ok(followed > pages.length, 'the import scan found almost nothing')
  assert.equal(missing.join('\n'), '')
})
