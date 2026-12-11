import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { RUN_STATUS } from 'refund-guard-domain'

import { BUDGET_BANNER, briefLabel, canApproveSelected, canReject, showsDecision } from './decision-state.ts'

describe('decision state', () => {
  it('when the case is working or finished, then the decision controls stay hidden', () => {
    assert.equal(showsDecision(RUN_STATUS.PENDING), false)
    assert.equal(showsDecision(RUN_STATUS.RUNNING), false)
    assert.equal(showsDecision(RUN_STATUS.COMPLETED), false)
    assert.equal(showsDecision(RUN_STATUS.FAILED), false)
  })

  it('when the case is waiting, then the decision controls show', () => {
    assert.equal(showsDecision(RUN_STATUS.AWAITING_APPROVAL), true)
  })

  it('when the reject reason is empty, then reject stays disabled', () => {
    assert.equal(canReject(''), false)
    assert.equal(canReject('   '), false)
  })

  it('when the reject reason is typed, then reject can be sent', () => {
    assert.equal(canReject('The box arrived intact.'), true)
  })

  it('when no line is checked, then approve selected stays disabled', () => {
    assert.equal(canApproveSelected([]), false)
  })

  it('when a line is checked, then approve selected can be sent', () => {
    assert.equal(canApproveSelected(['cup-red']), true)
  })

  it('when the brief is not grounded, then the plain summary label shows', () => {
    assert.equal(briefLabel(false), 'Plain summary')
    assert.equal(briefLabel(true), null)
  })

  it('when the budget flag is described, then the banner sentence is the required text', () => {
    assert.equal(
      BUDGET_BANNER,
      'Live model budget reached for today. This run uses the scripted planner. The engine, policy, and ledger are the same.',
    )
  })
})
