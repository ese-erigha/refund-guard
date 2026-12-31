import { ERROR_CODE, HTTP_METHOD, OPERATOR_DECISION, isMember } from 'refund-guard-domain'

import { ORDERS, orderById, orderTotal, type CatalogOrder } from '../src/catalog/orders.ts'
import type { FixtureCall } from './fixture-routes.ts'
import { createSandbox, openDispute, readDispute, readDisputes, resumeDispute } from './fixture-store.ts'

const PUBLIC_TOKEN = '42c95d0fff7a4dda81393bf299cdc61a42453df78d685268dd878f6b2da566b5'
const TOOL_CALL = 'tools/call'

const MCP_TOOL = {
  START_SANDBOX: 'start_sandbox',
  LIST_ORDERS: 'list_orders',
  READ_ORDER: 'read_order',
  FILE_CLAIM: 'file_claim',
  READ_CASE: 'read_case',
  LIST_CASES: 'list_cases',
  DECIDE_CASE: 'decide_case',
} as const

export function answerMcp(call: FixtureCall): Response {
  if (!tokenOk(call.authorization, PUBLIC_TOKEN)) {
    const body = { error: { code: ERROR_CODE.UNAUTHORIZED, message: 'The MCP token is wrong.' } }
    return Response.json(body, { status: 401 })
  }
  if (call.method !== HTTP_METHOD.POST) {
    const body = { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }
    return Response.json(body, { status: 405 })
  }
  const payload = asRecord(call.body)
  const id = payload.id ?? null
  const method = textField(payload, 'method')
  if (method === 'initialize') return rpc(id, serverInfo())
  if (method === 'tools/list') return rpc(id, toolList())
  if (method !== TOOL_CALL) return rpcError(id, -32601, 'The method is unknown.')
  const params = asRecord(payload.params)
  const result = callTool(textField(params, 'name'), asRecord(params.arguments), call.now)
  return rpc(id, result)
}

function callTool(name: string, args: Record<string, unknown>, now: number): Record<string, unknown> {
  if (name === MCP_TOOL.START_SANDBOX) return startSandbox(now)
  if (name === MCP_TOOL.LIST_ORDERS) return listOrders(args)
  if (name === MCP_TOOL.READ_ORDER) return readOrder(args)
  if (name === MCP_TOOL.FILE_CLAIM) return fileClaim(args, now)
  if (name === MCP_TOOL.READ_CASE) return readCase(args, now)
  if (name === MCP_TOOL.LIST_CASES) return listCases(args, now)
  if (name === MCP_TOOL.DECIDE_CASE) return decideCase(args, now)
  return wrap(stop('The tool is unknown.'), true)
}

function startSandbox(now: number): Record<string, unknown> {
  const created = createSandbox(now)
  return wrap({
    answer: 'The sandbox is ready.',
    sandboxToken: created.sandboxToken,
    orders: [],
    order: null,
    cases: [],
    dispute: null,
  })
}

function listOrders(args: Record<string, unknown>): Record<string, unknown> {
  if (textField(args, 'sandboxToken') === '') return wrap(stop('The sandbox token is missing.'), true)
  return wrap({
    answer: 'The orders are ready.',
    sandboxToken: textField(args, 'sandboxToken'),
    orders: ORDERS.map(shopOrder),
    order: null,
    cases: [],
    dispute: null,
  })
}

function readOrder(args: Record<string, unknown>): Record<string, unknown> {
  const order = orderById(textField(args, 'orderId'))
  if (textField(args, 'sandboxToken') === '' || !order) return wrap(stop('The order was not found.'), true)
  return wrap({
    answer: 'The order is ready.',
    sandboxToken: textField(args, 'sandboxToken'),
    orders: [],
    order: shopOrder(order),
    cases: [],
    dispute: null,
  })
}

function fileClaim(args: Record<string, unknown>, now: number): Record<string, unknown> {
  const body = {
    orderId: textField(args, 'orderId'),
    userId: textField(args, 'userId'),
    customerMessage: textField(args, 'customerMessage'),
    claim: asRecord(args.claim),
  }
  const opened = openDispute(body, now)
  if (!opened.ok) return wrap(stop(opened.message), true)
  return wrap({
    answer: 'The claim is accepted.',
    sandboxToken: textField(args, 'sandboxToken'),
    orders: [],
    order: null,
    cases: [],
    dispute: opened,
  })
}

function readCase(args: Record<string, unknown>, now: number): Record<string, unknown> {
  const detail = readDispute(textField(args, 'disputeId'), now)
  if (!detail) return wrap(stop('The dispute was not found.'), true)
  return wrap({
    answer: detail.status,
    sandboxToken: textField(args, 'sandboxToken'),
    orders: [],
    order: null,
    cases: [],
    dispute: detail,
  })
}

function listCases(args: Record<string, unknown>, now: number): Record<string, unknown> {
  if (textField(args, 'sandboxToken') === '') return wrap(stop('The sandbox token is missing.'), true)
  return wrap({
    answer: 'The cases are ready.',
    sandboxToken: textField(args, 'sandboxToken'),
    orders: [],
    order: null,
    cases: readDisputes(null, now),
    dispute: null,
  })
}

function decideCase(args: Record<string, unknown>, now: number): Record<string, unknown> {
  const decision = textField(args, 'decision')
  if (!isMember(OPERATOR_DECISION, decision)) return wrap(stop('The request is invalid.'), true)
  const body = {
    decision,
    expectedVersion: args.expectedVersion,
    reason: textField(args, 'reason'),
    lineIds: args.lineIds,
  }
  const result = resumeDispute(textField(args, 'disputeId'), body, now)
  if ('ok' in result) return wrap(stop(result.message), true)
  return wrap({
    answer: 'The decision is stored.',
    sandboxToken: textField(args, 'sandboxToken'),
    orders: [],
    order: null,
    cases: [],
    dispute: result.body,
  })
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
    lines: order.lines,
  }
}

function tokenOk(authorization: string | undefined, publicToken: string): boolean {
  return authorization === `Bearer ${publicToken}`
}

function serverInfo(): Record<string, unknown> {
  const info = { name: 'refund-guard', version: '1' }
  const capabilities = { tools: {} }
  return { protocolVersion: '2024-11-05', capabilities, serverInfo: info }
}

function toolList(): Record<string, unknown> {
  const tools = [
    { name: MCP_TOOL.START_SANDBOX },
    { name: MCP_TOOL.LIST_ORDERS },
    { name: MCP_TOOL.READ_ORDER },
    { name: MCP_TOOL.FILE_CLAIM },
    { name: MCP_TOOL.READ_CASE },
    { name: MCP_TOOL.LIST_CASES },
    { name: MCP_TOOL.DECIDE_CASE },
  ]
  return { tools }
}

function wrap(result: Record<string, unknown>, isError = false): Record<string, unknown> {
  const answer = typeof result.answer === 'string' ? result.answer : ''
  return {
    ...result,
    content: [{ type: 'text', text: answer }],
    structuredContent: result,
    isError,
  }
}

function stop(answer: string): Record<string, unknown> {
  return { answer, sandboxToken: null, orders: [], order: null, cases: [], dispute: null }
}

function rpc(id: unknown, result: unknown): Response {
  return Response.json({ jsonrpc: '2.0', id, result })
}

function rpcError(id: unknown, code: number, message: string): Response {
  return Response.json({ jsonrpc: '2.0', id, error: { code, message } })
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return {}
  return value as Record<string, unknown>
}

function textField(record: Record<string, unknown>, name: string): string {
  const value = record[name]
  return typeof value === 'string' ? value : ''
}
