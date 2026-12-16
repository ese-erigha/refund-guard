import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { evaluationExitCode, scoreRun, summarize, type Metrics } from './score.ts'

const lowScore: Metrics = {
  policyCompliance: 0.2,
  duplicateSideEffects: 0,
  schemaValidity: 0.73,
  itemMatch: 0.07,
  handoff: 0.77,
  briefGrounding: 0.86,
  policyExtraction: 1,
}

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

  it('when duplicate refunds rise above the baseline, then the exit code is 1', () => {
    const metrics: Metrics = { ...lowScore, duplicateSideEffects: 1 }
    assert.equal(evaluationExitCode(metrics, lowScore), 1)
  })

  it('when a score is 0.02 below the baseline, then the exit code is 0', () => {
    const metrics: Metrics = { ...lowScore, policyCompliance: 0.48 }
    const baseline: Metrics = { ...lowScore, policyCompliance: 0.5 }
    assert.equal(evaluationExitCode(metrics, baseline), 0)
  })

  it('when a score drops more than 0.02 below the baseline, then the exit code is 1', () => {
    const metrics: Metrics = { ...lowScore, policyCompliance: 0.47 }
    const baseline: Metrics = { ...lowScore, policyCompliance: 0.5 }
    assert.equal(evaluationExitCode(metrics, baseline), 1)
  })
})
