import {
  ZVOX_PART_ORDER,
  type DecodedZvox,
  type PartVoxelJson,
  type VoxelPhysicsParams,
  type ZvoxPartData,
  type ZvoxVoxelPoint,
} from './voxel-types'

const ZVOX_HEADER_BYTES = 66

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

function rgbToHex(r: number, g: number, b: number): string {
  const hr = r.toString(16).padStart(2, '0')
  const hg = g.toString(16).padStart(2, '0')
  const hb = b.toString(16).padStart(2, '0')
  return `#${hr}${hg}${hb}`
}

async function gunzipArrayBuffer(compressed: ArrayBuffer): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('このブラウザは gzip 自動展開 (DecompressionStream) に対応していません')
  }
  const sourceStream = new Response(compressed).body
  if (!sourceStream) {
    throw new Error('.zvox 圧縮データの読み取りストリーム作成に失敗しました')
  }
  const ds = new DecompressionStream('gzip')
  const reader = sourceStream
    .pipeThrough(ds as unknown as TransformStream<Uint8Array, Uint8Array>)
    .getReader()

  const chunks: Uint8Array[] = []
  let totalLength = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value && value.byteLength > 0) {
      chunks.push(value)
      totalLength += value.byteLength
    }
  }

  const merged = new Uint8Array(totalLength)
  let offset = 0
  for (let i = 0; i < chunks.length; i += 1) {
    merged.set(chunks[i], offset)
    offset += chunks[i].byteLength
  }
  return merged
}

/**
 * Voxel_Studio zvox_codec.py (zvox_v1) のバイナリを復号する。
 * ヘッダ 66B = "ZVOX"(4B) + ver(1B) + flags(1B) + float32x7(28B) + SHA-256(32B)
 * ボディ = gzip 圧縮 (パレット + パーツ別 SoA 配列)
 */
export async function decodeZvox(input: ArrayBuffer): Promise<DecodedZvox> {
  if (input.byteLength < ZVOX_HEADER_BYTES) {
    throw new Error(`.zvox ヘッダ長が不足しています (${input.byteLength} bytes < 66 bytes)`)
  }

  const headerView = new DataView(input)
  const isMagicOk =
    headerView.getUint8(0) === 0x5a &&
    headerView.getUint8(1) === 0x56 &&
    headerView.getUint8(2) === 0x4f &&
    headerView.getUint8(3) === 0x58
  if (!isMagicOk) {
    throw new Error('.zvox の先頭識別子 (ZVOX) が一致しません')
  }

  const version = headerView.getUint8(4)
  const flags = headerView.getUint8(5)
  if (version !== 1) {
    throw new Error(`未対応の .zvox バージョンです: v${version}`)
  }

  const physics: VoxelPhysicsParams = {
    mass: headerView.getFloat32(6, true),
    stiffness: headerView.getFloat32(10, true),
    damping: headerView.getFloat32(14, true),
    bounce: headerView.getFloat32(18, true),
    bulge: headerView.getFloat32(22, true),
    max_depth: headerView.getFloat32(26, true),
    max_pull: headerView.getFloat32(30, true),
  }

  const sha256Hex = bytesToHex(new Uint8Array(input, 34, 32))
  const body = await gunzipArrayBuffer(input.slice(ZVOX_HEADER_BYTES))
  const bdv = new DataView(body.buffer, body.byteOffset, body.byteLength)

  let off = 0
  if (off + 2 > body.byteLength) {
    throw new Error('.zvox ボディのパレット数が破損しています')
  }
  const paletteCount = bdv.getUint16(off, true)
  off += 2

  if (off + paletteCount * 3 + 1 > body.byteLength) {
    throw new Error('.zvox ボディのパレットデータが不足しています')
  }
  const palette: string[] = []
  for (let i = 0; i < paletteCount; i += 1) {
    const r = body[off]
    const g = body[off + 1]
    const b = body[off + 2]
    off += 3
    palette.push(rgbToHex(r, g, b))
  }

  const partCount = bdv.getUint8(off)
  off += 1

  const parts: ZvoxPartData[] = []
  let totalVoxels = 0
  for (let p = 0; p < partCount; p += 1) {
    if (off + 9 > body.byteLength) {
      throw new Error(`.zvox パーツヘッダが途中で切れています (index=${p})`)
    }
    const partId = bdv.getUint8(off)
    const count = bdv.getUint16(off + 1, true)
    const minX = bdv.getInt16(off + 3, true)
    const minY = bdv.getInt16(off + 5, true)
    const minZ = bdv.getInt16(off + 7, true)
    off += 9

    if (off + count * 5 > body.byteLength) {
      throw new Error(`.zvox ボクセル配列が不足しています (partId=${partId}, count=${count})`)
    }
    const dxOff = off
    const dyOff = off + count
    const dzOff = off + count * 2
    const palOff = off + count * 3
    const spanOff = off + count * 4
    off += count * 5

    const voxels: ZvoxVoxelPoint[] = new Array(count)
    for (let i = 0; i < count; i += 1) {
      const spanRaw = body[spanOff + i]
      const span: 1 | 2 = spanRaw === 1 ? 1 : 2
      voxels[i] = {
        x: (minX + body[dxOff + i]) * 0.5,
        y: (minY + body[dyOff + i]) * 0.5,
        z: (minZ + body[dzOff + i]) * 0.5,
        color: palette[body[palOff + i]] ?? '#cbd5e1',
        span,
        glow: false,
      }
    }

    const partName = ZVOX_PART_ORDER[partId] ?? `part_${partId}`
    parts.push({ partId, partName, voxels })
    totalVoxels += count
  }

  return {
    version,
    flags,
    physics,
    sha256Hex,
    palette,
    parts,
    totalVoxels,
  }
}

/**
 * Voxel_Studio の *_voxel.json (surface_voxels 配列) を共通形式へ変換する。
 */
export function parsePartVoxelJson(data: PartVoxelJson): ZvoxVoxelPoint[] {
  const list = Array.isArray(data.surface_voxels) ? data.surface_voxels : []
  const out: ZvoxVoxelPoint[] = new Array(list.length)
  for (let i = 0; i < list.length; i += 1) {
    const v = list[i]
    const scale = typeof v[6] === 'number' ? v[6] : 1.0
    out[i] = {
      x: Number(v[0]) || 0,
      y: Number(v[1]) || 0,
      z: Number(v[2]) || 0,
      color: typeof v[3] === 'string' && v[3] ? v[3] : '#cbd5e1',
      span: scale < 0.9 ? 1 : 2,
      glow: v[5] === 1,
    }
  }
  return out
}
