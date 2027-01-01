// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Build the published files as a consumer would. Run with npm run check:package.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const run = (cwd, ...args) => execFileSync(process.execPath, args, { cwd, stdio: 'inherit' })
if (process.argv[2] === '--consumer') await verify(process.cwd())
else {
  const dir = await mkdtemp(join(tmpdir(), 'grounds-package-'))
  const npm = process.env.npm_execpath
  try {
    run('.', npm, 'pack', '--silent', '--pack-destination', dir)
    const [tarball] = await readdir(dir)
    await writeFile(join(dir, 'package.json'), '{"type":"module","private":true}')
    run(dir, npm, 'install', '--no-audit', '--no-fund', '--prefer-offline', '--ignore-scripts', '--legacy-peer-deps',
      './' + tarball, 'three@0.187.0', 'vite@8.4.6', 'esbuild@0.28.2', 'webpack@5.114.5', 'rollup@4.71.1',
      '@rollup/plugin-node-resolve@16.1.0', '@web/rollup-plugin-import-meta-assets@2.3.3')
    // Native bundler modules stay locked on Windows until the process exits.
    run(dir, fileURLToPath(import.meta.url), '--consumer')
  } finally { await rm(dir, { recursive: true, force: true }) }
}

async function verify(dir) {
  const pkg = join(dir, 'node_modules/groundsjs')
  const readme = await readFile(join(pkg, 'README.md'), 'utf8')
  const [, code] = readme.split('## Quick start')[1].match(/```js\r?\n([\s\S]+?)```/)
  assert.match(code, /await loadTextures\(\)/)
  await writeFile(join(dir, 'main.js'), code)
  await writeFile(join(dir, 'index.html'), '<script type="module" src="./main.js"></script>')
  run(dir, 'node_modules/vite/bin/vite.js', 'build', '--outDir', 'vite')
  run(dir, 'node_modules/esbuild/bin/esbuild', 'main.js', '--bundle', '--format=esm',
    '--conditions=grounds-assets', '--loader:.webp=file', '--outdir=esbuild')

  const require = createRequire(join(dir, 'package.json'))
  const tool = name => import(pathToFileURL(require.resolve(name)))
  const config = JSON.parse(await readFile(join(pkg, 'package.json'), 'utf8'))
  assert.ok(!config.browser && !config.imports, 'bare imports must not require browser or imports aliases')
  for (const path of Object.keys(config.exports)) {
    if (path.includes('*')) continue
    const entry = await tool('groundsjs' + path.slice(1))
    assert.ok(Object.keys(entry).length, 'empty entry ' + path)
    if (path === '.' || path === './nodes') {
      assert.equal(typeof entry.readField, 'function')
      assert.equal(typeof entry.reliefGLSL, 'function')
      const cover = entry.createSnowSurface({ resolution: 64, facets: 0 })
      try { assert.equal(cover.map.image.width, 64) } finally { cover.dispose() }
    }
  }
  const nodes = await tool('groundsjs/nodes')
  const types = await readFile(join(pkg, config.exports['./nodes'].types), 'utf8')
  const changes = await readFile(join(pkg, 'CHANGELOG.md'), 'utf8')
  for (const [factory, name] of [['createBeechFloor', 'beechFloor'], ['createMeadowSoil', 'meadowSoil']]) {
    assert.ok(types.includes('function ' + factory) && changes.includes(factory))
    const bed = nodes[factory]({ size: [1, 1] })
    try {
      const sample = bed.surfaceAt(0, 0)
      assert.ok(sample?.name === name && sample.height === bed.at(0, 0))
      assert.ok(bed.meanReflectance.every(v => v > 0 && v < 1))
    } finally { bed.dispose() }
  }
  // Resolve the comparison modules as a consumer of the installed tarball.
  // Only the checkout needs the harness. No renderer or device is started.
  const examples = new URL('../examples/compare-nodes/', import.meta.url)
  for (const file of ['cases.js', 'living.js', 'litter.js', 'benchmark.js', 'metrics.js', 'grain.js', 'gpu-timer.js', 'compilation.js'])
    await copyFile(new URL(file, examples), join(dir, file))
  const { cases } = await import(pathToFileURL(join(dir, 'cases.js')))
  const { livingShots, shotList } = await import(pathToFileURL(join(dir, 'living.js')))
  const { litterList } = await import(pathToFileURL(join(dir, 'litter.js')))
  const litter = litterList()
  assert.equal(litter.length, 18)
  assert.equal(new Set(litter.map(c => c.id + '-' + c.view)).size, litter.length)
  const extra = shotList()
  assert.equal(cases.length, 125)
  assert.equal(new Set(cases.map(c => c.id)).size, cases.length)
  const light = extra.filter(shot => shot.id === 'snow-light')
  assert.deepEqual(light.map(s => s.view), ['Walk', 'Close', 'Far'])
  const details = extra.filter(shot => ['moss-depth', 'rail-turn', 'root-contact'].includes(shot.id))
  assert.deepEqual(details.map(s => s.view), ['Close', 'Close', 'Close'])
  assert.equal(extra.length - light.length - details.length, 134)
  assert.equal(new Set(extra.map(c => c.id + '-' + c.view)).size, extra.length)
  for (const pkgName of ['groundsjs', 'groundsjs/nodes']) {
    const api = await tool(pkgName)
    assert.deepEqual(cases.filter(c => c.group === 'surface').map(c => c.name), api.surfaceNames())
    for (const shot of livingShots) if (typeof shot.name === 'string') assert.ok(api.getSurface(shot.name))
    const bed = api.createLitter({ bedType: 'forest', layers: ['slabs'], size: [.5,.5], density: 80,
      species: ['birch', 'hornbeam'], decay: .61, deposit: () => 1 })
    try {
      bed.setWetness(1)
      bed.update({ position: { x: 0, y: 2, z: 0 } })
      const pieces = bed.group.children.filter(child => child.isLOD)
      assert.ok(pieces.length && pieces.every(tile => tile.levels.length === 3))
    } finally { bed.dispose() }
  }
  console.log('Packaged surface catalogue:', cases.length, 'standard comparisons +', extra.length,
    'material comparisons +', litter.length, 'litter comparisons per backend')
  const { default: webpack } = await tool('webpack')
  async function bundleWebpack(entry, output, config) {
    const compiler = webpack({
      context: dir, entry, mode: 'production', output, optimization: { minimize: false }, ...config,
    })
    try {
      const stats = await new Promise((ok, fail) => compiler.run((error, result) => error ? fail(error) : ok(result)))
      assert.ok(!stats.hasErrors(), stats.toString({ all: false, errors: true }))
    } finally { await new Promise(done => compiler.close(done)) }
  }
  await bundleWebpack('./main.js', { path: join(dir, 'webpack') })

  const { rollup } = await tool('rollup')
  const { nodeResolve } = await tool('@rollup/plugin-node-resolve')
  const { importMetaAssets } = await tool('@web/rollup-plugin-import-meta-assets')
  const bundle = await rollup({ input: join(dir, 'main.js'), plugins: [nodeResolve({ browser: true }), importMetaAssets()] })
  try { await bundle.write({ dir: join(dir, 'rollup'), format: 'esm' }) }
  finally { await bundle.close() }

  // Request the actual optimized dependency, then fetch the maps it references.
  const { createServer } = await tool('vite')
  const dev = await createServer({
    root: dir, configFile: false, server: { host: '127.0.0.1', port: 0 },
    optimizeDeps: { include: ['groundsjs'] },
  })
  try {
    await dev.listen()
    const base = dev.resolvedUrls.local[0]
    const entry = await (await fetch(new URL('main.js', base))).text()
    const [, route] = entry.match(/["']([^"']*groundsjs[^"']*)["']/)
    const url = new URL(route, base)
    const source = await (await fetch(url)).text()
    for (const name of ['gravel', 'gravel-normal', 'lawn']) {
      const file = name + '.webp'
      const asset = [...source.matchAll(/["']([^"']*\.webp)["']/g)].find(m => m[1].endsWith('/' + file))
      assert.ok(asset, 'Vite dev is missing ' + file)
      const bytes = await (await fetch(new URL(asset[1], url))).arrayBuffer()
      assert.ok(Buffer.from(bytes).equals(await readFile(join(pkg, 'textures', file))), 'Vite dev ' + name)
    }
  } finally { await dev.close() }

  const missing = []
  for (const build of ['vite', 'esbuild', 'webpack', 'rollup']) {
    const root = join(dir, build)
    const files = await readdir(root, { recursive: true })
    const js = (await Promise.all(files.filter(f => f.endsWith('.js')).map(f => readFile(join(root, f), 'utf8')))).join('')
    for (const name of ['gravel', 'gravel-normal', 'lawn']) {
      const expected = await readFile(join(pkg, 'textures', name + '.webp'))
      let found = false
      for (const file of files.filter(f => f.endsWith('.webp'))) {
        if (js.includes(file.replaceAll('\\', '/')) && expected.equals(await readFile(join(root, file)))) found = true
      }
      if (!found) missing.push(build + '/' + name)
    }
  }
  assert.deepEqual(missing, [], 'Missing or unreferenced maps')

  // String lookup must work without importing presets or loading maps.
  await writeFile(join(dir, 'slabs.js'), `
    import { createSurfaces } from 'groundsjs'
    const ground = createSurfaces({ layers: ['slabs'], size: [.5, .5] })
    if (ground.surfaceAt(0, 0).name !== 'slabs') throw Error('Missing built-in surface')
    ground.dispose()
  `)
  run(dir, 'node_modules/esbuild/bin/esbuild', 'slabs.js', '--bundle', '--format=esm',
    '--outdir=plain', '--metafile=plain.json')
  run(dir, 'plain/slabs.js')
  const { outputs } = JSON.parse(await readFile(join(dir, 'plain.json'), 'utf8'))
  assert.deepEqual(Object.keys(outputs), ['plain/slabs.js'])
  const sources = Object.keys(outputs['plain/slabs.js'].inputs)
  assert.ok(!sources.some(name => name.endsWith('/presets.js')), 'unused presets in surface bundle')
  assert.ok(!sources.some(name => name.includes('/src/nodes/')), 'WebGL bundle includes nodes')

  // Exercise raw source imports, an older Vite-style prebundle and a relocated CDN bundle.
  // Three's image decoder needs a DOM. Check the actual resolved URLs against the files instead.
  await writeFile(join(dir, 'maps.js'), "export { loadTextures } from 'groundsjs'")
  const bundled = 'node_modules/.vite/deps/maps.mjs'
  run(dir, 'node_modules/esbuild/bin/esbuild', 'maps.js', '--bundle', '--format=esm', '--external:three',
    '--outfile=' + bundled)
  await copyFile(join(dir, bundled), join(dir, 'cdn.mjs'))
  await writeFile(join(dir, 'node-maps.js'), "export { loadTextures } from 'groundsjs/nodes'")
  run(dir, 'node_modules/esbuild/bin/esbuild', 'node-maps.js', '--bundle', '--format=esm', '--external:three',
    '--conditions=grounds-assets', '--loader:.webp=file', '--outfile=esbuild/node-maps.js')
  const three = await import(pathToFileURL(join(dir, 'node_modules/three/build/three.module.js')))
  const load = three.TextureLoader.prototype.loadAsync
  three.TextureLoader.prototype.loadAsync = async url => {
    const bytes = await readFile(new URL(url, pathToFileURL(join(dir, 'esbuild/index.html'))))
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP')
    return new three.Texture()
  }
  try {
    for (const entry of [join(pkg, 'src/index.js'), join(pkg, 'src/nodes/index.js'), join(dir, bundled),
      join(dir, 'esbuild/node-maps.js')]) {
      const { loadTextures } = await import(pathToFileURL(entry))
      const maps = await loadTextures()
      maps.dispose()
    }
    const cdn = await import(pathToFileURL(join(dir, 'cdn.mjs')))
    await assert.rejects(cdn.loadTextures(), /loadTextures\(baseUrl\)/)
    const base = pathToFileURL(join(pkg, 'textures'))
    for (const path of [base, base.href + '/']) (await cdn.loadTextures(path)).dispose()

    // Give the packed module each CDN location without contacting a CDN.
    const textureBase = 'https://cdn.jsdelivr.net/gh/maxliebscher/GroundsJS@main/textures'
    const expected = ['gravel', 'gravel-normal', 'lawn'].map(name => textureBase + '/' + name + '.webp')
    const requests = []
    three.TextureLoader.prototype.loadAsync = async url => { requests.push(url); return new three.Texture() }
    for (const [label, url] of [
      ['esm-sh', 'https://esm.sh/gh/maxliebscher/GroundsJS@main/es2022/groundsjs.mjs'],
      ['jsdelivr', textureBase.replace('/textures', '/+esm')],
      ['plain', textureBase.replace('/textures', '/src/texture-urls.js')],
    ]) {
      const output = 'cdn-' + label + '.mjs'
      run(dir, 'node_modules/esbuild/bin/esbuild', 'maps.js', '--bundle', '--format=esm', '--external:three',
        '--define:import.meta.url=' + JSON.stringify(url), '--outfile=' + output)
      const { loadTextures } = await import(pathToFileURL(join(dir, output)))
      if (label === 'plain') (await loadTextures()).dispose()
      else {
        const fix = "await loadTextures('" + textureBase + "')"
        assert.ok(readme.includes(fix))
        await assert.rejects(loadTextures(), e => e.message.includes('loadTextures(baseUrl)') && e.message.includes(fix))
        assert.deepEqual(requests, [], label + ' must not guess any paths')
        const maps = await loadTextures(textureBase)
        maps.dispose()
      }
      assert.deepEqual(requests.splice(0), expected, label)
    }
  } finally { three.TextureLoader.prototype.loadAsync = load }

  // Run each bundle with its own Three instance. Only replace image decoding.
  const entry = join(dir, 'probe.js')
  await writeFile(entry, `
    import { Texture, TextureLoader } from 'three'
    import { loadTextures } from 'groundsjs'
    export async function collect() {
      const urls = [], load = TextureLoader.prototype.loadAsync
      TextureLoader.prototype.loadAsync = async url => { urls.push(url); return new Texture() }
      try { (await loadTextures()).dispose() }
      finally { TextureLoader.prototype.loadAsync = load }
      return urls
    }
  `)
  async function probe(build, script, prefix) {
    const root = join(dir, build), output = join(root, script)
    let consumer
    if (script.endsWith('.cjs')) consumer = require(output)
    else if (script.endsWith('.mjs')) consumer = await import(pathToFileURL(output))
    else {
      const context = { URL, location: pathToFileURL(join(root, 'index.html')) }
      context.self = context
      runInNewContext(await readFile(output, 'utf8'), context)
      consumer = context.GroundsBundle
    }
    const urls = await consumer.collect()
    assert.equal(urls.length, 3, build)
    for (const [i, name] of ['gravel', 'gravel-normal', 'lawn'].entries()) {
      // Relative file-loader paths are resolved by the page hosting the script.
      const file = new URL(urls[i], pathToFileURL(join(root, 'index.html')))
      const bytes = await readFile(file)
      assert.ok(bytes.equals(await readFile(join(pkg, 'textures', name + '.webp'))), build + ' ' + name)
      assert.equal(urls[i], prefix + file.pathname.split('/').pop(), build + ' changed the emitted URL')
    }
  }
  for (const format of ['esm', 'cjs', 'iife']) {
    const root = 'urls-' + format
    const script = 'main.' + ({ esm: 'mjs', cjs: 'cjs', iife: 'js' })[format]
    const extra = format === 'iife' ? ['--global-name=GroundsBundle'] : []
    run(dir, 'node_modules/esbuild/bin/esbuild', 'probe.js', '--bundle', '--format=' + format,
      '--conditions=grounds-assets', '--loader:.webp=file', '--asset-names=assets/[name]-[hash]',
      '--outfile=' + root + '/' + script, ...extra)
    await probe(root, script, './assets/')
  }

  const viteOut = join(dir, 'urls-vite')
  const { build } = await tool('vite')
  await writeFile(join(dir, 'nested.js'), "export async function collect() { return (await import('./probe.js')).collect() }")
  await build({
    root: dir, configFile: false, logLevel: 'silent', base: './', resolve: { conditions: ['grounds-assets'] },
    build: { outDir: viteOut, modulePreload: false, rollupOptions: {
      input: join(dir, 'nested.js'), preserveEntrySignatures: 'strict',
      output: { entryFileNames: 'js/main.mjs', chunkFileNames: 'js/nested/[name].mjs', assetFileNames: 'assets/[name]-[hash][extname]' },
    } },
  })
  assert.ok((await readdir(join(viteOut, 'js/nested'))).some(name => name.endsWith('.mjs')))
  await probe('urls-vite', 'js/main.mjs', pathToFileURL(join(viteOut, 'assets') + '/').href)

  await bundleWebpack('./probe.js', {
    path: join(dir, 'urls-webpack'), filename: 'nested/main.js', publicPath: '',
    assetModuleFilename: 'assets/[name][ext]', library: { type: 'var', name: 'GroundsBundle' },
  }, {
    resolve: { conditionNames: ['grounds-assets', '...'] },
    module: { rules: [{ test: /\.webp$/i, type: 'asset/resource' }] },
  })
  await probe('urls-webpack', 'nested/main.js', 'assets/')
}
