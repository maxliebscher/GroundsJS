// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace, TextureLoader } from 'three'
import { textureURLs } from './texture-urls.js'
import { step } from './prepared.js'

function noisePixels(size, seed) {
  let s = seed
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647, data = new Uint8Array(size * size * 4)
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(size * size)
    for (let cells = 8, gain = 1; cells <= 64; cells *= 2, gain *= 0.55) {
      const grid = Float32Array.from({ length: cells * cells }, random)
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const u = x * cells / size, v = y * cells / size, i = Math.floor(u), j = Math.floor(v)
        let a = u - i, b = v - j; a *= a * (3 - 2 * a); b *= b * (3 - 2 * b)
        const next = (i + 1) % cells, top = j * cells, bottom = ((j + 1) % cells) * cells
        sum[y * size + x] += gain * ((grid[top+i] * (1 - a) + grid[top+next] * a) * (1 - b) + (grid[bottom+i] * (1 - a) + grid[bottom+next] * a) * b)
      }
    }
    let lo = Infinity, hi = -Infinity
    for (const v of sum) { if (v < lo) lo = v; if (v > hi) hi = v }
    sum.forEach((v, i) => { data[i * 4 + c] = 255 * (v - lo) / (hi - lo) })
  }
  return data
}

// Keep only the two built-in tiles. Each material can edit or release its copy.
const tiles = new Map()
export function noiseTexture(size = 256, seed = 7) {
  const cache = seed === 7 && (size === 128 || size === 256)
  if (cache && !tiles.has(size)) tiles.set(size, step('noise,' + size, () => noisePixels(size, seed)).slice())
  const data = cache ? tiles.get(size).slice() : noisePixels(size, seed)
  const t = new DataTexture(data, size, size, RGBAFormat)
  t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true
  return t
}

/** Loads the supplied maps or the same three files from a directory URL. */
export function loadTextures(base, anisotropy) {
  return loadMaps(base, anisotropy, textureURLs)
}

export async function loadMaps(base, anisotropy = 8, defaults) {
  const loader = new TextureLoader()
  const dir = base === undefined ? null : String(base)
  // A sibling request can finish after the first rejection.
  const owned = new Set()
  let released = false
  function dispose() {
    if (released) return
    released = true
    for (const texture of owned) texture.dispose()
  }
  let maps
  try {
    const urls = dir === null ? defaults() : ['gravel', 'gravel-normal', 'lawn'].map(name =>
      dir + (dir && !dir.endsWith('/') ? '/' : '') + name + '.webp')
    maps = await Promise.all(urls.map(async url => {
      const texture = await loader.loadAsync(url)
      if (!owned.has(texture)) {
        owned.add(texture)
        if (released) texture.dispose()
      }
      return texture
    }))
  } catch (cause) {
    dispose()
    if (dir !== null) throw cause
    throw new Error("GroundsJS could not load its WebP maps. Use loadTextures(baseUrl) with the texture directory. " +
      "For example, await loadTextures('https://cdn.jsdelivr.net/gh/maxliebscher/GroundsJS@main/textures')", { cause })
  }
  const [gravel, gravelNormal, lawn] = maps
  for (const t of [gravel, gravelNormal, lawn]) { t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = anisotropy }
  gravel.colorSpace = lawn.colorSpace = SRGBColorSpace
  return { gravel, gravelNormal, lawn, dispose }
}
