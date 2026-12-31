import { SHIPMENT_EVENT } from 'refund-guard-domain'

import { SHOP_ORDER, type Scenario } from './catalog.ts'
import type { OrderView, ShipmentView } from './memory.ts'

export type ShopLine = {
  lineId: string
  sku: string
  description: string
  quantity: number
  unitPriceMinor: number
  trackingId: string
  boxStatus: string
  deliveredAt: number | null
  damageReported: boolean
  hasCarrierException: boolean
}

export type ShopOrder = {
  orderId: string
  userId: string
  currency: string
  placedAt: number
  totalMinor: number
  refundedMinor: number
  crashAfterCommit: boolean
  lines: ShopLine[]
}

const SHOP_ORDER_IDS = new Set<string>(Object.values(SHOP_ORDER))

export function isShopOrder(orderId: string): boolean {
  return SHOP_ORDER_IDS.has(orderId)
}

export function shopOrderFromScenario(scenario: Scenario, refundedMinor: number): ShopOrder {
  return {
    orderId: scenario.orderId,
    userId: scenario.userId,
    currency: scenario.currency,
    placedAt: scenario.placedAt,
    totalMinor: scenario.lines.reduce((sum, line) => sum + line.quantity * line.unitPriceMinor, 0),
    refundedMinor,
    crashAfterCommit: scenario.orderId === SHOP_ORDER.CRASH,
    lines: scenario.lines.map((line) => {
      const shipment = scenario.shipments.find((item) => item.trackingId === line.trackingId)
      return {
        lineId: line.id,
        sku: line.sku,
        description: line.description,
        quantity: line.quantity,
        unitPriceMinor: line.unitPriceMinor,
        trackingId: line.trackingId,
        boxStatus: shipment?.status ?? '',
        deliveredAt: shipment?.deliveredAt ?? null,
        damageReported: shipment?.damageReported ?? false,
        hasCarrierException: shipment?.events.some((event) => event.kind === SHIPMENT_EVENT.EXCEPTION) ?? false,
      }
    }),
  }
}

export function shopOrderFromViews(order: OrderView, shipments: ShipmentView[]): ShopOrder {
  return {
    orderId: order.orderId,
    userId: order.userId,
    currency: order.currency,
    placedAt: order.placedAt,
    totalMinor: order.totalMinor,
    refundedMinor: order.refundedMinor,
    crashAfterCommit: order.orderId === SHOP_ORDER.CRASH,
    lines: order.lines.map((line) => {
      const shipment = shipments.find((item) => item.trackingId === line.trackingId)
      return {
        lineId: line.lineId,
        sku: line.sku,
        description: line.description,
        quantity: line.quantity,
        unitPriceMinor: line.unitPriceMinor,
        trackingId: line.trackingId,
        boxStatus: shipment?.status ?? '',
        deliveredAt: shipment?.deliveredAt ?? null,
        damageReported: shipment?.damageReported ?? false,
        hasCarrierException: shipment?.events.some((event) => event.kind === SHIPMENT_EVENT.EXCEPTION) ?? false,
      }
    }),
  }
}
