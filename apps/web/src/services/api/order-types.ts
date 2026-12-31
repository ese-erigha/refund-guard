import type { ShipmentStatus } from 'refund-guard-domain'

export type ShopLine = {
  lineId: string
  sku: string
  description: string
  quantity: number
  unitPriceMinor: number
  trackingId: string
  boxStatus: ShipmentStatus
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

export type ShopOrderList = {
  orders: ShopOrder[]
}
