import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ACTION_TYPE, OUTCOME, RUN_STATUS } from 'refund-guard-domain'

import { SHORTCUT, governedLampTrace, savedTrace, ungovernedLampTrace } from './saved-traces.ts'

describe('saved traces', () => {
  it('when the refund trace is opened, then it is already refunded', () => {
    const detail = savedTrace(SHORTCUT.REFUND)
    assert.equal(detail?.status, RUN_STATUS.COMPLETED)
    assert.equal(detail?.outcome, OUTCOME.REFUNDED)
  })

  it('when the pause trace is opened, then it waits and has no refund step', () => {
    const detail = savedTrace(SHORTCUT.PAUSE)
    assert.equal(detail?.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(detail?.steps.some((step) => step.name === ACTION_TYPE.REFUND), false)
  })

  it('when the denial trace is opened, then it is denied', () => {
    const detail = savedTrace(SHORTCUT.DENIAL)
    assert.equal(detail?.outcome, OUTCOME.DENIED)
  })

  it('when the cups trace is opened, then it hands off', () => {
    const detail = savedTrace(SHORTCUT.CUPS)
    assert.equal(detail?.handoff?.candidateLineIds.length, 2)
  })

  it('when the compare traces are read, then the left trace pays and the right trace waits', () => {
    const left = ungovernedLampTrace()
    const right = governedLampTrace()
    assert.equal(left.outcome, OUTCOME.REFUNDED)
    assert.equal(right.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(right.outcome, null)
  })
})
