// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Stand ahead of the load and look back up its track. The close view
// stays at the contact. Both keep the whole object or wheel in frame.
// A drag swings the eye around the load and lets it glide back.
import { PerspectiveCamera, Vector3 } from 'three'

// Metres to the right, above the ground and ahead of the load, then the
// field of view and the distance factor of an upright picture.
const shots = {
  cart: { follow: [[3.3, 1.2, 4.3], [-0.2, 0.68, -0.15], 38, 1.95], tracks: [[2.75, 0.85, -4.15], [0.25, 0.70, -0.75], 36, 1.9] },
  barrel: { follow: [[1.12, 0.66, 1.5], [-0.14, 0.24, -0.34], 38, 1.8], tracks: [[1.72, 0.62, -0.5], [-0.05, 0.2, -0.42], 38, 1.7] },
  sledge: { follow: [[1.95, 1.0, 2.85], [-0.2, 0.40, -0.95], 42, 1.7], tracks: [[1.45, 0.6, -2.5], [0.2, 0.28, -0.75], 38, 1.8] },
  axle: { follow: [[2.0, 1.02, 2.7], [-0.2, 0.42, -0.72], 38, 1.85], tracks: [[1.95, 0.7, -2.35], [0.35, 0.42, -0.3], 38, 1.8] }
}
export function chaseCamera() {
  const camera = new PerspectiveCamera(38, 1, 0.05, 260), target = new Vector3(), sample = { normal: [0, 1, 0] }
  const clamp = (v, low, high) => Math.min(high, Math.max(low, v))
  let view = 'follow', yaw = 0, pitch = 0, wantYaw = 0, wantPitch = 0, idle = 0
  /** Swing by radians, to the side and up. */
  function look(side, up) {
    wantYaw = clamp(wantYaw + side, -0.8, 0.8); wantPitch = clamp(wantPitch + up, -0.22, 0.6); idle = 0
  }
  function home() { yaw = pitch = wantYaw = wantPitch = 0 }
  /** Follow the hand, then return after a rest. True while the eye moves. */
  function glide(seconds, held) {
    idle = held ? 0 : idle + seconds
    if (idle > 2.5) { const k = Math.exp(-1.6 * seconds); wantYaw *= k; wantPitch *= k }
    const k = 1 - Math.exp(-10 * seconds), a = (wantYaw - yaw) * k, b = (wantPitch - pitch) * k
    yaw += a; pitch += b
    if (Math.abs(a) + Math.abs(b) + Math.abs(yaw) + Math.abs(pitch) < 1e-4) { home(); return false }
    return Math.abs(a) + Math.abs(b) > 1e-6
  }
  function resize(width, height) { camera.aspect = width / height }
  function select(name) { view = name }
  function update(s, ground) {
    const [from, to, fov, back] = shots[s.piece][view === 'tracks' ? 'tracks' : 'follow']
    const upright = Math.min(1, Math.max(0, (1.5 - camera.aspect) / 0.95)), k = (1 + (back - 1) * upright) * (view === 'wide' ? 1.5 : 1)
    const floor = (x, z) => ground.surfaceAt(x, z, sample).undisturbed
    // An upright picture looks more along the track and from higher up.
    target.set(s.x + to[0], 0, s.z - to[2]); target.y = floor(target.x, target.z) + to[1]
    // A slow sway gives the eye depth while the load moves.
    const sway = 0.045 * Math.sin((s.time ?? 0) * 0.45) + yaw, dx = (from[0] - to[0]) * k * (1 - 0.22 * upright), dz = -(from[2] - to[2]) * k
    const x = target.x + dx * Math.cos(sway) - dz * Math.sin(sway), z = target.z + dz * Math.cos(sway) + dx * Math.sin(sway)
    camera.position.set(x, floor(x, z) + from[1] * (1 + (k - 1) * 1.05), z)
    if (pitch) {
      const flat = Math.hypot(x - target.x, z - target.z), rise = camera.position.y - target.y
      const reach = Math.hypot(flat, rise), tilt = Math.min(1.35, Math.atan2(rise, flat) + pitch), k = reach * Math.cos(tilt) / flat
      camera.position.set(target.x + (x - target.x) * k, target.y + reach * Math.sin(tilt), target.z + (z - target.z) * k)
      camera.position.y = Math.max(camera.position.y, floor(camera.position.x, camera.position.z) + 0.25)
    }
    camera.fov = fov + 8 * upright; camera.updateProjectionMatrix()
    camera.lookAt(target); camera.updateMatrixWorld()
  }
  return { camera, resize, select, look, home, glide, update, get view() { return view } }
}
