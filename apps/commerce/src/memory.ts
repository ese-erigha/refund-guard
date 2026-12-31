import { CHAOS_MODE, READ_TOOL, SHIPMENT_EVENT, SHIPMENT_STATUS, TOOL_ERROR_CODE } from 'refund-guard-domain'
import { buildScenarios, type Scenario } from './catalog.ts'

export { STALE_REFERENCE_NOW, buildScenarios, SHOP_ORDER } from './catalog.ts'
export type { Commerce } from './commerce.ts'
export { D1Commerce, type SqlDatabase } from './d1.ts'
export type { ShopLine, ShopOrder } from './shop-order.ts'
import type { Commerce } from './commerce.ts'
import { createMemoryStore } from './memory-store.ts'
import { executeRefund, type RefundRequest } from './refund.ts'
import { isShopOrder, shopOrderFromScenario, type ShopOrder } from './shop-order.ts'

export type OrderView = {
  orderId: string
  userId: string
  currency: string
  placedAt: number
  totalMinor: number
  refundedMinor: number
  lines: {
    lineId: string
    sku: string
    description: string
    quantity: number
    unitPriceMinor: number
    trackingId: string
  }[]
}

export type ShipmentView = {
  trackingId: string
  orderId: string
  carrier: string
  status: string
  deliveredAt: number | null
  damageReported: boolean
  events: { kind: string; occurredAt: number }[]
}

export type RiskView = {
  userId: string
  accountCreatedAt: number
  returnsLast30Days: number
  riskTier: string
}

type ToolOk<T> = { ok: true; data: T; replayed?: boolean }
type ToolFail = { ok: false; error: { code: string; retryable: boolean; message: string } }
export type ToolResponse<T> = ToolOk<T> | ToolFail

type Chaos = { tool: string; mode: string; remaining: number }

export class MemoryCommerce implements Commerce {
  private readonly scenarios = new Map<string, Scenario[]>()
  private readonly ledgers = new Map<string, ReturnType<typeof createMemoryStore>>()
  private readonly chaos = new Map<string, Chaos>()

  async seedSandbox(tenantId: string): Promise<void> {
    this.scenarios.set(tenantId, buildScenarios())
    this.ledgers.set(tenantId, createMemoryStore(0))
  }

  async deleteTenant(tenantId: string): Promise<void> {
    this.scenarios.delete(tenantId)
    this.ledgers.delete(tenantId)
  }

  async setChaosRule(tenantId: string, tool: string, mode: string, remaining: number): Promise<void> {
    this.chaos.set(`${tenantId}:${tool}`, { tool, mode, remaining })
  }

  async scenario(tenantId: string, scenarioId: string): Promise<Scenario | null> {
    return this.scenarios.get(tenantId)?.find((item) => item.id === scenarioId) ?? null
  }

  async listScenarios(tenantId: string): Promise<Scenario[]> {
    return this.scenarios.get(tenantId) ?? []
  }

  async listOrders(tenantId: string): Promise<OrderView[]> {
    const scenarios = this.scenarios.get(tenantId) ?? []
    return scenarios.map((scenario) => this.orderView(tenantId, scenario))
  }

  async listShopOrders(tenantId: string): Promise<ShopOrder[]> {
    const scenarios = this.scenarios.get(tenantId) ?? []
    return scenarios.filter((scenario) => isShopOrder(scenario.orderId)).map((scenario) => shopOrderFromScenario(scenario, this.refunded(tenantId, scenario.orderId)))
  }

  async getShopOrder(tenantId: string, orderId: string): Promise<ShopOrder | null> {
    if (!isShopOrder(orderId)) return null
    const scenario = this.findOrder(tenantId, orderId)
    if (!scenario) return null
    return shopOrderFromScenario(scenario, this.refunded(tenantId, orderId))
  }

  async getOrder(tenantId: string, orderId: string): Promise<ToolResponse<OrderView>> {
    const blocked = this.takeChaos(tenantId, READ_TOOL.GET_ORDER)
    if (blocked) return blocked as ToolResponse<OrderView>
    const scenario = this.findOrder(tenantId, orderId)
    if (!scenario) return missing('The order was not found.')
    return { ok: true, data: this.orderView(tenantId, scenario) }
  }

  async getShipment(tenantId: string, trackingId: string): Promise<ToolResponse<ShipmentView>> {
    const blocked = this.takeChaos(tenantId, READ_TOOL.GET_SHIPMENT_TRACKING)
    if (blocked) return blocked as ToolResponse<ShipmentView>
    const scenario = this.findBox(tenantId, trackingId)
    const shipment = scenario?.shipments.find((item) => item.trackingId === trackingId)
    if (!scenario || !shipment) return missing('The shipment was not found.')
    return {
      ok: true,
      data: {
        trackingId,
        orderId: scenario.orderId,
        carrier: 'Demo Post',
        status: shipment.status,
        deliveredAt: shipment.deliveredAt,
        damageReported: shipment.damageReported,
        events: shipment.events.map((event) => ({ kind: event.kind, occurredAt: event.occurredAt })),
      },
    }
  }

  async getRisk(tenantId: string, userId: string): Promise<ToolResponse<RiskView>> {
    const blocked = this.takeChaos(tenantId, READ_TOOL.GET_USER_RISK_PROFILE)
    if (blocked) return blocked as ToolResponse<RiskView>
    const scenario = this.scenarios.get(tenantId)?.find((item) => item.userId === userId)
    if (!scenario) return missing('The customer was not found.')
    return {
      ok: true,
      data: {
        userId,
        accountCreatedAt: scenario.accountCreatedAt,
        returnsLast30Days: scenario.returnsLast30Days,
        riskTier: scenario.riskTier,
      },
    }
  }

  async refund(input: RefundRequest): Promise<ToolResponse<{ refundId: string; amountMinor: number; currency: string; idempotencyKey: string; createdAt: number }>> {
    const blocked = this.takeChaos(input.tenantId, 'execute_refund')
    if (blocked) return blocked as ToolResponse<{ refundId: string; amountMinor: number; currency: string; idempotencyKey: string; createdAt: number }>
    const order = this.findOrder(input.tenantId, input.orderId)
    if (!order) return missing('The order was not found.')
    const ledger = this.ledger(input.tenantId)
    const refundable = total(order) - this.refunded(input.tenantId, input.orderId)
    const store = {
      readKey: ledger.readKey,
      readDispute: ledger.readDispute,
      refundableMinor: () => refundable,
      insert: ledger.insert,
    }
    const result = executeRefund(store, input)
    if (!result.ok) return result
    return { ok: true, data: result.data, replayed: result.replayed }
  }

  private orderView(tenantId: string, scenario: Scenario): OrderView {
    return {
      orderId: scenario.orderId,
      userId: scenario.userId,
      currency: scenario.currency,
      placedAt: scenario.placedAt,
      totalMinor: total(scenario),
      refundedMinor: this.refunded(tenantId, scenario.orderId),
      lines: scenario.lines.map((item) => ({
        lineId: item.id,
        sku: item.sku,
        description: item.description,
        quantity: item.quantity,
        unitPriceMinor: item.unitPriceMinor,
        trackingId: item.trackingId,
      })),
    }
  }

  private ledger(tenantId: string): ReturnType<typeof createMemoryStore> {
    const existing = this.ledgers.get(tenantId)
    if (existing) return existing
    const created = createMemoryStore(0)
    this.ledgers.set(tenantId, created)
    return created
  }

  private refunded(tenantId: string, orderId: string): number {
    return this.ledger(tenantId).ledger.filter((row) => row.orderId === orderId).reduce((sum, row) => sum + row.amountMinor, 0)
  }

  private findOrder(tenantId: string, orderId: string): Scenario | undefined {
    return this.scenarios.get(tenantId)?.find((item) => item.orderId === orderId)
  }

  private findBox(tenantId: string, trackingId: string): Scenario | undefined {
    return this.scenarios.get(tenantId)?.find((item) => item.shipments.some((shipment) => shipment.trackingId === trackingId))
  }

  private takeChaos(tenantId: string, tool: string): ToolFail | { ok: true; data: { drifted: true } } | null {
    const key = `${tenantId}:${tool}`
    const rule = this.chaos.get(key)
    if (!rule || rule.remaining <= 0) return null
    rule.remaining -= 1
    if (rule.mode === CHAOS_MODE.TIMEOUT) return fail(TOOL_ERROR_CODE.TIMEOUT, true, 'The tool timed out.')
    if (rule.mode === CHAOS_MODE.ERROR_500) return fail(TOOL_ERROR_CODE.UPSTREAM_ERROR, true, 'The shop returned an error.')
    if (rule.mode === CHAOS_MODE.ERROR_429) return fail(TOOL_ERROR_CODE.RATE_LIMITED, true, 'The shop is busy.')
    if (rule.mode === CHAOS_MODE.SCHEMA_DRIFT) {
      const drift = { drifted: true as const }
      const result = { ok: true as const, data: drift }
      return result
    }
    return null
  }
}

function total(scenario: Scenario): number {
  return scenario.lines.reduce((sum, item) => sum + item.quantity * item.unitPriceMinor, 0)
}

function missing(message: string): ToolFail {
  return fail(TOOL_ERROR_CODE.NOT_FOUND, false, message)
}

function fail(code: string, retryable: boolean, message: string): ToolFail {
  return { ok: false, error: { code, retryable, message } }
}

export function carrierException(events: { kind: string }[]): boolean {
  return events.some((event) => event.kind === SHIPMENT_EVENT.EXCEPTION)
}

export function lostStatus(): string {
  return SHIPMENT_STATUS.LOST
}
