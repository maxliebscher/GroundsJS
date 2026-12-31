// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to isolate litter from the node-only forest bed.
// Fixed metre distances to the same patch. The three intermediate views
// straddle the two mesh changes and the transition to bed pigment.
import { Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene } from 'three'
import { benchmarkDefaults } from './benchmark.js'

export const litterPaths = { '0.5m': 96, '2m': 120, '10m': 96 }
const views = Object.keys(litterPaths)
export const litterShots = [
  { id: 'floor', mode: 'pieces', views },
  { id: 'transition', mode: 'pieces', views: ['1.07m', '3m', '5.55m'] },
  { id: 'autumn', mode: 'wet', views, x: .248, z: .228 },
  { id: 'drift', mode: 'wet', views, x: -.29, z: -1.31 },
  { id: 'shingle', mode: 'wet', views, x: -.33, z: -.935 },
  { id: 'skeleton', mode: 'age', views, x: .248, z: .228 },
]
export function litterList() {
  return litterShots.flatMap(({ id, views }) => views.map(view => ({ id, view })))
}

export function litterScene(api, textures, shot, enabled, view) {
  if (!shot.views.includes(view)) throw new Error('Unknown litter view ' + view)
  const { width, height } = benchmarkDefaults
  const scene = new Scene(), camera = new PerspectiveCamera(43, width / height, .025, 90)
  const { x = .31, z = .09, mode, id } = shot
  const distance = parseFloat(view), pitch = 42 * Math.PI / 180
  const radius = distance * Math.cos(pitch), rise = distance * Math.sin(pitch)
  const options = {
    layers: ['forestFloor'], size: [8, 6], quality: 'high', textures, living: { moss: false },
    grounds: api.createGrounds({ seed: 815, height: () => 0 }),
  }
  // Keep the needle mix, terrain, lights and materials fixed in the timed
  // pair. Zero candidates remove the loose solids and their baked field.
  const ground = mode === 'pieces' ?
    api.createSurfaces({ ...options, litter: { seed: 815, density: enabled ? 45 : 0 } }) :
    api.createLitter({ ...options, seed: 815, density: id === 'drift' ? 26 : 90,
      bedType: mode === 'age' ? 'autumn' : id,
      ...(mode === 'age' ? { season: enabled ? 'winter' : 'summer', decay: +enabled } : {}) })
  const y = ground.at(x, z)
  const sun = new DirectionalLight(0xfff1de, 2.15), elevation = 32 * Math.PI / 180
  sun.position.set(Math.cos(elevation)*Math.cos(-.88), Math.sin(elevation), Math.cos(elevation)*Math.sin(-.88))
  scene.add(ground.group, sun, new HemisphereLight(0xe3efff, 0xb69b87, 1.34))
  scene.background = new Color(0x303536)
  function pose(t) {
    const angle = .16 * Math.sin(2*Math.PI*(t-.5))
    camera.position.set(x - radius*Math.cos(angle), y + rise, z - radius*Math.sin(angle))
    camera.lookAt(x,y,z)
    camera.updateMatrixWorld()
    ground.update(camera)
  }
  function dispose() {
    ground.dispose()
    sun.shadow.dispose()
    scene.clear()
  }
  try {
    ground.setSun(sun.position)
    if (mode === 'wet' && enabled) ground.setWetness(1)
    pose(.5)
    let pieces = 0
    const levels = [0,0,0]
    for (const tile of ground.group.children) if (tile.isLOD) {
      pieces += tile.children[0].instanceMatrix.count
      for (let i=0; i<3; i++) levels[i] += tile.children[i].count
    }
    const empty = mode === 'pieces' && !enabled
    if ((!pieces) !== empty || (view === '10m' && levels.some(Boolean)) ||
        (!empty && view !== '10m' && !levels.some(Boolean))) throw new Error('Unexpected litter workload')
    return { scene, camera, pose, dispose, probe: { pieces, levels, distance } }
  } catch (error) { dispose(); throw error }
}
