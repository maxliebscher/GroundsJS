// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Measurements of the cask, shared by its track and the mud around it.
export const cask = { radius: 0.35, offset: 0.17, head: 0.285, half: 0.475, hoops: [0.17, 0.35, 0.445], proud: 0.008 }
/** Radius of the cask at a distance from its middle, with the iron. */
export const bulge = x => cask.head + (cask.radius - cask.head) * (1 - (x / cask.half) ** 2)
