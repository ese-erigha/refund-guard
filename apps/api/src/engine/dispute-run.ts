import { DurableObject } from 'cloudflare:workers'
import { D1Commerce, MemoryCommerce, type Commerce, type SqlDatabase } from 'commerce'
import { MODEL_MODE } from 'refund-guard-domain'
import { GatewayModelClient, planLive, readClaimLive, readCommentLive, type GatewayConfig } from './model-client.ts'
import { messageFromRun, type DisputeMessage } from './project-dispute.ts'
import { continueRun, performLaunch, performPost, performRead, performResume, type LaunchInput } from './run-actions.ts'
import type { ResumeInput } from './run-directory.ts'
import type { ActionResult } from './run-summary.ts'
import type { DisputeBody, RunRecord } from './run.ts'

const RUN_TABLE = 'CREATE TABLE IF NOT EXISTS run_state (id INTEGER PRIMARY KEY CHECK (id = 1), body TEXT NOT NULL)'
const OUTBOX_TABLE =
  'CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, body_json TEXT NOT NULL, created_at INTEGER NOT NULL, sent INTEGER NOT NULL)'

type SqlCursor = { toArray(): Record<string, unknown>[] }

type DurableState = {
  storage: {
    sql: { exec(query: string, ...bindings: unknown[]): SqlCursor }
    setAlarm(scheduledTimeMs: number): Promise<void>
  }
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>
}

export class DisputeRun extends DurableObject {
  private readonly state: DurableState
  private readonly commerce: Commerce
  private readonly gateway: GatewayConfig

  constructor(
    ctx: DurableObject['ctx'],
    env: {
      AI_GATEWAY_ACCOUNT_ID?: string
      AI_GATEWAY_ID?: string
      AI_GATEWAY_TOKEN?: string
      OPENROUTER_API_KEY?: string
      AGENT_MODEL_ID?: string
      COMMERCE_DB?: SqlDatabase
    },
  ) {
    super(ctx, env)
    this.commerce = env.COMMERCE_DB ? new D1Commerce(env.COMMERCE_DB) : new MemoryCommerce()
    this.state = ctx as DurableState
    this.gateway = {
      accountId: env.AI_GATEWAY_ACCOUNT_ID ?? '',
      gatewayId: env.AI_GATEWAY_ID ?? '',
      gatewayToken: env.AI_GATEWAY_TOKEN ?? '',
      openRouterKey: env.OPENROUTER_API_KEY ?? '',
      modelId: env.AGENT_MODEL_ID ?? '',
    }
    void this.state.blockConcurrencyWhile(() => this.ensureTable())
  }

  async launch(input: LaunchInput): Promise<ActionResult> {
    await this.ensureTable()
    const client = this.clientFor(input.modelMode, input.budgetSpent)
    const plan = client ? (run: RunRecord) => planLive(run, client) : undefined
    const readClaim = client ? (run: RunRecord) => readClaimLive(run, client) : undefined
    const readComment = client ? (run: RunRecord) => readCommentLive(run, client) : undefined
    return performLaunch(this.slot(input.tenantId), input, plan, client, readClaim, readComment)
  }

  async post(input: { tenantId: string; body: DisputeBody; now: number; modelMode?: string; chaos?: import('./run-actions.ts').ChaosInput; budgetSpent?: boolean }): Promise<ActionResult> {
    await this.ensureTable()
    const accepted = await performPost(this.slot(input.tenantId), input)
    if (accepted.status === 202) await this.state.storage.setAlarm(Date.now())
    return accepted
  }

  async alarm(): Promise<void> {
    await this.ensureTable()
    const run = await this.loadRun()
    if (!run) return
    const client = this.clientFor(run.modelMode, run.budgetSpent)
    const plan = client ? (record: RunRecord) => planLive(record, client) : undefined
    const readClaim = client ? (record: RunRecord) => readClaimLive(record, client) : undefined
    const readComment = client ? (record: RunRecord) => readCommentLive(record, client) : undefined
    try {
      await continueRun(this.slot(run.tenantId), run.disputeId, plan, client, readClaim, readComment)
    } catch (error) {
      console.error(error)
      await this.state.storage.setAlarm(Date.now() + 2_000)
    }
  }

  async read(): Promise<ActionResult> {
    await this.ensureTable()
    const stored = await this.loadRun()
    return performRead(
      {
        commerce: this.commerce,
        load: async () => stored,
        save: async () => undefined,
      },
      stored?.disputeId ?? '',
    )
  }

  async resume(input: ResumeInput): Promise<ActionResult> {
    await this.ensureTable()
    return performResume(this.slot(input.tenantId), input)
  }

  private clientFor(modelMode: string | undefined, budgetSpent: boolean | undefined): GatewayModelClient | undefined {
    if (modelMode !== MODEL_MODE.LIVE || budgetSpent === true) return undefined
    return new GatewayModelClient(this.gateway)
  }

  private slot(tenantId: string) {
    return {
      commerce: this.commerce,
      load: (disputeId: string) => this.loadRunFor(tenantId, disputeId),
      save: (run: RunRecord) => this.saveRun(run),
    }
  }

  private async ensureTable(): Promise<void> {
    this.query(RUN_TABLE)
    this.query(OUTBOX_TABLE)
  }

  private async loadRun(): Promise<RunRecord | null> {
    const rows = this.query('SELECT body FROM run_state WHERE id = 1')
    const body = rows[0]?.body
    if (typeof body !== 'string') return null
    return JSON.parse(body) as RunRecord
  }

  private async loadRunFor(tenantId: string, disputeId: string): Promise<RunRecord | null> {
    const run = await this.loadRun()
    if (!run || run.tenantId !== tenantId || run.disputeId !== disputeId) return null
    return run
  }

  async unsent(): Promise<DisputeMessage[]> {
    await this.ensureTable()
    const rows = this.query('SELECT id, body_json FROM outbox WHERE sent = 0 ORDER BY id')
    return rows.flatMap(readOutbox)
  }

  async markSent(ids: number[]): Promise<void> {
    await this.ensureTable()
    for (const id of ids) this.query('UPDATE outbox SET sent = 1 WHERE id = ?', id)
  }

  private async saveRun(run: RunRecord): Promise<void> {
    const occurredAt = Date.now()
    this.query('INSERT OR REPLACE INTO run_state (id, body) VALUES (1, ?)', JSON.stringify(run))
    this.query('INSERT INTO outbox (body_json, created_at, sent) VALUES (?, ?, 0)', JSON.stringify(messageFromRun(run, 0, occurredAt)), occurredAt)
  }

  private query(sql: string, ...bindings: unknown[]): Record<string, unknown>[] {
    return this.state.storage.sql.exec(sql, ...bindings).toArray()
  }
}

function readOutbox(row: Record<string, unknown>): DisputeMessage[] {
  if (typeof row.body_json !== 'string' || typeof row.id !== 'number') return []
  const message = JSON.parse(row.body_json) as DisputeMessage
  message.outboxId = row.id
  return [message]
}
