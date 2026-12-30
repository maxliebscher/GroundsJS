// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Check the finished image so changes to the shader and lighting count too.
import { spawnSync } from 'node:child_process'
import { closeSync, openSync, readFileSync, unlinkSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'

const width = 768, height = 576, gap = 5
const linear = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255
  return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4
})
const mean = a => a.reduce((sum, v) => sum + v, 0) / a.length

test('field road has no continuous bright band between the wheel lanes in either top view', t => {
  const sheet = fileURLToPath(new URL('../docs/media/field-road.webp', import.meta.url))
  const bytes = 3 * width * (2 * height + gap)
  const args = [
    '-v', 'error', '-nostdin', '-threads', '1', '-i', sheet, '-vf', `format=rgb24,crop=${width}:ih:iw-${width}:0`,
    '-frames:v', '1', '-f', 'rawvideo', '-',
  ]
  let { status, error, stdout, stderr } = spawnSync('ffmpeg', args, { maxBuffer: bytes })
  if (error?.code === 'EPERM' && process.platform === 'win32') {
    const raw = new URL(`./.field-road-${process.pid}.rgb`, import.meta.url)
    const fd = openSync(raw, 'wx')
    t.after(() => unlinkSync(raw))
    try {
      const child = spawnSync('ffmpeg', args, { stdio: ['ignore', fd, 'inherit'] })
      if (child.error) throw child.error
      assert.equal(child.status, 0)
    } finally { closeSync(fd) }
    stdout = readFileSync(raw)
  } else {
    if (error) throw error
    assert.equal(status, 0, stderr.toString())
  }
  assert.equal(stdout.length, bytes)
  for (const [light, offset] of [['sun', 0], ['cloud', height + gap]]) {
    // Sample intact concrete on both sides of the joint, leaving out the
    // missing corner and the dirt track. Average each longitudinal column.
    const sums = new Float64Array(width)
    let rows = 0
    for (let y = 337; y < 568; y++) {
      if (y >= 421 && y < 525) continue
      rows++
      for (let x = 0, k = (y + offset) * width * 3; x < width; x++, k += 3) {
        sums[x] += .2126 * linear[stdout[k]] + .7152 * linear[stdout[k + 1]] + .0722 * linear[stdout[k + 2]]
      }
    }
    const columns = sums.map(sum => sum / rows)
    // The 48 degree plan camera sees about 213 px/m at the slab surface.
    const pixel = x => Math.round(width / 2 + x * 213)
    const lane = x => mean(columns.subarray(pixel(x - .15), pixel(x + .15)))
    const lanes = (lane(-.72) + lane(.72)) / 2
    const middle = columns.subarray(pixel(-.30), pixel(.30))
    const ridge = mean(middle)
    // A continuous narrow stripe can hide in the area mean.
    const span = Math.round(.075 * 213)
    let peak = 0
    for (let x = 0; x <= middle.length - span; x++) peak = Math.max(peak, mean(middle.subarray(x, x + span)))
    t.diagnostic(`${light} ridge/lanes ${(ridge / lanes).toFixed(3)}, peak/ridge ${(peak / ridge).toFixed(3)}`)
    assert(ridge / lanes <= 1.15, `${light} ridge is too bright relative to the wheel lanes`)
    assert(peak / ridge <= 1.12, `${light} has a bright longitudinal stripe`)
  }
})
