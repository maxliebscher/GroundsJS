// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { busyGround, focus, wideGrid } from './busy-ground.js'
import { inTiles, redrawOnRestore } from './frames.js'
import { swellNoise as noise } from '../src/surfaces/base.js'
import * as T from 'three'
import { createGrounds, campGround, createSurfaces } from '../src/index.js'
import { daylight } from './daylight.js'

const renderer = new T.WebGLRenderer({ canvas: document.querySelector('canvas'), antialias: true, preserveDrawingBuffer: true })
renderer.setSize(1280, 720, false)
renderer.toneMapping = T.NeutralToneMapping
renderer.shadowMap.enabled = true
const scene = new T.Scene()
scene.environment = scene.background = daylight(true)
scene.environmentIntensity = 0.57
const sun = new T.DirectionalLight(0xfff4e3, 2.65)
sun.position.set(-11, Math.hypot(11, 6) * Math.tan((35 * Math.PI) / 180), -6)
sun.castShadow = true
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.1, far: 32 })
sun.shadow.mapSize.set(2048, 2048)
sun.shadow.normalBias = 0.002
scene.add(sun)
const camera = new T.PerspectiveCamera(42, 16 / 9, 0.025, 100)
const busy = !!document.querySelector('[data-busy]')
const round = document.querySelector('#round')
for (let i = 1; i <= (busy ? 4 : 10); i++)
  round.add(new Option(busy ? ['Firm', 'Damp', 'Wet', 'After rain'][i - 1] : String(i), String(i)))

if (busy) round.value = '3'
function build(n, kind, heightView) {
  if (busy) return busyGround(n, 1, heightView === 25)
  const seed = 617 + n * 37
  if (kind === 'Camp')
    return campGround({
      seed,
      burns: [
        { position: [0, 0], radius: 0.46 + 0.06 * n },
        { position: [-2, 1.3], radius: 0.52 },
      ],
    })
  const paths = [],
    walks = []
  if (kind === 'Crossings')
    for (let i = 0; i < (n % 2 ? 2 : 5); i++) {
      const a = 0.1 * n + i * (0.24 + 0.17 * n),
        u = Math.cos(a),
        v = Math.sin(a)
      paths.push({
        points: [-30, -9, 0, 8, 30].map((t) => {
          const bend = 0.6 + 0.48 * Math.sin(t * 0.19 + i * 2.3)
          return [u * t - v * bend, v * t + u * bend]
        }),
        width: 4,
        gauge: 1.2,
        rutWidth: n % 3 === 0 ? 0.12 : 0.07,
        strength: 0.58,
        wander: n > 4 ? 0.08 : 0,
        slip: n > 6 ? 0.024 : 0,
        wheels: n === 8 ? 4 : 2,
      })
    }
  if (kind === 'Footprints') {
    const depth = 0.009 + 0.0017 * n
    walks.push(
      {
        points: [
          [-19, -7],
          [19, 7],
        ],
        phase: 0.06,
        depth,
        wander: 0.015,
      },
      {
        points: [
          [-6, 19],
          [6, -19],
        ],
        phase: 0.38,
        depth: depth * 0.78,
        wander: 0.018,
      },
      {
        points: [
          [-1.4, -0.92],
          [1.5, -0.51],
        ],
        strength: 0.29,
        depth,
        wander: 0.016,
      },
    )
  }
  const height =
    kind === 'Basins'
      ? (x, z) => {
          const u = x + 0.46 * (noise(x * 1.6, z * 1.6, seed) - 0.5)
          const v = z + 0.48 * (noise(x * 1.4, z * 1.4, seed + 7) - 0.5)
          const bowl = (a, b) => Math.max(0, 1 - a * a - b * b)
          return (
            0.017 * (n % 4) * x -
            0.185 * bowl(u * 0.64, v + 0.23 * x) -
            0.146 * bowl((u - 2.7) * 1.24, (v - 0.4) * 0.83) -
            0.083 * bowl((u + 0.3) * 1.73, (v - 0.84) * 1.27) +
            0.043 * (noise(x * 4, z * 4, seed + 13) - 0.5) +
            0.018 * (noise(x * 11, z * 11, seed + 41) - 0.5)
          )
        }
      : undefined
  const damp = (x, z) =>
    0.31 * Math.max(0, noise(0.31 * x + 0.17 * z, 0.31 * z - 0.17 * x, seed) * 1.34 - 0.18)
  const wheels = kind === 'Crossings'
  const soilMoisture = wheels
    ? (x, z) =>
        Math.min(
          1,
          0.08 +
            0.9 * noise(0.51 * x + 0.37 * z, 0.51 * z - 0.37 * x, seed + 21) +
            0.29 * Math.max(0, 1 - (x * x + z * z) / 4),
        )
    : undefined
  const grounds = createGrounds({ seed, paths, walks, height, soilMoisture })
  const pools = wheels
    ? {
        minDepth: 0.009,
        level: (x, z, bottom, spill) =>
          soilMoisture(x, z) > 0.7 && grounds.sample(x, z).rut > 0.25
            ? bottom + 0.68 * (spill - bottom)
            : bottom,
      }
    : false
  return {
    grounds,
    layers: ['rammedEarth'],
    damp,
    imprints: {
      meadow: wheels && n % 2 === 1,
      puddles: height ? { fill: 0.36 + 0.06 * n, minDepth: 0.027, shoreline: 0.092 } : pools,
    },
  }
}

let active, ms
const picture = inTiles(renderer, scene, camera)
async function present() {
  delete document.documentElement.dataset.ready
  const counts = await picture()
  if (!counts) return
  const { triangles, calls } = counts
  document.querySelector('output').textContent =
    ms + ' ms build · ' + calls + ' calls · ' + triangles.toLocaleString('en') + ' triangles'
  document.documentElement.dataset.ready = 'yes'
}
function draw() {
  active?.dispose()
  const y = Number(document.querySelector('#height').value)
  const kind = document.querySelector('#kind').value
  const side = y === 25 ? 38 : y === 8 ? 14 : 6
  const start = performance.now()
  // At altitude the camp needs the broad lane profile. The fine sole
  // normals remain independent of vertex spacing when returning to ground level.
  const nearCamp = busy && y === 1.7
  const [x, z] = nearCamp ? focus[kind] : [0, 0]
  const cells = kind === 'Camp' && y === 25 ? 224 : 310
  const wideCamp = busy && y === 25
  active = createSurfaces({
    ...build(Number(round.value), kind, y),
    centre: nearCamp ? [x, z - 0.32] : wideCamp ? wideGrid.centre : [0, 0],
    sun: sun.position,
    size: nearCamp ? [4.5, 2.9] : wideCamp ? wideGrid.size : [side, side],
    cell: nearCamp ? 4.5 / 132 : wideCamp ? wideGrid.size[0] / (wideGrid.resolution[0] - 1) : side / cells,
  })
  scene.add(active.group)
  camera.fov = busy && y === 25 ? 38 : nearCamp ? 35 : 42
  camera.updateProjectionMatrix()
  const targetX = wideCamp ? focus[kind][0] * 0.1 : x
  const targetZ = wideCamp ? focus[kind][1] * 0.19 : z
  camera.position.set(targetX, y, targetZ + y * (busy && y === 1.7 ? 0.9 : y === 1.7 ? 0.67 : 0.25))
  camera.lookAt(targetX, 0, targetZ)
  active.update(camera)
  ms = Math.round(performance.now() - start)
  present()
}
redrawOnRestore(renderer, present)
document.querySelector('form').addEventListener('change', draw)
window.addEventListener('pagehide', (e) => {
  if (e.persisted) return
  active?.dispose()
  sun.shadow.dispose()
  scene.environment.dispose()
  renderer.dispose()
})
draw()
