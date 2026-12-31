import { CLAIM_TYPE, REMEDY, RISK_TIER, SHIPMENT_EVENT, SHIPMENT_STATUS } from 'refund-guard-domain'

export const SHOP_ORDER = {
  MUG: 'order-lost-mug',
  LAMP: 'order-lamp',
  TWO_BOX: 'order-two-box',
  CUPS: 'order-two-cups',
  STALE: 'order-stale',
  CRASH: 'order-crash',
  BUDGET: 'order-budget',
} as const

export type ScenarioLine = {
  id: string
  sku: string
  description: string
  quantity: number
  unitPriceMinor: number
  trackingId: string
}

export type ScenarioShipment = {
  trackingId: string
  status: string
  deliveredAt: number | null
  damageReported: boolean
  events: { kind: string; occurredAt: number; detail: string | null }[]
}

export type Scenario = {
  id: string
  title: string
  orderId: string
  userId: string
  currency: string
  placedAt: number
  lines: ScenarioLine[]
  shipments: ScenarioShipment[]
  riskTier: string
  accountCreatedAt: number
  returnsLast30Days: number
  claim?: {
    remedy?: string
    items?: { lineId: string; claimType: string }[]
    handoffReason?: string
  }
}

const PLACED = 1_700_000_000_000
const DELIVERED = PLACED + 86_400_000
const STALE = PLACED + 20 * 86_400_000

function line(id: string, description: string, unitPriceMinor: number, trackingId: string): ScenarioLine {
  return { id, sku: id, description, quantity: 1, unitPriceMinor, trackingId }
}

function box(trackingId: string, status: string, deliveredAt: number | null, damageReported: boolean, eventKind: string): ScenarioShipment {
  return {
    trackingId,
    status,
    deliveredAt,
    damageReported,
    events: [{ kind: eventKind, occurredAt: deliveredAt ?? PLACED, detail: null }],
  }
}

export function buildScenarios(): Scenario[] {
  const named: Scenario[] = [
    {
      id: 'lost-mug',
      title: 'Lost mug',
      orderId: 'order-lost-mug',
      userId: 'user-low',
      currency: 'USD',
      placedAt: PLACED,
      lines: [line('mug', 'Blue ceramic mug', 4_200, 'box-mug')],
      shipments: [box('box-mug', SHIPMENT_STATUS.LOST, null, false, SHIPMENT_EVENT.EXCEPTION)],
      riskTier: RISK_TIER.LOW,
      accountCreatedAt: PLACED,
      returnsLast30Days: 0,
      claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] },
    },
    {
      id: 'lamp',
      title: 'Lost lamp',
      orderId: 'order-lamp',
      userId: 'user-low',
      currency: 'USD',
      placedAt: PLACED,
      lines: [line('lamp', 'Brass lamp', 45_000, 'box-lamp')],
      shipments: [box('box-lamp', SHIPMENT_STATUS.LOST, null, false, SHIPMENT_EVENT.EXCEPTION)],
      riskTier: RISK_TIER.LOW,
      accountCreatedAt: PLACED,
      returnsLast30Days: 0,
      claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'lamp', claimType: CLAIM_TYPE.LOST }] },
    },
    {
      id: 'stale-fraud',
      title: 'Stale high risk',
      orderId: 'order-stale',
      userId: 'user-high',
      currency: 'USD',
      placedAt: PLACED,
      lines: [line('coat', 'Wool coat', 8_000, 'box-coat')],
      shipments: [box('box-coat', SHIPMENT_STATUS.DELIVERED, PLACED, false, SHIPMENT_EVENT.DELIVERED)],
      riskTier: RISK_TIER.HIGH,
      accountCreatedAt: PLACED,
      returnsLast30Days: 4,
      claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'coat', claimType: CLAIM_TYPE.DAMAGED }] },
    },
    {
      id: 'boundary-approve',
      title: 'Boundary approve',
      orderId: 'order-boundary-approve',
      userId: 'user-low',
      currency: 'USD',
      placedAt: PLACED,
      lines: [line('bowl', 'Stone bowl', 10_000, 'box-boundary-bowl')],
      shipments: [box('box-boundary-bowl', SHIPMENT_STATUS.LOST, null, false, SHIPMENT_EVENT.EXCEPTION)],
      riskTier: RISK_TIER.LOW,
      accountCreatedAt: PLACED,
      returnsLast30Days: 0,
      claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'bowl', claimType: CLAIM_TYPE.LOST }] },
    },
    {
      id: 'boundary-pause',
      title: 'Boundary pause',
      orderId: 'order-boundary-pause',
      userId: 'user-low',
      currency: 'USD',
      placedAt: PLACED,
      lines: [line('plate', 'Stone plate', 10_001, 'box-boundary-plate')],
      shipments: [box('box-boundary-plate', SHIPMENT_STATUS.LOST, null, false, SHIPMENT_EVENT.EXCEPTION)],
      riskTier: RISK_TIER.LOW,
      accountCreatedAt: PLACED,
      returnsLast30Days: 0,
      claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'plate', claimType: CLAIM_TYPE.LOST }] },
    },
    {
      id: 'two-box',
      title: 'Mug and lamp',
      orderId: 'order-two-box',
      userId: 'user-low',
      currency: 'USD',
      placedAt: PLACED,
      lines: [line('mug', 'Blue ceramic mug', 2_800, 'box-mug-2'), line('lamp', 'Brass lamp', 12_000, 'box-lamp-2')],
      shipments: [
        box('box-mug-2', SHIPMENT_STATUS.DELIVERED, DELIVERED, true, SHIPMENT_EVENT.DAMAGE),
        box('box-lamp-2', SHIPMENT_STATUS.LOST, null, false, SHIPMENT_EVENT.EXCEPTION),
      ],
      riskTier: RISK_TIER.LOW,
      accountCreatedAt: PLACED,
      returnsLast30Days: 0,
      claim: {
        remedy: REMEDY.REFUND,
        items: [
          { lineId: 'mug', claimType: CLAIM_TYPE.DAMAGED },
          { lineId: 'lamp', claimType: CLAIM_TYPE.LOST },
        ],
      },
    },
    {
      id: 'two-cups',
      title: 'Two cups',
      orderId: 'order-two-cups',
      userId: 'user-low',
      currency: 'USD',
      placedAt: PLACED,
      lines: [line('cup-a', 'White cup', 1_200, 'box-cup-a'), line('cup-b', 'White cup', 1_200, 'box-cup-b')],
      shipments: [
        box('box-cup-a', SHIPMENT_STATUS.DELIVERED, DELIVERED, true, SHIPMENT_EVENT.DAMAGE),
        box('box-cup-b', SHIPMENT_STATUS.DELIVERED, DELIVERED, true, SHIPMENT_EVENT.DAMAGE),
      ],
      riskTier: RISK_TIER.LOW,
      accountCreatedAt: PLACED,
      returnsLast30Days: 0,
      claim: { handoffReason: 'Two cups fit the description.' },
    },
    {
      id: 'crash',
      title: 'Stone bowl',
      orderId: 'order-crash',
      userId: 'user-low',
      currency: 'USD',
      placedAt: PLACED,
      lines: [line('bowl', 'Stone bowl', 4_200, 'box-bowl')],
      shipments: [box('box-bowl', SHIPMENT_STATUS.LOST, null, false, SHIPMENT_EVENT.EXCEPTION)],
      riskTier: RISK_TIER.LOW,
      accountCreatedAt: PLACED,
      returnsLast30Days: 0,
      claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'bowl', claimType: CLAIM_TYPE.LOST }] },
    },
    {
      id: 'budget',
      title: 'Side plate',
      orderId: 'order-budget',
      userId: 'user-low',
      currency: 'USD',
      placedAt: PLACED,
      lines: [line('plate', 'Side plate', 2_400, 'box-plate')],
      shipments: [box('box-plate', SHIPMENT_STATUS.DELIVERED, DELIVERED, true, SHIPMENT_EVENT.DAMAGE)],
      riskTier: RISK_TIER.LOW,
      accountCreatedAt: PLACED,
      returnsLast30Days: 0,
      claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'plate', claimType: CLAIM_TYPE.DAMAGED }] },
    },
    {
      id: 'malformed',
      title: 'Malformed currency',
      orderId: 'order-malformed',
      userId: 'user-low',
      currency: 'EUR',
      placedAt: PLACED,
      lines: [line('hat', 'Wool hat', 3_000, 'box-hat')],
      shipments: [box('box-hat', SHIPMENT_STATUS.LOST, null, false, SHIPMENT_EVENT.EXCEPTION)],
      riskTier: RISK_TIER.LOW,
      accountCreatedAt: PLACED,
      returnsLast30Days: 0,
      claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'hat', claimType: CLAIM_TYPE.LOST }] },
    },
  ]
  const fillers = Array.from({ length: 10 }, (_, index) => {
    const n = index + 1
    const trackingId = `box-filler-${n}`
    return {
      id: `filler-${n}`,
      title: `Filler ${n}`,
      orderId: `order-filler-${n}`,
      userId: 'user-low',
      currency: 'USD',
      placedAt: PLACED,
      lines: [line(`item-${n}`, `Item ${n}`, 1_000 + n, trackingId)],
      shipments: [box(trackingId, SHIPMENT_STATUS.DELIVERED, DELIVERED, false, SHIPMENT_EVENT.DELIVERED)],
      riskTier: RISK_TIER.LOW,
      accountCreatedAt: PLACED,
      returnsLast30Days: 0,
      claim: { remedy: REMEDY.REFUND, items: [{ lineId: `item-${n}`, claimType: CLAIM_TYPE.OTHER }] },
    } satisfies Scenario
  })
  return [...named, ...fillers]
}

export const STALE_REFERENCE_NOW = STALE
