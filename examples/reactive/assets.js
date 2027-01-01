// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Load the packed meshes and finishes once. Every scene shares them.
import { LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, TextureLoader } from 'three'
import { unpack } from './pack.js'
import { mipsOfSpray } from './foliage.js'
import { makeMaterials, mapNames, models } from './workshop.js'

const loader = new TextureLoader(), textures = []
async function texture(name, colour) {
  const t = await loader.loadAsync(new URL(`./maps/${name}.webp`, import.meta.url).href)
  t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8
  if (colour) t.colorSpace = SRGBColorSpace
  if (name.startsWith('needles')) { t.mipmaps = mipsOfSpray(t.image); t.generateMipmaps = false; t.minFilter = LinearMipmapLinearFilter }
  textures.push(t)
  return t
}
async function pack(name) {
  const reply = await fetch(new URL(`./models/${name}.bin`, import.meta.url))
  if (!reply.ok) throw new Error('Cannot load ' + name)
  return unpack(await reply.arrayBuffer())
}
const once = make => { const cache = new Map(); return key => cache.get(key) ?? cache.set(key, make(key)).get(key) }
const model = once(pack), image = once(name => texture(name, !/-(normal|rough)$/.test(name)))
const finish = once(async name => {
  const [map, normalMap, roughnessMap] = await Promise.all(['', '-normal', '-rough'].map(part => image(name + part)))
  return { map, normalMap, roughnessMap }
})
/** Everything one piece and its surroundings need. */
export async function loadPiece(piece, material) {
  const names = models[piece], needles = material === 'snow' ? 'needles-snow' : material === 'mud' ? 'needles' : null
  const muddy = material === 'mud'
  const [forest, leaves, lane, sod, ...packs] = await Promise.all([model('forest'), needles && image(needles), muddy && model('lane'), muddy && finish('sod'), ...names.map(model)])
  const used = new Set(['stone', 'bark', ...muddy ? ['mud'] : [], ...packs.flatMap(p => p.meshes.map(m => m.mat))].filter(name => mapNames.includes(name)))
  const maps = Object.fromEntries(await Promise.all([...used].map(async name => [name, await finish(name)])))
  return { packs: Object.fromEntries(names.map((name, i) => [name, packs[i]])), materials: makeMaterials(maps), forest, leaves, sod,
    lane }
}
export function disposeAssets() { for (const t of textures.splice(0)) t.dispose() }
