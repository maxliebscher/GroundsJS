// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { createSurfaces } from '../surfaces.js'

// A dedicated litter bed replaces the built-in forest mix. Paving and
// explicitly supplied weather keep their own surface response.
export function createLitter({
  layers = ['forestFloor'], bedType = 'autumn', seed, density, wind, pressure,
  deposit, transport, sourceBounds, species, season, decay, bakedOnly, ...options
} = {}) {
  const first = layers[0]?.surface ?? layers[0]
  const forest = layers.length === 1 && ['forestFloor', 'forestTrack'].includes(first?.name ?? first)
  return createSurfaces({
    layers, weather: forest && bedType !== 'forest' ? null : undefined, ...options,
    litter: { bedType, seed, density, wind, pressure, deposit, transport, sourceBounds, species, season, decay, bakedOnly },
  })
}
