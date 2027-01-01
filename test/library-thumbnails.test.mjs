// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { applyPrebuiltThumbnails, nextPreviewCard, thumbnailSlug } from '../examples/library-thumbnails.js'

function card(id, options = {}) {
  const attributes = new Map()
  const imageEvents = []
  let src, onerror
  return {
    id,
    study: options.study ?? false,
    previewed: options.previewed ?? false,
    prebuilt: false,
    img: {
      loading: 'eager',
      decoding: 'sync',
      get src() { return src },
      set src(value) { src = value; imageEvents.push('src'); attributes.set('src', value) },
      get onerror() { return onerror },
      set onerror(value) { onerror = value; imageEvents.push(value ? 'onerror' : 'clear-onerror') },
      get imageEvents() { return imageEvents },
      removeAttribute(name) { attributes.delete(name) },
      hasAttribute(name) { return attributes.has(name) },
    },
  }
}

test('thumbnail ids are stable, readable slugs', () => {
  assert.equal(thumbnailSlug('Garden Path'), 'garden-path')
  assert.equal(thumbnailSlug('crackedClay'), 'cracked-clay')
  assert.equal(thumbnailSlug('Moss and river stone'), 'moss-and-river-stone')
  assert.equal(thumbnailSlug('Åutumn / Track'), 'autumn-track')
})

test('manifest applies only local library WebP paths and lazy image hints', () => {
  const first = card('ground-lawn')
  const unsafe = card('ground-gravel')
  const wrong = card('ground-tiles')
  const missing = card('ground-stone')
  const count = applyPrebuiltThumbnails([first, unsafe, wrong, missing], {
    version: 1,
    thumbnails: {
      'ground-lawn': './library-thumbnails/ground-lawn.webp',
      'ground-gravel': 'https://example.invalid/ground-gravel.webp',
      'ground-tiles': './library-thumbnails/ground-lawn.webp',
    },
  })

  assert.equal(count, 1)
  assert.equal(first.prebuilt, true)
  assert.equal(first.img.src, './library-thumbnails/ground-lawn.webp')
  assert.equal(first.img.loading, 'lazy')
  assert.equal(first.img.decoding, 'async')
  assert.deepEqual(first.img.imageEvents, ['onerror', 'src'])
  assert.equal(unsafe.prebuilt, false)
  assert.equal(wrong.prebuilt, false)
  assert.equal(missing.prebuilt, false)
})

test('a missing generated image returns to the live preview queue', () => {
  const item = card('ground-lawn')
  let queued = 0
  applyPrebuiltThumbnails([item], {
    version: 1,
    thumbnails: { 'ground-lawn': './library-thumbnails/ground-lawn.webp' },
  }, () => queued++)

  item.img.onerror()
  assert.equal(item.prebuilt, false)
  assert.equal(item.img.hasAttribute('src'), false)
  assert.equal(queued, 1)
})

test('fallback selection skips prebuilt and completed cards and waits for studies to open', () => {
  const built = card('ground-lawn')
  built.prebuilt = true
  const completed = card('ground-gravel', { previewed: true })
  const study = card('study-stones', { study: true })
  const fallback = card('surface-earth')
  const cards = [built, completed, study, fallback]

  assert.equal(nextPreviewCard(cards, false), fallback)
  assert.equal(nextPreviewCard([built, completed, study], false), undefined)
  assert.equal(nextPreviewCard([study], true), study)
})
