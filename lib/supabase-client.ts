/**
 * Supabaseクライアント（シングルトン）
 * プロトタイプ用。環境変数が未設定の場合はインメモリストアにフォールバック。
 * これによりAI Studio環境で即座に動作し、Supabase連携時にもそのまま利用可能。
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// === インメモリDBフォールバック ===
const inMemoryTables = new Map<string, Record<string, unknown>[]>()

function getInMemoryTable(name: string): Record<string, unknown>[] {
  if (!inMemoryTables.has(name)) {
    inMemoryTables.set(name, [])
  }
  return inMemoryTables.get(name)!
}

class InMemoryQueryBuilder {
  private tableName: string
  private filters: ((row: Record<string, unknown>) => boolean)[] = []
  private sortFn: ((a: Record<string, unknown>, b: Record<string, unknown>) => number) | null = null
  private limitCount: number | null = null
  private pendingInsert: Record<string, unknown>[] | null = null
  private pendingUpdate: Record<string, unknown> | null = null

  constructor(tableName: string) {
    this.tableName = tableName
  }

  select(_columns?: string) {
    return this
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]) {
    const rows = Array.isArray(values) ? values : [values]
    const table = getInMemoryTable(this.tableName)
    const inserted: Record<string, unknown>[] = []

    for (const r of rows) {
      const newRow: Record<string, unknown> = {
        id: r.id || `${this.tableName}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        created_at: r.created_at || new Date().toISOString(),
        ...r,
      }
      table.push(newRow)
      inserted.push(newRow)
    }

    this.pendingInsert = inserted
    return this
  }

  upsert(values: Record<string, unknown> | Record<string, unknown>[], options?: { onConflict?: string }) {
    const rows = Array.isArray(values) ? values : [values]
    const table = getInMemoryTable(this.tableName)
    const conflictCols = options?.onConflict ? options.onConflict.split(',').map((s) => s.trim()) : ['id']
    const upserted: Record<string, unknown>[] = []

    for (const r of rows) {
      const idx = table.findIndex((existing) => {
        return conflictCols.every((col) => {
          const camelCol = col.replace(/_([a-z])/g, (_, g) => g.toUpperCase())
          const val = r[col] ?? r[camelCol]
          const existingVal = existing[col] ?? existing[camelCol]
          return val !== undefined && val === existingVal
        })
      })

      if (idx >= 0) {
        table[idx] = { ...table[idx], ...r }
        upserted.push(table[idx])
      } else {
        const newRow: Record<string, unknown> = {
          id: r.id || `${this.tableName}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          created_at: r.created_at || new Date().toISOString(),
          ...r,
        }
        table.push(newRow)
        upserted.push(newRow)
      }
    }

    this.pendingInsert = upserted
    return this
  }

  update(values: Record<string, unknown>) {
    this.pendingUpdate = values
    return this
  }

  delete() {
    return this
  }

  eq(column: string, value: unknown) {
    const camelCol = column.replace(/_([a-z])/g, (_, g) => g.toUpperCase())
    this.filters.push((row) => row[column] === value || row[camelCol] === value)
    return this
  }

  neq(column: string, value: unknown) {
    const camelCol = column.replace(/_([a-z])/g, (_, g) => g.toUpperCase())
    this.filters.push((row) => row[column] !== value && row[camelCol] !== value)
    return this
  }

  or(filterExpression: string) {
    const parts = filterExpression.split(',')
    const conditions: Array<{ col: string; camelCol: string; val: string }> = []
    for (const part of parts) {
      const [col, op, val] = part.split('.')
      if (op === 'eq') {
        const camelCol = col.replace(/_([a-z])/g, (_, g) => g.toUpperCase())
        conditions.push({ col, camelCol, val })
      }
    }
    if (conditions.length > 0) {
      this.filters.push((row) =>
        conditions.some(({ col, camelCol, val }) => String(row[col]) === val || String(row[camelCol]) === val),
      )
    }
    return this
  }

  order(column: string, options?: { ascending?: boolean }) {
    const ascending = options?.ascending !== false
    const camelCol = column.replace(/_([a-z])/g, (_, g) => g.toUpperCase())
    this.sortFn = (a, b) => {
      const valA = (a[column] ?? a[camelCol]) as string | number | undefined
      const valB = (b[column] ?? b[camelCol]) as string | number | undefined
      if (valA === undefined && valB === undefined) return 0
      if (valA === undefined) return ascending ? 1 : -1
      if (valB === undefined) return ascending ? -1 : 1
      if (valA < valB) return ascending ? -1 : 1
      if (valA > valB) return ascending ? 1 : -1
      return 0
    }
    return this
  }

  limit(count: number) {
    this.limitCount = count
    return this
  }

  private execute(): Record<string, unknown>[] {
    if (this.pendingInsert) {
      return [...this.pendingInsert]
    }

    const table = getInMemoryTable(this.tableName)
    let rows = table.filter((row) => this.filters.every((fn) => fn(row)))

    if (this.pendingUpdate) {
      for (const row of rows) {
        Object.assign(row, this.pendingUpdate)
      }
    }

    if (this.sortFn) {
      rows = [...rows].sort(this.sortFn)
    }

    if (this.limitCount !== null) {
      rows = rows.slice(0, this.limitCount)
    }

    return rows
  }

  async maybeSingle() {
    const rows = this.execute()
    return { data: rows[0] || null, error: null }
  }

  async single() {
    const rows = this.execute()
    return {
      data: rows[0] || null,
      error: rows[0] ? null : { message: 'Row not found', code: 'PGRST116' },
    }
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: { data: Record<string, unknown>[]; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    const promise = Promise.resolve({ data: this.execute(), error: null })
    return promise.then(onfulfilled, onrejected)
  }
}

function createInMemoryClient(): SupabaseClient {
  return {
    from: (table: string) => new InMemoryQueryBuilder(table),
    auth: {
      persistSession: false,
      getUser: async () => ({ data: { user: null }, error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
    },
  } as unknown as SupabaseClient
}

let client: SupabaseClient | null = null

function getClient(): SupabaseClient {
  if (client) return client
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
  const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || ''

  if (supabaseUrl && supabaseUrl.startsWith('http') && supabasePublishableKey) {
    try {
      client = createClient(supabaseUrl, supabasePublishableKey, {
        auth: {
          persistSession: false,
        },
      })
      return client
    } catch (err) {
      console.warn('[Supabase] Failed to initialize real client, falling back to in-memory store:', err)
    }
  }

  // フォールバック: インメモリストア
  client = createInMemoryClient()
  return client
}

export const supabase = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    return Reflect.get(getClient(), prop)
  },
})
