// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import type { MeshStandardNodeMaterial, WebGPURenderer } from 'three/webgpu'
import type { SnowSurface, SnowSurfaceOptions } from '../snow/surface.js'
export function createSnowSurface(options?: SnowSurfaceOptions): SnowSurface<MeshStandardNodeMaterial, WebGPURenderer>
