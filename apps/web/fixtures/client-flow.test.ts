import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

import { CLAIM_TYPE, HTTP_METHOD, READ_TOOL } from 'refund-guard-domain'

import { ORDER_ID } from '../src/catalog/orders.ts'
import type { CreatedDispute } from '../src/services/api/dispute-types.ts'
import { getHealth } from '../src/services/api/http-client.ts'
import { sendComplaint, sendComplaintWithFault } from '../src/services/api/disputes.service.ts'
import type { ApiResult } from '../src/services/api/http-client.ts'
import { answerRequest } from './fixture-routes.ts'
import { clearFixtures } from './fixture-store.ts'

beforeEach(() => {
  clearFixtures()
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), 'http://fixture')
    const raw = init?.body
    const body = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined
    const call = {
      method: init?.method ?? HTTP_METHOD.GET,
      pathname: url.pathname,
      search: url.search,
      body,
      now: 0,
    }
    return answerRequest(call)
  }
})

describe('client flow', () => {
  it('when the health client runs, then it reports the fixture is up', async () => {
    const body = await getHealth()
    assert.deepEqual(body, { ok: true })
  })

  it('when the visitor sends mug is cracked, then the client receives a case id', async () => {
    let seen: unknown
    globalThis.fetch = async (input, init) => {
      const raw = init?.body
      seen = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined
      const url = new URL(String(input), 'http://fixture')
      const call = {
        method: init?.method ?? HTTP_METHOD.GET,
        pathname: url.pathname,
        search: url.search,
        body: seen,
        now: 0,
      }
      return answerRequest(call)
    }
    const claim = { items: [{ lineId: 'mug', claimType: CLAIM_TYPE.DAMAGED }] }
    const complaint = { orderId: ORDER_ID.MUG, userId: 'user-low', customerMessage: 'mug is cracked', claim }
    const result = await sendComplaint(complaint)
    assert.equal(result.ok, true)
    const body = seen as { orderId?: string; customerMessage?: string; disputeId?: string; userId?: string }
    assert.equal(body.orderId, ORDER_ID.MUG)
    assert.equal(body.userId, 'user-low')
    assert.equal(body.customerMessage, 'mug is cracked')
    assert.match(body.disputeId ?? '', /^d_/)
    assert.match(disputeId(result), /^d_/)
  })

  it('when the fault toggle is on, then the client passes the fault through', async () => {
    let seen: unknown
    globalThis.fetch = async (input, init) => {
      const raw = init?.body
      seen = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined
      const url = new URL(String(input), 'http://fixture')
      const call = {
        method: init?.method ?? HTTP_METHOD.GET,
        pathname: url.pathname,
        search: url.search,
        body: seen,
        now: 0,
      }
      return answerRequest(call)
    }
    const claim = { items: [{ lineId: 'mug', claimType: CLAIM_TYPE.DAMAGED }] }
    const complaint = { orderId: ORDER_ID.MUG, userId: 'user-low', customerMessage: 'mug is cracked', claim }
    const result = await sendComplaintWithFault(complaint)
    assert.equal(result.ok, true)
    const body = seen as { chaos?: { tool: string } }
    assert.equal(body.chaos?.tool, READ_TOOL.GET_ORDER)
  })
})

function disputeId(result: ApiResult<CreatedDispute>): string {
  if (!result.ok) return ''
  return result.body.disputeId
}
