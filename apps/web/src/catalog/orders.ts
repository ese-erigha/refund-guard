import { CLAIM_TYPE, REMEDY, RISK_TIER, SHIPMENT_STATUS, type RiskTier, type ShipmentStatus } from 'refund-guard-domain'

export const ORDER_ID = {
  MUG: 'order-lost-mug',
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
  claim?: OrderClaim
  filedOrderId?: string
  crashAfterCommit?: boolean
}

export type OrderClaim = {
  remedy?: string
  items?: { lineId: string; claimType: string }[]
  handoffReason?: string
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
  claim?: OrderClaim
  filedOrderId?: string
  crashAfterCommit?: boolean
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
    claim: input.claim,
    filedOrderId: input.filedOrderId,
    crashAfterCommit: input.crashAfterCommit,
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
        unitPriceMinor: 4_200,
        trackingId: 'box-mug',
        boxStatus: SHIPMENT_STATUS.LOST,
        deliveredAt: DELIVERED_AT,
        damageReported: false,
        hasCarrierException: true,
      }),
    ],
    claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] },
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
        deliveredAt: DELIVERED_AT,
        damageReported: false,
        hasCarrierException: true,
      }),
    ],
    claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'lamp', claimType: CLAIM_TYPE.LOST }] },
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
        deliveredAt: DELIVERED_AT,
        damageReported: false,
        hasCarrierException: true,
      }),
    ],
    claim: {
      remedy: REMEDY.REFUND,
      items: [
        { lineId: 'mug', claimType: CLAIM_TYPE.DAMAGED },
        { lineId: 'lamp', claimType: CLAIM_TYPE.LOST },
      ],
    },
  }),
  order({
    orderId: ORDER_ID.CUPS,
    userId: 'user-low',
    riskTier: RISK_TIER.LOW,
    returnsLast30Days: 0,
    lines: [
      line({
        lineId: 'cup-a',
        description: 'White cup',
        unitPriceMinor: 1_200,
        trackingId: 'box-cup-a',
        boxStatus: SHIPMENT_STATUS.DELIVERED,
        deliveredAt: DELIVERED_AT,
        damageReported: true,
        hasCarrierException: false,
      }),
      line({
        lineId: 'cup-b',
        description: 'White cup',
        unitPriceMinor: 1_200,
        trackingId: 'box-cup-b',
        boxStatus: SHIPMENT_STATUS.DELIVERED,
        deliveredAt: DELIVERED_AT,
        damageReported: true,
        hasCarrierException: false,
      }),
    ],
    claim: { handoffReason: 'Two cups fit the description.' },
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
    claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'coat', claimType: CLAIM_TYPE.DAMAGED }] },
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
        deliveredAt: DELIVERED_AT,
        damageReported: false,
        hasCarrierException: true,
      }),
    ],
    filedOrderId: ORDER_ID.MUG,
    crashAfterCommit: true,
    claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] },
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

export function orderDeliveredAt(item: CatalogOrder): number {
  const dates = item.lines.map((line) => line.deliveredAt ?? item.placedAt)
  return Math.max(...dates)
}

export function orderTotal(item: CatalogOrder): number {
  return item.lines.reduce((sum, entry) => sum + entry.quantity * entry.unitPriceMinor, 0)
}

export function lineAmount(entry: CatalogLine): number {
  return entry.quantity * entry.unitPriceMinor
}
