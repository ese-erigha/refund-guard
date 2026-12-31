import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ERROR_CODE } from 'refund-guard-domain'

import { useTurnstileMint } from '../../auth/turnstile-client.ts'
import { getDispute } from './disputes.service.ts'

describe('sandbox session', () => {
  it('when a dispute read returns 401, then the client opens a new sandbox and retries', async () => {
    useTurnstileMint(async () => 'checked')
    const paths: string[] = []
    globalThis.fetch = async (input) => {
      const url = new URL(String(input), 'http://fixture')
      paths.push(url.pathname)
      if (url.pathname === '/api/v1/sandboxes') {
        const created = { sandboxToken: 'sb_new', expiresAt: 9_000_000_000_000 }
        return Response.json(created)
      }
      const disputeReads = paths.filter((path) => path.startsWith('/api/v1/disputes/')).length
      if (disputeReads === 1) {
        const error = { code: ERROR_CODE.UNAUTHORIZED, message: 'The sandbox token is invalid.' }
        const body = { error }
        const init = { status: 401 }
        return Response.json(body, init)
      }
      const dispute = { disputeId: 'd_1' }
      return Response.json(dispute)
    }
    const result = await getDispute('d_1')
    assert.equal(result.ok, true)
    assert.deepEqual(paths, ['/api/v1/sandboxes', '/api/v1/disputes/d_1', '/api/v1/sandboxes', '/api/v1/disputes/d_1'])
  })
})
