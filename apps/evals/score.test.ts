import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { scoreRun, summarize } from './score.ts'

describe('evaluation score', () => {
  it('when every dispute matches and one refund is stored, then compliance is 1 and duplicates are 0', () => {
    const row = scoreRun(
      {
        policyDecision: 'AUTO_APPROVE',
        handoff: null,
        steps: [{ name: 'refund', status: 'succeeded' }],
        brief: { grounded: false },
      },
      { policyDecision: 'AUTO_APPROVE', handoff: false },
    )
    const metrics = summarize([row])
    assert.equal(metrics.policyCompliance, 1)
    assert.equal(metrics.duplicateSideEffects, 0)
    assert.equal(metrics.briefGrounding, 0)
  })
})
