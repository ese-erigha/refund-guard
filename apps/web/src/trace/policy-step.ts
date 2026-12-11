import { isMember, CLAIM_TYPE, SHIPMENT_STATUS, type ClaimType, type ShipmentStatus } from 'refund-guard-domain'

export type PolicyStepItem = {
  lineId: string
  claimType: ClaimType
  amountMinor: number
  shipment: {
    status: ShipmentStatus
    damageReported: boolean
  }
}

export function policyItem(input: {
  lineId: string
  claimType: ClaimType
  amountMinor: number
  status: ShipmentStatus
  damageReported: boolean
}): PolicyStepItem {
  const shipment = { status: input.status, damageReported: input.damageReported }
  return {
    lineId: input.lineId,
    claimType: input.claimType,
    amountMinor: input.amountMinor,
    shipment,
  }
}

export function readPolicyItems(output: unknown): PolicyStepItem[] {
  if (!isRecord(output) || !Array.isArray(output.items)) return []
  const items: PolicyStepItem[] = []
  for (const entry of output.items) {
    const item = readItem(entry)
    if (item) items.push(item)
  }
  return items
}

function readItem(value: unknown): PolicyStepItem | null {
  if (!isRecord(value)) return null
  if (typeof value.lineId !== 'string' || typeof value.claimType !== 'string') return null
  if (typeof value.amountMinor !== 'number' || !isMember(CLAIM_TYPE, value.claimType)) return null
  if (!isRecord(value.shipment) || typeof value.shipment.status !== 'string') return null
  if (!isMember(SHIPMENT_STATUS, value.shipment.status)) return null
  if (typeof value.shipment.damageReported !== 'boolean') return null
  const shipment = { status: value.shipment.status, damageReported: value.shipment.damageReported }
  return { lineId: value.lineId, claimType: value.claimType, amountMinor: value.amountMinor, shipment }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
