import {
  CLAIM_TYPE,
  POLICY_REASON,
  RISK_TIER,
  SHIPMENT_STATUS,
  type ClaimType,
  type PolicyReason,
  type RiskTier,
  type ShipmentStatus,
} from 'refund-guard-domain'

import { formatPlaced } from './money.ts'

export const DELIVERY_LABEL = {
  DELIVERED: 'Delivered',
  LOST: 'Lost',
  SHIPPED: 'Shipped',
  RETURNED: 'Returned',
} as const

export function carrierRecordLabel(line: { boxStatus: ShipmentStatus; damageReported: boolean }): string {
  const delivery = carrierStatusLabel(line.boxStatus)
  if (!line.damageReported) return delivery
  return `${delivery}, damage note`
}

export function shippingNoteLabel(line: { boxStatus: ShipmentStatus; deliveredAt: number | null; damageReported: boolean }): string {
  const statusInput = { boxStatus: line.boxStatus, deliveredAt: line.deliveredAt }
  const delivery = lineStatusLabel(statusInput)
  if (!line.damageReported) return delivery
  return `${delivery}, damage note`
}

export function lineListName(lines: { lineId: string; description: string }[], line: { lineId: string; description: string }): string {
  const same = lines.filter((entry) => entry.description === line.description)
  if (same.length < 2) return line.description
  const index = same.findIndex((entry) => entry.lineId === line.lineId)
  return `${ordinalName(index)} ${line.description}`
}

export function lineSentenceName(lines: { lineId: string; description: string }[], line: { lineId: string; description: string }): string {
  const same = lines.filter((entry) => entry.description === line.description)
  if (same.length < 2) return line.description
  const index = same.findIndex((entry) => entry.lineId === line.lineId)
  return `the ${ordinalWord(index)} ${line.description}`
}

function ordinalName(index: number): string {
  if (index === 0) return 'First'
  if (index === 1) return 'Second'
  return 'Third'
}

function ordinalWord(index: number): string {
  if (index === 0) return 'first'
  if (index === 1) return 'second'
  return 'third'
}

function carrierStatusLabel(status: ShipmentStatus): string {
  if (status === SHIPMENT_STATUS.LOST) return 'Lost'
  if (status === SHIPMENT_STATUS.DELIVERED) return 'Delivered'
  if (status === SHIPMENT_STATUS.IN_TRANSIT) return 'Shipped'
  return 'Returned'
}

export function lineStatusLabel(line: { boxStatus: ShipmentStatus; deliveredAt: number | null }): string {
  if (line.boxStatus === SHIPMENT_STATUS.LOST) return DELIVERY_LABEL.LOST
  if (line.boxStatus === SHIPMENT_STATUS.RETURNED) return DELIVERY_LABEL.RETURNED
  if (line.boxStatus === SHIPMENT_STATUS.IN_TRANSIT) return DELIVERY_LABEL.SHIPPED
  if (line.deliveredAt === null) return DELIVERY_LABEL.DELIVERED
  return `${DELIVERY_LABEL.DELIVERED} | ${formatPlaced(line.deliveredAt)}`
}

export function orderStatusLabel(item: { lines: { lineId: string; description: string; boxStatus: ShipmentStatus; deliveredAt: number | null }[] }): string {
  const labels = item.lines.map((entry) => lineStatusLabel(entry))
  const unique = [...new Set(labels)]
  if (unique.length === 1) return unique[0] ?? DELIVERY_LABEL.DELIVERED
  return item.lines.map((entry) => `${lineListName(item.lines, entry)}: ${lineStatusLabel(entry)}`).join('\n')
}

export function orderItemLabel(item: { lines: { lineId: string; description: string }[] }): string {
  return item.lines.map((entry) => lineListName(item.lines, entry)).join(', ')
}

export function claimLabel(claimType: ClaimType): string {
  if (claimType === CLAIM_TYPE.DAMAGED) return 'Damaged'
  if (claimType === CLAIM_TYPE.LOST) return 'Lost'
  return 'Other'
}

export function riskLabel(tier: RiskTier): string {
  if (tier === RISK_TIER.LOW) return 'Low risk'
  if (tier === RISK_TIER.MEDIUM) return 'Medium risk'
  return 'High risk'
}

export function reasonLabel(reason: PolicyReason): string {
  if (reason === POLICY_REASON.AMOUNT_OVER_LIMIT) return 'The amount is over $100.00'
  if (reason === POLICY_REASON.HIGH_RISK_STALE_CLAIM) return 'The claim is late and the customer is high risk'
  if (reason === POLICY_REASON.HIGH_RISK) return 'The customer is high risk'
  if (reason === POLICY_REASON.MEDIUM_RISK) return 'The customer is medium risk'
  if (reason === POLICY_REASON.NO_EVIDENCE) return 'The shipping note does not match the complaint'
  if (reason === POLICY_REASON.EVIDENCE_AND_LOW_RISK) return 'The shipping note matches and the customer is low risk'
  if (reason === POLICY_REASON.AGENT_REQUESTED_HUMAN) return 'The items need a person to choose'
  if (reason === POLICY_REASON.ORDER_USER_MISMATCH) return 'The order does not belong to this customer'
  if (reason === POLICY_REASON.NOTHING_REFUNDABLE) return 'Nothing is left to refund'
  if (reason === POLICY_REASON.UNSUPPORTED_CURRENCY) return 'The order is not in US dollars'
  return 'The policy could not be confirmed'
}

export function filedLabel(createdAt: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - createdAt) / 60_000))
  if (minutes < 1) return 'Just now'
  if (minutes === 1) return '1 minute ago'
  return `${minutes} minutes ago`
}
