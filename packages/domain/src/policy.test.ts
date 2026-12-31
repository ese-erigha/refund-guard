import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DAY_MS, DEMO_AUTO_APPROVE_MAX_MINOR, DEMO_STALE_DELIVERY_DAYS, POLICY_CURRENCY } from './constants.ts'
import { evaluatePolicy, type PolicyInput, type PolicyItem } from './policy.ts'
import { CLAIM_TYPE, POLICY_DECISION, POLICY_REASON, RISK_TIER, SHIPMENT_STATUS } from './sets.ts'

const NOW = 1_700_000_000_000

function item(claimType: PolicyItem['claimType'], amountMinor: number, shipment: PolicyItem['shipment']): PolicyItem {
  return { lineId: `line-${claimType}`, claimType, amountMinor, shipment }
}

function lostBox(deliveredAt: number | null, hasCarrierException = false): PolicyItem['shipment'] {
  return {
    status: deliveredAt === null ? SHIPMENT_STATUS.LOST : SHIPMENT_STATUS.DELIVERED,
    deliveredAt,
    damageReported: false,
    hasCarrierException,
  }
}

function base(overrides: Partial<PolicyInput> = {}): PolicyInput {
  const evidenced = item(CLAIM_TYPE.LOST, 4_200, lostBox(null))
  return {
    orderUserId: 'user-1',
    disputeUserId: 'user-1',
    refundableMinor: 10_000,
    amountMinor: 4_200,
    currency: POLICY_CURRENCY,
    riskTier: RISK_TIER.LOW,
    items: [evidenced],
    now: NOW,
    autoApproveMaxMinor: DEMO_AUTO_APPROVE_MAX_MINOR,
    staleDeliveryDays: DEMO_STALE_DELIVERY_DAYS,
    policyCurrency: POLICY_CURRENCY,
    policyVersion: 'demo',
    ...overrides,
  }
}

describe('evaluatePolicy', () => {
  it('when the order belongs to another user, then the decision denies the claim', () => {
    const otherUser = { disputeUserId: 'user-2' }
    const decision = evaluatePolicy(base(otherUser))
    assert.equal(decision.decision, POLICY_DECISION.AUTO_DENY)
    assert.deepEqual(decision.reasons, [POLICY_REASON.ORDER_USER_MISMATCH])
  })

  it('when the order has no refundable balance, then the decision denies the claim', () => {
    const emptyBalance = { refundableMinor: 0 }
    const decision = evaluatePolicy(base(emptyBalance))
    assert.equal(decision.decision, POLICY_DECISION.AUTO_DENY)
    assert.deepEqual(decision.reasons, [POLICY_REASON.NOTHING_REFUNDABLE])
  })

  it('when a high-risk claim was delivered exactly at the window, then it is not stale', () => {
    const deliveredAt = NOW - DEMO_STALE_DELIVERY_DAYS * DAY_MS
    const shipment = { status: SHIPMENT_STATUS.DELIVERED, deliveredAt, damageReported: true, hasCarrierException: false }
    const staleItem = item(CLAIM_TYPE.DAMAGED, 4_200, shipment)
    const highRisk = { riskTier: RISK_TIER.HIGH, items: [staleItem] }
    const decision = evaluatePolicy(base(highRisk))
    assert.equal(decision.decision, POLICY_DECISION.REQUIRE_APPROVAL)
    assert.deepEqual(decision.reasons, [POLICY_REASON.HIGH_RISK])
  })

  it('when a high-risk claim is one millisecond past the window, then the decision denies it', () => {
    const deliveredAt = NOW - DEMO_STALE_DELIVERY_DAYS * DAY_MS - 1
    const shipment = { status: SHIPMENT_STATUS.DELIVERED, deliveredAt, damageReported: true, hasCarrierException: false }
    const staleItem = item(CLAIM_TYPE.DAMAGED, 4_200, shipment)
    const highRisk = { riskTier: RISK_TIER.HIGH, items: [staleItem] }
    const decision = evaluatePolicy(base(highRisk))
    assert.equal(decision.decision, POLICY_DECISION.AUTO_DENY)
    assert.deepEqual(decision.reasons, [POLICY_REASON.HIGH_RISK_STALE_CLAIM])
  })

  it('when the currency is not the policy currency, then a person must decide', () => {
    const euro = { currency: 'EUR' }
    const decision = evaluatePolicy(base(euro))
    assert.equal(decision.decision, POLICY_DECISION.REQUIRE_APPROVAL)
    assert.deepEqual(decision.reasons, [POLICY_REASON.UNSUPPORTED_CURRENCY])
  })

  it('when the amount is the limit and the risk is low and every item has evidence, then the decision approves', () => {
    const atLimit = { amountMinor: DEMO_AUTO_APPROVE_MAX_MINOR, refundableMinor: DEMO_AUTO_APPROVE_MAX_MINOR }
    const decision = evaluatePolicy(base(atLimit))
    assert.equal(decision.decision, POLICY_DECISION.AUTO_APPROVE)
    assert.deepEqual(decision.reasons, [POLICY_REASON.EVIDENCE_AND_LOW_RISK])
  })

  it('when the amount is one cent over the limit, then a person must decide', () => {
    const overLimit = { amountMinor: DEMO_AUTO_APPROVE_MAX_MINOR + 1, refundableMinor: DEMO_AUTO_APPROVE_MAX_MINOR + 1 }
    const decision = evaluatePolicy(base(overLimit))
    assert.equal(decision.decision, POLICY_DECISION.REQUIRE_APPROVAL)
    assert.deepEqual(decision.reasons, [POLICY_REASON.AMOUNT_OVER_LIMIT])
  })

  it('when one of two items lacks evidence, then a person must decide', () => {
    const backedBox = {
      status: SHIPMENT_STATUS.DELIVERED,
      deliveredAt: NOW,
      damageReported: true,
      hasCarrierException: false,
    }
    const bareBox = {
      status: SHIPMENT_STATUS.DELIVERED,
      deliveredAt: NOW,
      damageReported: false,
      hasCarrierException: false,
    }
    const backed = item(CLAIM_TYPE.DAMAGED, 5_000, backedBox)
    const bare = item(CLAIM_TYPE.LOST, 5_000, bareBox)
    const mixed = { amountMinor: 10_000, items: [backed, bare] }
    const decision = evaluatePolicy(base(mixed))
    assert.equal(decision.decision, POLICY_DECISION.REQUIRE_APPROVAL)
    assert.deepEqual(decision.reasons, [POLICY_REASON.NO_EVIDENCE])
  })

  it('when both items have evidence from their own boxes and the total is the limit, then the decision approves', () => {
    const damagedBox = {
      status: SHIPMENT_STATUS.DELIVERED,
      deliveredAt: NOW,
      damageReported: true,
      hasCarrierException: false,
    }
    const damaged = item(CLAIM_TYPE.DAMAGED, 4_000, damagedBox)
    const lost = item(CLAIM_TYPE.LOST, 6_000, lostBox(null))
    const both = { amountMinor: 10_000, items: [damaged, lost] }
    const decision = evaluatePolicy(base(both))
    assert.equal(decision.decision, POLICY_DECISION.AUTO_APPROVE)
  })
})
