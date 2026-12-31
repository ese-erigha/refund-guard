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
    crashAfterCommit: input.crashAfterCommit,
  }
}

const mugInput = {
  lineId: 'mug',
  description: 'Blue ceramic mug',
  unitPriceMinor: 4_200,
  trackingId: 'box-mug',
  boxStatus: SHIPMENT_STATUS.LOST,
  deliveredAt: null,
  damageReported: false,
  hasCarrierException: true,
}
const lampInput = {
  lineId: 'lamp',
  description: 'Brass lamp',
  unitPriceMinor: 45_000,
  trackingId: 'box-lamp',
  boxStatus: SHIPMENT_STATUS.LOST,
  deliveredAt: null,
  damageReported: false,
  hasCarrierException: true,
}
const twoBoxMugInput = {
  lineId: 'mug',
  description: 'Blue ceramic mug',
  unitPriceMinor: 2_800,
  trackingId: 'box-mug-2',
  boxStatus: SHIPMENT_STATUS.DELIVERED,
  deliveredAt: DELIVERED_AT,
  damageReported: true,
  hasCarrierException: false,
}
const twoBoxLampInput = {
  lineId: 'lamp',
  description: 'Brass lamp',
  unitPriceMinor: 12_000,
  trackingId: 'box-lamp-2',
  boxStatus: SHIPMENT_STATUS.LOST,
  deliveredAt: null,
  damageReported: false,
  hasCarrierException: true,
}
const cupAInput = {
  lineId: 'cup-a',
  description: 'White cup',
  unitPriceMinor: 1_200,
  trackingId: 'box-cup-a',
  boxStatus: SHIPMENT_STATUS.DELIVERED,
  deliveredAt: DELIVERED_AT,
  damageReported: true,
  hasCarrierException: false,
}
const cupBInput = {
  lineId: 'cup-b',
  description: 'White cup',
  unitPriceMinor: 1_200,
  trackingId: 'box-cup-b',
  boxStatus: SHIPMENT_STATUS.DELIVERED,
  deliveredAt: DELIVERED_AT,
  damageReported: true,
  hasCarrierException: false,
}
const coatInput = {
  lineId: 'coat',
  description: 'Wool coat',
  unitPriceMinor: 8_000,
  trackingId: 'box-coat',
  boxStatus: SHIPMENT_STATUS.DELIVERED,
  deliveredAt: PLACED_AT,
  damageReported: false,
  hasCarrierException: false,
}
const bowlInput = {
  lineId: 'bowl',
  description: 'Stone bowl',
  unitPriceMinor: 4_200,
  trackingId: 'box-bowl',
  boxStatus: SHIPMENT_STATUS.LOST,
  deliveredAt: null,
  damageReported: false,
  hasCarrierException: true,
}
const plateInput = {
  lineId: 'plate',
  description: 'Side plate',
  unitPriceMinor: 2_400,
  trackingId: 'box-plate',
  boxStatus: SHIPMENT_STATUS.DELIVERED,
  deliveredAt: DELIVERED_AT,
  damageReported: true,
  hasCarrierException: false,
}
const mugLine = line(mugInput)
const lampLine = line(lampInput)
const twoBoxMug = line(twoBoxMugInput)
const twoBoxLamp = line(twoBoxLampInput)
const cupA = line(cupAInput)
const cupB = line(cupBInput)
const coatLine = line(coatInput)
const bowlLine = line(bowlInput)
const plateLine = line(plateInput)

const mugClaim = { remedy: REMEDY.REFUND, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] }
const lampClaim = { remedy: REMEDY.REFUND, items: [{ lineId: 'lamp', claimType: CLAIM_TYPE.LOST }] }
const twoBoxClaim = {
  remedy: REMEDY.REFUND,
  items: [
    { lineId: 'mug', claimType: CLAIM_TYPE.DAMAGED },
    { lineId: 'lamp', claimType: CLAIM_TYPE.LOST },
  ],
}
const cupsClaim = {
  remedy: REMEDY.REFUND,
  items: [
    { lineId: 'cup-a', claimType: CLAIM_TYPE.DAMAGED },
    { lineId: 'cup-b', claimType: CLAIM_TYPE.DAMAGED },
  ],
  handoffReason: 'Two cups fit the description.',
}
const coatClaim = { remedy: REMEDY.REFUND, items: [{ lineId: 'coat', claimType: CLAIM_TYPE.DAMAGED }] }
const bowlClaim = { remedy: REMEDY.REFUND, items: [{ lineId: 'bowl', claimType: CLAIM_TYPE.LOST }] }

const mugOrder = {
  orderId: ORDER_ID.MUG,
  userId: 'user-low',
  riskTier: RISK_TIER.LOW,
  returnsLast30Days: 0,
  lines: [mugLine],
  claim: mugClaim,
}
const lampOrder = {
  orderId: ORDER_ID.LAMP,
  userId: 'user-low',
  riskTier: RISK_TIER.LOW,
  returnsLast30Days: 0,
  lines: [lampLine],
  claim: lampClaim,
}
const twoBoxOrder = {
  orderId: ORDER_ID.TWO_BOX,
  userId: 'user-low',
  riskTier: RISK_TIER.LOW,
  returnsLast30Days: 0,
  lines: [twoBoxMug, twoBoxLamp],
  claim: twoBoxClaim,
}
const cupsOrder = {
  orderId: ORDER_ID.CUPS,
  userId: 'user-low',
  riskTier: RISK_TIER.LOW,
  returnsLast30Days: 0,
  lines: [cupA, cupB],
  claim: cupsClaim,
}
const staleOrder = {
  orderId: ORDER_ID.STALE,
  userId: 'user-high',
  riskTier: RISK_TIER.HIGH,
  returnsLast30Days: 4,
  lines: [coatLine],
  claim: coatClaim,
}
const crashOrder = {
  orderId: ORDER_ID.CRASH,
  userId: 'user-low',
  riskTier: RISK_TIER.LOW,
  returnsLast30Days: 0,
  lines: [bowlLine],
  crashAfterCommit: true,
  claim: bowlClaim,
}
const budgetOrder = {
  orderId: ORDER_ID.BUDGET,
  userId: 'user-low',
  riskTier: RISK_TIER.LOW,
  returnsLast30Days: 0,
  lines: [plateLine],
}

export const ORDERS: CatalogOrder[] = [
  order(mugOrder),
  order(lampOrder),
  order(twoBoxOrder),
  order(cupsOrder),
  order(staleOrder),
  order(crashOrder),
  order(budgetOrder),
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
