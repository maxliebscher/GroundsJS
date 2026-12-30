// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import fs, { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { syncBuiltinESMExports } from 'node:module'
import { once } from 'node:events'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createDeformation } from '../src/reactive/index.js'
import { makeFigure } from '../examples/reactive/figure.js'
import { makeVehicle } from '../examples/reactive/vehicle.js'
import { siteHeight } from '../examples/reactive/landscape.js'
import { makeSimulation } from '../examples/reactive/simulation.js'
import { demoServer, localFile } from '../tools/serve.mjs'

test('the demo server accepts only local hosts and public files inside the checkout', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'grounds-outside-'))
  const root = dirname(dirname(fileURLToPath(import.meta.url)))
  const here = await mkdtemp(join(root, 'textures', 'public-'))
  t.after(async () => {
    await rm(here, { recursive: true, force: true })
    await rm(dir, { recursive: true, force: true })
  })
  await writeFile(join(here, '.hidden'), 'private')
  await writeFile(join(dir, 'index.html'), 'outside')
  await symlink(dir, join(here, 'link'), 'junction')
  await symlink(join(root, 'tools'), join(here, 'tools'), 'junction')
  const path = '/textures/' + here.split(sep).pop()
  const server = demoServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const { address: host, port } = server.address()
  function get(path, method = 'GET', authority = host + ':' + port) {
    return new Promise((resolve, reject) => {
      request({ host, port, path, method, headers: { Host: authority } }, res => {
        let body = ''
        res.on('data', data => { body += data })
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
      }).on('error', reject).end()
    })
  }
  const denied = [path + '/.hidden', path + '/%2ehidden', path + '%5c.hidden', path + '/link/',
    path + '/link/index.html', path + '/tools/serve.mjs']
  const results = await Promise.all(denied.map(url => get(url)))
  const page = '/examples/compare-nodes/'
  const required = [
    '/examples/launch.html', '/examples/compare-nodes/', '/src/index.js',
    '/textures/gravel.webp', '/node_modules/three/build/three.module.js',
    '/node_modules/three/build/three.core.js', '/node_modules/three/build/three.webgpu.js',
    '/node_modules/three/build/three.tsl.js',
    '/node_modules/three/examples/jsm/controls/OrbitControls.js',
    '/node_modules/three/examples/jsm/loaders/GLTFLoader.js',
    '/node_modules/three/examples/jsm/utils/SkeletonUtils.js',
    '/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js',
    '/node_modules/three/examples/jsm/geometries/RoundedBoxGeometry.js',
    '/tools/story.mjs', '/tools/score.mjs', '/docs/NODES.md',
  ]
  const privateFiles = [
    '/package.json', '/README.md', '/node_modules/playwright/package.json',
    '/node_modules/three/package.json', '/node_modules/three/build/three.webgpu.nodes.js',
    '/node_modules/three/build/three.cjs', '/tools/serve.mjs',
    '/output/nodes/report.json', '/docs/API.md', '/node_modules/three/examples/jsm/loaders/OBJLoader.js',
  ]
  for (const url of required) assert.equal((await get(url, 'HEAD')).status, 200, url)
  for (const url of privateFiles) assert.equal((await get(url)).status, 404, url)
  const foreign = await get(page, 'GET', 'foreign.invalid:' + port)
  const post = await get(page, 'POST')
  const ok = await get(page, 'GET', 'localhost:' + port)
  const head = await get(page, 'HEAD')
  assert.deepEqual({
    exposed: denied.filter((url, i) => ![403, 404].includes(results[i].status)),
    foreign: foreign.status, post: post.status, get: ok.status, head: head.status,
    body: head.body, options: ok.headers['x-content-type-options'],
    corp: ok.headers['cross-origin-resource-policy'],
  }, { exposed: [], foreign: 403, post: 405, get: 200, head: 200, body: '', options: 'nosniff',
    corp: 'same-origin' })
  assert.match(ok.body, /<html/)
})

test('HEAD returns file metadata without reading the file', async t => {
  const originalReadFile = fs.readFile
  let reads = 0
  fs.readFile = async (...args) => { reads++; return originalReadFile(...args) }
  syncBuiltinESMExports()
  t.after(() => {
    fs.readFile = originalReadFile
    syncBuiltinESMExports()
  })
  const server = demoServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const { address: host, port } = server.address()
  const response = await new Promise((resolve, reject) => {
    request({ host, port, path: '/examples/launch.html', method: 'HEAD', headers: { Host: host + ':' + port } }, res => {
      res.resume()
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }))
    }).on('error', reject).end()
  })
  assert.equal(response.status, 200)
  assert.equal(Number(response.headers['content-length']) > 0, true)
  assert.equal(reads, 0)
})

async function subject(material, mode = 'stand') {
  const ground = createDeformation({ material, height: siteHeight(material), resolution: 160, size: 5 })
  const figure = await makeFigure(false), car = makeVehicle()
  assert(!figure.rigged)
  const sim = makeSimulation(ground, figure, car, null, null, () => {})
  sim.reset(mode, false)
  return { ground, car, sim, s: sim.state }
}

function advance(sim, ticks, input = {}) {
  for (let i = 0; i < ticks; i++) sim.tick(input)
}

test('standalone walking and turning lock each sole to the bottom of its print', async () => {
  const { ground, sim, s } = await subject('snow')
  const forward = { move: 1 }, turn = { move: 1, turn: -0.5 }, reverse = { move: -1 }
  assert(s.sink > 0.25)
  for (let i = 0; i < 204; i++) {
    sim.tick(i < 64 ? forward : i < 132 ? turn : reverse)
    for (const foot of s.feet) if (foot.planted)
      assert(Math.abs(foot.pos.y - ground.at(foot.pos.x, foot.pos.z)) < 0.001)
  }
  advance(sim, 50)
  assert(s.steps >= 7 && s.driftSamples >= 204 && s.maxDrift < 1e-8)
  assert.equal(s.motion, 'idle')
  sim.change('crouch'); advance(sim, 32, forward); assert.equal(s.motion, 'sneak')
  sim.change('prone'); advance(sim, 22, forward); assert.equal(s.motion, 'crawl')
  assert(s.sink > 0.15)
  sim.reset('stand', false); assert.equal(s.steps, 0)
  assert.equal(s.motion, 'idle'); assert.equal(s.heading, 0)
  ground.dispose()
})

test('a jump leaves no airborne prints and loads both feet on landing', async () => {
  const { ground, sim, s } = await subject('mud')
  advance(sim, 25, { move: 1 })
  const before = ground.stats.stamps, steps = s.steps
  advance(sim, 39, { jump: true })
  assert.equal(s.motion, 'air'); assert.equal(s.sink, 0)
  assert.equal(ground.stats.stamps, before)
  advance(sim, 12, { jump: true })
  assert.equal(s.motion, 'land')
  assert.equal(s.steps, steps + 2)
  for (const f of s.feet) assert(f.planted && f.sink > 0.11)
  const p = s.feet[0].pos
  advance(sim, 80)
  assert(ground.surfaceAt(p.x, p.z).waterDepth > 0.01)
  ground.dispose()
})

test('a slide gains speed on a dune and leaves a connected body trough', async () => {
  const { ground, sim, s } = await subject('sand', 'slide')
  const start = s.speed
  advance(sim, 83)
  assert(s.speed > start + 1.5 && s.z < -2)
  for (let i = 0; i < 10; i++) assert(ground.surfaceAt(0, s.z + 0.1 * i).sinkDepth > 0.015)
  sim.change('stand'); assert(s.ik)
  ground.dispose()
})

test('spinning stationary rear tyres dig deeper without moving either front wheel', async () => {
  const { ground, car, sim, s } = await subject('snow', 'drive')
  const front = car.wheels[0], rear = car.wheels[2]
  const depth = w => ground.surfaceAt(w.position.x, w.position.z).sinkDepth
  const a = depth(front), b = depth(rear)
  advance(sim, 40, { move: 1, spin: true })
  assert.equal(s.speed, 0); assert.equal(s.distance, 0); assert.equal(front.travel, 0)
  assert(rear.travel > 4)
  assert(Math.abs(a - depth(front)) < 0.01 && depth(rear) > b + 0.04)
  advance(sim, 41, { move: 1, turn: 0.5 })
  assert(s.speed > 2 && s.x > 0 && s.z < 0)
  assert(car.wheels.every(w => Math.abs(w.position.y - ground.at(w.position.x, w.position.z)) < 0.001))
  sim.change('stand'); assert(!car.root.visible && !s.drive)
  ground.dispose()
})

test('the development server serves the labs and launch within the checkout', () => {
  const root = dirname(dirname(fileURLToPath(import.meta.url)))
  assert.equal(localFile('/examples/'), join(root, 'examples', 'index.html'))
  assert.equal(localFile('/examples/reactive/?still'), join(root, 'examples', 'reactive', 'index.html'))
  assert.equal(localFile('/examples/launch.html?t=2'), join(root, 'examples', 'launch.html'))
  assert.equal(localFile('/tools/story.mjs'), join(root, 'tools', 'story.mjs'))
  assert.equal(localFile('/tools/serve.mjs'), null)
  assert.equal(localFile('/package.json'), null)
  for (const path of ['/assets/example.glb', '/..%2foutside/js/contact.js', '/..%2fother.txt']) {
    const file = localFile(path)
    assert(file === null || !relative(root, file).startsWith('..' + sep))
  }
})

test('turning down a dune preserves the wheel radii and rolls the inside wheels less', async () => {
  const { ground, car, sim } = await subject('wetSand', 'drive')
  const go = { move: 1 }, turn = { move: 1, turn: 1 }
  let steep = false
  for (let i = 0; i < 167; i++) {
    sim.tick(i < 100 ? go : turn)
    for (const w of car.wheels) {
      assert(Math.abs(w.center.distanceTo(w.position) - w.radius) < 1e-8)
      assert(Math.abs(w.position.y - ground.at(w.position.x, w.position.z)) < 0.001)
      assert(Math.abs(w.up.dot(w.forward)) < 1e-7)
      if (w.up.y < 0.96) steep = true
    }
  }
  assert(steep)
  for (const front of [true, false]) {
    const inside = car.wheels.find(w => w.front === front && w.side > 0)
    const outside = car.wheels.find(w => w.front === front && w.side < 0)
    assert(inside.travel + 1 < outside.travel)
  }
  ground.dispose()
})

test('a second pass on packed snow lowers the ribs without sliding a planted boot', async () => {
  const { ground, sim, s } = await subject('snow')
  function centreDepth() {
    let depth = 0
    for (let i = 0; i < 80; i++) depth += ground.surfaceAt(0, -0.78 - i * 0.015).sinkDepth
    return depth / 80
  }
  advance(sim, 120, { move: 1 }); advance(sim, 16)
  const first = centreDepth()
  let inset = false
  for (let i = 0; i < 100; i++) {
    sim.tick({ move: -1 })
    for (const f of s.feet) if (f.planted && Math.abs(f.pos.x) < 0.09) inset = true
  }
  advance(sim, 20)
  assert(inset)
  assert(centreDepth() > first + 0.04)
  assert(s.maxDrift < 1e-8)
  ground.dispose()
})
