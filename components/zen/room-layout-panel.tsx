'use client'

import { useEffect, useMemo, useState } from 'react'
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

interface RoomLayoutPanelProps {
  userId?: string
}

const ROTATIONS: ReadonlyArray<RotationY> = [0, 90, 180, 270]

export function RoomLayoutPanel({ userId = 'user-demo-001' }: RoomLayoutPanelProps) {
  const [layout, setLayout] = useState<RoomLayoutDocument>(() => createDefaultRoomLayout(userId))
  const [selectedFurnitureId, setSelectedFurnitureId] = useState<string>(FURNITURE_CATALOG[0].id)
  const [jsonDraft, setJsonDraft] = useState<string>('')
  const [statusMessage, setStatusMessage] = useState<string>('下書き読込待ち')

  useEffect(() => {
    const loaded = loadRoomLayout(userId)
    setLayout(loaded)
    setJsonDraft(JSON.stringify(loaded, null, 2))
    setStatusMessage(`保存済み: ${loaded.items.length}件`)
  }, [userId])

  const occupiedMap = useMemo(() => {
    const map = new Map<string, PlacedFurniture>()
    for (const item of layout.items) {
      map.set(`${item.x}:${item.z}`, item)
    }
    return map
  }, [layout.items])

  const commitLayout = (next: RoomLayoutDocument, message: string) => {
    const saved = saveRoomLayout(next)
    setLayout(saved)
    setJsonDraft(JSON.stringify(saved, null, 2))
    setStatusMessage(message)
  }

  const handleCellClick = (x: number, z: number) => {
    const key = `${x}:${z}`
    const existing = occupiedMap.get(key)
    if (existing) {
      const nextRot = ROTATIONS[(ROTATIONS.indexOf(existing.rotationY) + 1) % ROTATIONS.length]
      const nextItems = layout.items.map((item) =>
        item.id === existing.id ? { ...item, rotationY: nextRot } : item
      )
      commitLayout({ ...layout, items: nextItems }, `回転: ${existing.furnitureId} (${nextRot}°)`)
      return
    }

    const newItem: PlacedFurniture = {
      id: `inst-${Date.now().toString(36)}`,
      furnitureId: selectedFurnitureId,
      x: clampCoordinate(x, layout.bounds.x),
      y: 0,
      z: clampCoordinate(z, layout.bounds.z),
      rotationY: 0,
    }
    commitLayout({ ...layout, items: [...layout.items, newItem] }, `配置: ${selectedFurnitureId}`)
  }

  const handleRemoveItem = (id: string) => {
    const nextItems = layout.items.filter((item) => item.id !== id)
    commitLayout({ ...layout, items: nextItems }, '家具を撤去しました')
  }

  const handleApplyJson = () => {
    try {
      const parsed = JSON.parse(jsonDraft) as RoomLayoutDocument
      if (parsed.version !== 1 || !Array.isArray(parsed.items)) {
        setStatusMessage('JSON形式エラー: version=1 と items 配列が必要です')
        return
      }
      commitLayout(parsed, 'JSONを反映して保存しました')
    } catch {
      setStatusMessage('JSONパースエラー: 構文を確認してください')
    }
  }

  return (
    <section className="rounded-xl border border-slate-700/70 bg-slate-900/80 p-4 text-slate-100 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">My Room レイアウト試作（JSON連携）</h3>
          <p className="text-xs text-slate-400">{statusMessage}</p>
        </div>
        <button
          type="button"
          onClick={() => commitLayout(createDefaultRoomLayout(userId), '初期レイアウトに戻しました')}
          className="rounded border border-slate-600 px-2.5 py-1 text-xs hover:bg-slate-800"
        >
          初期化
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {FURNITURE_CATALOG.map((item) => {
          const active = item.id === selectedFurnitureId
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedFurnitureId(item.id)}
              className={`rounded px-3 py-1.5 text-xs border ${
                active ? 'border-amber-400 bg-amber-500/20 text-amber-200' : 'border-slate-700 bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          )
        })}
      </div>

      <div
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${layout.bounds.x}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: layout.bounds.z }).map((_, z) =>
          Array.from({ length: layout.bounds.x }).map((__, x) => {
            const placed = occupiedMap.get(`${x}:${z}`)
            const catalog = FURNITURE_CATALOG.find((c) => c.id === placed?.furnitureId)
            return (
              <button
                key={`${x}-${z}`}
                type="button"
                onClick={() => handleCellClick(x, z)}
                className="aspect-square rounded border border-slate-700/80 bg-slate-950/70 text-[10px] flex flex-col items-center justify-center hover:border-slate-400"
                style={placed ? { borderColor: catalog?.accent ?? '#f59e0b' } : undefined}
                title={placed ? `${placed.furnitureId} (${placed.rotationY}°)` : `(${x}, ${z}) に配置`}
              >
                <span>{placed ? '■' : '·'}</span>
                <span className="text-[9px] text-slate-400">{placed ? `${placed.rotationY}°` : `${x},${z}`}</span>
              </button>
            )
          })
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs text-slate-300">配置JSON（OpenCode Studio / Voxel 共有用）</span>
          <button
            type="button"
            onClick={handleApplyJson}
            className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500"
          >
            JSONを反映
          </button>
        </div>
        <textarea
          value={jsonDraft}
          onChange={(e) => setJsonDraft(e.target.value)}
          rows={6}
          className="w-full rounded border border-slate-700 bg-slate-950 p-2 font-mono text-[11px] text-slate-200"
        />
      </div>

      {layout.items.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-xs">
          {layout.items.map((item) => (
            <li key={item.id} className="flex items-center gap-1.5 rounded bg-slate-800 px-2 py-1">
              <span>{item.furnitureId} ({item.x},{item.z})</span>
              <button
                type="button"
                onClick={() => handleRemoveItem(item.id)}
                className="text-rose-300 hover:text-rose-200"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}