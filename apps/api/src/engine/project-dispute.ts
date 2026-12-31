import { RUN_STATUS } from 'refund-guard-domain'
import type { SqlDatabase } from './tenant-directory.ts'
import type { RunRecord } from './run.ts'

export const LIST_LIMIT = {
  DEFAULT: 50,
  MAX: 100,
} as const

const STUCK_AFTER_MS = 15 * 60 * 1000

export type DisputeMessage = {
  id: string
  outboxId: number
  tenantId: string
  disputeId: string
  version: number
  occurredAt: number
  summary: {
    status: string
    outcome: string | null
    failureReason: string | null
    policyDecision: string | null
    policyReasons: string[]
    amountMinor: number | null
    currency: string | null
    riskTier: string | null
    stepCount: number
    customerMessage: string
    claimJson: string | null
  }
}

export type ListedDispute = {
  disputeId: string
  status: string
  version: number
  outcome: string | null
  policyDecision: string | null
  policyReasons: string[]
  amountMinor: number | null
  currency: string | null
  createdAt: number
  updatedAt: number
}

export function messageFromRun(run: RunRecord, outboxId: number, occurredAt: number): DisputeMessage {
  return {
    id: `${run.tenantId}:${run.disputeId}:${run.version}`,
    outboxId,
    tenantId: run.tenantId,
    disputeId: run.disputeId,
    version: run.version,
    occurredAt,
    summary: {
      status: run.status,
      outcome: run.outcome,
      failureReason: run.failureReason,
      policyDecision: run.policyDecision,
      policyReasons: run.policyReasons,
      amountMinor: run.amountMinor,
      currency: run.currency,
      riskTier: run.riskTier,
      stepCount: run.steps.length,
      customerMessage: run.input.customerMessage,
      claimJson: run.input.claim ? JSON.stringify(run.input.claim) : null,
    },
  }
}

export function applyVersion(current: number | null, next: number): boolean {
  return current === null || next > current
}

type Stored = ListedDispute & { tenantId: string }

export class MemoryDisputeIndex {
  private readonly rows = new Map<string, Stored & { version: number }>()

  project(message: DisputeMessage): void {
    const key = `${message.tenantId}:${message.disputeId}`
    const current = this.rows.get(key)
    if (!applyVersion(current?.version ?? null, message.version)) return
    const row: Stored = {
      tenantId: message.tenantId,
      disputeId: message.disputeId,
      status: message.summary.status,
      version: message.version,
      outcome: message.summary.outcome,
      policyDecision: message.summary.policyDecision,
      policyReasons: message.summary.policyReasons,
      amountMinor: message.summary.amountMinor,
      currency: message.summary.currency,
      createdAt: current?.createdAt ?? message.occurredAt,
      updatedAt: message.occurredAt,
    }
    this.rows.set(key, row)
  }

  list(tenantId: string, status: string | null): ListedDispute[] {
    const rows = [...this.rows.values()].filter((row) => row.tenantId === tenantId)
    const filtered = status === null ? rows : rows.filter((row) => row.status === status)
    filtered.sort((left, right) => left.updatedAt - right.updatedAt || left.disputeId.localeCompare(right.disputeId))
    return filtered.map(toListed)
  }
}

export async function projectDispute(db: SqlDatabase, message: DisputeMessage): Promise<void> {
  const awaiting = message.summary.status === RUN_STATUS.AWAITING_APPROVAL ? message.occurredAt : null
  await db
    .prepare(
      `INSERT INTO dispute_index (
        tenant_id, dispute_id, status, outcome, failure_reason, policy_decision, policy_reasons,
        amount_minor, currency, risk_tier, step_count, version, awaiting_since, created_at, updated_at,
        customer_message, claim_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (tenant_id, dispute_id) DO UPDATE SET
        status = excluded.status,
        outcome = excluded.outcome,
        failure_reason = excluded.failure_reason,
        policy_decision = excluded.policy_decision,
        policy_reasons = excluded.policy_reasons,
        amount_minor = excluded.amount_minor,
        currency = excluded.currency,
        risk_tier = excluded.risk_tier,
        step_count = excluded.step_count,
        version = excluded.version,
        awaiting_since = excluded.awaiting_since,
        updated_at = excluded.updated_at
      WHERE excluded.version > dispute_index.version`,
    )
    .bind(
      message.tenantId,
      message.disputeId,
      message.summary.status,
      message.summary.outcome,
      message.summary.failureReason,
      message.summary.policyDecision,
      JSON.stringify(message.summary.policyReasons),
      message.summary.amountMinor,
      message.summary.currency,
      message.summary.riskTier,
      message.summary.stepCount,
      message.version,
      awaiting,
      message.occurredAt,
      message.occurredAt,
      message.summary.customerMessage,
      message.summary.claimJson,
    )
    .run()
}

type IndexSql = {
  dispute_id: string
  status: string
  version: number
  outcome: string | null
  policy_decision: string | null
  policy_reasons: string | null
  amount_minor: number | null
  currency: string | null
  created_at: number
  updated_at: number
}

export async function listDisputes(
  db: SqlDatabase,
  tenantId: string,
  status: string | null,
  cursor: { updatedAt: number; disputeId: string } | null,
  limit: number,
): Promise<ListedDispute[]> {
  const statement = db
    .prepare(
      `SELECT dispute_id, status, version, outcome, policy_decision, policy_reasons,
              amount_minor, currency, created_at, updated_at
       FROM dispute_index
       WHERE tenant_id = ?
         AND (? IS NULL OR status = ?)
         AND (
           ? IS NULL
           OR updated_at > ?
           OR (updated_at = ? AND dispute_id > ?)
         )
       ORDER BY updated_at, dispute_id
       LIMIT ?`,
    )
    .bind(
      tenantId,
      status,
      status,
      cursor?.updatedAt ?? null,
      cursor?.updatedAt ?? null,
      cursor?.updatedAt ?? null,
      cursor?.disputeId ?? null,
      limit,
    )
  const rows = await statement.all<IndexSql>()
  return rows.results.map(fromSql)
}

export function stuckDisputeIds(rows: { status: string; updatedAt: number; disputeId: string }[], now: number): string[] {
  return rows.filter((row) => row.status === RUN_STATUS.RUNNING && now - row.updatedAt > STUCK_AFTER_MS).map((row) => row.disputeId)
}

function toListed(row: Stored): ListedDispute {
  return {
    disputeId: row.disputeId,
    status: row.status,
    version: row.version,
    outcome: row.outcome,
    policyDecision: row.policyDecision,
    policyReasons: row.policyReasons,
    amountMinor: row.amountMinor,
    currency: row.currency,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function fromSql(row: IndexSql): ListedDispute {
  return {
    disputeId: row.dispute_id,
    status: row.status,
    version: row.version,
    outcome: row.outcome,
    policyDecision: row.policy_decision,
    policyReasons: parseReasons(row.policy_reasons),
    amountMinor: row.amount_minor,
    currency: row.currency,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function parseReasons(value: string | null): string[] {
  if (value === null) return []
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed)) return []
  return parsed.filter((item) => typeof item === 'string')
}
