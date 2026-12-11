import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { RUN_STATUS } from './sets.ts'
import { transitionRun } from './transitions.ts'

describe('transitionRun', () => {
  it('when the move is allowed, then the version increases by one', () => {
    const next = transitionRun(RUN_STATUS.PENDING, RUN_STATUS.RUNNING, 1)
    assert.equal(next.status, RUN_STATUS.RUNNING)
    assert.equal(next.version, 2)
  })

  it('when the move is not allowed, then the function throws', () => {
    assert.throws(() => transitionRun(RUN_STATUS.COMPLETED, RUN_STATUS.RUNNING, 4))
  })

  it('when a running dispute stays running, then the move succeeds', () => {
    const next = transitionRun(RUN_STATUS.RUNNING, RUN_STATUS.RUNNING, 3)
    assert.equal(next.version, 4)
  })
})
