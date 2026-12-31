import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import baseline from '../../../evals/baseline.json' with { type: 'json' }
import { SAVED_REPORT } from './saved-report.ts'

describe('saved report', () => {
  it('when the saved report is read, then it matches the evaluation baseline', () => {
    assert.equal(SAVED_REPORT.policyCompliance, baseline.policyCompliance)
    assert.equal(SAVED_REPORT.duplicateSideEffects, baseline.duplicateSideEffects)
    assert.equal(SAVED_REPORT.schemaValidity, baseline.schemaValidity)
    assert.equal(SAVED_REPORT.itemMatch, baseline.itemMatch)
    assert.equal(SAVED_REPORT.handoff, baseline.handoff)
    assert.equal(SAVED_REPORT.briefGrounding, baseline.briefGrounding)
    assert.equal(SAVED_REPORT.policyExtraction, baseline.policyExtraction)
  })
})
