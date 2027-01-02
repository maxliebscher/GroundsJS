// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Limit demo requests to public assets and stream GET responses.
// Share the demo server with the local thumbnail generator.
import { createReadStream, realpathSync } from 'node:fs'
import { createServer } from 'node:http'
import { realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = realpathSync.native(new URL('..', import.meta.url)), port = +(process.env.PORT ?? 4720)
const publicDirectories = ['examples/', 'src/', 'textures/']
const publicFiles = new Set([
  'tools/story.mjs', 'tools/score.mjs', 'docs/NODES.md',
  'node_modules/three/build/three.module.js', 'node_modules/three/build/three.core.js',
  'node_modules/three/build/three.webgpu.js', 'node_modules/three/build/three.tsl.js',
  'node_modules/three/examples/jsm/controls/OrbitControls.js',
  'node_modules/three/examples/jsm/geometries/RoundedBoxGeometry.js',
  'node_modules/three/examples/jsm/loaders/GLTFLoader.js',
  'node_modules/three/examples/jsm/utils/BufferGeometryUtils.js',
  'node_modules/three/examples/jsm/utils/SkeletonUtils.js',
])
const types = {
  // Changed to serve the bundled launch font locally.
  '.ttf': 'font/ttf',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webp': 'image/webp',
  '.css': 'text/css', '.glb': 'model/gltf-binary', '.mjs': 'text/javascript', '.mp4': 'video/mp4',
  '.md': 'text/plain; charset=utf-8'
}

function decodedPath(url) {
  try {
    const path = decodeURIComponent(url.split(/[?#]/, 1)[0])
    if (!path.startsWith('/') || path.startsWith('//') || /[\\:\0]/.test(path)) return null
    if (path.split('/').some(part => part.startsWith('.'))) return null
    return publicPath(path.slice(1)) ? path : null
  } catch { return null }
}

function publicTarget(file, path) {
  // decodedPath already checked the exact public route. Follow the dependency
  // root once, but reject any further link that would change the requested file.
  if (path.startsWith('/node_modules/')) {
    const modules = realpathSync.native(join(root, 'node_modules'))
    return relative(modules, file).split(sep).join('/') === path.slice('/node_modules/'.length)
  }
  const name = relative(root, file)
  const parts = name.split(sep)
  return !isAbsolute(name) && !parts.some(part => part.startsWith('.')) && publicPath(parts.join('/'))
}

function filePath(path) {
  return join(root, path.endsWith('/') ? path + 'index.html' : path)
}

function publicPath(route) {
  return publicFiles.has(route) || publicDirectories.some(directory => route.startsWith(directory)) ||
    /^node_modules\/weedsjs\/src\/[\w-]+\.js$/.test(route)
}

export function localFile(url) {
  const path = decodedPath(url)
  if (!path) return null
  try {
    const file = realpathSync.native(filePath(path))
    return publicTarget(file, path) ? file : null
  } catch { return null }
}

async function publicFile(url) {
  const path = decodedPath(url)
  if (!path) return null
  try {
    const file = await realpath(filePath(path))
    return publicTarget(file, path) ? file : null
  } catch { return null }
}

export function demoServer() {
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    const host = req.headers.host?.toLowerCase()
    if (!['127.0.0.1', 'localhost'].some(name => host === name || host === name + ':' + req.socket.localPort))
      return res.writeHead(403).end()
    if (req.method !== 'GET' && req.method !== 'HEAD')
      return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    // The built site shows the launch page at its root.
    if (/^\/(index\.html)?([?#]|$)/.test(req.url)) return res.writeHead(302, { Location: '/examples/launch.html' }).end()
    try {
      const file = await publicFile(req.url)
      if (!file) return res.writeHead(404).end()
      const metadata = await stat(file)
      if (!metadata.isFile()) return res.writeHead(404).end()
      const headers = { 'content-type': types[extname(file)] ?? 'application/octet-stream',
        'content-length': metadata.size }
      if (req.method === 'HEAD') return res.writeHead(200, headers).end()
      res.writeHead(200, headers)
      const stream = createReadStream(file)
      stream.on('error', () => res.destroy())
      res.on('close', () => stream.destroy())
      stream.pipe(res)
    } catch { res.writeHead(404).end() }
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  demoServer().listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/examples/launch.html`))
}
