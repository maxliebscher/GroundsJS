// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
export * from './index.js'
import { loadMaps } from './textures.js'
import gravel from '../textures/gravel.webp'
import normal from '../textures/gravel-normal.webp'
import lawn from '../textures/lawn.webp'

export function loadTextures(base, anisotropy) {
  return loadMaps(base, anisotropy, () => [gravel, normal, lawn])
}
