import { SANDBOX_MAX_RUNS } from 'refund-guard-domain'

const ESTIMATE_MICROS = 1

export type SpendGuard = {
  takeRun(tenantId: string): Promise<boolean>
  reserve(now: number): Promise<boolean>
}

export class MemorySpendGuard implements SpendGuard {
  private readonly runs = new Map<string, number>()
  private readonly budgetMicros: number
  private day = ''
  private spent = 0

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
}

export function canReserve(spent: number, budgetMicros: number): boolean {
  return spent + 1 <= budgetMicros
}

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

export type SpendNamespace = {
  idFromName(name: string): unknown
  get(id: unknown): { takeRun(): Promise<boolean>; reserve(now: number, budget: number): Promise<boolean> }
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
}
