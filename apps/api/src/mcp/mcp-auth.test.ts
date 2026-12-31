import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { MCP_ACCESS, readMcpAccess } from './mcp-auth.ts'

const tokens = { mcpToken: 'operator-token', mcpPublicToken: 'public-token' }

describe('readMcpAccess', () => {
  it('when the operator bearer matches, then the call is the operator', () => {
    assert.equal(readMcpAccess('Bearer operator-token', tokens), MCP_ACCESS.OPERATOR)
  })

  it('when the public bearer matches, then the call is public', () => {
    assert.equal(readMcpAccess('Bearer public-token', tokens), MCP_ACCESS.PUBLIC)
  })

  it('when the bearer token is wrong, then the call is rejected', () => {
    assert.throws(
      () => readMcpAccess('Bearer other-token', tokens),
      (error: unknown) => isAuthMessage(error, 'The MCP token is wrong.'),
    )
  })

  it('when both secrets are missing, then the call says the token is not set', () => {
    const empty = { mcpToken: '', mcpPublicToken: '' }
    assert.throws(
      () => readMcpAccess(null, empty),
      (error: unknown) => isAuthMessage(error, 'The MCP token is not set.'),
    )
  })
})

function isAuthMessage(error: unknown, message: string): boolean {
  if (typeof error !== 'object' || error === null || !('body' in error)) return false
  const body = (error as { body?: { error?: { message?: string } } }).body
  return body?.error?.message === message
}
