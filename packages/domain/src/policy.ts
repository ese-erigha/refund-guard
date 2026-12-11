import { DAY_MS } from './constants.ts'
import {
  CLAIM_TYPE,
  POLICY_DECISION,
  POLICY_REASON,
  RISK_TIER,
  SHIPMENT_STATUS,
  type ClaimType,
  type PolicyDecision,
  type PolicyReason,
  type RiskTier,
  type ShipmentStatus,
} from './sets.ts'

export type ShipmentFacts = {
  status: ShipmentStatus
  deliveredAt: number | null
  damageReported: boolean
  hasCarrierException: boolean
}

export type PolicyItem = {
  lineId: string
  claimType: ClaimType
  amountMinor: number
  shipment: ShipmentFacts
}

export type PolicyInput = {
  orderUserId: string
  disputeUserId: string
  refundableMinor: number
  amountMinor: number
  currency: string
  riskTier: RiskTier
  items: PolicyItem[]
  now: number
  autoApproveMaxMinor: number
  staleDeliveryDays: number
  policyCurrency: string
  policyVersion: string
}

export type PolicyResult = {
  decision: PolicyDecision
  reasons: PolicyReason[]
  policyVersion: string
}

export function itemHasEvidence(item: PolicyItem): boolean {
  if (item.claimType === CLAIM_TYPE.LOST) {
    return item.shipment.status === SHIPMENT_STATUS.LOST || item.shipment.hasCarrierException
  }
  if (item.claimType === CLAIM_TYPE.DAMAGED) {
    return item.shipment.damageReported
  }
  return false
}

function boxIsStale(item: PolicyItem, now: number, staleDeliveryDays: number): boolean {
  if (item.shipment.deliveredAt === null) return false
  return now - item.shipment.deliveredAt > staleDeliveryDays * DAY_MS
}

function result(input: PolicyInput, decision: PolicyDecision, reasons: PolicyReason[]): PolicyResult {
  return { decision, reasons, policyVersion: input.policyVersion }
}

export function evaluatePolicy(input: PolicyInput): PolicyResult {
  if (input.orderUserId !== input.disputeUserId) {
    return result(input, POLICY_DECISION.AUTO_DENY, [POLICY_REASON.ORDER_USER_MISMATCH])
  }
  if (input.refundableMinor <= 0) {
    return result(input, POLICY_DECISION.AUTO_DENY, [POLICY_REASON.NOTHING_REFUNDABLE])
  }
  if (input.riskTier === RISK_TIER.HIGH) {
    const everyBoxStale = input.items.length > 0 && input.items.every((item) => boxIsStale(item, input.now, input.staleDeliveryDays))
    const anyException = input.items.some((item) => item.shipment.hasCarrierException)
    if (everyBoxStale && !anyException) {
      return result(input, POLICY_DECISION.AUTO_DENY, [POLICY_REASON.HIGH_RISK_STALE_CLAIM])
    }
    return result(input, POLICY_DECISION.REQUIRE_APPROVAL, [POLICY_REASON.HIGH_RISK])
  }
  if (input.currency !== input.policyCurrency) {
    return result(input, POLICY_DECISION.REQUIRE_APPROVAL, [POLICY_REASON.UNSUPPORTED_CURRENCY])
  }
  const limitReasons: PolicyReason[] = []
  if (input.amountMinor > input.autoApproveMaxMinor) limitReasons.push(POLICY_REASON.AMOUNT_OVER_LIMIT)
  if (input.riskTier === RISK_TIER.MEDIUM) limitReasons.push(POLICY_REASON.MEDIUM_RISK)
  if (limitReasons.length > 0) {
    return result(input, POLICY_DECISION.REQUIRE_APPROVAL, limitReasons)
  }
  const everyItemEvidenced = input.items.length > 0 && input.items.every((item) => itemHasEvidence(item))
  if (everyItemEvidenced && input.riskTier === RISK_TIER.LOW && input.amountMinor <= input.autoApproveMaxMinor) {
    return result(input, POLICY_DECISION.AUTO_APPROVE, [POLICY_REASON.EVIDENCE_AND_LOW_RISK])
  }
  return result(input, POLICY_DECISION.REQUIRE_APPROVAL, [POLICY_REASON.NO_EVIDENCE])
}
