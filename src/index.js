/*! GroundsJS | Copyright 2026 Max Liebscher | Apache-2.0 | https://github.com/maxliebscher/GroundsJS */
export { createGrounds } from './height.js'
export { createGround } from './ground.js'
export { growthModes } from './moss.js'
export { createSurfaces } from './surfaces.js'
export { createSurfaceMaterial, readField } from './material.js'
export { getSurface, registerSurface, surfaceNames } from './surfaces/index.js'
export { reliefGLSL } from './surfaces/base.js'
export { createPaving, createPavingMaterial, pavingKinds } from './paving.js'
export { buildPath, createDrainCut, drainAlongRoad, layRoad, pathKinds, roadOnBridge } from './paths/index.js'
export { bakeContacts } from './contacts.js'
export { ploughMaterial } from './furrows.js'
export { splash } from './splash.js'
export { loadTextures } from './textures.js'
export { QUALITY } from './quality.js'
export { ellipse, polygon, corridor, union } from './shapes.js'
/** Turns a signed distance into a layer mask with a soft edge in metres. */
export const maskOf = (shape, soft = 0.3) => (x, z) =>
  soft === 0 ? +(shape(x, z) < 0) : Math.max(0, Math.min(1, 0.5 - shape(x, z) / soft))
export { createDeformation, createReactiveGround } from './reactive/index.js'
export { transition } from './transition.js'
export { createSnowSurface } from './snow/surface.js'
export { groundPresets } from './presets.js'
export { campGround } from './camp.js'
export { createGroundDepth } from './depth/index.js'

export { createLitter } from './litter/index.js'

export { createWays } from './ways.js'

export { createStoneField } from './stone-field.js'
