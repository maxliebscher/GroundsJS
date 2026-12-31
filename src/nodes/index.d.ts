// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Modified to describe the node-only moss options, bark samples and fields.
import type { BufferGeometry, Camera, DataTexture, Mesh, MeshStandardMaterial, Object3D, Scene, Vector4 } from 'three'
import type { MeshStandardNodeMaterial, NodeMaterial, WebGPURenderer } from 'three/webgpu'
import type * as GL from '../index.js'
import type * as FlowAPI from '../flow/index.js'
import type { CarriagewayPathPlan, PathBuildResult, LayRoadOptions as BaseLayRoadOptions } from '../paths/index.js'

export type * from '../index.js'
export { createSnowSurface } from './snow.js'
export type SnowSurface<M extends MeshStandardNodeMaterial = MeshStandardNodeMaterial> = GL.SnowSurface<M, WebGPURenderer>
export type * from '../flow/index.js'
export { createFlow } from '../flow/index.js'
export function createFlowView(flow: FlowAPI.Flow, renderer: WebGPURenderer, options?: number | FlowAPI.FlowViewOptions): ReturnType<typeof FlowAPI.createFlowView>
export { getSurface, registerSurface, surfaceNames, reliefGLSL, loadTextures, readField, QUALITY } from '../index.js'
export { createGrounds, ellipse, polygon, corridor, union, maskOf, transition, splash, createWays } from '../index.js'
export { pavingKinds, buildPath, pathKinds, roadOnBridge, createDrainCut, drainAlongRoad } from '../index.js'
export { createDeformation, groundPresets, campGround, growthModes } from '../index.js'

export interface Ground extends Omit<GL.Ground, 'mesh'> {
  mesh: Mesh<BufferGeometry, MeshStandardNodeMaterial>
}
export interface LivingGroundOptions extends GL.LivingGroundOptions {
  /** Raised woodland and joint moss. Set false to use the previous surface and scatter. */
  moss?: boolean
}
export type GroundWeather = GL.GroundWeather & {
  /** Signed distance to bark in bed metres. Positive outside the trunk. */
  treeFoot?: GL.SignedDistance
  /** Candidate shoots on bark in bed coordinates. Cover and moisture are in [0,1]. */
  barkSites?: readonly {
    at: readonly [number, number, number]
    normal: readonly [number, number, number]
    cover: number
    moisture: number
  }[]
}
interface MossOptions {
  living?: boolean | LivingGroundOptions
  weather?: GroundWeather | null
}
type MossFields = {
  /** Runner direction (XY) and start/end heights of the crown in metres (ZW). */
  gMossBed?: GL.GroundUniform<Vector4>
  /** Folded leaf exposure and height, shared by both backends. */
  gMossTile?: GL.GroundUniform<DataTexture>
}
export type SurfacesGround = Omit<GL.SurfacesGround, 'mesh' | 'grid'> & {
  mesh: Mesh<BufferGeometry, MeshStandardNodeMaterial>
  uniforms: GL.SurfacesGround['uniforms'] & MossFields
} & (Regular | WithGrid)
export interface SurfaceMaterial extends Omit<GL.SurfaceMaterial, 'material'> {
  material: MeshStandardNodeMaterial
  uniforms: GL.SurfaceMaterial['uniforms'] & MossFields
}
export interface CreateSurfacesOptions extends Omit<GL.CreateSurfacesOptions, 'material' | keyof MossOptions>, MossOptions {
  material?: MeshStandardMaterial | MeshStandardNodeMaterial
}
export interface CreateLitterOptions extends Omit<GL.CreateLitterOptions, 'material' | keyof MossOptions>, MossOptions {
  material?: MeshStandardMaterial | MeshStandardNodeMaterial
}
export interface SurfaceMaterialOptions extends Omit<GL.SurfaceMaterialOptions, 'material' | keyof MossOptions>, MossOptions {
  material?: MeshStandardMaterial | MeshStandardNodeMaterial
}

type WithImprints = { imprints: Exclude<CreateSurfacesOptions['imprints'], false | undefined> }
type WithGrid = { readonly grid: GL.GroundGrid }
type Regular = { readonly grid?: undefined }
export function createSurfaces(options: CreateSurfacesOptions & WithImprints): SurfacesGround & WithGrid
export function createSurfaces(options: CreateSurfacesOptions & { imprints?: false }): SurfacesGround & Regular
export function createSurfaces(options: CreateSurfacesOptions): SurfacesGround
export function createGround(options: GL.CreateGroundOptions): Ground
export interface ReactiveGround extends Omit<GL.ReactiveGround, 'mesh'> {
  mesh: Mesh<BufferGeometry, NodeMaterial>
}
export function createReactiveGround(options?: GL.ReactiveGroundOptions): ReactiveGround
export function createLitter(options: CreateLitterOptions & WithImprints): SurfacesGround & WithGrid
export function createLitter(options?: CreateLitterOptions & { imprints?: false }): SurfacesGround & Regular
export function createLitter(options?: CreateLitterOptions): SurfacesGround
/** The supplied material shades the joint bed. */
export function createStoneField(options?: Omit<NonNullable<Parameters<typeof GL.createStoneField>[0]>, 'material'> & Pick<CreateSurfacesOptions, 'material'>): SurfacesGround & Regular
export interface CreatePavingOptions extends Omit<GL.CreatePavingOptions, 'material'> {
  material?: MeshStandardMaterial | MeshStandardNodeMaterial
}
export interface Paving extends Omit<GL.Paving, 'material'> {
  material: MeshStandardNodeMaterial
}
export interface LayRoadOptions extends Omit<BaseLayRoadOptions, 'material'> {
  material?: MeshStandardMaterial | MeshStandardNodeMaterial
}
export function createPaving(options: CreatePavingOptions): Paving
export function createPavingMaterial(options?: GL.CreatePavingMaterialOptions): MeshStandardNodeMaterial
export function layRoad(path: PathBuildResult<CarriagewayPathPlan>, options?: LayRoadOptions): Paving
export function createSurfaceMaterial(options: SurfaceMaterialOptions): SurfaceMaterial
export function ploughMaterial(material: MeshStandardMaterial | MeshStandardNodeMaterial, options?: GL.PloughMaterialOptions): MeshStandardNodeMaterial
export function bakeContacts(renderer: WebGPURenderer, objects: readonly Object3D[], options: GL.BakeContactsOptions): Promise<GL.BakedContacts>

export function createGroundDepth(ground: SurfacesGround & Regular, options?: { quality?: GL.QualityLevel }): {
  setEnabled(on: boolean): void
  invalidate(): void
  /** Supply the destination view to populate pages and compile the ground before adding its group. */
  prepare(renderer: WebGPURenderer, view?: { scene: Scene, camera: Camera }): Promise<void>
  update(renderer: WebGPURenderer, camera: Camera): number
  dispose(): void
}
