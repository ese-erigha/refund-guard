export const POLICY_ROW_STATUS = {
  CONFIRMED: 'confirmed',
  NEEDS_REVIEW: 'needs_review',
} as const

export type PolicyRowStatus = (typeof POLICY_ROW_STATUS)[keyof typeof POLICY_ROW_STATUS]

export type TenantRow = {
  id: string
  isEval: boolean
  expiresAt: number
  createdAt: number
  updatedAt: number
  runCount: number
}

export type PolicyRow = {
  pdf: Uint8Array
  status: PolicyRowStatus
  policyJson: string | null
  reviewReason: string | null
}

export interface TenantDirectory {
  insert(row: TenantRow, policy: PolicyRow): Promise<void>
  read(id: string): Promise<TenantRow | null>
  takeRunNumber(id: string, now: number): Promise<number | null>
}

type SqlStatement = {
  bind(...values: unknown[]): SqlStatement
  run(): Promise<unknown>
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
}

export type SqlDatabase = {
  prepare(query: string): SqlStatement
  batch(statements: SqlStatement[]): Promise<unknown>
}

export class MemoryTenantDirectory implements TenantDirectory {
  private readonly rows = new Map<string, TenantRow>()

  async insert(row: TenantRow, policy: PolicyRow): Promise<void> {
    void policy
    this.rows.set(row.id, { ...row })
  }

  async read(id: string): Promise<TenantRow | null> {
    const row = this.rows.get(id)
    return row ? { ...row } : null
  }

  async takeRunNumber(id: string, now: number): Promise<number | null> {
    const row = this.rows.get(id)
    if (!row) return null
    row.runCount += 1
    row.updatedAt = now
    return row.runCount
  }
}

type TenantSql = {
  id: string
  is_eval: number
  expires_at: number
  created_at: number
  updated_at: number
  run_count: number
}

export class D1TenantDirectory implements TenantDirectory {
  private readonly db: SqlDatabase

  constructor(db: SqlDatabase) {
    this.db = db
  }

  async insert(row: TenantRow, policy: PolicyRow): Promise<void> {
    const tenant = this.db
      .prepare(
        'INSERT INTO tenant (id, is_eval, expires_at, created_at, updated_at, run_count) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(row.id, row.isEval ? 1 : 0, row.expiresAt, row.createdAt, row.updatedAt, row.runCount)
    const document = this.db
      .prepare(
        'INSERT INTO policy_document (tenant_id, pdf, status, policy_json, review_reason, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(row.id, policy.pdf, policy.status, policy.policyJson, policy.reviewReason, row.createdAt)
    await this.db.batch([tenant, document])
  }

  async read(id: string): Promise<TenantRow | null> {
    const row = await this.db
      .prepare(
        'SELECT id, is_eval, expires_at, created_at, updated_at, run_count FROM tenant WHERE id = ?',
      )
      .bind(id)
      .first<TenantSql>()
    if (!row) return null
    return toTenant(row)
  }

  async takeRunNumber(id: string, now: number): Promise<number | null> {
    const row = await this.db
      .prepare('UPDATE tenant SET run_count = run_count + 1, updated_at = ? WHERE id = ? RETURNING run_count')
      .bind(now, id)
      .first<{ run_count: number }>()
    return row?.run_count ?? null
  }
}

function toTenant(row: TenantSql): TenantRow {
  return {
    id: row.id,
    isEval: row.is_eval === 1,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    runCount: row.run_count,
  }
}
