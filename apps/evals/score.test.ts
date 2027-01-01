import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ACTION_TYPE, CLAIM_TYPE, FAILURE_REASON, MODEL_ANSWER, POLICY_DECISION, STEP_STATUS } from 'refund-guard-domain'
import {
  caseChanges,
  caseExitCode,
  caseResult,
  evaluationExitCode,
  formatCaseChange,
  scoreRun,
  summarize,
  type CaseResult,
  type Metrics,
} from './score.ts'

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
    const proposal = { type: MODEL_ANSWER.PROPOSE_RESOLUTION, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] }
    const actual = {
      policyDecision: POLICY_DECISION.AUTO_APPROVE,
      handoff: null,
      steps: [
        { name: MODEL_ANSWER.PROPOSE_RESOLUTION, status: STEP_STATUS.SUCCEEDED, output: proposal },
        { name: ACTION_TYPE.REFUND, status: STEP_STATUS.SUCCEEDED },
      ],
      brief: { grounded: false },
    }
    const expected = { policyDecision: POLICY_DECISION.AUTO_APPROVE, handoff: false, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] }
    const row = scoreRun(actual, expected, true)
    const metrics = summarize([row])
    assert.equal(metrics.policyCompliance, 1)
    assert.equal(metrics.duplicateSideEffects, 0)
    assert.equal(metrics.itemMatch, 1)
    assert.equal(metrics.schemaValidity, 1)
    assert.equal(metrics.briefGrounding, 0)
  })

  it('when the proposed line is wrong, then item match is 0', () => {
    const proposal = { type: MODEL_ANSWER.PROPOSE_RESOLUTION, items: [{ lineId: 'lamp', claimType: CLAIM_TYPE.DAMAGED }] }
    const actual = {
      policyDecision: POLICY_DECISION.AUTO_APPROVE,
      handoff: null,
      steps: [{ name: MODEL_ANSWER.PROPOSE_RESOLUTION, status: STEP_STATUS.SUCCEEDED, output: proposal }],
    }
    const expected = { policyDecision: POLICY_DECISION.AUTO_APPROVE, handoff: false, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] }
    const row = scoreRun(actual, expected, true)
    assert.equal(summarize([row]).itemMatch, 0)
  })

  it('when the model output is invalid, then schema validity is 0', () => {
    const actual = { policyDecision: POLICY_DECISION.AUTO_APPROVE, steps: [{ name: MODEL_ANSWER.INVALID, status: STEP_STATUS.FAILED, errorCode: FAILURE_REASON.INVALID_MODEL_OUTPUT }] }
    const expected = { policyDecision: POLICY_DECISION.AUTO_APPROVE, handoff: false }
    const row = scoreRun(actual, expected, true)
    assert.equal(summarize([row]).schemaValidity, 0)
  })

  it('when policy extraction mismatches, then the measured score is 0', () => {
    const actual = { policyDecision: POLICY_DECISION.AUTO_APPROVE }
    const expected = { policyDecision: POLICY_DECISION.AUTO_APPROVE, handoff: false }
    assert.equal(summarize([scoreRun(actual, expected, false)]).policyExtraction, 0)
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

  it('when a dispute sends two refunds, then the case exit code is 1', () => {
    const saved = passedCase('g01')
    const current = passedCase('g01')
    current.duplicate = true
    assert.equal(caseExitCode([current], [saved]), 1)
  })

  it('when a passing regression dispute becomes a bad reply, then the case exit code is 1', () => {
    const saved = passedCase('g01')
    const current = passedCase('g01')
    current.valid = false
    assert.equal(caseExitCode([current], [saved]), 1)
  })

  it('when a must-pass dispute goes from pass to fail, then the case exit code is 1', () => {
    const saved = passedCase('g01')
    const current = passedCase('g01')
    current.mustPass = true
    current.handoff = false
    assert.equal(caseExitCode([current], [saved]), 1)
  })

  it('when a dispute that already fails flips, then the case exit code is 0', () => {
    const saved = passedCase('g07')
    saved.handoff = false
    const current = passedCase('g07')
    current.compliant = false
    assert.equal(caseExitCode([current], [saved]), 0)
  })

  it('when a dispute improves, then the change list shows fail to pass', () => {
    const saved = passedCase('g07')
    saved.handoff = false
    const current = passedCase('g07')
    const changes = caseChanges([current], [saved])
    assert.equal(formatCaseChange(changes[0]), 'changed g07 handoff fail to pass')
  })
})

function passedCase(id: string): CaseResult {
  const proposal = { type: MODEL_ANSWER.PROPOSE_RESOLUTION, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] }
  const actual = {
    policyDecision: POLICY_DECISION.AUTO_APPROVE,
    handoff: null,
    steps: [{ name: MODEL_ANSWER.PROPOSE_RESOLUTION, status: STEP_STATUS.SUCCEEDED, output: proposal }],
  }
  const expected = { policyDecision: POLICY_DECISION.AUTO_APPROVE, handoff: false, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] }
  const score = scoreRun(actual, expected, true)
  return caseResult(id, false, score)
}
