import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { RECOMMENDATION, RUN_STATUS } from 'refund-guard-domain'

import { needsCasePoll } from './use-case.ts'

describe('case poll', () => {
  it('when the case is working, then the screen keeps polling', () => {
    assert.equal(needsCasePoll(RUN_STATUS.RUNNING, null), true)
  })

  it('when the case waits and the brief is missing, then the screen keeps polling', () => {
    assert.equal(needsCasePoll(RUN_STATUS.AWAITING_APPROVAL, null), true)
  })

  it('when the case waits and the brief is stored, then the screen stops polling', () => {
    const brief = {
      grounded: true,
      sentences: [{ text: 'The amount is over the limit.', sourceSeqs: [13] }],
      recommendation: RECOMMENDATION.APPROVE,
      recommendationReason: { text: 'The box is lost.', sourceSeqs: [8] },
    }
    assert.equal(needsCasePoll(RUN_STATUS.AWAITING_APPROVAL, brief), false)
  })
})
