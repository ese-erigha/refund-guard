import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createApp } from './app.ts'

describe('the API', () => {
  it('returns ok from /health', async () => {
    const response = await createApp('http://localhost:5173').request('http://localhost/health')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true })
  })

  it('returns the error body for an unknown /api/v1 route', async () => {
    const response = await createApp('http://localhost:5173').request('http://localhost/api/v1/items')
    assert.equal(response.status, 404)
    const body = (await response.json()) as { error: { code: string } }
    assert.equal(body.error.code, 'not_found')
  })
})
