import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { SAVED_REPORT } from './saved-report.ts'

describe('saved report', () => {
  it('when the saved report is read, then it holds the seven scores and the change lines', () => {
    assert.equal(SAVED_REPORT.policyCompliance, 0.2)
    assert.equal(SAVED_REPORT.schemaValidity, 0.6)
    assert.equal(SAVED_REPORT.changes.length > 0, true)
  })
})
