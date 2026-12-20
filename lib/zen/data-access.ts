/**
 * Zenデータアクセス層
 * Supabaseへのアクセスを抽象化する。
 * 将来ブロックチェーンに移行してもUI全体を書き換えずに済むよう、
 * すべてのデータアクセスをここに集約する。
 */
import { supabase } from '@/lib/supabase-client'
import type {
  User,
  AssetAccount,
  ZenLot,
  LedgerEvent,
  LockRecord,
  BalanceSummary,
} from './types'
import { calculateBalance } from './balance-calculator'
import { EVENT_LABELS_JA } from './event-types'

// === デモユーザーID ===
export const DEMO_USER_ID = 'demo-user-0001'
export const DEMO_STORE_ID = 'demo-store-0001'
export const COMMON_RESERVE_USER_ID = 'common-reserve-0001'

// === マッパー関数 (DBのsnake_caseとTypeScriptのcamelCaseを相互変換) ===

function toUser(row: any): User {
  return {
    id: String(row.id),
    name: row.name,
    displayName: row.display_name ?? row.displayName ?? row.name,
    isDemo: Boolean(row.is_demo ?? row.isDemo),
    accountType: row.account_type ?? row.accountType ?? 'user',
    createdAt: row.created_at ?? row.createdAt ?? new Date().toISOString(),
  }
}

function toAssetAccount(row: any): AssetAccount {
  return {
    id: String(row.id),
    userId: row.user_id ?? row.userId,
    assetType: row.asset_type ?? row.assetType,
    createdAt: row.created_at ?? row.createdAt ?? new Date().toISOString(),
  }
}

function toLot(row: any): ZenLot {
  return {
    id: String(row.id),
    accountId: row.account_id ?? row.accountId,
    amount: Number(row.amount),
    remainingAmount: Number(row.remaining_amount ?? row.remainingAmount ?? row.amount),
    issuedAt: row.issued_at ?? row.issuedAt,
    expiresAt: row.expires_at ?? row.expiresAt,
    sourceEventId: row.source_event_id ?? row.sourceEventId ?? '',
    status: row.status,
    lockedAmount: Number(row.locked_amount ?? row.lockedAmount ?? 0),
    originalLotId: row.original_lot_id ?? row.originalLotId,
    parentEventId: row.parent_event_id ?? row.parentEventId,
  }
}

function toLedgerEvent(row: any): LedgerEvent {
  return {
    id: String(row.id),
    eventType: row.event_type ?? row.eventType,
    accountId: row.account_id ?? row.accountId,
    fromAccountId: row.from_account_id ?? row.fromAccountId,
    toAccountId: row.to_account_id ?? row.toAccountId,
    assetType: row.asset_type ?? row.assetType,
    amount: Number(row.amount),
    lotId: row.lot_id ?? row.lotId,
    newExpiresAt: row.new_expires_at ?? row.newExpiresAt,
    parentEventId: row.parent_event_id ?? row.parentEventId,
    transactionId: row.transaction_id ?? row.transactionId,
    reason: row.reason || '',
    status: row.status || 'confirmed',
    createdAt: row.created_at ?? row.createdAt ?? new Date().toISOString(),
    metadata: row.metadata,
  }
}

function toLockRecord(row: any): LockRecord {
  return {
    id: String(row.id),
    accountId: row.account_id ?? row.accountId,
    lotId: row.lot_id ?? row.lotId,
    assetType: row.asset_type ?? row.assetType,
    amount: Number(row.amount),
    lockedAt: row.locked_at ?? row.lockedAt ?? new Date().toISOString(),
    unlockAt: row.unlock_at ?? row.unlockAt,
    status: row.status,
    lockedByEventId: row.locked_by_event_id ?? row.lockedByEventId,
    unlockedByEventId: row.unlocked_by_event_id ?? row.unlockedByEventId,
  }
}

// === ユーザー ===

export async function getOrCreateDemoUser(): Promise<User | null> {
  const { data: existing } = await supabase
    .from('zen_users')
    .select('*')
    .eq('id', DEMO_USER_ID)
    .maybeSingle()

  if (existing) return toUser(existing)

  const { data, error } = await supabase
    .from('zen_users')
    .insert({
      id: DEMO_USER_ID,
      name: 'Zen',
      display_name: 'Zen',
      is_demo: true,
      account_type: 'user',
    })
    .select()
    .maybeSingle()

  if (error || !data) {
    if (error) console.error('Failed to create demo user:', error)
    return null
  }
  return toUser(data)
}

// === 資産口座 ===

export async function getAssetAccount(
  userId: string,
  assetType: 'zen' | 'zen_plus' | 'common_reserve',
): Promise<AssetAccount | null> {
  const { data, error } = await supabase
    .from('zen_asset_accounts')
    .select('*')
    .eq('user_id', userId)
    .eq('asset_type', assetType)
    .maybeSingle()

  if (error || !data) {
    if (error) console.error('Failed to get asset account:', error)
    return null
  }
  return toAssetAccount(data)
}

export async function getOrCreateAssetAccount(
  userId: string,
  assetType: 'zen' | 'zen_plus' | 'common_reserve',
): Promise<AssetAccount | null> {
  const existing = await getAssetAccount(userId, assetType)
  if (existing) return existing

  const { data, error } = await supabase
    .from('zen_asset_accounts')
    .insert({ user_id: userId, asset_type: assetType })
    .select()
    .maybeSingle()

  if (error || !data) {
    if (error) console.error('Failed to create asset account:', error)
    return null
  }
  return toAssetAccount(data)
}

// === ロット ===

export async function getLots(accountId: string): Promise<ZenLot[]> {
  const { data, error } = await supabase
    .from('zen_lots')
    .select('*')
    .eq('account_id', accountId)
    .order('expires_at', { ascending: true })

  if (error) {
    console.error('Failed to get lots:', error)
    return []
  }
  return (data || []).map(toLot)
}

export async function insertLot(lot: Omit<ZenLot, 'id'>): Promise<ZenLot | null> {
  const { data, error } = await supabase
    .from('zen_lots')
    .insert({
      account_id: lot.accountId,
      amount: lot.amount,
      remaining_amount: lot.remainingAmount,
      issued_at: lot.issuedAt,
      expires_at: lot.expiresAt,
      source_event_id: lot.sourceEventId,
      status: lot.status,
      locked_amount: lot.lockedAmount,
      original_lot_id: lot.originalLotId,
      parent_event_id: lot.parentEventId,
    })
    .select()
    .maybeSingle()

  if (error || !data) {
    if (error) console.error('Failed to insert lot:', error)
    return null
  }
  return toLot(data)
}

export async function updateLotRemaining(
  lotId: string,
  remainingAmount: number,
  status?: string,
  lockedAmount?: number,
): Promise<void> {
  const update: Record<string, unknown> = { remaining_amount: remainingAmount }
  if (status) update.status = status
  if (lockedAmount !== undefined) update.locked_amount = lockedAmount

  const { error } = await supabase.from('zen_lots').update(update).eq('id', lotId)
  if (error) console.error('Failed to update lot:', error)
}

// === 台帳イベント ===

export async function getLedgerEvents(accountId?: string): Promise<LedgerEvent[]> {
  let query = supabase.from('zen_ledger_events').select('*')
  if (accountId) {
    query = query.or(`account_id.eq.${accountId},from_account_id.eq.${accountId},to_account_id.eq.${accountId}`)
  }
  query = query.order('created_at', { ascending: false }).limit(50)

  const { data, error } = await query
  if (error) {
    console.error('Failed to get ledger events:', error)
    return []
  }
  return (data || []).map(toLedgerEvent)
}

export async function insertLedgerEvent(
  event: Omit<LedgerEvent, 'id'>,
): Promise<LedgerEvent | null> {
  const { data, error } = await supabase
    .from('zen_ledger_events')
    .insert({
      event_type: event.eventType,
      account_id: event.accountId,
      from_account_id: event.fromAccountId,
      to_account_id: event.toAccountId,
      asset_type: event.assetType,
      amount: event.amount,
      lot_id: event.lotId,
      new_expires_at: event.newExpiresAt,
      parent_event_id: event.parentEventId,
      transaction_id: event.transactionId,
      reason: event.reason,
      status: event.status,
      metadata: event.metadata,
    })
    .select()
    .maybeSingle()

  if (error || !data) {
    if (error) console.error('Failed to insert ledger event:', error)
    return null
  }
  return toLedgerEvent(data)
}

// === ロック記録 ===

export async function getLockRecords(accountId: string): Promise<LockRecord[]> {
  const { data, error } = await supabase
    .from('zen_lock_records')
    .select('*')
    .eq('account_id', accountId)
    .eq('status', 'locked')
    .order('locked_at', { ascending: false })

  if (error) {
    console.error('Failed to get lock records:', error)
    return []
  }
  return (data || []).map(toLockRecord)
}

// === 残高サマリー ===

export async function getBalanceSummary(
  accountId: string,
  reserveBalance: number = 0,
): Promise<BalanceSummary> {
  const [lots, events, locks] = await Promise.all([
    getLots(accountId),
    getLedgerEvents(accountId),
    getLockRecords(accountId),
  ])

  return calculateBalance(accountId, events, lots, locks, reserveBalance)
}

// === 共通プール ===

export async function getReserveBalance(): Promise<number> {
  const { data, error } = await supabase
    .from('zen_reserve_account')
    .select('balance')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error || !data) return 0
  const row = data as Record<string, unknown>
  return Number(row.balance || 0)
}

export async function updateReserveBalance(newBalance: number): Promise<void> {
  const { error } = await supabase
    .from('zen_reserve_account')
    .insert({ balance: newBalance })
  if (error) console.error('Failed to update reserve balance:', error)
}

// === イベントラベル ===

export function getEventLabelJa(eventType: string): string {
  return EVENT_LABELS_JA[eventType] || eventType
}
