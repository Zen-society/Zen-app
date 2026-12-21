export type RotationY = 0 | 90 | 180 | 270

export interface RoomBounds {
  x: number
  y: number
  z: number
}

export interface PlacedFurniture {
  id: string
  furnitureId: string
  x: number
  y: number
  z: number
  rotationY: RotationY
}

export interface RoomLayoutDocument {
  version: 1
  roomId: string
  userId: string
  updatedAt: string
  bounds: RoomBounds
  items: PlacedFurniture[]
}

export const ROOM_LAYOUT_STORAGE_KEY = 'zen.my_room.layout.v1'

export const FURNITURE_CATALOG: ReadonlyArray<{
  id: string
  label: string
  accent: string
}> = [
  { id: 'chair-wood', label: '木製チェア', accent: '#b45309' },
  { id: 'lamp-voxel', label: 'ボクセルランプ', accent: '#0284c7' },
  { id: 'pod-shelf', label: '小型シェルフ', accent: '#059669' },
]

export function createDefaultRoomLayout(userId = 'user-demo-001'): RoomLayoutDocument {
  return {
    version: 1,
    roomId: 'room-main',
    userId,
    updatedAt: new Date().toISOString(),
    bounds: { x: 8, y: 4, z: 8 },
    items: [
      {
        id: 'inst-001',
        furnitureId: 'chair-wood',
        x: 2,
        y: 0,
        z: 2,
        rotationY: 0,
      },
    ],
  }
}

export function clampCoordinate(value: number, maxExclusive: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(maxExclusive - 1, Math.trunc(value)))
}

export function loadRoomLayout(userId = 'user-demo-001'): RoomLayoutDocument {
  if (typeof window === 'undefined') return createDefaultRoomLayout(userId)
  try {
    const raw = window.localStorage.getItem(ROOM_LAYOUT_STORAGE_KEY)
    if (!raw) return createDefaultRoomLayout(userId)
    const parsed = JSON.parse(raw) as Partial<RoomLayoutDocument>
    if (parsed.version !== 1 || !Array.isArray(parsed.items)) {
      return createDefaultRoomLayout(userId)
    }
    const bounds: RoomBounds = {
      x: parsed.bounds?.x ?? 8,
      y: parsed.bounds?.y ?? 4,
      z: parsed.bounds?.z ?? 8,
    }
    const items: PlacedFurniture[] = parsed.items
      .filter((item): item is PlacedFurniture => Boolean(item && typeof item.id === 'string'))
      .map((item) => ({
        id: item.id,
        furnitureId: typeof item.furnitureId === 'string' ? item.furnitureId : 'chair-wood',
        x: clampCoordinate(item.x, bounds.x),
        y: clampCoordinate(item.y, bounds.y),
        z: clampCoordinate(item.z, bounds.z),
        rotationY:
          item.rotationY === 90 || item.rotationY === 180 || item.rotationY === 270
            ? item.rotationY
            : 0,
      }))
    return {
      version: 1,
      roomId: typeof parsed.roomId === 'string' ? parsed.roomId : 'room-main',
      userId: typeof parsed.userId === 'string' ? parsed.userId : userId,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      bounds,
      items,
    }
  } catch {
    return createDefaultRoomLayout(userId)
  }
}

export function saveRoomLayout(doc: RoomLayoutDocument): RoomLayoutDocument {
  const next: RoomLayoutDocument = {
    ...doc,
    updatedAt: new Date().toISOString(),
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(ROOM_LAYOUT_STORAGE_KEY, JSON.stringify(next))
  }
  return next
}