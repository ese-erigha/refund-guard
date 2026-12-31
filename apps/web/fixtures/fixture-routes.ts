import { ERROR_CODE, HTTP_METHOD, POLICY_PROSE, renderPolicyPdf } from 'refund-guard-domain'

import { createSandbox, openDispute, readDispute, readDisputes, resetSandbox, resumeDispute } from './fixture-store.ts'

export type FixtureCall = {
  method: string
  pathname: string
  search: string
  body: unknown
  now: number
}

const RESUME_PATH = /^\/api\/v1\/disputes\/([^/]+)\/resume$/
const DISPUTE_PATH = /^\/api\/v1\/disputes\/([^/]+)$/

export function answerRequest(call: FixtureCall): Response {
  if (call.pathname === '/health' && call.method === HTTP_METHOD.GET) {
    const body = { ok: true }
    return json(body)
  }
  if (call.pathname === '/api/v1/policy/document' && call.method === HTTP_METHOD.GET) return pdf()
  if (call.pathname === '/api/v1/sandboxes' && call.method === HTTP_METHOD.POST) return json(createSandbox(call.now), 201)
  if (call.pathname === '/api/v1/sandboxes/reset' && call.method === HTTP_METHOD.POST) {
    return json(resetSandbox(call.now), 201)
  }
  if (call.pathname === '/api/v1/disputes' && call.method === HTTP_METHOD.POST) return createDispute(call)
  if (call.pathname === '/api/v1/disputes' && call.method === HTTP_METHOD.GET) return listDisputes(call)
  const resume = RESUME_PATH.exec(call.pathname)
  if (resume?.[1] && call.method === HTTP_METHOD.POST) return resumeCase(decodeURIComponent(resume[1]), call)
  const dispute = DISPUTE_PATH.exec(call.pathname)
  if (dispute?.[1] && call.method === HTTP_METHOD.GET) return readCase(decodeURIComponent(dispute[1]), call.now)
  const body = { error: { code: ERROR_CODE.NOT_FOUND, message: 'The resource was not found.' } }
  return json(body, 404)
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
