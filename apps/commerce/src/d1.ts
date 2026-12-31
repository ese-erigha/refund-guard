import { ACTION_TYPE, CHAOS_MODE, READ_TOOL, TOOL_ERROR_CODE } from 'refund-guard-domain'

import { buildScenarios, type Scenario } from './catalog.ts'
import type { Commerce, RefundView } from './commerce.ts'
import type { OrderView, RiskView, ShipmentView, ToolResponse } from './memory.ts'
import { executeRefund, requestHash, type KeyRow, type LedgerRow, type RefundRequest, type RefundStore } from './refund.ts'
import { isShopOrder, shopOrderFromViews, type ShopOrder } from './shop-order.ts'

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

type OrderRow = {
  id: string
  user_id: string
  currency: string
  placed_at: number
  total_minor: number
}

type LineRow = {
  order_id: string
  id: string
  sku: string
  description: string
  quantity: number
  unit_price_minor: number
  tracking_id: string
}

type RefundSumRow = { order_id: string; refunded_minor: number }

type ShipmentRow = {
  tracking_id: string
  order_id: string
  carrier: string
  status: string
  delivered_at: number | null
  damage_reported: number
}

type EventRow = { kind: string; occurred_at: number }

type RiskRow = {
  user_id: string
  account_created_at: number
  returns_last_30_days: number
  risk_tier: string
}

type ChaosRow = { tool: string; mode: string; remaining: number }

type KeySql = { request_hash: string; response_json: string }
type LedgerSql = {
  id: string
  order_id: string
  dispute_id: string
  amount_minor: number
  currency: string
  idempotency_key: string
  created_at: number
}

const CARRIER = 'Demo Post'

export class D1Commerce implements Commerce {
  private readonly db: SqlDatabase

  constructor(db: SqlDatabase) {
    this.db = db
  }

  async seedSandbox(tenantId: string): Promise<void> {
    const existing = await this.db.prepare('SELECT id FROM customer_order WHERE tenant_id = ? LIMIT 1').bind(tenantId).first<{ id: string }>()
    if (existing) return
    const scenarios = buildScenarios()
    const seenUsers = new Set<string>()
    for (const scenario of scenarios) {
      await this.insertScenario(tenantId, scenario, seenUsers)
    }
  }

  async deleteTenant(tenantId: string): Promise<void> {
    const tables = [
      'shipment_event',
      'shipment',
      'order_line',
      'customer_order',
      'user_risk_profile',
      'refund_ledger',
      'replacement',
      'idempotency_key',
      'chaos_rule',
    ]
    for (const table of tables) {
      await this.db.prepare(`DELETE FROM ${table} WHERE tenant_id = ?`).bind(tenantId).run()
    }
  }

  async setChaosRule(tenantId: string, tool: string, mode: string, remaining: number): Promise<void> {
    await this.db
      .prepare(
        'INSERT INTO chaos_rule (tenant_id, tool, mode, remaining) VALUES (?, ?, ?, ?) ON CONFLICT(tenant_id, tool) DO UPDATE SET mode = excluded.mode, remaining = excluded.remaining',
      )
      .bind(tenantId, tool, mode, remaining)
      .run()
  }

  async scenario(tenantId: string, scenarioId: string): Promise<Scenario | null> {
    const seeded = await this.listScenarios(tenantId)
    return seeded.find((item) => item.id === scenarioId) ?? null
  }

  async listScenarios(tenantId: string): Promise<Scenario[]> {
    const row = await this.db.prepare('SELECT id FROM customer_order WHERE tenant_id = ? LIMIT 1').bind(tenantId).first<{ id: string }>()
    if (!row) return []
    return buildScenarios()
  }

  async listOrders(tenantId: string): Promise<OrderView[]> {
    const orders = await this.db
      .prepare('SELECT id, user_id, currency, placed_at, total_minor FROM customer_order WHERE tenant_id = ? ORDER BY placed_at, id')
      .bind(tenantId)
      .all<OrderRow>()
    const lines = await this.db
      .prepare('SELECT order_id, id, sku, description, quantity, unit_price_minor, tracking_id FROM order_line WHERE tenant_id = ?')
      .bind(tenantId)
      .all<LineRow>()
    const refunds = await this.db
      .prepare('SELECT order_id, SUM(amount_minor) AS refunded_minor FROM refund_ledger WHERE tenant_id = ? GROUP BY order_id')
      .bind(tenantId)
      .all<RefundSumRow>()
    return orders.results.map((order) => orderView(order, lines.results, refunds.results))
  }

  async listShopOrders(tenantId: string): Promise<ShopOrder[]> {
    const orders = (await this.listOrders(tenantId)).filter((order) => isShopOrder(order.orderId))
    const shopOrders: ShopOrder[] = []
    for (const order of orders) {
      shopOrders.push(await this.shopOrder(tenantId, order))
    }
    return shopOrders
  }

  async getShopOrder(tenantId: string, orderId: string): Promise<ShopOrder | null> {
    if (!isShopOrder(orderId)) return null
    const orders = await this.listOrders(tenantId)
    const order = orders.find((item) => item.orderId === orderId)
    if (!order) return null
    return this.shopOrder(tenantId, order)
  }

  async getOrder(tenantId: string, orderId: string): Promise<ToolResponse<OrderView>> {
    const blocked = await this.takeChaos(tenantId, READ_TOOL.GET_ORDER)
    if (blocked) return blocked as ToolResponse<OrderView>
    const orders = await this.listOrders(tenantId)
    const order = orders.find((item) => item.orderId === orderId)
    if (!order) return missing('The order was not found.')
    return { ok: true, data: order }
  }

  async getShipment(tenantId: string, trackingId: string): Promise<ToolResponse<ShipmentView>> {
    const blocked = await this.takeChaos(tenantId, READ_TOOL.GET_SHIPMENT_TRACKING)
    if (blocked) return blocked as ToolResponse<ShipmentView>
    const shipment = await this.db
      .prepare('SELECT tracking_id, order_id, carrier, status, delivered_at, damage_reported FROM shipment WHERE tenant_id = ? AND tracking_id = ?')
      .bind(tenantId, trackingId)
      .first<ShipmentRow>()
    if (!shipment) return missing('The shipment was not found.')
    const events = await this.db
      .prepare('SELECT kind, occurred_at FROM shipment_event WHERE tenant_id = ? AND tracking_id = ? ORDER BY seq')
      .bind(tenantId, trackingId)
      .all<EventRow>()
    return {
      ok: true,
      data: {
        trackingId: shipment.tracking_id,
        orderId: shipment.order_id,
        carrier: shipment.carrier,
        status: shipment.status,
        deliveredAt: shipment.delivered_at,
        damageReported: shipment.damage_reported === 1,
        events: events.results.map((event) => ({ kind: event.kind, occurredAt: event.occurred_at })),
      },
    }
  }

  async getRisk(tenantId: string, userId: string): Promise<ToolResponse<RiskView>> {
    const blocked = await this.takeChaos(tenantId, READ_TOOL.GET_USER_RISK_PROFILE)
    if (blocked) return blocked as ToolResponse<RiskView>
    const risk = await this.db
      .prepare('SELECT user_id, account_created_at, returns_last_30_days, risk_tier FROM user_risk_profile WHERE tenant_id = ? AND user_id = ?')
      .bind(tenantId, userId)
      .first<RiskRow>()
    if (!risk) return missing('The customer was not found.')
    return {
      ok: true,
      data: {
        userId: risk.user_id,
        accountCreatedAt: risk.account_created_at,
        returnsLast30Days: risk.returns_last_30_days,
        riskTier: risk.risk_tier,
      },
    }
  }

  async refund(input: RefundRequest): Promise<ToolResponse<RefundView>> {
    const blocked = await this.takeChaos(input.tenantId, 'execute_refund')
    if (blocked) return blocked as ToolResponse<RefundView>
    const order = await this.getOrder(input.tenantId, input.orderId)
    if (!order.ok) return order
    const store = await this.refundStore(input.tenantId, order.data.totalMinor - order.data.refundedMinor)
    const result = executeRefund(store, input)
    if (!result.ok) return result
    if (result.replayed) return { ok: true, data: result.data, replayed: true }
    try {
      await this.writeRefund(input, result.data)
    } catch {
      const again = await this.refundStore(input.tenantId, order.data.totalMinor - order.data.refundedMinor)
      const replay = executeRefund(again, input)
      if (replay.ok) return { ok: true, data: replay.data, replayed: true }
      return replay
    }
    return { ok: true, data: result.data, replayed: false }
  }

  private async shopOrder(tenantId: string, order: OrderView): Promise<ShopOrder> {
    const shipments: ShipmentView[] = []
    for (const line of order.lines) {
      const shipment = await this.readShipment(tenantId, line.trackingId)
      if (shipment) shipments.push(shipment)
    }
    return shopOrderFromViews(order, shipments)
  }

  private async readShipment(tenantId: string, trackingId: string): Promise<ShipmentView | null> {
    const shipment = await this.db
      .prepare('SELECT tracking_id, order_id, carrier, status, delivered_at, damage_reported FROM shipment WHERE tenant_id = ? AND tracking_id = ?')
      .bind(tenantId, trackingId)
      .first<ShipmentRow>()
    if (!shipment) return null
    const events = await this.db
      .prepare('SELECT kind, occurred_at FROM shipment_event WHERE tenant_id = ? AND tracking_id = ? ORDER BY seq')
      .bind(tenantId, trackingId)
      .all<EventRow>()
    return {
      trackingId: shipment.tracking_id,
      orderId: shipment.order_id,
      carrier: shipment.carrier,
      status: shipment.status,
      deliveredAt: shipment.delivered_at,
      damageReported: shipment.damage_reported === 1,
      events: events.results.map((event) => ({ kind: event.kind, occurredAt: event.occurred_at })),
    }
  }

  private async insertScenario(tenantId: string, scenario: Scenario, seenUsers: Set<string>): Promise<void> {
    const totalMinor = scenario.lines.reduce((sum, line) => sum + line.quantity * line.unitPriceMinor, 0)
    await this.db
      .prepare('INSERT INTO customer_order (tenant_id, id, user_id, currency, total_minor, placed_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(tenantId, scenario.orderId, scenario.userId, scenario.currency, totalMinor, scenario.placedAt)
      .run()
    for (const line of scenario.lines) {
      await this.db
        .prepare(
          'INSERT INTO order_line (tenant_id, order_id, id, sku, description, quantity, unit_price_minor, tracking_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(tenantId, scenario.orderId, line.id, line.sku, line.description, line.quantity, line.unitPriceMinor, line.trackingId)
        .run()
    }
    for (const shipment of scenario.shipments) {
      await this.db
        .prepare(
          'INSERT INTO shipment (tenant_id, tracking_id, order_id, carrier, status, delivered_at, damage_reported) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(tenantId, shipment.trackingId, scenario.orderId, CARRIER, shipment.status, shipment.deliveredAt, shipment.damageReported ? 1 : 0)
        .run()
      let seq = 1
      for (const event of shipment.events) {
        await this.db
          .prepare('INSERT INTO shipment_event (tenant_id, tracking_id, seq, kind, occurred_at, detail) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(tenantId, shipment.trackingId, seq, event.kind, event.occurredAt, event.detail)
          .run()
        seq += 1
      }
    }
    if (seenUsers.has(scenario.userId)) return
    seenUsers.add(scenario.userId)
    await this.db
      .prepare(
        'INSERT INTO user_risk_profile (tenant_id, user_id, account_created_at, returns_last_30_days, risk_tier) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(tenantId, scenario.userId, scenario.accountCreatedAt, scenario.returnsLast30Days, scenario.riskTier)
      .run()
  }

  private async refundStore(tenantId: string, refundableMinor: number): Promise<RefundStore> {
    const keys = new Map<string, KeyRow>()
    const disputes = new Map<string, LedgerRow>()
    const keyRows = await this.db
      .prepare('SELECT key, request_hash, response_json FROM idempotency_key WHERE tenant_id = ?')
      .bind(tenantId)
      .all<KeySql & { key: string }>()
    for (const row of keyRows.results) {
      keys.set(row.key, { tenantId, key: row.key, requestHash: row.request_hash, response: JSON.parse(row.response_json) as RefundView })
    }
    const ledgerRows = await this.db
      .prepare('SELECT id, order_id, dispute_id, amount_minor, currency, idempotency_key, created_at FROM refund_ledger WHERE tenant_id = ?')
      .bind(tenantId)
      .all<LedgerSql>()
    for (const row of ledgerRows.results) {
      disputes.set(row.dispute_id, {
        tenantId,
        orderId: row.order_id,
        disputeId: row.dispute_id,
        refundId: row.id,
        amountMinor: row.amount_minor,
        currency: row.currency,
        idempotencyKey: row.idempotency_key,
        createdAt: row.created_at,
      })
    }
    return {
      readKey: (_tenantId, key) => keys.get(key) ?? null,
      readDispute: (_tenantId, disputeId) => disputes.get(disputeId) ?? null,
      refundableMinor: () => refundableMinor,
      insert: () => 'ok',
    }
  }

  private async writeRefund(input: RefundRequest, receipt: RefundView): Promise<void> {
    const hash = requestHash(input)
    const ledger = this.db
      .prepare(
        'INSERT INTO refund_ledger (tenant_id, id, order_id, dispute_id, amount_minor, currency, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(input.tenantId, receipt.refundId, input.orderId, input.disputeId, receipt.amountMinor, receipt.currency, receipt.idempotencyKey, receipt.createdAt)
    const key = this.db
      .prepare('INSERT INTO idempotency_key (tenant_id, key, action_type, request_hash, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(input.tenantId, receipt.idempotencyKey, ACTION_TYPE.REFUND, hash, JSON.stringify(receipt), receipt.createdAt)
    await this.db.batch([ledger, key])
  }

  private async takeChaos(tenantId: string, tool: string): Promise<ToolResponse<never> | { ok: true; data: { drifted: true } } | null> {
    const rule = await this.db
      .prepare('SELECT tool, mode, remaining FROM chaos_rule WHERE tenant_id = ? AND tool = ?')
      .bind(tenantId, tool)
      .first<ChaosRow>()
    if (!rule || rule.remaining <= 0) return null
    await this.db
      .prepare('UPDATE chaos_rule SET remaining = remaining - 1 WHERE tenant_id = ? AND tool = ?')
      .bind(tenantId, tool)
      .run()
    if (rule.mode === CHAOS_MODE.TIMEOUT) return fail(TOOL_ERROR_CODE.TIMEOUT, true, 'The tool timed out.')
    if (rule.mode === CHAOS_MODE.ERROR_500) return fail(TOOL_ERROR_CODE.UPSTREAM_ERROR, true, 'The shop returned an error.')
    if (rule.mode === CHAOS_MODE.ERROR_429) return fail(TOOL_ERROR_CODE.RATE_LIMITED, true, 'The shop is busy.')
    if (rule.mode === CHAOS_MODE.SCHEMA_DRIFT) {
      const drift = { drifted: true as const }
      return { ok: true, data: drift }
    }
    return null
  }
}

function orderView(order: OrderRow, lines: LineRow[], refunds: RefundSumRow[]): OrderView {
  const refunded = refunds.find((row) => row.order_id === order.id)
  return {
    orderId: order.id,
    userId: order.user_id,
    currency: order.currency,
    placedAt: order.placed_at,
    totalMinor: order.total_minor,
    refundedMinor: refunded?.refunded_minor ?? 0,
    lines: lines
      .filter((line) => line.order_id === order.id)
      .map((line) => ({
        lineId: line.id,
        sku: line.sku,
        description: line.description,
        quantity: line.quantity,
        unitPriceMinor: line.unit_price_minor,
        trackingId: line.tracking_id,
      })),
  }
}

function missing(message: string): ToolResponse<never> {
  return fail(TOOL_ERROR_CODE.NOT_FOUND, false, message)
}

function fail(code: string, retryable: boolean, message: string): ToolResponse<never> {
  return { ok: false, error: { code, retryable, message } }
}
