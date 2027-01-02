import test from 'node:test'
import assert from 'node:assert/strict'
import { Color, MeshBasicMaterial, Scene } from 'three'
import { coverageMips, makeSward, spray } from '../examples/reactive/foliage.js'
import { makeHaze, zenithShare } from '../examples/reactive/haze.js'
import { grain } from '../src/reactive/terrain.js'

test('needles keep their density in the far mip levels', () => {
  const n = 256, data = new Uint8ClampedArray(n * n * 4)
  for (let i = 0; i < n * n; i++) data.set([90, 120, 60, 255 * Math.max(0, 1 - Math.abs((i % n + 0.35 * (i / n | 0)) % 11.3 - 5) / 2.2) * (0.7 + 0.3 * grain(i, 1, 2))], i * 4)
  const share = a => { let c = 0; for (let i = 3; i < a.length; i += 4) c += a[i] > spray.cut * 255; return 4 * c / a.length }
  const levels = coverageMips(data, n), want = share(data)
  assert.equal(levels.length, 9)
  for (const { data: d, size } of levels) if (size >= 16) assert.ok(Math.abs(share(d) - want) < 0.12, size + ' px: ' + share(d))
  // The empty part of the picture must not darken the needles.
  const k = levels[4].data
  assert.ok(Math.abs(k[1] - 120) < 3)
})

test('haze darkens with the sky above the horizon', () => {
  const low = new Color(0xc3d7e4), high = new Color(0x5087bb)
  let last = Infinity
  for (let rise = 0; rise <= 1; rise += 0.05) {
    const g = low.clone().lerp(high, zenithShare(rise)).g
    assert.ok(g <= last && g <= low.g); last = g
  }
  const scene = new Scene(), haze = makeHaze(scene, 9, 41)
  haze.set(low, high)
  assert.equal(scene.fog.color.getHex(), 0xc3d7e4)
})

test('meadow strips stay where they are while the load rolls on', () => {
  const make = () => makeSward({ seed: 5, material: new MeshBasicMaterial(), border: () => 1.7, floor: () => 0, hue: (x, z, d, out) => out.setRGB(1, 1, 1) })
  const tufts = sward => {
    const found = new Set()
    for (const mesh of sward.group.children) for (let i = 0; i < mesh.count; i++) {
      const m = mesh.instanceMatrix.array, k = i * 16
      if (m[k + 5]) { assert.ok(Math.abs(m[k + 12]) > 1.5); found.add(m[k + 12].toFixed(3) + ' ' + m[k + 14].toFixed(3)) }
    }
    return found
  }
  const rolled = make(), fresh = make()
  rolled.update(0, true)
  for (let z = 0; z < 12; z += 0.02) rolled.update(z, false)
  fresh.update(12, true)
  const a = tufts(rolled), b = tufts(fresh)
  assert.ok(b.size > 5000)
  let missing = 0
  for (const t of b) if (!a.has(t)) missing++
  assert.ok(missing < b.size * 0.02, missing + ' of ' + b.size)
  rolled.dispose(); fresh.dispose()
})
