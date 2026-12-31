import { DurableObject } from 'cloudflare:workers'
import { SANDBOX_MAX_RUNS } from 'refund-guard-domain'
import { canReserve, MCP_PUBLIC_CALLS_PER_HOUR, retryAfterHour, utcDay, utcHour, type McpLimitDecision } from './spend-guard.ts'

const COUNTER = 'CREATE TABLE IF NOT EXISTS counter (id INTEGER PRIMARY KEY CHECK (id = 1), count INTEGER NOT NULL)'
const BUDGET = 'CREATE TABLE IF NOT EXISTS budget (id INTEGER PRIMARY KEY CHECK (id = 1), day TEXT NOT NULL, spent INTEGER NOT NULL)'
const MCP_HOUR = 'CREATE TABLE IF NOT EXISTS mcp_hour (id INTEGER PRIMARY KEY CHECK (id = 1), hour TEXT NOT NULL, count INTEGER NOT NULL)'

type SqlCursor = { toArray(): Record<string, unknown>[] }

type DurableState = {
  storage: { sql: { exec(query: string, ...bindings: unknown[]): SqlCursor } }
}

export class SpendGuard extends DurableObject {
  private readonly state: DurableState

  constructor(ctx: DurableObject['ctx'], env: unknown) {
    super(ctx, env)
    this.state = ctx
  }

  async takeRun(): Promise<boolean> {
    this.query(COUNTER)
    const rows = this.query('SELECT count FROM counter WHERE id = 1')
    const count = typeof rows[0]?.count === 'number' ? rows[0].count : 0
    if (count >= SANDBOX_MAX_RUNS) return false
    this.query('INSERT INTO counter (id, count) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET count = excluded.count', count + 1)
    return true
  }

  async reserve(now: number, budget: number): Promise<boolean> {
    this.query(BUDGET)
    const day = utcDay(now)
    const rows = this.query('SELECT day, spent FROM budget WHERE id = 1')
    const storedDay = typeof rows[0]?.day === 'string' ? rows[0].day : ''
    const spent = storedDay === day && typeof rows[0]?.spent === 'number' ? rows[0].spent : 0
    if (!canReserve(spent, budget)) return false
    this.query('INSERT INTO budget (id, day, spent) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET day = excluded.day, spent = excluded.spent', day, spent + 1)
    return true
  }

  async takeMcpCall(now: number): Promise<McpLimitDecision> {
    this.query(MCP_HOUR)
    const hour = utcHour(now)
    const rows = this.query('SELECT hour, count FROM mcp_hour WHERE id = 1')
    const storedHour = typeof rows[0]?.hour === 'string' ? rows[0].hour : ''
    const count = storedHour === hour && typeof rows[0]?.count === 'number' ? rows[0].count : 0
    if (count >= MCP_PUBLIC_CALLS_PER_HOUR) return { allowed: false, retryAfterSeconds: retryAfterHour(now) }
    this.query('INSERT INTO mcp_hour (id, hour, count) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET hour = excluded.hour, count = excluded.count', hour, count + 1)
    return { allowed: true }
  }

  private query(sql: string, ...bindings: unknown[]): Record<string, unknown>[] {
    return this.state.storage.sql.exec(sql, ...bindings).toArray()
  }
}
