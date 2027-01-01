// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// node --max-old-space-size=2500 tools/tracks-preview.mjs [portrait] [close]
// CPU framing and contact check. Adapted from soil-preview.mjs: same
// screen-space edges, depth buffer and PNG writer. No scenery, shadow maps,
// grain textures or shader evaluation. Colour the bed by depth and slope.
import { mkdirSync, readFileSync } from 'node:fs'
import { Color, Float32BufferAttribute, Matrix4, Mesh, PlaneGeometry, Vector3 } from 'three'
import { createDeformation } from '../src/reactive/index.js'
import { makeTracks, fieldOptions, pieces } from '../examples/reactive/tracks.js'
import { makeLoad, models } from '../examples/reactive/workshop.js'
import { unpack } from '../examples/reactive/pack.js'
import { chaseCamera } from '../examples/reactive/camera.js'
import { writePng } from './preview-png.mjs'

const portrait = process.argv.includes('portrait'), close = process.argv.includes('close'), W = portrait ? 360 : 800, H = portrait ? 640 : 450
const folder = 'output/tracks/'
mkdirSync(folder, { recursive: true })
// Mean colour of each finish, in place of its texture.
const mean = { timber: [0.617, 0.547, 0.459], bark: [0.141, 0.104, 0.08], endgrain: [0.312, 0.226, 0.144], iron: [0.566, 0.466, 0.406],
  paint: [0.43, 0.103, 0.055], rubber: [0.708, 0.684, 0.64], stone: [0.627, 0.542, 0.435], rope: [0.378, 0.282, 0.168] }
const light = new Vector3(-0.66, 0.72, -0.43).normalize()
const pixels = new Uint8ClampedArray(W * H * 4), zbuf = new Float64Array(W * H)
function raster(mesh, projection) {
  const { position: p, normal, color } = mesh.geometry.attributes, index = mesh.geometry.index?.array
  const V = 6, T = new Float32Array(V * p.count), point = new Vector3(), c = new Color()
  for (let i = 0; i < p.count; i++) {
    const k = i * V
    c.fromBufferAttribute(color, i)
    const tone = mean[mesh.name]
    if (tone) { c.r *= tone[0]; c.g *= tone[1]; c.b *= tone[2] }
    const facing = point.fromBufferAttribute(normal, i).transformDirection(mesh.matrixWorld).dot(light)
    c.multiplyScalar(0.44 + Math.max(0, facing)).convertLinearToSRGB()
    point.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(projection)
    T[k] = (point.x + 1) * W * 0.5 - 0.5; T[k+1] = (1 - point.y) * H * 0.5 - 0.5; T[k+2] = point.z
    T[k+3] = c.r * 255; T[k+4] = c.g * 255; T[k+5] = c.b * 255
  }
  for (let i = 0; i < Math.min(index?.length ?? p.count, mesh.geometry.drawRange.count); i += 3) {
    const a = (index ? index[i] : i) * V, b = (index ? index[i+1] : i+1) * V, c = (index ? index[i+2] : i+2) * V
    if (Math.max(T[a+2], T[b+2], T[c+2]) > 1) continue
    const x0=T[a], z0=T[a+1], x1=T[b], z1=T[b+1], x2=T[c], z2=T[c+1]
    const l = Math.max(0,Math.ceil(Math.min(x0,x1,x2))), t = Math.max(0,Math.ceil(Math.min(z0,z1,z2)))
    const q = Math.min(W-1,Math.floor(Math.max(x0,x1,x2))), e = Math.min(H-1,Math.floor(Math.max(z0,z1,z2)))
    if (q < l || e < t) continue
    const du = x1-x0, dv = z1-z0, ex = x2-x0, ey = z2-z0, det = du*ey-ex*dv
    if (det >= 0) continue
    for (let z=t; z<=e; z++) for (let x=l; x<=q; x++) {
      const u = ((x-x0)*ey-(z-z0)*ex)/det, v = (du*(z-z0)-dv*(x-x0))/det, w = 1-u-v
      if (u<0 || v<0 || w<0) continue
      const k = x+z*W, depth = w*T[a+2]+u*T[b+2]+v*T[c+2]
      if (depth >= zbuf[k]) continue
      zbuf[k] = depth
      for (let j = 3; j < 6; j++) pixels[k*4+j-3] = T[a+j]*w + T[b+j]*u + T[c+j]*v
      pixels[k*4+3] = 255
    }
  }
}
function terrain(ground, colour) {
  const n = ground.resolution, g = new PlaneGeometry(ground.size, ground.size, n, n).rotateX(-Math.PI/2)
  const p = g.attributes.position, base = new Color(colour), c = new Color(), point = {}
  const data = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const x = ground.x + p.getX(i), z = ground.z + p.getZ(i)
    ground.surfaceAt(x, z, point)
    p.setXYZ(i, x, point.height, z)
    c.copy(base).multiplyScalar(Math.max(0.23, 1 - point.sinkDepth / ground.depth)).toArray(data, i*3)
  }
  g.setAttribute('color', new Float32BufferAttribute(data, 3)); g.computeVertexNormals()
  return new Mesh(g)
}
for (const [i, spec] of pieces.entries()) {
  const ground = createDeformation(fieldOptions(spec)), rig = chaseCamera()
  const packs = Object.fromEntries(models[spec.id].map(name => {
    const { buffer, byteOffset, length } = readFileSync(new URL(`../examples/reactive/models/${name}.bin`, import.meta.url))
    return [name, unpack(buffer.slice(byteOffset, byteOffset + length))]
  }))
  const load = makeLoad(spec.id, packs), sim = makeTracks(ground, load)
  sim.reset()
  for (let j = 0; j < 150; j++) sim.tick()
  const camera = rig.camera
  rig.resize(W, H); rig.select(close ? 'tracks' : 'follow')
  rig.update(sim.state, ground)
  const projection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  zbuf.fill(Infinity); pixels.fill(0)
  raster(terrain(ground, [0xdbe6ed, 0x74533f, 0xe8b878, 0x99816d][i]), projection)
  for (const part of [load.root, load.station]) {
    part?.updateMatrixWorld(true)
    part?.traverse(o => { if (o.isMesh) raster(o, projection) })
  }
  writePng(folder + spec.id + (close ? '-close' : '') + (portrait ? '-portrait' : '') + '.png', pixels, W, H)
  ground.dispose()
}
