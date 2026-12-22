// ZEN_LIVING_VOXEL_ROOM_V1
'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  Armchair,
  Box,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Lamp,
  Layers,
  Pencil,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react'
import { mockRoom, mockUser } from '@/lib/zen-data'
import {
  FURNITURE_CATALOG,
  clampCoordinate,
  createDefaultRoomLayout,
  loadRoomLayout,
  saveRoomLayout,
  type PlacedFurniture,
  type RoomLayoutDocument,
  type RotationY,
} from '@/lib/zen/room-layout'
import {
  DEFAULT_ROOM_CELL_SIZE_M,
  HALF_VOXEL_M,
  VOXEL_PHYSICS_PRESETS,
  VOXEL_TIER_M,
  type PartVoxelJson,
  type VoxelPhysicsPresetName,
  type ZvoxVoxelPoint,
} from '@/lib/zen/voxel-types'
import { decodeZvox, parsePartVoxelJson } from '@/lib/zen/zvox-decoder'
import {
  clampDt,
  createSquashState,
  pokeSquash,
  stepSquashState,
  type SquashState,
} from '@/lib/zen/physics-kernel'

interface RoomScreenProps {
  userId?: string
}

interface VoxelBoxSpec {
  x: number
  y: number
  z: number
  sx: number
  sy: number
  sz: number
  color: string
  glow?: boolean
}

interface ExternalVoxelModel {
  label: string
  format: 'zvox' | 'json'
  voxelCount: number
  partCount: number
  note: string
  voxels: ZvoxVoxelPoint[]
}

interface LampAnimEntry {
  material: THREE.MeshStandardMaterial
  baseIntensity: number
  phase: number
  light?: THREE.PointLight
  lightBaseIntensity?: number
}

interface SceneHandles {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  sharedBoxGeo: THREE.BoxGeometry
  roomGroup: THREE.Group
  itemsGroup: THREE.Group
  externalGroup: THREE.Group
  highlightGroup: THREE.Group
  floorHitMesh: THREE.Mesh
  particles: THREE.Points
  particleBaseY: Float32Array
  itemGroups: Map<string, THREE.Group>
  lampAnims: LampAnimEntry[]
  externalRoot: THREE.Group | null
  defaultCamPos: THREE.Vector3
  defaultTarget: THREE.Vector3
}

const ROTATIONS: ReadonlyArray<RotationY> = [0, 90, 180, 270]
const CELL_M = DEFAULT_ROOM_CELL_SIZE_M
const TIER2_M = VOXEL_TIER_M.tier2Prop
const TIER3_M = VOXEL_TIER_M.tier3Building
const TIER1_M = VOXEL_TIER_M.tier1Actor
const EXTERNAL_ITEM_ID = '__external_preview__'

const PHYSICS_PRESET_LABELS: Record<VoxelPhysicsPresetName, string> = {
  slime: 'ぷにぷに',
  cloth: 'やわらか',
  plate: 'かため',
}

function createSquashStateMap(): Map<string, SquashState> {
  return new Map()
}

function getFurnitureLabel(id: string): string {
  return FURNITURE_CATALOG.find((c) => c.id === id)?.label ?? id
}

function FurnitureIcon({ id }: { id: string }) {
  if (id === 'chair-wood') return <Armchair className="size-4" aria-hidden="true" />
  if (id === 'lamp-voxel') return <Lamp className="size-4" aria-hidden="true" />
  if (id === 'pod-shelf') return <Layers className="size-4" aria-hidden="true" />
  return <Box className="size-4" aria-hidden="true" />
}

/**
 * 家具3種を Tier 2 (5.0 cm) ボクセル座標系で造形する。
 * x/z はセル中心 = 0、y は床面 = 0 を基準とする。
 */
function getFurnitureVoxels(furnitureId: string): VoxelBoxSpec[] {
  if (furnitureId === 'chair-wood') {
    return [
      { x: -3.2, y: 0, z: -3.2, sx: 1.5, sy: 6, sz: 1.5, color: '#8f5829' },
      { x: 3.2, y: 0, z: -3.2, sx: 1.5, sy: 6, sz: 1.5, color: '#8f5829' },
      { x: -3.2, y: 0, z: 3.2, sx: 1.5, sy: 6, sz: 1.5, color: '#8f5829' },
      { x: 3.2, y: 0, z: 3.2, sx: 1.5, sy: 6, sz: 1.5, color: '#8f5829' },
      { x: 0, y: 2.2, z: -3.2, sx: 5.0, sy: 0.9, sz: 0.9, color: '#a16634' },
      { x: -3.2, y: 2.2, z: 0, sx: 0.9, sy: 0.9, sz: 5.0, color: '#a16634' },
      { x: 3.2, y: 2.2, z: 0, sx: 0.9, sy: 0.9, sz: 5.0, color: '#a16634' },
      { x: 0, y: 6, z: 0, sx: 9.0, sy: 1.5, sz: 9.0, color: '#cf955a' },
      { x: 0, y: 7.5, z: 0.5, sx: 7.6, sy: 1.2, sz: 7.2, color: '#45c7a1' },
      { x: 0, y: 8.7, z: 0.5, sx: 6.4, sy: 0.4, sz: 6.0, color: '#78e0c2' },
      { x: -3.2, y: 7.5, z: -3.6, sx: 1.4, sy: 8.8, sz: 1.4, color: '#a16634' },
      { x: 3.2, y: 7.5, z: -3.6, sx: 1.4, sy: 8.8, sz: 1.4, color: '#a16634' },
      { x: 0, y: 12.2, z: -3.6, sx: 8.4, sy: 3.4, sz: 1.3, color: '#dfab72' },
      { x: 0, y: 9.8, z: -3.6, sx: 5.4, sy: 1.3, sz: 1.0, color: '#c4864b' },
    ]
  }

  if (furnitureId === 'lamp-voxel') {
    return [
      { x: 0, y: 0, z: 0, sx: 5.2, sy: 1.2, sz: 5.2, color: '#1b433b' },
      { x: 0, y: 1.2, z: 0, sx: 3.6, sy: 0.9, sz: 3.6, color: '#335952' },
      { x: 0, y: 2.1, z: 0, sx: 1.2, sy: 10.6, sz: 1.2, color: '#5c7c75' },
      { x: 0, y: 12.2, z: 0, sx: 6.4, sy: 4.8, sz: 6.4, color: '#fef08a', glow: true },
      { x: 0, y: 17.0, z: 0, sx: 5.2, sy: 0.7, sz: 5.2, color: '#e9a23b' },
      { x: 0, y: 10.4, z: 1.8, sx: 0.9, sy: 1.8, sz: 0.9, color: '#34b892' },
    ]
  }

  if (furnitureId === 'pod-shelf') {
    return [
      { x: -5.0, y: 0, z: 0, sx: 1.1, sy: 16.4, sz: 5.4, color: '#b7dccd' },
      { x: 5.0, y: 0, z: 0, sx: 1.1, sy: 16.4, sz: 5.4, color: '#b7dccd' },
      { x: 0, y: 0, z: -2.2, sx: 9.2, sy: 16.4, sz: 0.9, color: '#d7efe5' },
      { x: 0, y: 0, z: 0, sx: 9.2, sy: 1.0, sz: 5.2, color: '#eef8f4' },
      { x: 0, y: 6.0, z: 0, sx: 9.2, sy: 0.9, sz: 5.0, color: '#eef8f4' },
      { x: 0, y: 11.4, z: 0, sx: 9.2, sy: 0.9, sz: 5.0, color: '#eef8f4' },
      { x: 0, y: 15.8, z: 0, sx: 11.2, sy: 1.0, sz: 5.6, color: '#e3f6ef' },
      { x: -1.8, y: 1.0, z: 0.4, sx: 4.4, sy: 3.8, sz: 3.6, color: '#d4a36d' },
      { x: 2.3, y: 1.0, z: 0.4, sx: 3.2, sy: 3.0, sz: 3.2, color: '#c48f5a' },
      { x: -3.0, y: 6.9, z: 0.4, sx: 1.3, sy: 3.6, sz: 3.2, color: '#34b892' },
      { x: -1.5, y: 6.9, z: 0.4, sx: 1.1, sy: 3.1, sz: 3.0, color: '#e9a23b' },
      { x: -0.1, y: 6.9, z: 0.4, sx: 1.2, sy: 3.9, sz: 3.2, color: '#38bdf8' },
      { x: 2.2, y: 6.9, z: 0.4, sx: 2.2, sy: 2.4, sz: 2.8, color: '#f8fafc' },
      { x: -2.0, y: 12.3, z: 0.4, sx: 2.2, sy: 2.6, sz: 2.4, color: '#fbbf24' },
      { x: 1.6, y: 12.3, z: 0.3, sx: 3.6, sy: 1.4, sz: 2.6, color: '#5ad6af' },
      { x: -2.8, y: 16.8, z: 0, sx: 2.4, sy: 2.0, sz: 2.4, color: '#b47136' },
      { x: -2.8, y: 18.8, z: 0, sx: 3.0, sy: 2.2, sz: 3.0, color: '#34b892' },
      { x: -2.2, y: 20.6, z: 0.3, sx: 1.8, sy: 1.8, sz: 1.8, color: '#78e0c2' },
    ]
  }

  const accent = FURNITURE_CATALOG.find((c) => c.id === furnitureId)?.accent ?? '#34b892'
  return [{ x: 0, y: 0, z: 0, sx: 8, sy: 8, sz: 8, color: accent }]
}

function disposeObjectSubtree(
  root: THREE.Object3D,
  protectedGeos: Set<THREE.BufferGeometry>
): void {
  const mats = new Set<THREE.Material>()
  const geos = new Set<THREE.BufferGeometry>()
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (obj.geometry && !protectedGeos.has(obj.geometry)) {
        geos.add(obj.geometry)
      }
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) mats.add(m)
      } else if (obj.material) {
        mats.add(obj.material)
      }
    }
  })
  geos.forEach((g) => g.dispose())
  mats.forEach((m) => m.dispose())
  root.clear()
}

function buildVoxelInstancedMesh(
  sharedBoxGeo: THREE.BoxGeometry,
  specs: VoxelBoxSpec[],
  unitM: number,
  material: THREE.Material,
  itemId?: string
): THREE.InstancedMesh | null {
  if (specs.length === 0) return null
  const mesh = new THREE.InstancedMesh(sharedBoxGeo, material, specs.length)
  mesh.castShadow = true
  mesh.receiveShadow = true
  if (itemId) {
    mesh.userData.itemId = itemId
  }
  const dummy = new THREE.Object3D()
  const color = new THREE.Color()
  for (let i = 0; i < specs.length; i += 1) {
    const s = specs[i]
    dummy.position.set(s.x * unitM, (s.y + s.sy * 0.5) * unitM, s.z * unitM)
    dummy.scale.set(s.sx * unitM, s.sy * unitM, s.sz * unitM)
    dummy.rotation.set(0, 0, 0)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
    color.set(s.color)
    mesh.setColorAt(i, color)
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.computeBoundingSphere()
  return mesh
}

function buildExternalVoxelGroup(
  model: ExternalVoxelModel,
  sharedBoxGeo: THREE.BoxGeometry
): THREE.Group {
  const root = new THREE.Group()
  root.name = 'external-voxel-model'
  if (model.voxels.length === 0) return root

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (let i = 0; i < model.voxels.length; i += 1) {
    const v = model.voxels[i]
    const sizeM = v.span === 1 ? HALF_VOXEL_M : TIER1_M
    const px = v.x * TIER1_M
    const py = v.y * TIER1_M
    const pz = v.z * TIER1_M
    minX = Math.min(minX, px - sizeM * 0.5)
    maxX = Math.max(maxX, px + sizeM * 0.5)
    minY = Math.min(minY, py - sizeM * 0.5)
    minZ = Math.min(minZ, pz - sizeM * 0.5)
    maxZ = Math.max(maxZ, pz + sizeM * 0.5)
  }
  const cx = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0
  const cz = Number.isFinite(minZ) ? (minZ + maxZ) * 0.5 : 0
  const baseY = Number.isFinite(minY) ? minY : 0

  const standH = 0.08
  const standMat = new THREE.MeshStandardMaterial({
    color: '#e3f6ef',
    roughness: 0.72,
    metalness: 0.02,
  })
  const standMesh = new THREE.Mesh(sharedBoxGeo, standMat)
  standMesh.position.set(0, standH * 0.5, 0)
  standMesh.scale.set(0.58, standH, 0.58)
  standMesh.receiveShadow = true
  standMesh.castShadow = true
  standMesh.userData.itemId = EXTERNAL_ITEM_ID
  root.add(standMesh)

  const normalVoxels: ZvoxVoxelPoint[] = []
  const glowVoxels: ZvoxVoxelPoint[] = []
  for (let i = 0; i < model.voxels.length; i += 1) {
    if (model.voxels[i].glow) glowVoxels.push(model.voxels[i])
    else normalVoxels.push(model.voxels[i])
  }

  const dummy = new THREE.Object3D()
  const color = new THREE.Color()

  const buildLayer = (list: ZvoxVoxelPoint[], glow: boolean) => {
    if (list.length === 0) return
    const mat = glow
      ? new THREE.MeshStandardMaterial({
          color: '#ffffff',
          emissive: '#ffffff',
          emissiveIntensity: 0.7,
          roughness: 0.3,
          vertexColors: false,
        })
      : new THREE.MeshStandardMaterial({
          color: '#ffffff',
          roughness: 0.78,
          metalness: 0.04,
          vertexColors: false,
        })
    const inst = new THREE.InstancedMesh(sharedBoxGeo, mat, list.length)
    inst.castShadow = !glow
    inst.receiveShadow = true
    inst.userData.itemId = EXTERNAL_ITEM_ID
    for (let i = 0; i < list.length; i += 1) {
      const v = list[i]
      const sz = (v.span === 1 ? HALF_VOXEL_M : TIER1_M) * 0.96
      dummy.position.set(v.x * TIER1_M - cx, v.y * TIER1_M - baseY + standH, v.z * TIER1_M - cz)
      dummy.scale.set(sz, sz, sz)
      dummy.rotation.set(0, 0, 0)
      dummy.updateMatrix()
      inst.setMatrixAt(i, dummy.matrix)
      color.set(v.color)
      inst.setColorAt(i, color)
    }
    inst.instanceMatrix.needsUpdate = true
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true
    inst.computeBoundingSphere()
    root.add(inst)
  }

  buildLayer(normalVoxels, false)
  buildLayer(glowVoxels, true)
  return root
}

function buildRoomShell(
  handles: SceneHandles,
  bx: number,
  by: number,
  bz: number,
  showGrid: boolean
): void {
  const protectedGeos = new Set<THREE.BufferGeometry>([handles.sharedBoxGeo])
  disposeObjectSubtree(handles.roomGroup, protectedGeos)

  const roomW = bx * CELL_M
  const roomH = by * CELL_M
  const roomD = bz * CELL_M

  handles.floorHitMesh.geometry.dispose()
  handles.floorHitMesh.geometry = new THREE.PlaneGeometry(roomW, roomD)
  handles.floorHitMesh.position.set(0, 0.002, 0)

  const floorSpecs: VoxelBoxSpec[] = []
  for (let z = 0; z < bz; z += 1) {
    for (let x = 0; x < bx; x += 1) {
      const isAlt = (x + z) % 2 === 0
      const inRug = x >= 2 && x <= bx - 3 && z >= 2 && z <= bz - 3
      let color = isAlt ? '#f2e1c5' : '#e7d2b0'
      if (inRug && !showGrid) {
        color = isAlt ? '#cdeee1' : '#bde6d6'
      }
      floorSpecs.push({
        x: (x + 0.5 - bx * 0.5) * CELL_M,
        y: -0.14,
        z: (z + 0.5 - bz * 0.5) * CELL_M,
        sx: CELL_M * 0.992,
        sy: 0.14,
        sz: CELL_M * 0.992,
        color,
      })
    }
  }
  const floorMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.85,
    metalness: 0.02,
    vertexColors: false,
  })
  const floorInst = buildVoxelInstancedMesh(handles.sharedBoxGeo, floorSpecs, 1, floorMat)
  if (floorInst) {
    floorInst.castShadow = false
    handles.roomGroup.add(floorInst)
  }

  const slabMat = new THREE.MeshStandardMaterial({
    color: '#c49d72',
    roughness: 0.88,
    metalness: 0.02,
  })
  const slabMesh = new THREE.Mesh(handles.sharedBoxGeo, slabMat)
  slabMesh.position.set(0, -0.29, 0)
  slabMesh.scale.set(roomW + 0.24, 0.3, roomD + 0.24)
  slabMesh.receiveShadow = true
  handles.roomGroup.add(slabMesh)

  const wxCount = Math.max(1, Math.round(roomW / TIER3_M))
  const wzCount = Math.max(1, Math.round(roomD / TIER3_M))
  const wyCount = Math.max(1, Math.round(roomH / TIER3_M))
  const wallT = TIER3_M * 0.82
  const wallSpecs: VoxelBoxSpec[] = []

  const winZMin = Math.floor(wzCount * 0.3)
  const winZMax = Math.ceil(wzCount * 0.72)
  const winYMin = Math.max(2, Math.floor(wyCount * 0.34))
  const winYMax = Math.min(wyCount - 2, Math.ceil(wyCount * 0.78))

  for (let iy = 0; iy < wyCount; iy += 1) {
    for (let iz = 0; iz < wzCount; iz += 1) {
      const inWindow = iz >= winZMin && iz < winZMax && iy >= winYMin && iy < winYMax
      if (inWindow) continue
      const isTrim = iy === 0 || iy === wyCount - 1
      const col = isTrim
        ? iy === 0
          ? '#d6b78f'
          : '#e4f3ec'
        : (iy + iz) % 2 === 0
          ? '#effaf5'
          : '#e6f5ee'
      wallSpecs.push({
        x: -roomW * 0.5 - wallT * 0.5,
        y: iy * TIER3_M,
        z: -roomD * 0.5 + (iz + 0.5) * TIER3_M,
        sx: wallT,
        sy: TIER3_M * 0.99,
        sz: TIER3_M * 0.99,
        color: col,
      })
    }
  }

  for (let iy = 0; iy < wyCount; iy += 1) {
    for (let ix = 0; ix < wxCount; ix += 1) {
      const isTrim = iy === 0 || iy === wyCount - 1
      const col = isTrim
        ? iy === 0
          ? '#c7a47b'
          : '#e7f5ef'
        : (iy + ix) % 2 === 0
          ? '#f8fcfb'
          : '#edf7f3'
      wallSpecs.push({
        x: -roomW * 0.5 + (ix + 0.5) * TIER3_M,
        y: iy * TIER3_M,
        z: -roomD * 0.5 - wallT * 0.5,
        sx: TIER3_M * 0.99,
        sy: TIER3_M * 0.99,
        sz: wallT,
        color: col,
      })
    }
  }

  for (let iy = 0; iy < wyCount; iy += 1) {
    wallSpecs.push({
      x: -roomW * 0.5 - wallT * 0.5,
      y: iy * TIER3_M,
      z: -roomD * 0.5 - wallT * 0.5,
      sx: wallT,
      sy: TIER3_M * 0.99,
      sz: wallT,
      color: '#dcefe6',
    })
  }

  const wallMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.9,
    metalness: 0.0,
    vertexColors: false,
  })
  const wallInst = buildVoxelInstancedMesh(handles.sharedBoxGeo, wallSpecs, 1, wallMat)
  if (wallInst) {
    wallInst.castShadow = true
    wallInst.receiveShadow = true
    handles.roomGroup.add(wallInst)
  }

  const skyW = (winZMax - winZMin) * TIER3_M
  const skyH = (winYMax - winYMin) * TIER3_M
  const skyMat = new THREE.MeshBasicMaterial({ color: '#dff6ff' })
  const skyPlane = new THREE.Mesh(new THREE.PlaneGeometry(skyW, skyH), skyMat)
  skyPlane.position.set(
    -roomW * 0.5 - wallT * 0.85,
    (winYMin + winYMax) * 0.5 * TIER3_M,
    -roomD * 0.5 + (winZMin + winZMax) * 0.5 * TIER3_M
  )
  skyPlane.rotation.y = Math.PI / 2
  handles.roomGroup.add(skyPlane)

  const mullionMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 })
  const vBar = new THREE.Mesh(handles.sharedBoxGeo, mullionMat)
  vBar.position.set(
    -roomW * 0.5 - wallT * 0.45,
    (winYMin + winYMax) * 0.5 * TIER3_M,
    -roomD * 0.5 + (winZMin + winZMax) * 0.5 * TIER3_M
  )
  vBar.scale.set(0.06, skyH, 0.07)
  handles.roomGroup.add(vBar)
  const hBar = new THREE.Mesh(handles.sharedBoxGeo, mullionMat)
  hBar.position.set(
    -roomW * 0.5 - wallT * 0.45,
    (winYMin + winYMax) * 0.5 * TIER3_M,
    -roomD * 0.5 + (winZMin + winZMax) * 0.5 * TIER3_M
  )
  hBar.scale.set(0.06, 0.07, skyW)
  handles.roomGroup.add(hBar)

  if (showGrid) {
    const verts: number[] = []
    for (let x = 0; x <= bx; x += 1) {
      const px = (x - bx * 0.5) * CELL_M
      verts.push(px, 0.015, -roomD * 0.5, px, 0.015, roomD * 0.5)
    }
    for (let z = 0; z <= bz; z += 1) {
      const pz = (z - bz * 0.5) * CELL_M
      verts.push(-roomW * 0.5, 0.015, pz, roomW * 0.5, 0.015, pz)
    }
    const gridGeo = new THREE.BufferGeometry()
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
    const gridMat = new THREE.LineBasicMaterial({
      color: '#1f8f70',
      transparent: true,
      opacity: 0.42,
    })
    handles.roomGroup.add(new THREE.LineSegments(gridGeo, gridMat))
  }
}

export function RoomScreen({ userId = 'user-demo-001' }: RoomScreenProps) {
  const [layout, setLayout] = useState<RoomLayoutDocument>(() => createDefaultRoomLayout(userId))
  const [isEditMode, setIsEditMode] = useState<boolean>(false)
  const [selectedFurnitureId, setSelectedFurnitureId] = useState<string>(FURNITURE_CATALOG[0].id)
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [physicsPreset, setPhysicsPreset] = useState<VoxelPhysicsPresetName>('slime')
  const [isAdvancedOpen, setIsAdvancedOpen] = useState<boolean>(false)
  const [jsonDraft, setJsonDraft] = useState<string>('')
  const [copied, setCopied] = useState<boolean>(false)
  const [externalModel, setExternalModel] = useState<ExternalVoxelModel | null>(null)
  const [webglError, setWebglError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string>('3Dルームを読み込み中...')

  const mountRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const handlesRef = useRef<SceneHandles | null>(null)
  const squashMapRef = useRef(createSquashStateMap())

  const layoutRef = useRef(layout)
  const isEditRef = useRef(isEditMode)
  const selectedFurnitureRef = useRef(selectedFurnitureId)
  const selectedItemRef = useRef(selectedItemId)
  const physicsPresetRef = useRef(physicsPreset)

  layoutRef.current = layout
  isEditRef.current = isEditMode
  selectedFurnitureRef.current = selectedFurnitureId
  selectedItemRef.current = selectedItemId
  physicsPresetRef.current = physicsPreset

  useEffect(() => {
    const loaded = loadRoomLayout(userId)
    setLayout(loaded)
    setJsonDraft(JSON.stringify(loaded, null, 2))
    setStatusMessage(`配置中 ${loaded.items.length}件（ドラッグで回転）`)
  }, [userId])

  const bx = Math.max(1, Math.min(16, Math.trunc(layout.bounds.x || 8)))
  const by = Math.max(2, Math.min(8, Math.trunc(layout.bounds.y || 4)))
  const bz = Math.max(1, Math.min(16, Math.trunc(layout.bounds.z || 8)))

  const selectedItem = useMemo(
    () => layout.items.find((item) => item.id === selectedItemId) ?? null,
    [layout.items, selectedItemId]
  )

  const pokeItem = useCallback((itemId: string, amount = 0.24) => {
    let st = squashMapRef.current.get(itemId)
    if (!st) {
      st = createSquashState()
      squashMapRef.current.set(itemId, st)
    }
    pokeSquash(st, 'y', amount)
  }, [])

  const commitLayout = useCallback((next: RoomLayoutDocument, message: string) => {
    const saved = saveRoomLayout(next)
    setLayout(saved)
    setJsonDraft(JSON.stringify(saved, null, 2))
    setStatusMessage(message)
  }, [])

  const handleCellOrItemTap = useCallback(
    (gx: number, gz: number, directItemId: string | null) => {
      if (directItemId === EXTERNAL_ITEM_ID) {
        pokeItem(EXTERNAL_ITEM_ID, 0.26)
        setStatusMessage('外部ボクセルをぷにぷにしました')
        return
      }

      const curLayout = layoutRef.current
      const curEdit = isEditRef.current
      const curSelId = selectedItemRef.current
      const existingById = directItemId
        ? curLayout.items.find((it) => it.id === directItemId) ?? null
        : null
      const existing =
        existingById ??
        curLayout.items.find((it) => it.x === gx && it.z === gz) ??
        null

      if (!curEdit) {
        if (existing) {
          setSelectedItemId(existing.id)
          pokeItem(existing.id, 0.25)
          setStatusMessage(`${getFurnitureLabel(existing.furnitureId)} (${existing.x}, ${existing.z}) をぷにぷに`)
        } else {
          setSelectedItemId(null)
        }
        return
      }

      if (existing) {
        if (curSelId === existing.id) {
          const nextRot = ROTATIONS[(ROTATIONS.indexOf(existing.rotationY) + 1) % ROTATIONS.length]
          const nextItems = curLayout.items.map((item) =>
            item.id === existing.id ? { ...item, rotationY: nextRot } : item
          )
          pokeItem(existing.id, 0.22)
          commitLayout(
            { ...curLayout, items: nextItems },
            `${getFurnitureLabel(existing.furnitureId)}を${nextRot}°へ回転`
          )
        } else {
          setSelectedItemId(existing.id)
          pokeItem(existing.id, 0.2)
          setStatusMessage(`${getFurnitureLabel(existing.furnitureId)}を選択中（再タップで回転）`)
        }
        return
      }

      const curBx = Math.max(1, Math.min(16, Math.trunc(curLayout.bounds.x || 8)))
      const curBz = Math.max(1, Math.min(16, Math.trunc(curLayout.bounds.z || 8)))
      if (gx < 0 || gx >= curBx || gz < 0 || gz >= curBz) return

      const furnitureId = selectedFurnitureRef.current
      const newItem: PlacedFurniture = {
        id: `inst-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        furnitureId,
        x: clampCoordinate(gx, curBx),
        y: 0,
        z: clampCoordinate(gz, curBz),
        rotationY: 0,
      }
      setSelectedItemId(newItem.id)
      pokeItem(newItem.id, 0.3)
      commitLayout(
        { ...curLayout, items: [...curLayout.items, newItem] },
        `${getFurnitureLabel(furnitureId)}を(${newItem.x}, ${newItem.z})に配置`
      )
    },
    [commitLayout, pokeItem]
  )

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'default',
      })
    } catch {
      setWebglError('この環境では 3D 表示（WebGL）を初期化できませんでした。ブラウザのハードウェアアクセラレーション設定をご確認ください。')
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.04
    renderer.shadowMap.enabled = true
    // Three.js r186 制約: PCFSoftShadowMap は廃止済みのため PCFShadowMap を使用
    renderer.shadowMap.type = THREE.PCFShadowMap

    const initW = Math.max(240, container.clientWidth || 380)
    const initH = Math.max(240, container.clientHeight || 320)
    renderer.setSize(initW, initH, false)
    renderer.domElement.className = 'block h-full w-full touch-none'
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.fog = new THREE.Fog('#edf9f4', 15, 30)

    const camera = new THREE.PerspectiveCamera(36, initW / initH, 0.1, 60)
    const defaultCamPos = new THREE.Vector3(7.4, 5.9, 8.0)
    const defaultTarget = new THREE.Vector3(0, 0.65, 0)
    camera.position.copy(defaultCamPos)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.copy(defaultTarget)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enablePan = false
    controls.minPolarAngle = 0.28
    controls.maxPolarAngle = Math.PI * 0.47
    controls.minDistance = 3.2
    controls.maxDistance = 16.0
    controls.update()

    const hemiLight = new THREE.HemisphereLight('#f2fbff', '#d8c29e', 1.1)
    scene.add(hemiLight)

    const sunLight = new THREE.DirectionalLight('#fff5dc', 1.65)
    sunLight.position.set(-5.5, 8.2, 4.2)
    sunLight.castShadow = true
    sunLight.shadow.mapSize.set(1024, 1024)
    sunLight.shadow.camera.near = 1
    sunLight.shadow.camera.far = 24
    const d = 5.5
    sunLight.shadow.camera.left = -d
    sunLight.shadow.camera.right = d
    sunLight.shadow.camera.top = d
    sunLight.shadow.camera.bottom = -d
    sunLight.shadow.bias = -0.0008
    scene.add(sunLight)

    const fillLight = new THREE.DirectionalLight('#d7f4ea', 0.45)
    fillLight.position.set(5, 4, -4)
    scene.add(fillLight)

    const sharedBoxGeo = new THREE.BoxGeometry(1, 1, 1)
    const roomGroup = new THREE.Group()
    const itemsGroup = new THREE.Group()
    const externalGroup = new THREE.Group()
    const highlightGroup = new THREE.Group()
    scene.add(roomGroup, itemsGroup, externalGroup, highlightGroup)

    const floorHitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
    const floorHitMesh = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), floorHitMat)
    floorHitMesh.rotation.x = -Math.PI / 2
    floorHitMesh.position.y = 0.002
    scene.add(floorHitMesh)

    const pCount = 56
    const pPositions = new Float32Array(pCount * 3)
    const particleBaseY = new Float32Array(pCount)
    for (let i = 0; i < pCount; i += 1) {
      const seed = (i * 9301 + 49297) % 233280
      const r1 = seed / 233280
      const r2 = ((seed * 7 + 13) % 233280) / 233280
      const r3 = ((seed * 13 + 37) % 233280) / 233280
      pPositions[i * 3] = (r1 - 0.5) * 5.2
      particleBaseY[i] = 0.45 + r2 * 2.2
      pPositions[i * 3 + 1] = particleBaseY[i]
      pPositions[i * 3 + 2] = (r3 - 0.5) * 5.2
    }
    const pGeo = new THREE.BufferGeometry()
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3))
    const pMat = new THREE.PointsMaterial({
      color: '#fef08a',
      size: 0.085,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
    const particles = new THREE.Points(pGeo, pMat)
    scene.add(particles)

    const handles: SceneHandles = {
      renderer,
      scene,
      camera,
      controls,
      sharedBoxGeo,
      roomGroup,
      itemsGroup,
      externalGroup,
      highlightGroup,
      floorHitMesh,
      particles,
      particleBaseY,
      itemGroups: new Map(),
      lampAnims: [],
      externalRoot: null,
      defaultCamPos,
      defaultTarget,
    }
    handlesRef.current = handles

    const raycaster = new THREE.Raycaster()
    const pointerNdc = new THREE.Vector2()
    let downX = 0
    let downY = 0
    let isPointerActive = false

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX
      downY = e.clientY
      isPointerActive = true
    }

    const onPointerUp = (e: PointerEvent) => {
      if (!isPointerActive) return
      isPointerActive = false
      const moveDist = Math.hypot(e.clientX - downX, e.clientY - downY)
      if (moveDist >= 6) return

      const rect = renderer.domElement.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointerNdc, camera)

      const hitTargets: THREE.Object3D[] = [itemsGroup, externalGroup]
      const objHits = raycaster.intersectObjects(hitTargets, true)
      if (objHits.length > 0) {
        const hitItemId =
          typeof objHits[0].object.userData?.itemId === 'string'
            ? (objHits[0].object.userData.itemId as string)
            : null
        if (hitItemId) {
          handleCellOrItemTap(-1, -1, hitItemId)
          return
        }
      }

      const floorHits = raycaster.intersectObject(floorHitMesh, false)
      if (floorHits.length > 0) {
        const pt = floorHits[0].point
        const curLayout = layoutRef.current
        const curBx = Math.max(1, Math.min(16, Math.trunc(curLayout.bounds.x || 8)))
        const curBz = Math.max(1, Math.min(16, Math.trunc(curLayout.bounds.z || 8)))
        const gx = Math.floor(pt.x / CELL_M + curBx * 0.5)
        const gz = Math.floor(pt.z / CELL_M + curBz * 0.5)
        if (gx >= 0 && gx < curBx && gz >= 0 && gz < curBz) {
          handleCellOrItemTap(gx, gz, null)
        }
      }
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(200, Math.floor(entry.contentRect.width))
        const h = Math.max(200, Math.floor(entry.contentRect.height))
        camera.aspect = w / h
        camera.updateProjectionMatrix()
        renderer.setSize(w, h, false)
      }
    })
    resizeObserver.observe(container)

    let rafId = 0
    let isVisible = !document.hidden
    let lastTimeMs = performance.now()
    let elapsedSec = 0

    const animate = (nowMs: number) => {
      if (!isVisible) return
      rafId = window.requestAnimationFrame(animate)

      const dt = clampDt((nowMs - lastTimeMs) / 1000)
      lastTimeMs = nowMs
      elapsedSec += dt

      controls.update()

      const posAttr = particles.geometry.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < pCount; i += 1) {
        const baseY = particleBaseY[i]
        posAttr.setY(i, baseY + Math.sin(elapsedSec * 0.9 + i * 0.7) * 0.14)
      }
      posAttr.needsUpdate = true

      for (let i = 0; i < handles.lampAnims.length; i += 1) {
        const entry = handles.lampAnims[i]
        const wave = 1.0 + Math.sin(elapsedSec * 2.2 + entry.phase) * 0.14
        entry.material.emissiveIntensity = entry.baseIntensity * wave
        if (entry.light && entry.lightBaseIntensity !== undefined) {
          entry.light.intensity = entry.lightBaseIntensity * wave
        }
      }

      const phys = VOXEL_PHYSICS_PRESETS[physicsPresetRef.current]
      handles.itemGroups.forEach((grp, id) => {
        const st = squashMapRef.current.get(id)
        if (!st || st.sleeping) return
        const sc = stepSquashState(st, phys, dt)
        grp.scale.set(sc.sx, sc.sy, sc.sz)
      })
      if (handles.externalRoot) {
        const extSt = squashMapRef.current.get(EXTERNAL_ITEM_ID)
        if (extSt && !extSt.sleeping) {
          const sc = stepSquashState(extSt, phys, dt)
          handles.externalRoot.scale.set(sc.sx, sc.sy, sc.sz)
        }
      }

      renderer.render(scene, camera)
    }

    const onVisibilityChange = () => {
      const nextVisible = !document.hidden
      if (nextVisible === isVisible) return
      isVisible = nextVisible
      if (isVisible) {
        lastTimeMs = performance.now()
        rafId = window.requestAnimationFrame(animate)
      } else {
        window.cancelAnimationFrame(rafId)
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    if (isVisible) {
      rafId = window.requestAnimationFrame(animate)
    }

    return () => {
      isVisible = false
      window.cancelAnimationFrame(rafId)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      resizeObserver.disconnect()
      controls.dispose()

      const protectedGeos = new Set<THREE.BufferGeometry>([sharedBoxGeo])
      disposeObjectSubtree(roomGroup, protectedGeos)
      disposeObjectSubtree(itemsGroup, protectedGeos)
      disposeObjectSubtree(externalGroup, protectedGeos)
      disposeObjectSubtree(highlightGroup, protectedGeos)
      floorHitMesh.geometry.dispose()
      floorHitMat.dispose()
      pGeo.dispose()
      pMat.dispose()
      sharedBoxGeo.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
      handlesRef.current = null
    }
  }, [handleCellOrItemTap])

  useEffect(() => {
    const handles = handlesRef.current
    if (!handles) return
    buildRoomShell(handles, bx, by, bz, isEditMode)
  }, [bx, by, bz, isEditMode])

  useEffect(() => {
    const handles = handlesRef.current
    if (!handles) return

    const protectedGeos = new Set<THREE.BufferGeometry>([handles.sharedBoxGeo])
    disposeObjectSubtree(handles.itemsGroup, protectedGeos)
    handles.itemGroups.clear()
    handles.lampAnims = []

    const aliveIds = new Set<string>()
    let lampLightCount = 0

    for (let i = 0; i < layout.items.length; i += 1) {
      const item = layout.items[i]
      aliveIds.add(item.id)
      const grp = new THREE.Group()
      grp.position.set(
        (item.x + 0.5 - bx * 0.5) * CELL_M,
        item.y * CELL_M,
        (item.z + 0.5 - bz * 0.5) * CELL_M
      )
      grp.rotation.y = (item.rotationY * Math.PI) / 180

      const allSpecs = getFurnitureVoxels(item.furnitureId)
      const normalSpecs = allSpecs.filter((s) => !s.glow)
      const glowSpecs = allSpecs.filter((s) => s.glow)

      const normalMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.78,
        metalness: 0.04,
        vertexColors: false,
      })
      const normalMesh = buildVoxelInstancedMesh(
        handles.sharedBoxGeo,
        normalSpecs,
        TIER2_M,
        normalMat,
        item.id
      )
      if (normalMesh) grp.add(normalMesh)

      if (glowSpecs.length > 0) {
        const glowMat = new THREE.MeshStandardMaterial({
          color: '#fef3c7',
          emissive: '#fbbf24',
          emissiveIntensity: 1.05,
          roughness: 0.3,
          vertexColors: false,
        })
        const glowMesh = buildVoxelInstancedMesh(
          handles.sharedBoxGeo,
          glowSpecs,
          TIER2_M,
          glowMat,
          item.id
        )
        if (glowMesh) {
          glowMesh.castShadow = false
          grp.add(glowMesh)
        }

        const entry: LampAnimEntry = {
          material: glowMat,
          baseIntensity: 1.05,
          phase: i * 1.4,
        }
        if (lampLightCount < 2) {
          const pLight = new THREE.PointLight('#ffe7a8', 1.25, 3.6, 2)
          pLight.position.set(0, 14.5 * TIER2_M, 0)
          grp.add(pLight)
          entry.light = pLight
          entry.lightBaseIntensity = 1.25
          lampLightCount += 1
        }
        handles.lampAnims.push(entry)
      }

      handles.itemsGroup.add(grp)
      handles.itemGroups.set(item.id, grp)
    }

    Array.from(squashMapRef.current.keys()).forEach((k: string) => {
      if (k !== EXTERNAL_ITEM_ID && !aliveIds.has(k)) {
        squashMapRef.current.delete(k)
      }
    })
  }, [layout.items, bx, bz])

  useEffect(() => {
    const handles = handlesRef.current
    if (!handles) return
    const protectedGeos = new Set<THREE.BufferGeometry>([handles.sharedBoxGeo])
    disposeObjectSubtree(handles.externalGroup, protectedGeos)
    handles.externalRoot = null

    if (externalModel && externalModel.voxels.length > 0) {
      const built = buildExternalVoxelGroup(externalModel, handles.sharedBoxGeo)
      handles.externalGroup.add(built)
      handles.externalRoot = built
      pokeItem(EXTERNAL_ITEM_ID, 0.25)
    }
  }, [externalModel, pokeItem])

  useEffect(() => {
    const handles = handlesRef.current
    if (!handles) return
    const protectedGeos = new Set<THREE.BufferGeometry>([handles.sharedBoxGeo])
    disposeObjectSubtree(handles.highlightGroup, protectedGeos)

    if (!selectedItem) return
    const frameGeo = new THREE.PlaneGeometry(CELL_M * 0.96, CELL_M * 0.96)
    const edges = new THREE.EdgesGeometry(frameGeo)
    frameGeo.dispose()
    const lineMat = new THREE.LineBasicMaterial({ color: '#1f8f70' })
    const frame = new THREE.LineSegments(edges, lineMat)
    frame.rotation.x = -Math.PI / 2
    frame.position.set(
      (selectedItem.x + 0.5 - bx * 0.5) * CELL_M,
      0.025,
      (selectedItem.z + 0.5 - bz * 0.5) * CELL_M
    )
    handles.highlightGroup.add(frame)

    const padMat = new THREE.MeshBasicMaterial({
      color: '#34b892',
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    })
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(CELL_M * 0.9, CELL_M * 0.9), padMat)
    pad.rotation.x = -Math.PI / 2
    pad.position.set(frame.position.x, 0.018, frame.position.z)
    handles.highlightGroup.add(pad)
  }, [selectedItem, bx, bz])

  const handleResetCamera = () => {
    const handles = handlesRef.current
    if (!handles) return
    handles.camera.position.copy(handles.defaultCamPos)
    handles.controls.target.copy(handles.defaultTarget)
    handles.controls.update()
  }

  const handleRotateSelected = () => {
    if (!selectedItem) return
    const nextRot = ROTATIONS[(ROTATIONS.indexOf(selectedItem.rotationY) + 1) % ROTATIONS.length]
    const nextItems = layout.items.map((item) =>
      item.id === selectedItem.id ? { ...item, rotationY: nextRot } : item
    )
    pokeItem(selectedItem.id, 0.22)
    commitLayout(
      { ...layout, items: nextItems },
      `${getFurnitureLabel(selectedItem.furnitureId)}を${nextRot}°へ回転`
    )
  }

  const handleRemoveItem = (id: string) => {
    const target = layout.items.find((item) => item.id === id)
    const nextItems = layout.items.filter((item) => item.id !== id)
    if (selectedItemId === id) setSelectedItemId(null)
    commitLayout(
      { ...layout, items: nextItems },
      target ? `${getFurnitureLabel(target.furnitureId)}を撤去しました` : '家具を撤去しました'
    )
  }

  const handleResetLayout = () => {
    const initial = createDefaultRoomLayout(userId)
    setSelectedItemId(initial.items[0]?.id ?? null)
    commitLayout(initial, '初期レイアウトに戻しました')
  }

  const handleExternalFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const lower = file.name.toLowerCase()
    try {
      if (lower.endsWith('.zvox')) {
        const buf = await file.arrayBuffer()
        const decoded = await decodeZvox(buf)
        const merged: ZvoxVoxelPoint[] = []
        for (let i = 0; i < decoded.parts.length; i += 1) {
          const pts = decoded.parts[i].voxels
          for (let j = 0; j < pts.length; j += 1) {
            merged.push(pts[j])
          }
        }
        setExternalModel({
          label: file.name,
          format: 'zvox',
          voxelCount: decoded.totalVoxels,
          partCount: decoded.parts.length,
          note: `v${decoded.version} / SHA ${decoded.sha256Hex.slice(0, 8)}`,
          voxels: merged,
        })
        setStatusMessage(`${file.name} を表示しました（${decoded.totalVoxels} vox）`)
        return
      }

      if (lower.endsWith('.json')) {
        const text = await file.text()
        const parsed = JSON.parse(text) as PartVoxelJson
        if (!Array.isArray(parsed.surface_voxels)) {
          setStatusMessage('未対応のJSONです（*_voxel.json の surface_voxels が必要です）')
          return
        }
        const voxels = parsePartVoxelJson(parsed)
        setExternalModel({
          label: file.name,
          format: 'json',
          voxelCount: voxels.length,
          partCount: 1,
          note: `${parsed.part_name || 'part'} / ${parsed.voxel_size_cm || 2.5}cm基準`,
          voxels,
        })
        setStatusMessage(`${file.name} を表示しました（${voxels.length} vox）`)
        return
      }

      setStatusMessage('対応形式は .zvox または *_voxel.json です')
    } catch (err) {
      const msg = err instanceof Error ? err.message : '読込に失敗しました'
      setStatusMessage(`読込エラー: ${msg}`)
    }
  }

  const handleApplyJson = () => {
    try {
      const parsed = JSON.parse(jsonDraft) as Partial<RoomLayoutDocument>
      if (parsed.version !== 1 || !Array.isArray(parsed.items)) {
        setStatusMessage('形式エラー: version=1 と items 配列が必要です')
        return
      }
      const nextBounds = {
        x: Math.max(1, Math.min(16, Math.trunc(Number(parsed.bounds?.x) || layout.bounds.x))),
        y: Math.max(2, Math.min(8, Math.trunc(Number(parsed.bounds?.y) || layout.bounds.y))),
        z: Math.max(1, Math.min(16, Math.trunc(Number(parsed.bounds?.z) || layout.bounds.z))),
      }
      const sanitizedItems: PlacedFurniture[] = parsed.items
        .filter((it): it is PlacedFurniture => Boolean(it && typeof it.id === 'string'))
        .map((it) => ({
          id: it.id,
          furnitureId: typeof it.furnitureId === 'string' && it.furnitureId ? it.furnitureId : 'chair-wood',
          x: clampCoordinate(Number(it.x), nextBounds.x),
          y: clampCoordinate(Number(it.y), nextBounds.y),
          z: clampCoordinate(Number(it.z), nextBounds.z),
          rotationY:
            it.rotationY === 90 || it.rotationY === 180 || it.rotationY === 270
              ? it.rotationY
              : 0,
        }))
      const normalized: RoomLayoutDocument = {
        version: 1,
        roomId: typeof parsed.roomId === 'string' && parsed.roomId ? parsed.roomId : 'room-main',
        userId: typeof parsed.userId === 'string' && parsed.userId ? parsed.userId : userId,
        updatedAt: new Date().toISOString(),
        bounds: nextBounds,
        items: sanitizedItems,
      }
      setSelectedItemId(null)
      commitLayout(normalized, `JSONを反映しました（${sanitizedItems.length}件）`)
    } catch {
      setStatusMessage('JSONの書き方にエラーがあります。括弧やカンマをご確認ください')
    }
  }

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonDraft)
      setCopied(true)
      setStatusMessage('JSONをコピーしました')
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setStatusMessage('自動コピーできませんでした。欄内を選択してコピーしてください')
    }
  }

  return (
    <div className="space-y-4 px-4 pb-8 pt-4 text-zen-ink">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-zen-ink shadow-sm ring-1 ring-zen-ink/10">
            <span className="size-1.5 rounded-full bg-zen-mint" aria-hidden="true" />
            <Users className="size-3" aria-hidden="true" />
            {mockRoom.visitors}人が訪問中
          </span>
          <span className="rounded-full bg-zen-mint-soft px-2.5 py-1 text-[11px] font-bold text-zen-mint-deep">
            家具 {layout.items.length}件
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            const nextEdit = !isEditMode
            setIsEditMode(nextEdit)
            setStatusMessage(
              nextEdit
                ? '床マスをタップして配置（ドラッグで回転）'
                : `配置中 ${layout.items.length}件（家具タップでぷにぷに）`
            )
          }}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
            isEditMode
              ? 'bg-zen-mint text-white shadow-sm hover:bg-zen-mint-deep'
              : 'bg-zen-ink text-white shadow-sm hover:bg-zen-mint-deep'
          }`}
        >
          {isEditMode ? (
            <>
              <Check className="size-3.5" aria-hidden="true" />
              もようがえ完了
            </>
          ) : (
            <>
              <Pencil className="size-3.5" aria-hidden="true" />
              もようがえ
            </>
          )}
        </button>
      </div>

      <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-b from-white via-zen-cloud to-zen-mint-soft p-3 shadow-[0_20px_40px_-24px_rgba(18,51,46,0.28)] ring-1 ring-zen-ink/10">
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium text-zen-mint-deep">
              {mockUser.name}さんの Living Voxel ルーム / {mockUser.title}
            </p>
            <p className="truncate text-[11px] text-zen-ink/60">{statusMessage}</p>
          </div>
          <button
            type="button"
            onClick={handleResetCamera}
            aria-label="視点をリセット"
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-bold text-zen-ink/75 ring-1 ring-zen-ink/10 transition hover:bg-zen-mint-soft"
          >
            <RotateCcw className="size-3" aria-hidden="true" />
            視点
          </button>
        </div>

        <div className="relative h-[320px] w-full overflow-hidden rounded-2xl bg-gradient-to-b from-[#edf9f4] to-[#dcf1e8] ring-1 ring-zen-ink/10">
          {webglError ? (
            <div className="flex h-full items-center justify-center p-5 text-center text-xs leading-relaxed text-zen-ink/75">
              {webglError}
            </div>
          ) : (
            <div ref={mountRef} className="h-full w-full" aria-label="3Dボクセルマイルームキャンバス" />
          )}

          <div className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-white/80 px-2.5 py-0.5 text-[10px] font-medium text-zen-ink/70 ring-1 ring-zen-ink/10">
            {bx}×{by}×{bz}（{(bx * CELL_M).toFixed(1)}×{(by * CELL_M).toFixed(1)}×{(bz * CELL_M).toFixed(1)}m）
          </div>

          <div className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-white/80 px-2.5 py-0.5 text-[10px] font-medium text-zen-mint-deep ring-1 ring-zen-ink/10">
            ドラッグ回転 / ピンチ拡大
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 px-1">
          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-zen-ink/60">
            <Sparkles className="size-3 text-zen-amber" aria-hidden="true" />
            弾み方：
          </span>
          <div className="flex items-center gap-1">
            {(['slime', 'cloth', 'plate'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setPhysicsPreset(preset)
                  if (selectedItemId) pokeItem(selectedItemId, 0.24)
                  else if (layout.items[0]) pokeItem(layout.items[0].id, 0.22)
                  setStatusMessage(`弾み方を「${PHYSICS_PRESET_LABELS[preset]}」にしました`)
                }}
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                  physicsPreset === preset
                    ? 'bg-zen-mint text-white'
                    : 'bg-white/80 text-zen-ink/70 ring-1 ring-zen-ink/10 hover:bg-zen-mint-soft'
                }`}
              >
                {PHYSICS_PRESET_LABELS[preset]}
              </button>
            ))}
          </div>
        </div>
      </section>

      {selectedItem && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white px-3.5 py-2.5 shadow-sm ring-1 ring-zen-ink/10">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-zen-mint-soft text-zen-mint-deep">
              <FurnitureIcon id={selectedItem.furnitureId} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-zen-ink">
                {getFurnitureLabel(selectedItem.furnitureId)}
              </p>
              <p className="text-[11px] text-zen-ink/60">
                位置 ({selectedItem.x}, {selectedItem.z}) / 向き {selectedItem.rotationY}°
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleRotateSelected}
              className="inline-flex items-center gap-1 rounded-full bg-zen-mint-soft px-2.5 py-1.5 text-[11px] font-bold text-zen-mint-deep transition hover:bg-zen-mint/25"
            >
              <RotateCw className="size-3.5" aria-hidden="true" />
              回転
            </button>
            <button
              type="button"
              onClick={() => handleRemoveItem(selectedItem.id)}
              className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-600 transition hover:bg-rose-100"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              撤去
            </button>
            <button
              type="button"
              onClick={() => setSelectedItemId(null)}
              aria-label="選択解除"
              className="grid size-7 place-items-center rounded-full bg-zen-cloud text-zen-ink/60 transition hover:bg-zen-mint-soft"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {externalModel && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-zen-mint-soft/70 px-3.5 py-2 text-[11px] ring-1 ring-zen-mint/30">
          <div className="min-w-0">
            <p className="truncate font-bold text-zen-ink">外部モデル表示中: {externalModel.label}</p>
            <p className="truncate text-zen-ink/70">
              {externalModel.voxelCount} vox / {externalModel.partCount} パーツ（{externalModel.note}・保存なし）
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setExternalModel(null)
              setStatusMessage('外部モデル表示を閉じました')
            }}
            className="shrink-0 rounded-full bg-white px-2.5 py-1 font-bold text-zen-ink/75 ring-1 ring-zen-ink/10 hover:bg-zen-cloud"
          >
            閉じる
          </button>
        </div>
      )}

      {isEditMode && (
        <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zen-ink/10">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-zen-ink">置く家具をえらぶ</h3>
              <p className="text-[11px] text-zen-ink/55">
                床マスをタップで配置、家具タップで選択・再タップで回転
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetLayout}
              className="shrink-0 rounded-full border border-zen-ink/15 px-2.5 py-1 text-[11px] font-medium text-zen-ink/70 transition hover:bg-zen-cloud"
            >
              初期化
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {FURNITURE_CATALOG.map((catalog) => {
              const active = catalog.id === selectedFurnitureId
              return (
                <button
                  key={catalog.id}
                  type="button"
                  onClick={() => setSelectedFurnitureId(catalog.id)}
                  className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-center transition ${
                    active
                      ? 'border-zen-mint bg-zen-mint-soft text-zen-mint-deep shadow-sm'
                      : 'border-zen-ink/10 bg-zen-cloud/60 text-zen-ink/80 hover:border-zen-mint/50'
                  }`}
                >
                  <FurnitureIcon id={catalog.id} />
                  <span className="text-[11px] font-bold leading-tight">{catalog.label}</span>
                </button>
              )
            })}
          </div>

          {layout.items.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-[11px] font-medium text-zen-ink/60">配置中の家具（タップで選択）</p>
              <ul className="flex flex-wrap gap-1.5">
                {layout.items.map((item) => {
                  const active = item.id === selectedItemId
                  return (
                    <li
                      key={item.id}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] ${
                        active
                          ? 'border-zen-mint bg-zen-mint-soft text-zen-mint-deep'
                          : 'border-zen-ink/10 bg-zen-cloud text-zen-ink/80'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedItemId(item.id)
                          pokeItem(item.id, 0.2)
                        }}
                        className="font-medium"
                      >
                        {getFurnitureLabel(item.furnitureId)} ({item.x},{item.z}) {item.rotationY}°
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.id)}
                        aria-label={`${getFurnitureLabel(item.furnitureId)}を撤去`}
                        className="text-rose-500 hover:text-rose-700"
                      >
                        ×
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          <div className="border-t border-zen-ink/10 pt-2">
            <button
              type="button"
              onClick={() => setIsAdvancedOpen((prev) => !prev)}
              className="flex w-full items-center justify-between py-1 text-[11px] font-medium text-zen-ink/70 hover:text-zen-ink"
            >
              <span>外部ボクセル (.zvox / JSON) ・配置JSON連携</span>
              {isAdvancedOpen ? (
                <ChevronUp className="size-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-4" aria-hidden="true" />
              )}
            </button>

            {isAdvancedOpen && (
              <div className="mt-2 space-y-3">
                <div className="rounded-xl bg-zen-cloud p-3 ring-1 ring-zen-ink/10">
                  <p className="text-[11px] font-bold text-zen-ink">
                    Voxel Studio モデル読み込み（試作プレビュー）
                  </p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-zen-ink/60">
                    .zvox または *_voxel.json（例: head_voxel.json）を選ぶと部屋の中央台座に表示します。端末保存データは汚れません。
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".zvox,.json"
                    onChange={handleExternalFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-zen-ink ring-1 ring-zen-ink/15 hover:bg-zen-mint-soft"
                  >
                    <Upload className="size-3.5" aria-hidden="true" />
                    ファイルを選ぶ (.zvox / .json)
                  </button>
                </div>

                <div className="space-y-2">
                  <textarea
                    value={jsonDraft}
                    onChange={(e) => setJsonDraft(e.target.value)}
                    rows={6}
                    aria-label="配置JSONデータ"
                    className="w-full rounded-xl border border-zen-ink/15 bg-zen-cloud p-2.5 font-mono text-[11px] text-zen-ink focus:border-zen-mint focus:outline-none"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={handleCopyJson}
                      className="inline-flex items-center gap-1 rounded-full border border-zen-ink/15 bg-white px-3 py-1.5 text-[11px] font-medium text-zen-ink hover:bg-zen-cloud"
                    >
                      {copied ? <Check className="size-3.5 text-zen-mint" /> : <Copy className="size-3.5" />}
                      {copied ? 'コピー済' : 'コピー'}
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyJson}
                      className="rounded-full bg-zen-mint px-3 py-1.5 text-[11px] font-bold text-white hover:bg-zen-mint-deep"
                    >
                      JSONを反映
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      <p className="px-1 text-center text-[10px] leading-relaxed text-zen-ink/45">
        配置データは端末内（zen.my_room.layout.v1）にのみ保存され、Zen / Zen+ の仕組みとは分離されています。
      </p>
    </div>
  )
}
