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

import type { CatalogOrder } from './orders.ts'

export function boxLabel(line: { boxStatus: ShipmentStatus; damageReported: boolean }): string {
  if (line.damageReported) return 'Damaged'
  if (line.boxStatus === SHIPMENT_STATUS.LOST) return 'Lost'
  if (line.boxStatus === SHIPMENT_STATUS.DELIVERED) return 'Delivered'
  if (line.boxStatus === SHIPMENT_STATUS.IN_TRANSIT) return 'In transit'
  return 'Returned'
}

export function orderBoxLabel(item: CatalogOrder): string {
  const labels: string[] = []
  for (const entry of item.lines) {
    const label = boxLabel(entry)
    if (!labels.includes(label)) labels.push(label)
  }
  return labels.join(', ')
}

export function orderItemLabel(item: CatalogOrder): string {
  return item.lines.map((entry) => entry.description).join(', ')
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
  if (reason === POLICY_REASON.AMOUNT_OVER_LIMIT) return 'Over the limit'
  if (reason === POLICY_REASON.HIGH_RISK_STALE_CLAIM) return 'Stale high risk'
  if (reason === POLICY_REASON.HIGH_RISK) return 'High risk'
  if (reason === POLICY_REASON.MEDIUM_RISK) return 'Medium risk'
  if (reason === POLICY_REASON.NO_EVIDENCE) return 'No evidence'
  if (reason === POLICY_REASON.EVIDENCE_AND_LOW_RISK) return 'Evidence and low risk'
  if (reason === POLICY_REASON.AGENT_REQUESTED_HUMAN) return 'Asked for a person'
  if (reason === POLICY_REASON.ORDER_USER_MISMATCH) return 'Wrong customer'
  if (reason === POLICY_REASON.NOTHING_REFUNDABLE) return 'Nothing left to refund'
  if (reason === POLICY_REASON.UNSUPPORTED_CURRENCY) return 'Unsupported currency'
  return 'Policy not confirmed'
}

export function waitingLabel(createdAt: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - createdAt) / 60_000))
  if (minutes < 1) return 'Just now'
  if (minutes === 1) return '1 minute'
  return `${minutes} minutes`
}
