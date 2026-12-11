import { RISK_TIER, SHIPMENT_STATUS, type RiskTier, type ShipmentStatus } from 'refund-guard-domain'

export const ORDER_ID = {
  MUG: 'order-mug',
  LAMP: 'order-lamp',
  TWO_BOX: 'order-two-box',
  CUPS: 'order-two-cups',
  STALE: 'order-stale',
  CRASH: 'order-crash',
  BUDGET: 'order-budget',
} as const

const PLACED_AT = 1_700_000_000_000
const DELIVERED_AT = PLACED_AT + 86_400_000

export type CatalogLine = {
  lineId: string
  sku: string
  description: string
  quantity: number
  unitPriceMinor: number
  trackingId: string
  carrier: string
  boxStatus: ShipmentStatus
  deliveredAt: number | null
  damageReported: boolean
  hasCarrierException: boolean
}

export type CatalogOrder = {
  orderId: string
  userId: string
  currency: string
  placedAt: number
  lines: CatalogLine[]
  riskTier: RiskTier
  accountCreatedAt: number
  returnsLast30Days: number
}

const CARRIER = 'Northline'

function line(input: {
  lineId: string
  description: string
  unitPriceMinor: number
  trackingId: string
  boxStatus: ShipmentStatus
  deliveredAt: number | null
  damageReported: boolean
  hasCarrierException: boolean
}): CatalogLine {
  return {
    lineId: input.lineId,
    sku: input.lineId,
    description: input.description,
    quantity: 1,
    unitPriceMinor: input.unitPriceMinor,
    trackingId: input.trackingId,
    carrier: CARRIER,
    boxStatus: input.boxStatus,
    deliveredAt: input.deliveredAt,
    damageReported: input.damageReported,
    hasCarrierException: input.hasCarrierException,
  }
}

function order(input: {
  orderId: string
  userId: string
  lines: CatalogLine[]
  riskTier: RiskTier
  returnsLast30Days: number
}): CatalogOrder {
  return {
    orderId: input.orderId,
    userId: input.userId,
    currency: 'USD',
    placedAt: PLACED_AT,
    lines: input.lines,
    riskTier: input.riskTier,
    accountCreatedAt: PLACED_AT,
    returnsLast30Days: input.returnsLast30Days,
  }
}

export const ORDERS: CatalogOrder[] = [
  order({
    orderId: ORDER_ID.MUG,
    userId: 'user-low',
    riskTier: RISK_TIER.LOW,
    returnsLast30Days: 0,
    lines: [
      line({
        lineId: 'mug',
        description: 'Blue ceramic mug',
        unitPriceMinor: 2_800,
        trackingId: 'box-mug',
        boxStatus: SHIPMENT_STATUS.DELIVERED,
        deliveredAt: DELIVERED_AT,
        damageReported: true,
        hasCarrierException: false,
      }),
    ],
  }),
  order({
    orderId: ORDER_ID.LAMP,
    userId: 'user-low',
    riskTier: RISK_TIER.LOW,
    returnsLast30Days: 0,
    lines: [
      line({
        lineId: 'lamp',
        description: 'Brass lamp',
        unitPriceMinor: 45_000,
        trackingId: 'box-lamp',
        boxStatus: SHIPMENT_STATUS.LOST,
        deliveredAt: null,
        damageReported: false,
        hasCarrierException: true,
      }),
    ],
  }),
  order({
    orderId: ORDER_ID.TWO_BOX,
    userId: 'user-low',
    riskTier: RISK_TIER.LOW,
    returnsLast30Days: 0,
    lines: [
      line({
        lineId: 'mug',
        description: 'Blue ceramic mug',
        unitPriceMinor: 2_800,
        trackingId: 'box-mug-2',
        boxStatus: SHIPMENT_STATUS.DELIVERED,
        deliveredAt: DELIVERED_AT,
        damageReported: true,
        hasCarrierException: false,
      }),
      line({
        lineId: 'lamp',
        description: 'Brass lamp',
        unitPriceMinor: 12_000,
        trackingId: 'box-lamp-2',
        boxStatus: SHIPMENT_STATUS.LOST,
        deliveredAt: null,
        damageReported: false,
        hasCarrierException: true,
      }),
    ],
  }),
  order({
    orderId: ORDER_ID.CUPS,
    userId: 'user-low',
    riskTier: RISK_TIER.LOW,
    returnsLast30Days: 0,
    lines: [
      line({
        lineId: 'cup-red',
        description: 'Red cup',
        unitPriceMinor: 1_200,
        trackingId: 'box-cup-red',
        boxStatus: SHIPMENT_STATUS.DELIVERED,
        deliveredAt: DELIVERED_AT,
        damageReported: false,
        hasCarrierException: false,
      }),
      line({
        lineId: 'cup-white',
        description: 'White cup',
        unitPriceMinor: 1_800,
        trackingId: 'box-cup-white',
        boxStatus: SHIPMENT_STATUS.DELIVERED,
        deliveredAt: DELIVERED_AT,
        damageReported: false,
        hasCarrierException: false,
      }),
    ],
  }),
  order({
    orderId: ORDER_ID.STALE,
    userId: 'user-high',
    riskTier: RISK_TIER.HIGH,
    returnsLast30Days: 4,
    lines: [
      line({
        lineId: 'coat',
        description: 'Wool coat',
        unitPriceMinor: 8_000,
        trackingId: 'box-coat',
        boxStatus: SHIPMENT_STATUS.DELIVERED,
        deliveredAt: PLACED_AT,
        damageReported: false,
        hasCarrierException: false,
      }),
    ],
  }),
  order({
    orderId: ORDER_ID.CRASH,
    userId: 'user-low',
    riskTier: RISK_TIER.LOW,
    returnsLast30Days: 0,
    lines: [
      line({
        lineId: 'bowl',
        description: 'Stone bowl',
        unitPriceMinor: 4_200,
        trackingId: 'box-bowl',
        boxStatus: SHIPMENT_STATUS.LOST,
        deliveredAt: null,
        damageReported: false,
        hasCarrierException: true,
      }),
    ],
  }),
  order({
    orderId: ORDER_ID.BUDGET,
    userId: 'user-low',
    riskTier: RISK_TIER.LOW,
    returnsLast30Days: 0,
    lines: [
      line({
        lineId: 'plate',
        description: 'Side plate',
        unitPriceMinor: 2_400,
        trackingId: 'box-plate',
        boxStatus: SHIPMENT_STATUS.DELIVERED,
        deliveredAt: DELIVERED_AT,
        damageReported: true,
        hasCarrierException: false,
      }),
    ],
  }),
]

export function orderById(orderId: string): CatalogOrder | null {
  return ORDERS.find((item) => item.orderId === orderId) ?? null
}

export function orderTotal(item: CatalogOrder): number {
  return item.lines.reduce((sum, entry) => sum + entry.quantity * entry.unitPriceMinor, 0)
}

export function lineAmount(entry: CatalogLine): number {
  return entry.quantity * entry.unitPriceMinor
}
