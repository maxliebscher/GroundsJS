// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import type { Camera, DataTexture, Group, Material, MeshStandardMaterial, WebGLRenderer } from 'three'

export interface SnowSurfaceOptions {
  resolution?: number
  pitch?: number
  centre?: readonly [number, number]
  seed?: number
  facets?: number
  /** Host estimate of pixels per metre for a square patch. Zero excludes it. */
  footprint?(x: number, z: number, halfExtent: number): number
  sunlight?: readonly [number, number, number]
  tint?: readonly [number, number, number]
  /** Read compression from groundState.y and clearance from tmLift on loose pieces. */
  state?: boolean
}
/** Fill and return the borrowed output, or return null outside the surface. */
export type SnowSample = (x: number, z: number, out: {
  height: number, normal: [number, number, number], pressure?: number, debris?: number
}) => {
  height: number, normal: readonly [number, number, number], pressure?: number, debris?: number
} | null
export interface SnowSurface<M extends Material = MeshStandardMaterial, R = WebGLRenderer> {
  readonly material: M
  readonly clumpMaterial: M
  height(x: number, z: number, step?: number): number
  readonly map: DataTexture
  readonly group: Group
  readonly stats: Readonly<Record<'samples' | 'rays' | 'shaded' | 'facets' | 'uploadBytes' | 'mapBytes' | 'facetBytes', number>>
  invalidate(minX: number, minZ: number, maxX: number, maxZ: number, cell?: number): void
  update(camera: Camera, surfaceAt: SnowSample, renderer?: R): boolean
  setSun(x: number, y: number, z: number): void
  setCentre(x: number, z: number): void
  dispose(): void
}
export function createSnowSurface(options?: SnowSurfaceOptions): SnowSurface
