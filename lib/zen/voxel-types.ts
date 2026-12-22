export const VOXEL_TIER_M = {
  tier1Actor: 0.025,
  tier2Prop: 0.05,
  tier3Building: 0.25,
  tier4Terrain: 1.0,
} as const

export const HALF_VOXEL_M = 0.0125 as const

/**
 * Zen-app の 8×4×8 セルに対する 1 マス実寸法（m）。
 * 0.75 m × 4 = 3.0 m（300 cm）となり、PROJECT_SPEC Tier 3 の 1 階天井高と一致。
 */
export const DEFAULT_ROOM_CELL_SIZE_M = 0.75

export const ROOM_GRID_BOUNDS = {
  x: 8,
  y: 4,
  z: 8,
} as const

export const ZVOX_PART_ORDER = [
  'head',
  'torso',
  'upper_arm_l',
  'forearm_l',
  'upper_arm_r',
  'forearm_r',
  'thigh_l',
  'shin_l',
  'thigh_r',
  'shin_r',
] as const

export type ZvoxPartName = (typeof ZVOX_PART_ORDER)[number]

export interface VoxelPhysicsParams {
  mass: number
  stiffness: number
  damping: number
  bounce: number
  bulge: number
  max_depth: number
  max_pull: number
}

export const DEFAULT_VOXEL_PHYSICS: VoxelPhysicsParams = {
  mass: 1.0,
  stiffness: 0.05,
  damping: 0.08,
  bounce: 0.35,
  bulge: 0.3,
  max_depth: 1.5,
  max_pull: 3.0,
}

export type VoxelPhysicsPresetName = 'slime' | 'cloth' | 'plate'

export const VOXEL_PHYSICS_PRESETS: Record<VoxelPhysicsPresetName, VoxelPhysicsParams> = {
  slime: {
    mass: 0.6,
    stiffness: 0.03,
    damping: 0.05,
    bounce: 0.75,
    bulge: 0.65,
    max_depth: 2.8,
    max_pull: 4.5,
  },
  cloth: {
    mass: 1.0,
    stiffness: 0.05,
    damping: 0.08,
    bounce: 0.35,
    bulge: 0.3,
    max_depth: 1.5,
    max_pull: 3.0,
  },
  plate: {
    mass: 4.5,
    stiffness: 0.45,
    damping: 0.22,
    bounce: 0.1,
    bulge: 0.02,
    max_depth: 0.3,
    max_pull: 1.2,
  },
}

export interface ZvoxVoxelPoint {
  x: number
  y: number
  z: number
  color: string
  /** 1 = 1.25cm (半ボクセル), 2 = 2.5cm (Tier 1 標準ボクセル) */
  span: 1 | 2
  /** zvox_v1 バイナリには未収録のため false。*_voxel.json のみ v[5]===1 で true */
  glow: boolean
}

export interface ZvoxPartData {
  partId: number
  partName: ZvoxPartName | string
  voxels: ZvoxVoxelPoint[]
}

export interface DecodedZvox {
  version: number
  flags: number
  physics: VoxelPhysicsParams
  sha256Hex: string
  palette: string[]
  parts: ZvoxPartData[]
  totalVoxels: number
}

export interface RigManifestPart {
  index: number
  part_name: string
  estimated_height_cm: number
  estimated_voxels_y: number
  voxel_json: string
}

export interface RigManifest {
  schema_version: string
  source_image: string
  archetype: string
  voxel_size_cm: number
  body_type: string
  proportion: string
  target_height_cm: number
  target_total_voxels_y: number
  parts: RigManifestPart[]
}

export type SurfaceVoxelTuple = [
  number,
  number,
  number,
  string,
  number?,
  number?,
  number?,
]

export interface PartVoxelJson {
  part_name: string
  voxel_size_cm: number
  voxel_size_m: number
  dimensions_voxels: [number, number, number]
  physical_size_cm: [number, number, number]
  counts: {
    surface_render: number
    total_solid: number
  }
  surface_voxels: SurfaceVoxelTuple[]
}
