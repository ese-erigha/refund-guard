import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

import {
  ACTION_TYPE,
  CHAOS_MODE,
  CLAIM_TYPE,
  HTTP_METHOD,
  OPERATOR_DECISION,
  OUTCOME,
  POLICY_REASON,
  READ_TOOL,
  RUN_STATUS,
  STEP_STATUS,
} from 'refund-guard-domain'

import { ORDER_ID, orderById } from '../src/catalog/orders.ts'
import { paymentKeys, readMatchedItems } from '../src/trace/read-trace.ts'
import { policyLinks } from '../src/trace/policy-sentence.ts'
import type { DisputeDetail } from '../src/services/api/dispute-types.ts'
import { answerRequest } from './fixture-routes.ts'
import { clearFixtures } from './fixture-store.ts'
import { STEP_MS } from './recorded-cases.ts'

beforeEach(() => {
  clearFixtures()
})

describe('fixture routes', () => {
  it('when the health route is called, then it returns ok', async () => {
    const response = call(HTTP_METHOD.GET, '/health', undefined, 0)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true })
  })

  it('when the policy document is requested, then the fixture returns a PDF', async () => {
    const response = call(HTTP_METHOD.GET, '/api/v1/policy/document', undefined, 0)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'application/pdf')
    const bytes = new Uint8Array(await response.arrayBuffer())
    assert.equal(String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0), '%PDF')
  })

  it('when the orders route is called, then the fixture returns the seven shop orders', async () => {
    const response = call(HTTP_METHOD.GET, '/api/v1/orders', undefined, 0)
    const body = (await response.json()) as { orders: { orderId: string }[] }
    assert.equal(response.status, 200)
    assert.equal(body.orders.length, 7)
    assert.equal(body.orders[0]?.orderId, ORDER_ID.MUG)
  })

  it('when one order route is called, then the fixture returns that order', async () => {
    const response = call(HTTP_METHOD.GET, `/api/v1/orders/${ORDER_ID.MUG}`, undefined, 0)
    const body = (await response.json()) as { orderId: string; lines: { boxStatus: string }[] }
    assert.equal(response.status, 200)
    assert.equal(body.orderId, ORDER_ID.MUG)
    assert.equal(body.lines.length, 1)
  })

  it('when a scenario run is posted, then the fixture returns a new dispute id', async () => {
    const response = call(HTTP_METHOD.POST, '/api/v1/scenarios/lost-mug/runs', {}, 0)
    const body = (await response.json()) as { disputeId: string }
    assert.equal(response.status, 202)
    assert.match(body.disputeId, /^d_/)
  })

  it('when MCP lists tools with the public token, then the fixture returns the same tool names', async () => {
    const fixtureCall = {
      method: HTTP_METHOD.POST,
      pathname: '/mcp',
      search: '',
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      now: 0,
      authorization: 'Bearer 42c95d0fff7a4dda81393bf299cdc61a42453df78d685268dd878f6b2da566b5',
    }
    const response = answerRequest(fixtureCall)
    const body = (await response.json()) as { result: { tools: { name: string }[] } }
    assert.equal(response.status, 200)
    assert.deepEqual(
      body.result.tools.map((tool) => tool.name),
      ['start_sandbox', 'list_orders', 'read_order', 'file_claim', 'read_case', 'list_cases', 'decide_case'],
    )
  })

  it('when the visitor sends mug is cracked, then the fixture returns a new dispute id', async () => {
    const claim = { items: [{ lineId: 'mug', claimType: CLAIM_TYPE.DAMAGED }] }
    const response = call(HTTP_METHOD.POST, '/api/v1/disputes', { orderId: ORDER_ID.MUG, customerMessage: 'mug is cracked', claim }, 0)
    assert.equal(response.status, 202)
    const body = (await response.json()) as { disputeId: string; status: string }
    assert.match(body.disputeId, /^d_/)
    assert.equal(body.status, RUN_STATUS.PENDING)
  })

  it('when the lost mug fixture finishes, then it is refunded for $42', async () => {
    const id = await file(ORDER_ID.MUG, 'the mug never came', 0)
    const detail = await read(id, 6 * STEP_MS)
    assert.equal(detail.status, RUN_STATUS.COMPLETED)
    assert.equal(detail.outcome, OUTCOME.REFUNDED)
    assert.equal(detail.amountMinor, 4_200)
    assert.equal(detail.budgetFallback, false)
    assert.equal(detail.steps[0]?.name, READ_TOOL.GET_ORDER)
    assert.equal(detail.steps[1]?.name, READ_TOOL.GET_SHIPMENT_TRACKING)
    assert.equal(detail.steps[2]?.name, READ_TOOL.GET_USER_RISK_PROFILE)
    assert.equal(detail.steps[5]?.name, ACTION_TYPE.REFUND)
    const links = policyLinks(detail.policyReasons, [CLAIM_TYPE.LOST])
    assert.equal(links[0]?.text, 'A lost claim needs a lost box or a carrier exception.')
    assert.equal(detail.policyReasons[0], POLICY_REASON.EVIDENCE_AND_LOW_RISK)
  })

  it('when the mug fixture is still working, then it is not waiting for a decision', async () => {
    const id = await file(ORDER_ID.MUG, 'mug is cracked', 0)
    const early = await read(id, 0)
    const mid = await read(id, STEP_MS)
    assert.equal(early.status, RUN_STATUS.PENDING)
    assert.equal(mid.status, RUN_STATUS.RUNNING)
    assert.equal(mid.steps.length, 1)
  })

  it('when the lamp fixture finishes, then it waits on the same case with a note', async () => {
    const id = await file(ORDER_ID.LAMP, 'the lamp never came', 0)
    const detail = await read(id, 5 * STEP_MS)
    assert.equal(detail.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(detail.amountMinor, 45_000)
    assert.equal(detail.pendingAction?.amountMinor, 45_000)
    assert.equal(detail.brief?.sentences[0]?.text, 'The shipping note for the lamp ($450.00) says lost.')
    assert.equal(detail.budgetFallback, false)
  })

  it('when the denial fixture finishes, then the outcome is denied', async () => {
    const id = await file(ORDER_ID.STALE, 'the coat is ruined', 0)
    const detail = await read(id, 5 * STEP_MS)
    assert.equal(detail.status, RUN_STATUS.COMPLETED)
    assert.equal(detail.outcome, OUTCOME.DENIED)
    assert.equal(detail.policyReasons[0], POLICY_REASON.HIGH_RISK_STALE_CLAIM)
    assert.equal(detail.pendingAction, null)
  })

  it('when the mug and lamp fixture finishes, then both items are listed', async () => {
    const id = await file(ORDER_ID.TWO_BOX, 'the mug is cracked and the lamp never came', 0)
    const detail = await read(id, 6 * STEP_MS)
    const items = readMatchedItems(detail.steps)
    assert.equal(detail.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(items.length, 2)
    assert.equal(items[0]?.claimType, CLAIM_TYPE.DAMAGED)
    assert.equal(items[0]?.amountMinor, 2_800)
    assert.equal(items[1]?.claimType, CLAIM_TYPE.LOST)
    assert.equal(items[1]?.amountMinor, 12_000)
  })

  it('when the two cup fixture finishes, then both cups are candidates and no action is pending', async () => {
    const id = await file(ORDER_ID.CUPS, 'the cup broke', 0)
    const detail = await read(id, 6 * STEP_MS)
    assert.equal(detail.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(detail.pendingAction, null)
    assert.deepEqual(detail.handoff?.candidateLineIds, ['cup-a', 'cup-b'])
    assert.equal(detail.handoff?.reason, 'Two items match.')
  })

  it('when the crash fixture finishes, then the step list has one payment', async () => {
    const id = await file(ORDER_ID.CRASH, 'the bowl never came', 0)
    const detail = await read(id, 8 * STEP_MS)
    assert.equal(detail.outcome, OUTCOME.REFUNDED)
    assert.deepEqual(paymentKeys(detail.steps), [`${id}:refund:6`])
  })

  it('when the fallback fixture plays, then budgetFallback stays true', async () => {
    const id = await file(ORDER_ID.BUDGET, 'the plate is cracked', 0)
    const early = await read(id, 0)
    const done = await read(id, 6 * STEP_MS)
    assert.equal(early.budgetFallback, true)
    assert.equal(done.budgetFallback, true)
    assert.equal(done.steps.length > 0, true)
    assert.equal(done.outcome, OUTCOME.REFUNDED)
  })

  it('when a lookup fault is sent, then the first step fails and the case still finishes', async () => {
    const chaos = { tool: READ_TOOL.GET_ORDER, mode: CHAOS_MODE.TIMEOUT, count: 1 }
    const claim = { items: [{ lineId: 'mug', claimType: CLAIM_TYPE.DAMAGED }] }
    const response = call(HTTP_METHOD.POST, '/api/v1/disputes', { orderId: ORDER_ID.MUG, customerMessage: 'mug is cracked', claim, chaos }, 0)
    const created = (await response.json()) as { disputeId: string }
    const mid = await read(created.disputeId, STEP_MS)
    const done = await read(created.disputeId, 7 * STEP_MS)
    assert.equal(mid.steps[0]?.status, STEP_STATUS.FAILED)
    assert.equal(mid.steps[0]?.name, READ_TOOL.GET_ORDER)
    assert.equal(done.outcome, OUTCOME.REFUNDED)
  })

  it('when the queue is read, then waiting cases are oldest first', async () => {
    const lamp = await file(ORDER_ID.LAMP, 'the lamp never came', 1_000)
    const cups = await file(ORDER_ID.CUPS, 'the cup broke', 5_000)
    await file(ORDER_ID.MUG, 'mug is cracked', 2_000)
    const response = call(HTTP_METHOD.GET, '/api/v1/disputes', undefined, 100_000, `?status=${RUN_STATUS.AWAITING_APPROVAL}`)
    const body = (await response.json()) as { disputes: { disputeId: string }[] }
    assert.equal(body.disputes.length, 2)
    assert.equal(body.disputes[0]?.disputeId, lamp)
    assert.equal(body.disputes[1]?.disputeId, cups)
  })

  it('when reset is posted, then the sandbox cases are gone', async () => {
    const id = await file(ORDER_ID.MUG, 'mug is cracked', 0)
    const reset = call(HTTP_METHOD.POST, '/api/v1/sandboxes/reset', undefined, 50)
    assert.equal(reset.status, 201)
    const gone = call(HTTP_METHOD.GET, `/api/v1/disputes/${id}`, undefined, 50)
    assert.equal(gone.status, 404)
    const list = call(HTTP_METHOD.GET, '/api/v1/disputes', undefined, 50, `?status=${RUN_STATUS.AWAITING_APPROVAL}`)
    const body = (await list.json()) as { disputes: unknown[] }
    assert.deepEqual(body.disputes, [])
  })

  it('when the lamp is approved, then one refund is recorded', async () => {
    const id = await file(ORDER_ID.LAMP, 'the lamp never came', 0)
    const response = call(
      HTTP_METHOD.POST,
      `/api/v1/disputes/${id}/resume`,
      { decision: OPERATOR_DECISION.APPROVE, expectedVersion: 1 },
      5 * STEP_MS,
    )
    assert.equal(response.status, 200)
    const detail = (await response.json()) as DisputeDetail
    assert.equal(detail.outcome, OUTCOME.REFUNDED)
    assert.equal(paymentKeys(detail.steps).length, 1)
  })

  it('when a handoff is approved without a line, then the fixture rejects the body', async () => {
    const id = await file(ORDER_ID.CUPS, 'the cup broke', 0)
    const response = call(
      HTTP_METHOD.POST,
      `/api/v1/disputes/${id}/resume`,
      { decision: OPERATOR_DECISION.APPROVE, expectedVersion: 1 },
      6 * STEP_MS,
    )
    assert.equal(response.status, 400)
  })

  it('when one cup is approved, then the refund uses that cup price', async () => {
    const id = await file(ORDER_ID.CUPS, 'the cup broke', 0)
    const response = call(
      HTTP_METHOD.POST,
      `/api/v1/disputes/${id}/resume`,
      { decision: OPERATOR_DECISION.APPROVE, expectedVersion: 1, lineIds: ['cup-a'] },
      6 * STEP_MS,
    )
    const detail = (await response.json()) as DisputeDetail
    assert.equal(response.status, 200)
    assert.equal(detail.amountMinor, 1_200)
    assert.equal(paymentKeys(detail.steps).length, 1)
  })

  it('when reject has no reason, then the fixture asks for a reason', async () => {
    const id = await file(ORDER_ID.LAMP, 'the lamp never came', 0)
    const response = call(
      HTTP_METHOD.POST,
      `/api/v1/disputes/${id}/resume`,
      { decision: OPERATOR_DECISION.REJECT, expectedVersion: 1 },
      5 * STEP_MS,
    )
    assert.equal(response.status, 400)
  })
})

function call(method: string, pathname: string, body: unknown, now: number, search = ''): Response {
  const fixtureCall = { method, pathname, search, body, now }
  return answerRequest(fixtureCall)
}

async function file(orderId: string, customerMessage: string, now: number): Promise<string> {
  const order = orderById(orderId)
  const items = order?.claim?.items ?? order?.lines.map((line) => ({ lineId: line.lineId, claimType: CLAIM_TYPE.OTHER })) ?? []
  const complaint = { orderId, customerMessage, claim: { items } }
  const response = call(HTTP_METHOD.POST, '/api/v1/disputes', complaint, now)
  const body = (await response.json()) as { disputeId: string }
  return body.disputeId
}

async function read(id: string, now: number): Promise<DisputeDetail> {
  const response = call(HTTP_METHOD.GET, `/api/v1/disputes/${id}`, undefined, now)
  return (await response.json()) as DisputeDetail
}
