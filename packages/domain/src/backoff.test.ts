import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { backoffMs } from './backoff.ts'
import { BACKOFF_MIN_MS } from './constants.ts'

describe('backoffMs', () => {
  it('when the random value is zero, then the wait is the minimum', () => {
    assert.equal(backoffMs(1, () => 0), BACKOFF_MIN_MS)
  })

  it('when the random value is just under one on the third retry, then the wait stays under two seconds', () => {
    const wait = backoffMs(3, () => 0.999)
    assert.equal(wait < 2_000, true)
    assert.equal(wait >= BACKOFF_MIN_MS, true)
  })
})
