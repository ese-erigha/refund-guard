import { SANDBOX_MAX_RUNS } from 'refund-guard-domain'

const ESTIMATE_MICROS = 1

export const MCP_PUBLIC_CALLS_PER_HOUR = 30

export type McpLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number }

export type SpendGuard = {
  takeRun(tenantId: string): Promise<boolean>
  reserve(now: number): Promise<boolean>
  takeMcpCall(now: number): Promise<McpLimitDecision>
}

export class MemorySpendGuard implements SpendGuard {
  private readonly runs = new Map<string, number>()
  private readonly budgetMicros: number
  private day = ''
  private spent = 0
  private mcpHour = ''
  private mcpCount = 0

  constructor(budgetMicros: number) {
    this.budgetMicros = budgetMicros
  }

  async takeRun(tenantId: string): Promise<boolean> {
    const next = (this.runs.get(tenantId) ?? 0) + 1
    if (next > SANDBOX_MAX_RUNS) return false
    this.runs.set(tenantId, next)
    return true
  }

  async reserve(now: number): Promise<boolean> {
    const day = utcDay(now)
    if (day !== this.day) {
      this.day = day
      this.spent = 0
    }
    if (this.spent + ESTIMATE_MICROS > this.budgetMicros) return false
    this.spent += ESTIMATE_MICROS
    return true
  }

  async takeMcpCall(now: number): Promise<McpLimitDecision> {
    const hour = utcHour(now)
    if (hour !== this.mcpHour) {
      this.mcpHour = hour
      this.mcpCount = 0
    }
    if (this.mcpCount >= MCP_PUBLIC_CALLS_PER_HOUR) return { allowed: false, retryAfterSeconds: retryAfterHour(now) }
    this.mcpCount += 1
    return { allowed: true }
  }
}

export function canReserve(spent: number, budgetMicros: number): boolean {
  return spent + 1 <= budgetMicros
}

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

export function utcHour(now: number): string {
  return new Date(now).toISOString().slice(0, 13)
}

export function retryAfterHour(now: number): number {
  const next = (Math.floor(now / 3_600_000) + 1) * 3_600_000
  return Math.max(1, Math.ceil((next - now) / 1000))
}

export type SpendNamespace = {
  idFromName(name: string): unknown
  get(id: unknown): {
    takeRun(): Promise<boolean>
    reserve(now: number, budget: number): Promise<boolean>
    takeMcpCall(now: number): Promise<McpLimitDecision>
  }
}

export class DurableSpendClient implements SpendGuard {
  private readonly namespace: SpendNamespace
  private readonly budgetMicros: number

  constructor(namespace: SpendNamespace, budgetMicros: number) {
    this.namespace = namespace
    this.budgetMicros = budgetMicros
  }

  takeRun(tenantId: string): Promise<boolean> {
    return this.namespace.get(this.namespace.idFromName(`runs:${tenantId}`)).takeRun()
  }

  reserve(now: number): Promise<boolean> {
    return this.namespace.get(this.namespace.idFromName('demo-global')).reserve(now, this.budgetMicros)
  }

  takeMcpCall(now: number): Promise<McpLimitDecision> {
    return this.namespace.get(this.namespace.idFromName('demo-global')).takeMcpCall(now)
  }
}
