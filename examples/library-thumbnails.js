// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0

export function thumbnailSlug(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'item'
}

export function applyPrebuiltThumbnails(cards, manifest, onMissing = () => {}) {
  if (manifest?.version !== 1 || !manifest.thumbnails || typeof manifest.thumbnails !== 'object') return 0

  let count = 0
  for (const card of cards) {
    const path = manifest.thumbnails[card.id]
    if (path !== `./library-thumbnails/${card.id}.webp`) continue

    card.prebuilt = true
    card.img.loading = 'lazy'
    card.img.decoding = 'async'
    card.img.onerror = () => {
      card.prebuilt = false
      card.img.removeAttribute('src')
      card.img.onerror = null
      onMissing()
    }
    card.img.src = path
    count++
  }
  return count
}

export function nextPreviewCard(cards, studiesOpen) {
  return cards.find((card) => !card.prebuilt && !card.previewed && (!card.study || studiesOpen))
}
