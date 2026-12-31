import type { Scenario } from './catalog.ts'
import type { OrderView, RiskView, ShipmentView, ToolResponse } from './memory.ts'
import type { RefundRequest } from './refund.ts'
import type { ShopOrder } from './shop-order.ts'

export type RefundView = {
  refundId: string
  amountMinor: number
  currency: string
  idempotencyKey: string
  createdAt: number
}

export type Commerce = {
  seedSandbox(tenantId: string): Promise<void>
  deleteTenant(tenantId: string): Promise<void>
  setChaosRule(tenantId: string, tool: string, mode: string, remaining: number): Promise<void>
  scenario(tenantId: string, scenarioId: string): Promise<Scenario | null>
  listScenarios(tenantId: string): Promise<Scenario[]>
  listOrders(tenantId: string): Promise<OrderView[]>
  listShopOrders(tenantId: string): Promise<ShopOrder[]>
  getShopOrder(tenantId: string, orderId: string): Promise<ShopOrder | null>
  getOrder(tenantId: string, orderId: string): Promise<ToolResponse<OrderView>>
  getShipment(tenantId: string, trackingId: string): Promise<ToolResponse<ShipmentView>>
  getRisk(tenantId: string, userId: string): Promise<ToolResponse<RiskView>>
  refund(input: RefundRequest): Promise<ToolResponse<RefundView>>
}
