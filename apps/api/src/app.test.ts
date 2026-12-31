import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ERROR_CODE } from 'refund-guard-domain'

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
    assert.equal(body.error.code, ERROR_CODE.NOT_FOUND)
  })

  it('when MCP is called with no token pair, then the route says the token is not set', async () => {
    const response = await createApp('http://localhost:5173').request('http://localhost/mcp', { method: 'POST' })
    assert.equal(response.status, 401)
    const body = (await response.json()) as { error: { message: string } }
    assert.equal(body.error.message, 'The MCP token is not set.')
  })

  it('when the policy document is requested, then the API returns a PDF', async () => {
    const response = await createApp('http://localhost:5173').request('http://localhost/api/v1/policy/document')
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'application/pdf')
  })
})
