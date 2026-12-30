// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Camera marks are in metres, relative to the feature under inspection.
import * as T from 'three'
import { createGrounds } from '../src/height.js'
import { readField } from '../src/material.js'
import { getSurface } from '../src/surfaces/index.js'
import { BLENDS, SITES, SURFACES } from './sites.js'
import { TIERS } from './study-scene.js'

export const sections = { Sites: SITES, Surfaces: SURFACES, Blends: BLENDS }
export const plots = { ...SITES, ...SURFACES, ...BLENDS }
export const names = Object.keys(plots)
export const views = ['Eye', 'Detail', 'Wide']
export const MOVE_MS = 480
export const RADIUS = .0335

export function viewName(view) {
  switch (view?.toLowerCase()) {
    case 'detail': case 'near': case 'close': return 'Detail'
    case 'wide': case 'far': return 'Wide'
    default: return 'Eye'
  }
}

export function adjacent(name, step) {
  return names[(names.indexOf(name) + step + names.length) % names.length]
}

// Each mark sets the eye target (x, z) and the angle across the grain.
// Bias towards an edge, wheel bed or tile border where it tells the story.
const marks = {
  'Park path': [1.01, .22, .18],
  'Old lawn': [-.66, 1.26, .2],
  'Flower beds': [-1.26, .23, .38],
  'Planting from afar': [.54, -.28, .3],
  'Open field': [1.57, .26, -.21],
  'Court with pit': [-.22, 1.19, .29],
  'Cart track': [.78, .42, -.14],
  'Wheel tracks': [.78, .42, -.14],
  'Village lane': [.55, .28, .16],
  'Village green': [-.52, .12, .05],
  'Forest track': [-.81, .26, -.12],
  'Rutted ice': [.49, .24, .12],
  'Loaded models': [0, 1.05, .09],
  'Fountain rim': [-.71, .05, .32],
  'Blend: kitchen garden': [-.51, 0, -.18],
  'Blend: beach walk': [1.17, .21, -.19],
  'Blend: terrace': [-.31, .12, .12],
  'Hall with lanes': [1.18, 1.19, .3],
  'Failed gutter': [.38, -.12, .07],
  'Tram junction': [.78, 0, -.23],
  'Encaustic carpet': [.06, .37, .1],
  'Roman roundel': [-.12, .3, .15],
  Gravel: [.32, .14, .22],
  'Cracked clay': [-.09, -.12, -.3],
  Cobblestones: [.18, .16, .37]
}
export function shot(name, view, ground, wide) {
  const [x, z, angle] = marks[name] ?? [0, 0, .24]
  const u = Math.sin(angle), v = Math.cos(angle)
  const bx = x + .19 * v + .43 * u, bz = z - .19 * u + .43 * v
  const at = (a, b) => ground.at(a, b) ?? 0
  const ball = new T.Vector3(bx, at(bx, bz) + RADIUS, bz)
  let px = x, pz = z, back = 1.93, rise = 1.24
  if (view === 'Detail') {
    px = bx - .069 * v - .033 * u
    pz = bz + .069 * u - .033 * v
    back = .43
    rise = .31
  }
  if (view === 'Wide') {
    if (wide) return { position: new T.Vector3(...wide.slice(0, 3)), target: new T.Vector3(...wide.slice(3)), ball }
    back = 4.12
    rise = name === 'Roman roundel' || name === 'Encaustic carpet' ? 3.65 : 1.87
  }
  const target = new T.Vector3(px, at(px, pz), pz)
  const position = target.clone().add(new T.Vector3(u * back, rise, v * back))
  return { position, target, ball }
}

export function moveCamera(camera, target, end, ms) {
  const start = camera.position.clone(), from = target.clone()
  const a = camera.quaternion.clone()
  const b = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(end.position, end.target, camera.up))
  return now => {
    const t = T.MathUtils.clamp((now - ms) / MOVE_MS, 0, 1)
    if (t === 1) {
      camera.position.copy(end.position)
      camera.quaternion.copy(b)
      target.copy(end.target)
      return false
    }
    const s = t * t * (3 - 2 * t)
    camera.position.lerpVectors(start, end.position, s)
    camera.quaternion.slerpQuaternions(a, b, s)
    target.lerpVectors(from, end.target, s)
    return true
  }
}

// Ground uses the first two channels of its field for looseness and damp.
// Catalogue materials own their wear response. On those with no intrinsic
// wear term, the public dust layer is scuffed away in the traffic line.
export function treatment(options, quality = 'high') {
  const layer = options.layers?.[0]
  if (!layer || options.dust || options.field) return options
  const surface = getSurface(layer.surface ?? layer)
  // Painting these atlases dominates build time. Give the lab its own
  // sampling budget without mutating a registered surface or the high tier.
  const limit = TIERS[quality].atlas
  if (surface.paint && limit && limit < (surface.bakeLimit ?? Infinity)) {
    const first = typeof layer === 'string' ? {} : layer
    const copy = { ...first, surface: { ...surface, bakeLimit: limit } }
    options = { ...options, layers: [copy, ...options.layers.slice(1)] }
  }
  if (surface.name === 'sand' || surface.name === 'snow') {
    // Let the individual tread blocks catch the same light as the ball.
    const walks = [{ points: [[.015, .42], [-.33, -1.23], [-.18, -3.48]],
      tread: 'boot', length: .3, width: .113, stride: .69, depth: surface.name === 'snow' ? .028 : .017 }]
    return { ...options, grounds: createGrounds({ walks, wetness: 0 }),
      imprints: { samples: 1 }, cell: { high: .034, medium: .048, low: .07 }[quality] }
  }
  if (surface.maps || surface.glsl.includes('gWear')) return options
  return { ...options, dust: (x, z) => .18 + .24 * Math.sin(2.4 * x + .7 * Math.sin(z)) ** 2 }
}

export function conditions(ground, field) {
  const { gMap, gMask } = ground.uniforms
  const legacy = !ground.setWear
  const layer = ground.layers?.[0].surface
  const loose = legacy || layer?.shader === 'gravel' || layer?.name === 'gravel'
  const dust = !legacy && !field && !layer.maps && !layer.glsl.includes('gWear')
  const map = loose ? gMap.value : dust ? gMask.value : null
  const base = map && readField(map)
  return (wet, wear) => {
    ground.setWetness(wet)
    ground.setWear?.(wear)
    if (field) return field(wet, wear)
    if (!map) return
    const { data } = map.image
    for (let i = 0; i < data.length; i += 4) {
      if (loose) {
        if (legacy) data[i] = base[i] * (1 - .68 * wear)
        data[i + 1] = Math.min(1, base[i + 1] + .63 * wet)
      } else data[i + 3] = Math.floor(Math.round(255 * base[i + 3]) * (1 - wear) ** 2) / 255
    }
    map.needsUpdate = true
  }
}
