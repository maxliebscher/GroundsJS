// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
export function textureURLs() {
  const { hostname, pathname } = new URL(import.meta.url)
  if (hostname === 'esm.sh' || (hostname.endsWith('.jsdelivr.net') && pathname.split('/').includes('+esm')))
    throw new Error('The CDN bundle has no relative texture directory')
  return [
    new URL('../textures/gravel.webp', import.meta.url).href,
    new URL('../textures/gravel-normal.webp', import.meta.url).href,
    new URL('../textures/lawn.webp', import.meta.url).href,
  // Older Vite optimizers move the module under .vite/deps without moving the maps.
  ].map(url => url.replace('/node_modules/.vite/textures/', '/node_modules/groundsjs/textures/'))
}
