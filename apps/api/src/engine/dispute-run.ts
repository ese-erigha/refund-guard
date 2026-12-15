import { DurableObject } from 'cloudflare:workers'
import { MemoryCommerce } from 'commerce'
import { performLaunch, performPost, performRead, performResume, type LaunchInput } from './run-actions.ts'
import type { ResumeInput } from './run-directory.ts'
import type { ActionResult } from './run-summary.ts'
import type { DisputeBody, RunRecord } from './run.ts'

const RUN_TABLE = 'CREATE TABLE IF NOT EXISTS run_state (id INTEGER PRIMARY KEY CHECK (id = 1), body TEXT NOT NULL)'

type SqlCursor = { toArray(): Record<string, unknown>[] }

type DurableState = {
  storage: { sql: { exec(query: string, ...bindings: unknown[]): SqlCursor } }
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>
}

export class DisputeRun extends DurableObject {
  private readonly state: DurableState
  private readonly commerce = new MemoryCommerce()

  constructor(ctx: DurableObject['ctx'], env: unknown) {
    super(ctx, env)
    this.state = ctx
    void this.state.blockConcurrencyWhile(() => this.ensureTable())
  }

  async launch(input: LaunchInput): Promise<ActionResult> {
    await this.ensureTable()
    return performLaunch(this.slot(input.tenantId), input)
  }

  async post(input: { tenantId: string; body: DisputeBody; now: number }): Promise<ActionResult> {
    await this.ensureTable()
    return performPost(this.slot(input.tenantId), input)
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

  private slot(tenantId: string) {
    return {
      commerce: this.commerce,
      load: (disputeId: string) => this.loadRunFor(tenantId, disputeId),
      save: (run: RunRecord) => this.saveRun(run),
    }
  }

  private async ensureTable(): Promise<void> {
    this.query(RUN_TABLE)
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

  private async saveRun(run: RunRecord): Promise<void> {
    this.query('INSERT OR REPLACE INTO run_state (id, body) VALUES (1, ?)', JSON.stringify(run))
  }

  private query(sql: string, ...bindings: unknown[]): Record<string, unknown>[] {
    return this.state.storage.sql.exec(sql, ...bindings).toArray()
  }
}
