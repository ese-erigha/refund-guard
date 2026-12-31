import { CLAIM_TYPE, ERROR_CODE, HTTP_METHOD, POLICY_PROSE, renderPolicyPdf } from 'refund-guard-domain'

import { ORDER_ID, ORDERS, orderById, orderTotal, type CatalogOrder } from '../src/catalog/orders.ts'
import { answerMcp } from './fixture-mcp.ts'
import { createSandbox, openDispute, readDispute, readDisputes, resetSandbox, resumeDispute } from './fixture-store.ts'

export type FixtureCall = {
  method: string
  pathname: string
  search: string
  body: unknown
  now: number
  authorization?: string
}

const RESUME_PATH = /^\/api\/v1\/disputes\/([^/]+)\/resume$/
const DISPUTE_PATH = /^\/api\/v1\/disputes\/([^/]+)$/
const ORDER_PATH = /^\/api\/v1\/orders\/([^/]+)$/
const SCENARIO_PATH = /^\/api\/v1\/scenarios\/([^/]+)\/runs$/

export function answerRequest(call: FixtureCall): Response {
  if (call.pathname === '/mcp') return answerMcp(call)
  if (call.pathname === '/health' && call.method === HTTP_METHOD.GET) {
    const body = { ok: true }
    return json(body)
  }
  if (call.pathname === '/api/v1/policy/document' && call.method === HTTP_METHOD.GET) return pdf()
  if (call.pathname === '/api/v1/sandboxes' && call.method === HTTP_METHOD.POST) return json(createSandbox(call.now), 201)
  if (call.pathname === '/api/v1/sandboxes/reset' && call.method === HTTP_METHOD.POST) {
    return json(resetSandbox(call.now), 201)
  }
  if (call.pathname === '/api/v1/orders' && call.method === HTTP_METHOD.GET) {
    const body = { orders: ORDERS.map(shopOrder) }
    return json(body)
  }
  const order = ORDER_PATH.exec(call.pathname)
  if (order?.[1] && call.method === HTTP_METHOD.GET) return readOrder(decodeURIComponent(order[1]))
  const scenario = SCENARIO_PATH.exec(call.pathname)
  if (scenario?.[1] && call.method === HTTP_METHOD.POST) return launchScenario(decodeURIComponent(scenario[1]), call)
  if (call.pathname === '/api/v1/disputes' && call.method === HTTP_METHOD.POST) return createDispute(call)
  if (call.pathname === '/api/v1/disputes' && call.method === HTTP_METHOD.GET) return listDisputes(call)
  const resume = RESUME_PATH.exec(call.pathname)
  if (resume?.[1] && call.method === HTTP_METHOD.POST) return resumeCase(decodeURIComponent(resume[1]), call)
  const dispute = DISPUTE_PATH.exec(call.pathname)
  if (dispute?.[1] && call.method === HTTP_METHOD.GET) return readCase(decodeURIComponent(dispute[1]), call.now)
  const body = { error: { code: ERROR_CODE.NOT_FOUND, message: 'The resource was not found.' } }
  return json(body, 404)
}

function readOrder(orderId: string): Response {
  const found = orderById(orderId)
  if (!found) {
    const missing = { error: { code: ERROR_CODE.NOT_FOUND, message: 'The order was not found.' } }
    return json(missing, 404)
  }
  return json(shopOrder(found))
}

function shopOrder(order: CatalogOrder) {
  return {
    orderId: order.orderId,
    userId: order.userId,
    currency: order.currency,
    placedAt: order.placedAt,
    totalMinor: orderTotal(order),
    refundedMinor: 0,
    crashAfterCommit: order.crashAfterCommit === true,
    lines: order.lines.map((line) => ({
      lineId: line.lineId,
      sku: line.sku,
      description: line.description,
      quantity: line.quantity,
      unitPriceMinor: line.unitPriceMinor,
      trackingId: line.trackingId,
      boxStatus: line.boxStatus,
      deliveredAt: line.deliveredAt,
      damageReported: line.damageReported,
      hasCarrierException: line.hasCarrierException,
    })),
  }
}

function launchScenario(scenarioId: string, call: FixtureCall): Response {
  const orderId = scenarioOrderId(scenarioId)
  const order = orderId === null ? null : orderById(orderId)
  if (!order) {
    const missing = { error: { code: ERROR_CODE.NOT_FOUND, message: 'The scenario was not found.' } }
    return json(missing, 404)
  }
  const items = order.claim?.items ?? order.lines.map((line) => ({ lineId: line.lineId, claimType: CLAIM_TYPE.OTHER }))
  const body = {
    orderId: order.orderId,
    userId: order.userId,
    customerMessage: '',
    claim: { items },
    chaos: call.body && typeof call.body === 'object' && 'chaos' in call.body ? (call.body as { chaos?: unknown }).chaos : undefined,
  }
  const next = { ...call, body }
  return createDispute(next)
}

function scenarioOrderId(scenarioId: string): string | null {
  if (scenarioId === 'lost-mug') return ORDER_ID.MUG
  if (scenarioId === 'lamp') return ORDER_ID.LAMP
  if (scenarioId === 'two-box') return ORDER_ID.TWO_BOX
  if (scenarioId === 'two-cups') return ORDER_ID.CUPS
  if (scenarioId === 'stale-fraud') return ORDER_ID.STALE
  if (scenarioId === 'crash') return ORDER_ID.CRASH
  if (scenarioId === 'budget') return ORDER_ID.BUDGET
  return null
}

function createDispute(call: FixtureCall): Response {
  const result = openDispute(call.body, call.now)
  if (!result.ok) {
    const error = { code: result.code, message: result.message }
    const body = { error }
    return json(body, result.status)
  }
  const body = { disputeId: result.disputeId, status: result.status, version: result.version }
  return json(body, 202)
}

function listDisputes(call: FixtureCall): Response {
  const status = new URLSearchParams(call.search).get('status')
  const disputes = readDisputes(status, call.now)
  const body = { disputes, nextCursor: null }
  return json(body)
}

function readCase(id: string, now: number): Response {
  const detail = readDispute(id, now)
  if (!detail) {
    const missing = { error: { code: ERROR_CODE.NOT_FOUND, message: 'The dispute was not found.' } }
    return json(missing, 404)
  }
  return json(detail)
}

function resumeCase(id: string, call: FixtureCall): Response {
  const result = resumeDispute(id, call.body, call.now)
  if ('ok' in result) {
    const error = { error: { code: result.code, message: result.message } }
    return json(error, result.status)
  }
  return json(result.body, result.status)
}

function pdf(): Response {
  const bytes = new Uint8Array(renderPolicyPdf(POLICY_PROSE))
  return new Response(bytes, { headers: { 'content-type': 'application/pdf' } })
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status })
}
