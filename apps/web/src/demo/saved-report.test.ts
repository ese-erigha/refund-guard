import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import baseline from '../../../evals/baseline.json' with { type: 'json' }
import { SAVED_REPORT } from './saved-report.ts'

describe('saved report', () => {
  it('when the saved report is read, then it matches the evaluation baseline', () => {
    assert.equal(SAVED_REPORT.policyCompliance, baseline.metrics.policyCompliance)
    assert.equal(SAVED_REPORT.duplicateSideEffects, baseline.metrics.duplicateSideEffects)
    assert.equal(SAVED_REPORT.schemaValidity, baseline.metrics.schemaValidity)
    assert.equal(SAVED_REPORT.itemMatch, baseline.metrics.itemMatch)
    assert.equal(SAVED_REPORT.handoff, baseline.metrics.handoff)
    assert.equal(SAVED_REPORT.briefGrounding, baseline.metrics.briefGrounding)
    assert.equal(SAVED_REPORT.policyExtraction, baseline.metrics.policyExtraction)
  })
})
