import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  CLAIM_TYPE,
  FAILURE_REASON,
  MODEL_MODE,
  OUTCOME,
  POLICY_DECISION,
  POLICY_REASON,
  POLICY_STATUS,
  READ_TOOL,
  RISK_TIER,
  RUN_STATUS,
  STEP_ACTOR,
  STEP_KIND,
  STEP_NAME,
  isMember,
} from './sets.ts'

describe('closed sets', () => {
  it('when a string is not a member, then each set rejects it', () => {
    assert.equal(isMember(RUN_STATUS, 'asleep'), false)
    assert.equal(isMember(OUTCOME, 'pending'), false)
    assert.equal(isMember(FAILURE_REASON, 'timeout'), false)
    assert.equal(isMember(CLAIM_TYPE, 'stolen'), false)
    assert.equal(isMember(RISK_TIER, 'none'), false)
    assert.equal(isMember(POLICY_DECISION, 'maybe'), false)
    assert.equal(isMember(POLICY_REASON, 'because'), false)
    assert.equal(isMember(READ_TOOL, 'refund'), false)
    assert.equal(isMember(STEP_KIND, 'note'), false)
    assert.equal(isMember(STEP_ACTOR, 'robot'), false)
    assert.equal(isMember(STEP_NAME, 'note'), false)
    assert.equal(isMember(POLICY_STATUS, 'maybe'), false)
    assert.equal(isMember(MODEL_MODE, 'shadow'), false)
  })

  it('when the value is a member, then the set accepts it', () => {
    assert.equal(isMember(RUN_STATUS, RUN_STATUS.RUNNING), true)
    assert.equal(isMember(CLAIM_TYPE, CLAIM_TYPE.DAMAGED), true)
  })
})
