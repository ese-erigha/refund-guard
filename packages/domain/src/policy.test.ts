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
    const decision = evaluatePolicy(base({ disputeUserId: 'user-2' }))
    assert.equal(decision.decision, POLICY_DECISION.AUTO_DENY)
    assert.deepEqual(decision.reasons, [POLICY_REASON.ORDER_USER_MISMATCH])
  })

  it('when the order has no refundable balance, then the decision denies the claim', () => {
    const decision = evaluatePolicy(base({ refundableMinor: 0 }))
    assert.equal(decision.decision, POLICY_DECISION.AUTO_DENY)
    assert.deepEqual(decision.reasons, [POLICY_REASON.NOTHING_REFUNDABLE])
  })

  it('when a high-risk claim was delivered exactly at the window, then it is not stale', () => {
    const deliveredAt = NOW - DEMO_STALE_DELIVERY_DAYS * DAY_MS
    const decision = evaluatePolicy(
      base({
        riskTier: RISK_TIER.HIGH,
        items: [item(CLAIM_TYPE.DAMAGED, 4_200, { status: SHIPMENT_STATUS.DELIVERED, deliveredAt, damageReported: true, hasCarrierException: false })],
      }),
    )
    assert.equal(decision.decision, POLICY_DECISION.REQUIRE_APPROVAL)
    assert.deepEqual(decision.reasons, [POLICY_REASON.HIGH_RISK])
  })

  it('when a high-risk claim is one millisecond past the window, then the decision denies it', () => {
    const deliveredAt = NOW - DEMO_STALE_DELIVERY_DAYS * DAY_MS - 1
    const decision = evaluatePolicy(
      base({
        riskTier: RISK_TIER.HIGH,
        items: [item(CLAIM_TYPE.DAMAGED, 4_200, { status: SHIPMENT_STATUS.DELIVERED, deliveredAt, damageReported: true, hasCarrierException: false })],
      }),
    )
    assert.equal(decision.decision, POLICY_DECISION.AUTO_DENY)
    assert.deepEqual(decision.reasons, [POLICY_REASON.HIGH_RISK_STALE_CLAIM])
  })

  it('when the currency is not the policy currency, then a person must decide', () => {
    const decision = evaluatePolicy(base({ currency: 'EUR' }))
    assert.equal(decision.decision, POLICY_DECISION.REQUIRE_APPROVAL)
    assert.deepEqual(decision.reasons, [POLICY_REASON.UNSUPPORTED_CURRENCY])
  })

  it('when the amount is the limit and the risk is low and every item has evidence, then the decision approves', () => {
    const decision = evaluatePolicy(base({ amountMinor: DEMO_AUTO_APPROVE_MAX_MINOR, refundableMinor: DEMO_AUTO_APPROVE_MAX_MINOR }))
    assert.equal(decision.decision, POLICY_DECISION.AUTO_APPROVE)
    assert.deepEqual(decision.reasons, [POLICY_REASON.EVIDENCE_AND_LOW_RISK])
  })

  it('when the amount is one cent over the limit, then a person must decide', () => {
    const decision = evaluatePolicy(base({ amountMinor: DEMO_AUTO_APPROVE_MAX_MINOR + 1, refundableMinor: DEMO_AUTO_APPROVE_MAX_MINOR + 1 }))
    assert.equal(decision.decision, POLICY_DECISION.REQUIRE_APPROVAL)
    assert.deepEqual(decision.reasons, [POLICY_REASON.AMOUNT_OVER_LIMIT])
  })

  it('when one of two items lacks evidence, then a person must decide', () => {
    const backed = item(CLAIM_TYPE.DAMAGED, 5_000, {
      status: SHIPMENT_STATUS.DELIVERED,
      deliveredAt: NOW,
      damageReported: true,
      hasCarrierException: false,
    })
    const bare = item(CLAIM_TYPE.LOST, 5_000, {
      status: SHIPMENT_STATUS.DELIVERED,
      deliveredAt: NOW,
      damageReported: false,
      hasCarrierException: false,
    })
    const decision = evaluatePolicy(base({ amountMinor: 10_000, items: [backed, bare] }))
    assert.equal(decision.decision, POLICY_DECISION.REQUIRE_APPROVAL)
    assert.deepEqual(decision.reasons, [POLICY_REASON.NO_EVIDENCE])
  })

  it('when both items have evidence from their own boxes and the total is the limit, then the decision approves', () => {
    const damaged = item(CLAIM_TYPE.DAMAGED, 4_000, {
      status: SHIPMENT_STATUS.DELIVERED,
      deliveredAt: NOW,
      damageReported: true,
      hasCarrierException: false,
    })
    const lost = item(CLAIM_TYPE.LOST, 6_000, lostBox(null))
    const decision = evaluatePolicy(base({ amountMinor: 10_000, items: [damaged, lost] }))
    assert.equal(decision.decision, POLICY_DECISION.AUTO_APPROVE)
  })
})
