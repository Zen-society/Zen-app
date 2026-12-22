import type { VoxelPhysicsParams } from './voxel-types'

export const DEFAULT_DAM_SOLVER_CONFIG = {
  substeps: 2,
  bondIters: 4,
  waterIters: 2,
  gravity: 42.0,
  restDensity: 0.22,
  cfmRelaxBase: 0.012,
  cfmRelaxViscScale: 0.28,
  xsphFactorMax: 0.46,
  xsphFactorViscScale: 0.92,
  damBreakBase: 32.0,
  damBreakScale: 165.0,
  damHitVelThreshold: 5.5,
  maxSpeedProj: 60.0,
  maxSpeedDefault: 46.0,
} as const

export function clampDt(rawDtSec: number, maxDtSec = 0.05): number {
  if (!Number.isFinite(rawDtSec) || rawDtSec <= 0) return 0
  return Math.min(rawDtSec, maxDtSec)
}

/**
 * 60Hz 基準の1フレーム減衰率を、経過時間 dtSec 非依存の減衰率へ変換する。
 * 120Hz スマホ等でも 60Hz PC と同じ物理速度で収束させるための補正。
 */
export function dampPerFrameToDt(dampPer60Hz: number, dtSec: number): number {
  const safeDamp = Math.max(0.0, Math.min(1.0, dampPer60Hz))
  const safeDt = Math.max(0.0, dtSec)
  return Math.pow(safeDamp, safeDt * 60.0)
}

export interface SquashState {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  sleeping: boolean
}

export interface SquashScale {
  sx: number
  sy: number
  sz: number
}

export function createSquashState(): SquashState {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, sleeping: true }
}

export function pokeSquash(
  state: SquashState,
  axis: 'x' | 'y' | 'z',
  amount: number
): void {
  const clamped = Math.max(-0.42, Math.min(0.42, state[axis] + amount))
  state[axis] = clamped
  const velKey: 'vx' | 'vy' | 'vz' = axis === 'x' ? 'vx' : axis === 'y' ? 'vy' : 'vz'
  state[velKey] -= amount * 4.0
  state.sleeping = false
}

/**
 * living_voxel.html 互換の体積保持風スカッシュ＆バネ減衰計算。
 * dt 補正とスリープ判定を加え、トップ画面 CSS と 3D マイルームの両方で共用できる。
 */
export function stepSquashState(
  state: SquashState,
  physics: VoxelPhysicsParams,
  rawDtSec: number
): SquashScale {
  if (state.sleeping) {
    return { sx: 1, sy: 1, sz: 1 }
  }
  const dt = clampDt(rawDtSec)
  if (dt <= 0) {
    return computeSquashScale(state, physics.bulge)
  }

  const kSq = physics.stiffness * 260.0 + 18.0
  const dampPer60 = Math.max(0.75, 1.0 - physics.damping * 1.4)
  const dampFactor = dampPerFrameToDt(dampPer60, dt)
  const axes: ReadonlyArray<['x' | 'y' | 'z', 'vx' | 'vy' | 'vz']> = [
    ['x', 'vx'],
    ['y', 'vy'],
    ['z', 'vz'],
  ]

  let allQuiet = true
  for (let i = 0; i < axes.length; i += 1) {
    const [pk, vk] = axes[i]
    state[vk] += -state[pk] * kSq * dt
    state[vk] *= dampFactor
    state[pk] += state[vk] * dt
    if (Math.abs(state[pk]) < 0.0005 && Math.abs(state[vk]) < 0.001) {
      state[pk] = 0
      state[vk] = 0
    } else {
      allQuiet = false
    }
  }

  if (allQuiet) {
    state.sleeping = true
    return { sx: 1, sy: 1, sz: 1 }
  }

  return computeSquashScale(state, physics.bulge)
}

function computeSquashScale(state: SquashState, bulge: number): SquashScale {
  const nu = Math.min(0.75, Math.max(0, bulge))
  const sxBase = Math.max(0.58, 1.0 - state.x)
  const syBase = Math.max(0.58, 1.0 - state.y)
  const szBase = Math.max(0.58, 1.0 - state.z)
  return {
    sx: sxBase * Math.pow(syBase * szBase, -nu * 0.5),
    sy: syBase * Math.pow(sxBase * szBase, -nu * 0.5),
    sz: szBase * Math.pow(sxBase * syBase, -nu * 0.5),
  }
}

/**
 * dam_arena.html 互換の SoA 型 XPBD ボンドプール（将来の破壊・流体実験モード用受け皿）。
 */
export interface XpbdBondPool {
  maxBonds: number
  numBonds: number
  bondA: Int32Array
  bondB: Int32Array
  bondRest: Float32Array
  bondComp: Float32Array
  bondBreakMult: Float32Array
  bondBreak: Float32Array
  bondKind: Uint8Array
  bondBroken: Uint8Array
}

export function createXpbdBondPool(maxBonds: number): XpbdBondPool {
  const cap = Math.max(0, Math.trunc(maxBonds))
  return {
    maxBonds: cap,
    numBonds: 0,
    bondA: new Int32Array(cap),
    bondB: new Int32Array(cap),
    bondRest: new Float32Array(cap),
    bondComp: new Float32Array(cap),
    bondBreakMult: new Float32Array(cap),
    bondBreak: new Float32Array(cap),
    bondKind: new Uint8Array(cap),
    bondBroken: new Uint8Array(cap),
  }
}

export function addXpbdBond(
  pool: XpbdBondPool,
  positions: Float32Array,
  a: number,
  b: number,
  compliance: number,
  breakStrain: number,
  kind: number,
  breakMult = 1.0
): number {
  if (pool.numBonds >= pool.maxBonds) return -1
  const dx = positions[a * 3] - positions[b * 3]
  const dy = positions[a * 3 + 1] - positions[b * 3 + 1]
  const dz = positions[a * 3 + 2] - positions[b * 3 + 2]
  const dist = Math.hypot(dx, dy, dz)
  if (dist < 1e-4) return -1
  const id = pool.numBonds
  pool.numBonds += 1
  pool.bondA[id] = a
  pool.bondB[id] = b
  pool.bondRest[id] = dist
  pool.bondComp[id] = compliance
  pool.bondBreakMult[id] = breakMult
  pool.bondBreak[id] = breakStrain * breakMult
  pool.bondKind[id] = kind & 0xff
  pool.bondBroken[id] = 0
  return id
}

/**
 * dam_arena.html 互換の GC レス 3D 空間ハッシュ（27 セル探索用）。
 */
export class SpatialHashGrid {
  readonly originX: number
  readonly originY: number
  readonly originZ: number
  readonly cellSize: number
  readonly nx: number
  readonly ny: number
  readonly nz: number
  readonly cellHead: Int32Array
  readonly particleNext: Int32Array

  constructor(options: {
    originX: number
    originY: number
    originZ: number
    cellSize: number
    nx: number
    ny: number
    nz: number
    maxParticles: number
  }) {
    this.originX = options.originX
    this.originY = options.originY
    this.originZ = options.originZ
    this.cellSize = Math.max(1e-4, options.cellSize)
    this.nx = Math.max(1, Math.trunc(options.nx))
    this.ny = Math.max(1, Math.trunc(options.ny))
    this.nz = Math.max(1, Math.trunc(options.nz))
    this.cellHead = new Int32Array(this.nx * this.ny * this.nz)
    this.particleNext = new Int32Array(Math.max(1, Math.trunc(options.maxParticles)))
    this.clear()
  }

  clear(): void {
    this.cellHead.fill(-1)
  }

  getCellIndex(x: number, y: number, z: number): number {
    const ix = Math.max(0, Math.min(this.nx - 1, Math.floor((x - this.originX) / this.cellSize)))
    const iy = Math.max(0, Math.min(this.ny - 1, Math.floor((y - this.originY) / this.cellSize)))
    const iz = Math.max(0, Math.min(this.nz - 1, Math.floor((z - this.originZ) / this.cellSize)))
    return (iy * this.nz + iz) * this.nx + ix
  }

  insert(particleIndex: number, x: number, y: number, z: number): void {
    const h = this.getCellIndex(x, y, z)
    this.particleNext[particleIndex] = this.cellHead[h]
    this.cellHead[h] = particleIndex
  }

  forEachNeighbor(
    x: number,
    y: number,
    z: number,
    visitor: (neighborIndex: number) => void
  ): void {
    const ix0 = Math.floor((x - this.originX) / this.cellSize)
    const iy0 = Math.floor((y - this.originY) / this.cellSize)
    const iz0 = Math.floor((z - this.originZ) / this.cellSize)

    for (let dy = -1; dy <= 1; dy += 1) {
      const iy = iy0 + dy
      if (iy < 0 || iy >= this.ny) continue
      for (let dz = -1; dz <= 1; dz += 1) {
        const iz = iz0 + dz
        if (iz < 0 || iz >= this.nz) continue
        const rowBase = (iy * this.nz + iz) * this.nx
        for (let dx = -1; dx <= 1; dx += 1) {
          const ix = ix0 + dx
          if (ix < 0 || ix >= this.nx) continue
          let j = this.cellHead[rowBase + ix]
          while (j !== -1) {
            visitor(j)
            j = this.particleNext[j]
          }
        }
      }
    }
  }
}
