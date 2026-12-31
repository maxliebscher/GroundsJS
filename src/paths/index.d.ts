// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import type { Box3, ColorRepresentation, Group } from 'three'

export declare const pathKinds: readonly [
  'road',
  'roadJunction',
  'roundabout',
  'driveway',
  'drain',
  'plaza',
  'paving',
  'stonePath',
  'stepping',
  'edging'
]

export type PathKind = typeof pathKinds[number]
export type PathDetail = 'full' | 'low'
export type PathSide = 'left' | 'right'
export type PathSideSelection = PathSide | 'both' | 'none'
export type RoadProfile = 'street' | 'country' | 'path' | 'bridge'
export type GroundRoadProfile = Exclude<RoadProfile, 'bridge'>
export type SidewalkPattern = 'bond' | 'slabs'
export type PathPoint2 = Readonly<{ x: number; z: number }>
export type PathPoint = PathPoint2 | readonly [x: number, z: number] | readonly number[]
export type PathVector3 = Readonly<{ x: number; y: number; z: number }>
export type PathPoint3 = PathVector3
export type PathBounds = Readonly<{ min: PathVector3; max: PathVector3 }>

export type PathPartRole =
  | 'roadbed' | 'carriageway' | 'gutter' | 'kerb' | 'shoulder' | 'crossing-transition'
  | 'sidewalk-bed' | 'sidewalk' | 'sidewalk-joint' | 'crossing-tactile' | 'crosswalk'
  | 'grate' | 'drain-frame' | 'drain-sump' | 'drain-grate' | 'drain-rim' | 'drain-cover'
  | 'channel-bed' | 'channel-wall' | 'channel-floor' | 'slot-cover' | 'gravel-fill'
  | 'driveway-slab' | 'island' | 'island-kerb' | 'slab' | 'stepping-stone' | 'curb'
  | 'bedding' | 'flagstone' | 'cobble' | 'mosaic-sett' | 'border-sett' | 'grate-ring'
  | 'grate-spoke' | 'pedestal-base' | 'pedestal-shaft' | 'pedestal-cap' | 'tree-grate'

export type PathSurfaceRole =
  | 'roadbed' | 'carriageway' | 'gutter' | 'kerb' | 'shoulder' | 'crossing-transition'
  | 'sidewalk' | 'crosswalk' | 'drain-rim' | 'drain-cover' | 'channel-floor' | 'gravel-fill'
  | 'slab' | 'stepping-stone' | 'island' | 'island-kerb' | 'grate' | 'tree-grate'

export interface PathPart {
  id: string
  role: PathPartRole
  material: string
  triangleStart: number
  triangleCount: number
  bounds: PathBounds
  name?: string
  center?: PathVector3
  from?: PathVector3
  to?: PathVector3
  position?: PathVector3
  corners?: PathVector3[]
  middle?: PathVector3[]
  footprint?: PathPoint2[]
  stationStart?: number
  stationEnd?: number
  side?: PathSide | -1 | 1
  track?: 'left' | 'right'
  slabIndex?: number
  targetLength?: number
  row?: number
  [field: string]: unknown
}

export interface PathSurface {
  id: string
  role: PathSurfaceRole
  points: PathPoint3[]
  below?: number
}

export interface PathStats {
  triangles: number
  vertices: number
  batches: number
  members: number
  pathLength: number
}

export interface PathPlanBase<K extends PathKind = PathKind> {
  kind: K
  anchors: PathPoint2[]
  closed: boolean
  length: number
  width: number
  seed?: number
  detail?: PathDetail
  parts: PathPart[]
  connectors?: PathConnector[]
  surfaces?: PathSurface[]
}

export interface PathBuildResult<P extends PathPlanBase = PathPlanBase> {
  group: Group
  plan: P
  stats: PathStats
  bounds: Box3
  dispose(): void
}

export interface PathConnectorBase {
  id: string
  position: PathVector3
  direction: PathVector3
  width: number
}

export interface RoadSocketProfile {
  profile: GroundRoadProfile
  crossfall: number
  shoulderWidth: number
  gutterWidth?: number
  kerbHeight?: number
  sidewalk?: PathSideSelection
  sidewalkPattern?: SidewalkPattern
  sidewalkWidth?: number
}

export interface RoadSocket extends PathConnectorBase {
  road?: RoadSocketProfile
}

export interface PavingSocket extends PathConnectorBase {
  paving: { crossSlope: number }
}

export interface PlazaSocket extends PathConnectorBase {
  paving?: { crossSlope: number }
}

export interface DrivewaySocket extends PathConnectorBase {
  track: 'left' | 'right'
  side: -1 | 1
  driveway: {
    trackWidth: number
    trackSpacing: number
    slabLength: number
    jointGap: number
  }
}

export interface DrainSocket extends PathConnectorBase {
  id: 'inlet' | 'outlet'
}

export type PathConnector = RoadSocket | PavingSocket | DrivewaySocket | DrainSocket | PathConnectorBase

export type HeightAt = (x: number, z: number) => number
export type WaterAt = number | ((x: number, z: number) => number | null)

export interface TerrainCollider {
  hitsAt(x: number, z: number): unknown
  heightAt(x: number, z: number, ceiling?: number): number | null
  lift(points: readonly PathPoint3[], options: { above: number }): number
}

export interface TerrainInputObject {
  heightAt: HeightAt
  waterAt?: WaterAt
  ceiling?: number
  meshes?: readonly TerrainCollider[]
}

export type TerrainInput = HeightAt | TerrainInputObject

export interface CommonPathOptions {
  detail?: PathDetail
  seed?: number
}

export interface RoadSection {
  station: number
  center: PathVector3
  across: PathVector3
}

export interface SidewalkBounds {
  enabled: boolean
  width: number
  innerOffset: number
  outerOffset: number
  minOffset: number
  maxOffset: number
}

export interface RoadSurvey {
  profile: RoadProfile
  headroom: number
  width: number
  overallWidth: number
  shoulderWidth: number
  gutterWidth: number
  kerbHeight: number
  kerbWidth: number
  crossfall: number
  blockLength: number
  maxGrade: number
  sidewalk: PathSideSelection
  sidewalkPattern: SidewalkPattern
  sidewalkWidth: number
  sidewalkSides: { left: boolean; right: boolean }
  leftSideWidth: number
  rightSideWidth: number
  leftExtent: number
  rightExtent: number
  safetyWidth: number
  sidewalkBounds: { left: SidewalkBounds; right: SidewalkBounds }
  sidewalkSeatDepth: number
  sections: RoadSection[]
}

export interface SidewalkPlan {
  side: PathSide
  pattern: SidewalkPattern
  width: number
  innerOffset: number
  outerOffset: number
  minOffset: number
  maxOffset: number
  tileLength: number
  tileWidth: number
  thickness: number
  jointWidth: number
  partId: string
  jointPartId: string
  beddingId: string
  tileCount: number
  jointCount: number
}

export interface StreetInletOption {
  at: number
  side: PathSide
  length?: number
}

export interface StreetCrossingOption {
  at: number
  side: PathSide
  width?: number
}

export interface StreetInletPlan {
  id: string
  at: number
  side: PathSide
  length: number
  bottom: PathPoint3[][]
}

export interface StreetCrossingPlan {
  id: string
  at: number
  side: PathSide
  width: number
  ramp: number
  tactileLength: number
  low: number
  high: number
}

export interface StreetDetailsPlan {
  inlets: StreetInletPlan[]
  crossings: StreetCrossingPlan[]
}

export interface GroundRoadOptions extends CommonPathOptions {
  profile?: GroundRoadProfile
  width?: number
  shoulderWidth?: number
  gutterWidth?: number
  kerbHeight?: number
  crossfall?: number
  blockLength?: number
  maxGrade?: number
  startY?: number
  endY?: number
  headroom?: number
  sidewalk?: PathSideSelection
  sidewalkPattern?: SidewalkPattern
  sidewalkWidth?: number
  inlets?: StreetInletOption[]
  crossings?: StreetCrossingOption[]
}

export interface BridgeRoadOptions extends CommonPathOptions {
  profile: 'bridge'
  width: number
  sections: readonly (readonly [PathPoint3, PathPoint3])[]
}

export type RoadOptions = GroundRoadOptions | BridgeRoadOptions

export interface RoadPathPlan extends PathPlanBase<'road'> {
  connectors: RoadSocket[]
  surfaces: PathSurface[]
  road: RoadSurvey
  streetDetails?: StreetDetailsPlan
  sidewalks?: SidewalkPlan[]
}

export interface RoadJunctionOptions extends CommonPathOptions {
  width?: number
  shoulderWidth?: number
  gutterWidth?: number
  kerbHeight?: number
  crossfall?: number
  blockLength?: number
  maxGrade?: number
  startY?: number
  endY?: number
  headroom?: number
  side?: PathSide
  arms?: 3 | 4
  grade?: number
  levelY?: number
  branchWidth?: number
  branchProfile?: 'path' | 'country'
  branchLength?: number
  cornerRadius?: number
  branchAngle?: number
  branchCrossfall?: number
  branchShoulderWidth?: number
}

export interface JunctionSection extends RoadSection {}

export interface JunctionBranch {
  id: 'branch' | 'opposite'
  side: PathSide
  branchAngle: number
  origin: PathVector3
  crown: PathVector3
  transition: PathVector3
}

export interface JunctionPlan {
  center: PathVector3
  branchOrigin: PathVector3
  branchCrown: PathVector3
  branchTransition: PathVector3
  branches: JunctionBranch[]
  arms: 3 | 4
  side: PathSide
  branchLength: number
  cornerRadius: number
  grade: number
  sections: JunctionSection[]
  branchAngle: number
  streetWidth: number
  branchWidth: number
}

export interface RoadJunctionPathPlan extends PathPlanBase<'roadJunction'> {
  connectors: RoadSocket[]
  surfaces: PathSurface[]
  junction: JunctionPlan
}

export interface RoundaboutOptions extends CommonPathOptions {
  width?: number
  shoulderWidth?: number
  gutterWidth?: number
  kerbHeight?: number
  crossfall?: number
  blockLength?: number
  maxGrade?: number
  headroom?: number
  arms?: 3 | 4
  island?: 'open' | 'gravel' | 'paved'
  markings?: 'zebra' | 'none'
  islandRadius?: number
  laneWidth?: number
  cornerRadius?: number
  levelY?: number
}

export interface RoundaboutPlan {
  arms: 3 | 4
  island: 'open' | 'gravel' | 'paved'
  islandRadius: number
  markings: 'zebra' | 'none'
  outerRadius: number
  overallWidth: number
  cornerRadius: number
  center: PathVector3
  approaches: PathVector3[][]
  ring: PathVector3[]
}

export interface RoundaboutPathPlan extends PathPlanBase<'roundabout'> {
  connectors: RoadSocket[]
  surfaces: PathSurface[]
  roundabout: RoundaboutPlan
}

export interface DrivewayOptions extends CommonPathOptions {
  trackWidth?: number
  trackSpacing?: number
  slabLength?: number
  jointGap?: number
  thickness?: number
  clearance?: number
  maxGrade?: number
  maxCrossSlope?: number
  startY?: number
  endY?: number
}

export interface DrivewaySection {
  station: number
  left: PathVector3
  right: PathVector3
}

export interface DrivewayPlan {
  trackWidth: number
  trackSpacing: number
  slabLength: number
  jointGap: number
  thickness: number
  clearance: number
  maxGrade: number
  maxCrossSlope: number
  sections: DrivewaySection[]
}

export interface DrivewayPathPlan extends PathPlanBase<'driveway'> {
  connectors: DrivewaySocket[]
  surfaces: PathSurface[]
  driveway: DrivewayPlan
}

export interface MeasuredDrainSection {
  center: PathVector3
  across: PathVector3
}

export interface DrainSection extends MeasuredDrainSection {
  station: number
  invert: PathVector3
}

export interface DrainPlan {
  width: number
  clearWidth: number
  cover: 'grate' | 'open' | 'slot' | 'gravel'
  depth: number
  minFall: number
  bedThickness: number
  outlet: 'start' | 'end'
  fall: number
  sections: DrainSection[]
  up?: PathVector3
}

export interface DrainOptions extends CommonPathOptions {
  width?: number
  cover?: 'grate' | 'open' | 'slot' | 'gravel'
  outlet?: 'auto' | 'start' | 'end'
  depth?: number
  blockLength?: number
  minFall?: number
  sections?: readonly MeasuredDrainSection[]
}

export interface DrainPathPlan extends PathPlanBase<'drain'> {
  connectors: DrainSocket[]
  surfaces: PathSurface[]
  drain: DrainPlan
}

export interface PlazaOptions extends CommonPathOptions {
  width?: number
  shape?: 'rectangle' | 'corner' | 'island' | 'triangle' | 'grate' | 'parterre'
  pattern?: 'diamonds' | 'chevron' | 'medallion' | 'bond'
  settSize?: number
  openingRatio?: number
  clearance?: number
  headroom?: number
  sectors?: number
  pedestal?: boolean
  levelY?: number
}

export interface PlazaBedPlan {
  sector: number
  outline: PathPoint3[]
}

export interface PlazaBaseData {
  shape: 'rectangle' | 'corner' | 'island' | 'triangle' | 'grate'
  pattern: 'diamonds' | 'chevron' | 'medallion' | 'bond' | null
  center: PathVector3
  outline: PathPoint3[]
  hole: PathPoint3[]
}

export interface ParterreData {
  shape: 'parterre'
  pattern: null
  center: PathVector3
  outline: PathPoint3[]
  hole: []
  radius: number
  pathWidth: number
  connectorRadius: number
  diskRadius: number
  centerRadius: number
  bedOuterRadius: number
  sectors: number
  pedestal: boolean
  beds: PlazaBedPlan[]
}

export type PlazaData = PlazaBaseData | ParterreData

export interface PlazaPathPlan extends PathPlanBase<'plaza'> {
  connectors: PlazaSocket[]
  surfaces: PathSurface[]
  plaza: PlazaData
}

export interface PavingOptions extends CommonPathOptions {
  width?: number
  rows?: number
  slabLength?: number
  gap?: number
  startY?: number
  endY?: number
  crossSlope?: number
}

export interface PavingPathPlan extends PathPlanBase<'paving'> {
  rows: number
  gap: number
  slabLength: number
  connectors?: PavingSocket[]
  surfaces: PathSurface[]
}

export interface StonePathOptions extends CommonPathOptions {
  profile?: 'flags' | 'coursed' | 'cobbles' | 'earth'
  width?: number
  stoneSize?: number
  gap?: number
  headroom?: number
}

export interface StonePathSection {
  station: number
  left: PathVector3
  right: PathVector3
  center: PathVector3
  across: PathVector3
}

export interface StonePathData {
  profile: 'flags' | 'coursed' | 'cobbles' | 'earth'
  width: number
  sections: StonePathSection[]
}

export interface StonePathPlan extends PathPlanBase<'stonePath'> {
  connectors: PathConnectorBase[]
  surfaces: PathSurface[]
  stonePath: StonePathData
}

export interface SteppingOptions extends CommonPathOptions {
  width?: number
  spacing?: number
  height?: number
  scatter?: number
  sizeVariation?: number
}

export interface SteppingPathPlan extends PathPlanBase<'stepping'> {
  height: number
  spacing: number
  scatter: number
  sizeVariation: number
  embed: number
  surfaces: PathSurface[]
}

export interface EdgingOptions extends CommonPathOptions {
  width?: number
  height?: number
  blockLength?: number
  gap?: number
}

export interface EdgingPathPlan extends PathPlanBase<'edging'> {
  height: number
  blockLength: number
  gap: number
  embed: number
}

export interface PathPlanMap {
  road: RoadPathPlan
  roadJunction: RoadJunctionPathPlan
  roundabout: RoundaboutPathPlan
  driveway: DrivewayPathPlan
  drain: DrainPathPlan
  plaza: PlazaPathPlan
  paving: PavingPathPlan
  stonePath: StonePathPlan
  stepping: SteppingPathPlan
  edging: EdgingPathPlan
}

export interface PathOptionsMap {
  road: RoadOptions
  roadJunction: RoadJunctionOptions
  roundabout: RoundaboutOptions
  driveway: DrivewayOptions
  drain: DrainOptions
  plaza: PlazaOptions
  paving: PavingOptions
  stonePath: StonePathOptions
  stepping: SteppingOptions
  edging: EdgingOptions
}

export type PathPlan = PathPlanMap[PathKind]
export type PathOptions = PathOptionsMap[PathKind]

export interface PathRecipe<K extends PathKind> {
  kind: K
  points: PathPoint[]
  options: PathOptionsMap[K]
}

export declare function buildPath<K extends PathKind>(
  kind: K,
  points: readonly PathPoint[],
  options?: PathOptionsMap[K],
  terrain?: TerrainInput
): PathBuildResult<PathPlanMap[K]>

export interface DrainRoadSource {
  road: RoadSurvey
  connectors: RoadSocket[]
  streetDetails?: StreetDetailsPlan
}

export type DrainRoadOptions = Omit<DrainOptions, 'sections'>

export declare function drainAlongRoad(
  source: DrainRoadSource,
  side: PathSide,
  options?: DrainRoadOptions
): PathRecipe<'drain'> & {
  options: DrainOptions & { sections: MeasuredDrainSection[] }
}

export interface DrainCutSource {
  drain?: DrainPlan
  culvert?: {
    width?: number
    bedThickness: number
    sections?: readonly DrainSection[]
    up?: PathVector3
  }
  streetDetails?: Pick<StreetDetailsPlan, 'inlets'> & { up?: PathVector3 }
}

export declare function createDrainCut(source: DrainCutSource, heightAt: HeightAt): HeightAt

export interface BridgeDeckPanel {
  points: readonly [PathPoint3, PathPoint3, PathPoint3, PathPoint3]
}

export interface BridgeRoadSource {
  arch?: {
    paving?: boolean
    deckPanels?: readonly [BridgeDeckPanel, ...BridgeDeckPanel[]]
  }
  culvert?: {
    paving?: boolean
    deckPanels?: readonly [BridgeDeckPanel, ...BridgeDeckPanel[]]
  }
  connectors: readonly [Pick<PathConnectorBase, 'width'>, ...Pick<PathConnectorBase, 'width'>[]]
}

export type BridgeRoadModifiers = Pick<CommonPathOptions, 'detail' | 'seed'>

export declare function roadOnBridge(
  plan: BridgeRoadSource,
  options?: BridgeRoadModifiers
): PathRecipe<'road'> & { options: BridgeRoadOptions }

type CreatePavingOptions = NonNullable<Parameters<typeof import('../paving.js').createPaving>[0]>
export type LayRoadOptions = Omit<CreatePavingOptions, 'line' | 'band' | 'height' | 'mask' | 'cut'> & {
  depth?: number
  bed?: ColorRepresentation
  roles?: PathSurfaceRole[]
}
export type LayRoadResult = ReturnType<typeof import('../paving.js').createPaving>

export type CarriagewayPathPlan = RoadPathPlan | RoadJunctionPathPlan | RoundaboutPathPlan

export declare function layRoad(
  path: PathBuildResult<CarriagewayPathPlan>,
  options?: LayRoadOptions
): LayRoadResult
