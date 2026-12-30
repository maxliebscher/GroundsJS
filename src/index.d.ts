// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import type {
  Camera,
  ColorRepresentation,
  DataTexture,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Texture,
  Vector3,
  WebGLRenderer
} from 'three'
import type {
  GroundNormal,
  GroundPathOptions,
  Grounds,
  CreateGroundsOptions,
  SignedDistance,
  XZPoint,
  XZSize
} from './height.js'
export { createGrounds } from './height.js'
export type {
  SampledGrounds, BasinOptions, GroundBakeOptions, GroundGrid, GroundHit, GroundLevel, StandingPlace, WalkingLine,
  ApplyGroundOptions,
  CreateGroundsOptions,
  GroundAreaOptions,
  GroundNormal,
  GroundPath,
  GroundPathOptions,
  GroundSample,
  Grounds,
  HeightFunction,
  SignedDistance,
  XZPoint,
  XZSize
} from './height.js'
export * from './snow/surface.js'
export { createPaving, createPavingMaterial, pavingKinds } from './paving.js'
export type {
  CreatePavingMaterialOptions,
  CreatePavingOptions,
  Paving,
  PavingBond,
  PavingKind,
  PavingKindName,
  PavingKindOverrides,
  PavingLook,
  PavingStone
} from './paving.js'

/** Three fixed quality levels supported by the ground shaders and scatter. */
export type QualityLevel = 'high' | 'medium' | 'low'
export interface QualitySettings {
  relief: number
  blades: number
  density: number
  stones: boolean
}
export const QUALITY: Record<QualityLevel, QualitySettings>

export type ScalarFunction = (x: number, z: number) => number
export type FieldValue = number | ScalarFunction
export type LinearRgb = readonly [red: number, green: number, blue: number]
export type SurfaceTint = ColorRepresentation | LinearRgb

/** A texture set returned by loadTextures. The caller owns its lifetime. */
export interface GroundTextures {
  gravel: Texture
  gravelNormal: Texture
  lawn: Texture
  dispose(): void
}

export interface GroundUniform<T = unknown> {
  value: T
}
export type GroundUniforms = Record<string, GroundUniform>
/** Field textures keep a writable Float32Array in image.data. Set needsUpdate after editing it. */
type GroundMaps = GroundUniforms & {
  gMap: GroundUniform<DataTexture>
  gCover: GroundUniform<DataTexture | null>
}
type SurfaceMaps = GroundMaps & {
  gWet: GroundUniform<number>
  gReceding: GroundUniform<number>
  gWearAll: GroundUniform<number>
  gTime: GroundUniform<number>
  gMineral: GroundUniform<DataTexture>
  gWashed?: GroundUniform<DataTexture>
  gMask: GroundUniform<DataTexture | null>
  gTrack: GroundUniform<DataTexture | null>
  gDeposit?: GroundUniform<DataTexture>
  gWeather?: GroundUniform<DataTexture>
  gCaps?: GroundUniform<DataTexture>
}
/** Decode the shader input to interleaved floats. An optional output must match its component count. */
export function readField(texture: DataTexture, out?: Float32Array): Float32Array

export interface GroundEdgeOptions {
  /** Maximum movement of the lawn outline, in metres (0 to 0.2). */
  ragged?: number
  /** How far loose earth spills from the lawn edge, in metres. */
  spill?: number
}

export interface GroundCover {
  /** Distance from the camera at which plants start to thin, in metres. */
  near: number
  /** Distance from the camera at which plants disappear, in metres. */
  far: number
  /** Writes linear RGB and a covered share from 0 to 1. RGB may exceed 1. */
  colour(x: number, z: number, out: [number, number, number, number]): void
}

export type ContactInput =
  | SignedDistance
  | { shape: SignedDistance; reach?: number }
  | { shade(x: number, z: number): number; size?: BakedContacts['size'] }

export interface BakedContacts {
  /** Raster width and height in texels. */
  size: readonly [width: number, height: number]
  shade(x: number, z: number): number
}

export interface CreateGroundOptions {
  /** Required image maps from loadTextures(). */
  textures: GroundTextures
  grounds?: Grounds
  size?: XZSize
  centre?: XZPoint
  cell?: number
  /** Signed distance functions; negative means inside. */
  lawn?: SignedDistance | null
  bed?: SignedDistance | null
  hole?: SignedDistance | null
  contacts?: readonly ContactInput[]
  edge?: GroundEdgeOptions
  patches?: number
  cover?: GroundCover | null
  looseness?: FieldValue
  damp?: FieldValue
  wetness?: number
  tint?: ColorRepresentation
  bedHeight?: number
  holeDepth?: number
  bedColours?: readonly ColorRepresentation[] | null
  sun?: Vector3
  quality?: QualityLevel
}

export interface Ground {
  group: Group
  mesh: Mesh
  uniforms: GroundMaps
  readonly quality: QualityLevel
  /** Height at a walkable point, or null over a hole or outside the extent. */
  at(x: number, z: number): number | null
  setQuality(quality: QualityLevel): void
  setWetness(value: number): void
  setSun(direction: Vector3): void
  setContacts(contacts: readonly ContactInput[]): void
  setCover(cover: GroundCover | null): void
  update(camera: Camera, seconds?: number): void
  dispose(): void
}

/** Builds a complete ground mesh around a createGrounds height field. */
export function createGround(options: CreateGroundOptions): Ground

export interface SurfaceStepDescription {
  kind: string
  material: string
  hard: boolean
}

/** Position and radius in cells, with the turn in h[3]. */
export interface SurfaceClodSite {
  x: number
  z: number
  radius: number
  h: readonly number[]
}

export interface SurfaceClodsDescription {
  round?: boolean
  angular?: boolean
  sink?: number
  height?: number
  soil?: boolean
  shard?: boolean
  broken?: boolean
  buried?: boolean
  oval?: number
  accept?: (x: number, z: number) => boolean
  grade?: (x: number, z: number) => SurfaceClodsDescription | null
  /** Rounded stones use the second pass for infill. Return zero radius to skip a site. */
  site?: ((i: number, j: number, infill: 0 | 1, out: Partial<SurfaceClodSite>) => SurfaceClodSite) | null
  palette?: readonly number[]
  cell: number
  share: number
  radius: readonly [minimum: number, maximum: number]
}

/** Extensible surface record consumed by the registry and shader compiler. */
export interface SurfaceDescription {
  name: string
  title?: string
  family?: string
  step: SurfaceStepDescription
  depth(x: number, z: number): number
  swell?: ScalarFunction
  /** Single-finish support offset in layer metres, from initial wear and loose material. */
  settle?: (wear: number, fines: number) => number
  /** Local catchment from 0 to 1 for the default loose material field. */
  runoff?: ScalarFunction
  relief?: number
  glsl: string
  pars?: string
  chunks?: readonly string[]
  needs?: readonly string[]
  maps?: readonly string[]
  stones?: boolean
  blades?: boolean
  clods?: SurfaceClodsDescription
  world?: boolean
  shader?: string
  /** Present on the registered cartTrack surface. */
  profile?: (points: readonly XZPoint[], options?: Omit<import('./height.js').GroundPathOptions, 'points'>) => Grounds
  /** Present on the registered parquet surface. */
  block?: (x: number, z: number) => { along: boolean; i: number; j: number }
}

export type BuiltInSurfaceName =
  | 'gravel'
  | 'cartTrack'
  | 'lawn'
  | 'bed'
  | 'slabs'
  | 'cobbles'
  | 'planks'
  | 'floorboards'
  | 'parquet'
  | 'treadPlate'
  | 'asphalt'
  | 'rammedEarth'
  | 'sand'
  | 'tilth'
  | 'snow'
  | 'wildCobbles'
  | 'aggregate'
  | 'oldConcrete'
  | 'roadSlabs'
  | 'pavers'
  | 'clinker'
  | 'polygonSlabs'
  | 'terrazzo'
  | 'largeTerrazzo'
  | 'roadAsphalt'
  | 'encaustic' | 'romanMosaic'
  | 'zebraCrossing' | 'tramJunction' | 'brokenAsphalt'
  | 'ballast'
  | 'pebbles'
  | 'desert'
  | 'volcanic'
  | 'forestFloor'
  | 'forestTrack'
  | 'ploughed'
  | 'sown'
  | 'crackedClay'
  | 'curledMud'
  | 'dryingPool'
  | 'hotEarth'
  | 'clayRills'
  | 'wadiGravel'
  | 'saltPan'
  | 'ashStripes'
  | 'lavaRafts'
  | 'rainPits'
  | 'honeycombRock'
  | 'windCrust'
  | 'slateScree'
  | 'duneTrail'
  | 'churnedLoam'
  | 'ironMud'
  | 'washedSilt'
  | 'slush'
  | 'ruttedIce'
  | 'puddleIce'

export interface CartTrackSurfaceDescription extends SurfaceDescription {
  profile(points: readonly XZPoint[], options?: Omit<GroundPathOptions, 'points'>): Grounds
}

export interface ParquetSurfaceDescription extends SurfaceDescription {
  block(x: number, z: number): { along: boolean; i: number; j: number }
}

export function registerSurface<T extends SurfaceDescription>(surface: T): T
/** GLSL for a named depth function. All three distances are in metres. */
export function reliefGLSL(name: string, shape: { relief: number; feature: number; mean: number }): string
export function getSurface(name: 'cartTrack'): CartTrackSurfaceDescription
export function getSurface(name: 'parquet'): ParquetSurfaceDescription
export function getSurface(name: string): SurfaceDescription
export function surfaceNames(): string[]

export interface SurfaceLayerDefinition {
  surface: string | SurfaceDescription
  mask?: ScalarFunction
  angle?: number
  scale?: number
  /** Three.js colour or three linear multipliers, which may exceed 1. */
  tint?: SurfaceTint
}
export type SurfaceLayerStart = string | SurfaceLayerDefinition
export type SurfaceLayerOverlay = SurfaceLayerDefinition & { mask: ScalarFunction }
export type SurfaceLayers =
  | readonly [SurfaceLayerStart]
  | readonly [SurfaceLayerStart, SurfaceLayerOverlay]
  | readonly [SurfaceLayerStart, SurfaceLayerOverlay, SurfaceLayerOverlay]
  | readonly [SurfaceLayerStart, SurfaceLayerOverlay, SurfaceLayerOverlay, SurfaceLayerOverlay]

export interface ResolvedSurfaceLayer {
  surface: SurfaceDescription
  mask: ScalarFunction | null
  tint: number[] | null
  angle: number
  scale: number
  cos: number
  sin: number
}

export interface WheelTrack {
  points: readonly XZPoint[]
  width?: number
  gauge?: number
  strength?: number
}

export interface SurfaceSample {
  height: number
  normal: GroundNormal
  name: string
  kind: string
  material: string
  hard: boolean
  depth: number
  wet: number
}

export const growthModes: readonly ['carpet', 'joints', 'dry', 'lava', 'mint', 'gold', 'rust', 'round', 'cups', 'film']
export type GrowthMode = typeof growthModes[number]

export type GroundWeather = Partial<Record<'moisture' | 'shade' | 'age' | 'slope' | 'drainage' | 'wear' | 'leafPressure', FieldValue>
  & Record<'moss' | 'weeds' | 'litter' | 'soil' | 'sand' | 'mud' | 'ice' | 'snow' | 'frost' | 'puddles' | 'algae', number>
  & { growth: GrowthMode }
  & { edge: SignedDistance, wind: XZPoint, seed:number, litterBed: FieldValue, litterMix: readonly [needles:number,twigs:number,bark:number,leaves:number] }>
export interface LivingGroundOptions {
  /** Light open joints with one directional light aligned with setSun. */
  cavities?: boolean
  /** Fill pores before closing the film. setWetness(0) clears the drying rim. */
  wetness?: boolean
  /** Use metric heights and the same edge field for surfaces and cached pages. */
  reveal?: boolean
}

export interface SurfaceShadingOptions {
  /** Medium and high enable all three by default. Low skips them. Omitted switches stay on. */
  living?: boolean | LivingGroundOptions
  /** null disables the default weather on surfaces that supply it. */
  weather?: GroundWeather | null
  /** Caller-owned host for the ground or joint bed. Stones and litter have their own materials. */
  material?: MeshStandardMaterial
  layers: SurfaceLayers
  size?: XZSize
  centre?: XZPoint
  textures?: GroundTextures
  /** Loose grain or retained fines. Explicit fields override the prepared bed. */
  looseness?: FieldValue
  damp?: FieldValue
  wear?: FieldValue
  dust?: FieldValue
  patches?: number
  drops?: number
  contacts?: readonly ContactInput[]
  tracks?: readonly WheelTrack[] | null
  cover?: GroundCover | null
  wetness?: number
  tint?: ColorRepresentation
  sun?: Vector3
  quality?: QualityLevel
}

export type Outcrop = {kind:'root', points:readonly XZPoint[],radius:number} | {kind:'stone', centre:XZPoint,radius:number}
export interface CreateSurfacesOptions extends SurfaceShadingOptions {
  /** Default forestFloor mix. Use false to omit loose leaves, wood and small stones. */
  litter?: false | LitterOptions
  imprints?: boolean | (Pick<import("./height.js").GroundBakeOptions, "puddles" | "samples"> & {
    meadow?: boolean
    /** Share of chopped stems retained on rammed earth, from 0 to 1. */
    stubble?: FieldValue
    overview?: boolean
  })
  outcrops?:readonly Outcrop[]
  grounds?: Grounds
  cell?: number
}

export interface SurfaceMaterialOptions extends SurfaceShadingOptions {
  height?: ScalarFunction
  upOnly?: boolean
  /** Read the groundState attribute. Snow uses y for compression from 0 to 1. Positions stay in world space. */
  state?: boolean
}

export interface FieldMap {
  texture: DataTexture
  fill(channel: number, field: ScalarFunction): void
  sample(x: number, z: number, channel: number): number
  get(x: number, z: number, channel: number): number
}

export interface SurfaceMaterial {
  material: MeshStandardMaterial
  uniforms: SurfaceMaps
  layers: ResolvedSurfaceLayer[]
  info: FieldMap
  mask: FieldMap | null
  track: FieldMap | null
  climate?: FieldMap | null
  deposit?: FieldMap | null
  readonly quality: QualityLevel
  setCover(cover: GroundCover | null): void
  setContacts(contacts: readonly ContactInput[]): void
  setQuality(quality: QualityLevel): void
  setWetness(value: number): void
  setWear(value: number): void
  setSun(direction: Vector3): void
  dispose(): void
}

interface SurfaceResult {
  group: Group
  mesh: Mesh
  uniforms: SurfaceMaps
  layers: ResolvedSurfaceLayer[]
  readonly quality: QualityLevel
  /** Height of the blended ground, or null outside the extent. */
  at(x: number, z: number): number | null
  /** Surface and footing information, or null outside the extent. */
  surfaceAt<T extends object = {}>(x: number, z: number, out?: T): (T & SurfaceSample) | null
  setQuality(quality: QualityLevel): void
  setWetness(value: number): void
  setWear(value: number): void
  setSun(direction: Vector3): void
  setContacts(contacts: readonly ContactInput[]): void
  setCover(cover: GroundCover | null): void
  update(camera: Camera, seconds?: number): void
  dispose(): void
}

type WithImprints = { imprints: Exclude<CreateSurfacesOptions['imprints'], false | undefined> }
type WithGrid = { readonly grid: import('./height.js').GroundGrid }
type Regular = { readonly grid?: undefined }
export type SurfacesGround = SurfaceResult & (Regular | WithGrid)

/** Builds a ground mesh from one to four registered surface layers. */
export function createSurfaces(options: CreateSurfacesOptions & WithImprints): SurfacesGround & WithGrid
export function createSurfaces(options: CreateSurfacesOptions & { imprints?: false }): SurfacesGround & Regular
export function createSurfaces(options: CreateSurfacesOptions): SurfacesGround

/** Applies GroundsJS surface shading to an existing standard material. */
export function createSurfaceMaterial(options: SurfaceMaterialOptions): SurfaceMaterial

export interface BakeContactsOptions {
  size: XZSize
  centre?: XZPoint
  level?: number
  below?: number
  above?: number
  reach?: number
  texel?: number
}

/** Bakes model footprints once into a soft contact shade field. Requires WebGLRenderer readback. */
export function bakeContacts(renderer: WebGLRenderer, objects: readonly Object3D[], options: BakeContactsOptions): BakedContacts

export interface PloughMaterialOptions {
  bearing?: number
  width?: number
  centre?: XZPoint
  ploughed?: (index: number) => boolean
  spacing?: number
  depth?: number
  balk?: number
  soil?: readonly [dark: LinearRgb, light: LinearRgb]
  near?: number
  far?: number
  amount?: number
  mask?: ScalarFunction
}

/** Adds distant ploughed strips to a standard material and returns that same material. */
export function ploughMaterial(material: MeshStandardMaterial, options?: PloughMaterialOptions): MeshStandardMaterial

export type SplashSource = readonly [x: number, z: number, reach?: number]

export interface SplashOptions {
  wind?: readonly [x: number, z: number]
  reach?: number
}

/** Returns a dampness field for one or more fountain sources. */
export function splash(sources: readonly SplashSource[], options?: SplashOptions): ScalarFunction

/** Load the three maps from the package or a directory URL with or without a trailing slash. */
export function loadTextures(base?: string | URL, anisotropy?: number): Promise<GroundTextures>

/** A signed distance for a polygon on XZ; negative values are inside. */
export function polygon(points: readonly XZPoint[]): SignedDistance
/** A signed distance for a rotated ellipse on XZ; negative values are inside. */
export function ellipse(cx: number, cz: number, a: number, b: number, turn?: number): SignedDistance
/** A signed distance for a constant-width polyline corridor. */
export function corridor(points: readonly XZPoint[], width: number): SignedDistance
/** The union of signed-distance shapes. */
export function union(...shapes: SignedDistance[]): SignedDistance
/** Converts a signed distance into a soft mask from 0 to 1. */
export function maskOf(shape: SignedDistance, soft?: number): ScalarFunction

export {
  buildPath,
  createDrainCut,
  drainAlongRoad,
  layRoad,
  pathKinds,
  roadOnBridge
} from './paths/index.js'

export * from './reactive/index.js'

export interface TransitionSample { distance:number, nx:number, nz:number, cover:number }
export interface TransitionMask extends ScalarFunction {
  distance: SignedDistance
  cut: ScalarFunction
  sample(x:number,z:number,out?:Partial<TransitionSample>):TransitionSample
}
export function transition(shape:SignedDistance, options?:Partial<Record<'width'|'ragged'|'spill'|'lip'|'erosion'|'seed',number>>):TransitionMask
export type FieldWay = 'tractorTrack' | 'rutPools' | 'fieldRoad' | 'leafMud' | 'meadowTrack' | 'fieldPanels'
type PresetName = FieldWay | 'campGround' | 'abandonedSlabRoad' | 'gardenPath' | 'rainyCobbles' | 'autumnTrack' | 'dryLake' | 'lavaHeath' | 'vineyardTrack'
type GridPreset = 'tractorTrack' | 'rutPools' | 'leafMud' | 'meadowTrack'
export const groundPresets: Record<GridPreset, CreateSurfacesOptions & WithImprints>
  & Record<Exclude<PresetName, GridPreset | 'campGround'>, CreateSurfacesOptions & { imprints?: false }>
  & { campGround: CampSurface }

export interface CampOptions extends CreateGroundsOptions {
  masks?:Partial<Record<'burn'|'ash'|'mud'|'straw'|'chips',FieldValue>>
  burns?: readonly {position:XZPoint, radius:number}[]
}
export interface CampSurface extends CreateSurfacesOptions {
  imprints: true
  grounds:import('./height.js').SampledGrounds
  bake(options?:import('./height.js').GroundBakeOptions):import('./height.js').GroundGrid
}
export function campGround(options?:CampOptions):CampSurface

/** Requires a regular surface mesh. Check ground.grid when the options are dynamic. */
export function createGroundDepth(ground: SurfacesGround & Regular, options?: { quality?: QualityLevel }): {
  setEnabled(enabled: boolean): void
  invalidate(): void
  prepare(renderer: WebGLRenderer): void
  update(renderer: WebGLRenderer, camera: Camera): number
  dispose(): void
}

export type LitterSpecies = 'beech' | 'oak' | 'maple' | 'birch' | 'hornbeam' | 'poplar'
export type LitterSeason = 'spring' | 'summer' | 'autumn' | 'winter'
export type LitterBed = 'forest' | 'shingle' | 'drift' | 'autumn' | 'mulch' | 'needles' | 'verge' | 'wall' | 'roots' | 'ivy' | 'crossing'

export interface LitterOptions {
  /** Defaults to autumn in createLitter and forest in createSurfaces. */
  bedType?: LitterBed
  /** Species for broad leaves. Repeat a name to increase its share. */
  species?: readonly LitterSpecies[]
  /** Colour and typical decay of the fallen leaves. Defaults to autumn. */
  season?: LitterSeason
  /** Leaf decay from fresh (0) to a vein skeleton (1). */
  decay?: number
  seed?: number
  /** Candidates per square metre at high quality, before settling. */
  density?: number
  /** Bake loose pieces into the bed without extra meshes. Defaults to true for low-quality forest litter. */
  bakedOnly?: boolean
  /** Drift orientation in radians. */
  wind?: number
  /** Fraction pressed down at the destination, clamped to [0, 1]. */
  pressure?: (x: number, z: number) => number
  /** Local accumulation weight before pressure. */
  deposit?: (x: number, z: number) => number
  /** Group-local source rectangle in metres. Transport can bring pieces in from outside the bed. */
  sourceBounds?: readonly [minX: number, minZ: number, maxX: number, maxZ: number]
  /** Local displacement in metres for the whole deposition event. */
  transport?: (x: number, z: number) => readonly [dx: number, dz: number]
}

export interface CreateLitterOptions extends Omit<CreateSurfacesOptions, 'layers' | 'litter'>, LitterOptions {
  layers?: SurfaceLayers
}

/** Settle procedural litter over a surface and retain its footing queries. */
export function createLitter(options: CreateLitterOptions & WithImprints): SurfacesGround & WithGrid
export function createLitter(options?: CreateLitterOptions & { imprints?: false }): SurfacesGround & Regular
export function createLitter(options?: CreateLitterOptions): SurfacesGround

export interface WaySample {
  height: number
  wear: number
  wet: number
  growth: number
  litter: number
}
export interface WayLine {
  /** Ordered [x, z] positions in metres. */
  points: readonly (readonly [number, number])[]
  width?: number
  /** Wheel spacing in metres, less than width. Zero for foot traffic. */
  gauge?: number
  /** Traffic intensity from zero to one. */
  use?: number
  ditch?: number
  hollow?: number
}
export interface WaysOptions {
  lines: readonly WayLine[]
  terrain?: (x: number, z: number) => number
  shade?: (x: number, z: number) => number
  season?: 'spring' | 'summer' | 'autumn' | 'winter'
}
export interface WayProfile {
  sample(x: number, z: number, out?: Partial<WaySample>): WaySample
  height(x: number, z: number): number
  mask(x: number, z: number): number
  damp(x: number, z: number): number
}
export declare function createWays(options: WaysOptions): WayProfile

export type StonePattern = 'fan' | 'segment' | 'river' | 'lanes' | 'rows' | 'yellow' | 'walk' | 'crazy'
export function createStoneField(options?: Omit<CreateSurfacesOptions, 'layers' | 'centre' | 'imprints' | 'outcrops'> & {pattern?: StonePattern}): SurfacesGround & Regular
