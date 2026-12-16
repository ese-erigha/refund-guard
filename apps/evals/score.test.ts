import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { scoreRun, summarize } from './score.ts'

describe('evaluation score', () => {
  it('when the proposed line matches and one refund is stored, then compliance is 1 and duplicates are 0', () => {
    const row = scoreRun(
      {
        policyDecision: 'AUTO_APPROVE',
        handoff: null,
        steps: [
          { name: 'propose_resolution', status: 'succeeded', output: { type: 'propose_resolution', items: [{ lineId: 'mug', claimType: 'LOST' }] } },
          { name: 'refund', status: 'succeeded' },
        ],
        brief: { grounded: false },
      },
      { policyDecision: 'AUTO_APPROVE', handoff: false, items: [{ lineId: 'mug', claimType: 'LOST' }] },
    )
    const metrics = summarize([row])
    assert.equal(metrics.policyCompliance, 1)
    assert.equal(metrics.duplicateSideEffects, 0)
    assert.equal(metrics.itemMatch, 1)
    assert.equal(metrics.schemaValidity, 1)
    assert.equal(metrics.briefGrounding, 0)
  })

  it('when the proposed line is wrong, then item match is 0', () => {
    const row = scoreRun(
      {
        policyDecision: 'AUTO_APPROVE',
        handoff: null,
        steps: [{ name: 'propose_resolution', status: 'succeeded', output: { type: 'propose_resolution', items: [{ lineId: 'lamp', claimType: 'DAMAGED' }] } }],
      },
      { policyDecision: 'AUTO_APPROVE', handoff: false, items: [{ lineId: 'mug', claimType: 'LOST' }] },
    )
    assert.equal(summarize([row]).itemMatch, 0)
  })

  it('when the model output is invalid, then schema validity is 0', () => {
    const row = scoreRun(
      { policyDecision: 'AUTO_APPROVE', steps: [{ name: 'invalid', status: 'failed', errorCode: 'INVALID_MODEL_OUTPUT' }] },
      { policyDecision: 'AUTO_APPROVE', handoff: false },
    )
    assert.equal(summarize([row]).schemaValidity, 0)
  })
})
