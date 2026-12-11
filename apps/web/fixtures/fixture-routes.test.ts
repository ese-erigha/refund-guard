import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { answerRequest } from './fixture-routes.ts'

describe('fixture routes', () => {
  it('returns ok from /health', async () => {
    const response = answerRequest('/health')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true })
  })
})
