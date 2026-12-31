import { CLAIM_TYPE, MODEL_MODE, OPERATOR_DECISION, REMEDY, isMember } from 'refund-guard-domain'

import type { DisputeBody } from '../engine/run.ts'
import type { Shop } from '../shop.ts'

export const MCP_TOOL = {
  START_SANDBOX: 'start_sandbox',
  LIST_ORDERS: 'list_orders',
  READ_ORDER: 'read_order',
  FILE_CLAIM: 'file_claim',
  READ_CASE: 'read_case',
  LIST_CASES: 'list_cases',
  DECIDE_CASE: 'decide_case',
} as const

export type McpToolResult = {
  answer: string
  sandboxToken: string | null
  orders: unknown[]
  order: unknown
  cases: unknown[]
  dispute: unknown
}

export type McpCallResult = McpToolResult & {
  content: { type: 'text'; text: string }[]
  structuredContent: McpToolResult
  isError: boolean
}

type ToolInput = {
  shop: Shop
  name: string
  args: Record<string, unknown>
  clientIp: string
  skipCreateLimit: boolean
  now: number
}

const NO_ORDERS: unknown[] = []
const NO_CASES: unknown[] = []

export async function dispatchMcp(input: {
  shop: Shop
  id: unknown
  method: string
  params: unknown
  clientIp: string
  skipCreateLimit: boolean
  now: number
}): Promise<Record<string, unknown>> {
  if (input.method === 'initialize') return rpcResult(input.id, serverInfo())
  if (input.method === 'tools/list') return rpcResult(input.id, toolList())
  if (input.method !== 'tools/call') return rpcError(input.id, -32601, 'The method is unknown.')
  const params = asRecord(input.params)
  const toolInput: ToolInput = {
    shop: input.shop,
    name: textField(params, 'name'),
    args: asRecord(params.arguments),
    clientIp: input.clientIp,
    skipCreateLimit: input.skipCreateLimit,
    now: input.now,
  }
  const result = await callMcpTool(toolInput)
  return rpcResult(input.id, result)
}

export async function callMcpTool(input: ToolInput): Promise<McpCallResult> {
  if (input.name === MCP_TOOL.START_SANDBOX) return startSandbox(input)
  if (input.name === MCP_TOOL.LIST_ORDERS) return listOrders(input)
  if (input.name === MCP_TOOL.READ_ORDER) return readOrder(input)
  if (input.name === MCP_TOOL.FILE_CLAIM) return fileClaim(input)
  if (input.name === MCP_TOOL.READ_CASE) return readCase(input)
  if (input.name === MCP_TOOL.LIST_CASES) return listCases(input)
  if (input.name === MCP_TOOL.DECIDE_CASE) return decideCase(input)
  return wrap(stopResult('The tool is unknown.'), true)
}

async function startSandbox(input: ToolInput): Promise<McpCallResult> {
  const result = await input.shop.createMcpSandbox(input.clientIp, input.now, input.skipCreateLimit)
  if (result.status !== 201) return wrap(stopResult(errorMessage(result.body)), true)
  const body = asRecord(result.body)
  const sandboxToken = textField(body, 'sandboxToken')
  const toolResult: McpToolResult = {
    answer: 'The sandbox is ready.',
    sandboxToken,
    orders: NO_ORDERS,
    order: null,
    cases: NO_CASES,
    dispute: null,
  }
  return wrap(toolResult)
}

async function listOrders(input: ToolInput): Promise<McpCallResult> {
  const token = textField(input.args, 'sandboxToken')
  if (token === '') return wrap(stopResult('The sandbox token is missing.'), true)
  const result = await input.shop.listOrders(token, input.now)
  if (result.status !== 200) return wrap(stopResult(errorMessage(result.body)), true)
  const orders = Array.isArray(asRecord(result.body).orders) ? (asRecord(result.body).orders as unknown[]) : NO_ORDERS
  const toolResult: McpToolResult = {
    answer: 'The orders are ready.',
    sandboxToken: token,
    orders,
    order: null,
    cases: NO_CASES,
    dispute: null,
  }
  return wrap(toolResult)
}

async function readOrder(input: ToolInput): Promise<McpCallResult> {
  const token = textField(input.args, 'sandboxToken')
  const orderId = textField(input.args, 'orderId')
  if (token === '' || orderId === '') return wrap(stopResult('The request is invalid.'), true)
  const result = await input.shop.getOrder(token, orderId, input.now)
  if (result.status !== 200) return wrap(stopResult(errorMessage(result.body)), true)
  const toolResult: McpToolResult = {
    answer: 'The order is ready.',
    sandboxToken: token,
    orders: NO_ORDERS,
    order: result.body,
    cases: NO_CASES,
    dispute: null,
  }
  return wrap(toolResult)
}

async function fileClaim(input: ToolInput): Promise<McpCallResult> {
  const token = textField(input.args, 'sandboxToken')
  const orderId = textField(input.args, 'orderId')
  const userId = textField(input.args, 'userId')
  const items = claimItems(input.args)
  if (token === '' || orderId === '' || userId === '' || items.length === 0) {
    return wrap(stopResult('The request is invalid.'), true)
  }
  const body: DisputeBody = {
    disputeId: `d_${crypto.randomUUID()}`,
    orderId,
    userId,
    customerMessage: textField(input.args, 'customerMessage'),
    claim: { remedy: REMEDY.REFUND, items },
  }
  const result = await input.shop.postDispute(token, body, input.now, MODEL_MODE.LIVE)
  if (result.status !== 202 && result.status !== 200) return wrap(stopResult(errorMessage(result.body)), true)
  const toolResult: McpToolResult = {
    answer: 'The claim is accepted.',
    sandboxToken: token,
    orders: NO_ORDERS,
    order: null,
    cases: NO_CASES,
    dispute: result.body,
  }
  return wrap(toolResult)
}

async function readCase(input: ToolInput): Promise<McpCallResult> {
  const token = textField(input.args, 'sandboxToken')
  const disputeId = textField(input.args, 'disputeId')
  if (token === '' || disputeId === '') return wrap(stopResult('The request is invalid.'), true)
  const result = await input.shop.getDispute(token, disputeId, input.now)
  if (result.status !== 200) return wrap(stopResult(errorMessage(result.body)), true)
  const status = textField(asRecord(result.body), 'status')
  const toolResult: McpToolResult = {
    answer: status === '' ? 'The case is ready.' : status,
    sandboxToken: token,
    orders: NO_ORDERS,
    order: null,
    cases: NO_CASES,
    dispute: result.body,
  }
  return wrap(toolResult)
}

async function listCases(input: ToolInput): Promise<McpCallResult> {
  const token = textField(input.args, 'sandboxToken')
  if (token === '') return wrap(stopResult('The sandbox token is missing.'), true)
  const result = await input.shop.listDisputes(token, null, null, 50, input.now)
  if (result.status !== 200) return wrap(stopResult(errorMessage(result.body)), true)
  const cases = Array.isArray(asRecord(result.body).disputes) ? (asRecord(result.body).disputes as unknown[]) : NO_CASES
  const toolResult: McpToolResult = {
    answer: 'The cases are ready.',
    sandboxToken: token,
    orders: NO_ORDERS,
    order: null,
    cases,
    dispute: null,
  }
  return wrap(toolResult)
}

async function decideCase(input: ToolInput): Promise<McpCallResult> {
  const token = textField(input.args, 'sandboxToken')
  const disputeId = textField(input.args, 'disputeId')
  const decision = textField(input.args, 'decision')
  const expectedVersion = numberField(input.args, 'expectedVersion')
  if (token === '' || disputeId === '' || !isMember(OPERATOR_DECISION, decision) || expectedVersion === null) {
    return wrap(stopResult('The request is invalid.'), true)
  }
  const reason = textField(input.args, 'reason')
  const lineIds = stringList(input.args.lineIds)
  const result = await input.shop.resumeDispute(
    token,
    disputeId,
    decision,
    expectedVersion,
    reason === '' ? undefined : reason,
    lineIds,
    input.now,
  )
  if (result.status !== 200) return wrap(stopResult(errorMessage(result.body)), true)
  const toolResult: McpToolResult = {
    answer: 'The decision is stored.',
    sandboxToken: token,
    orders: NO_ORDERS,
    order: null,
    cases: NO_CASES,
    dispute: result.body,
  }
  return wrap(toolResult)
}

function claimItems(args: Record<string, unknown>): { lineId: string; claimType: string }[] {
  const claim = asRecord(args.claim)
  const raw = Array.isArray(claim.items) ? claim.items : Array.isArray(args.items) ? args.items : []
  const items: { lineId: string; claimType: string }[] = []
  for (const entry of raw) {
    const row = asRecord(entry)
    const lineId = textField(row, 'lineId')
    const claimType = textField(row, 'claimType')
    if (lineId === '' || !isMember(CLAIM_TYPE, claimType)) return []
    items.push({ lineId, claimType })
  }
  return items
}

function stopResult(answer: string): McpToolResult {
  return {
    answer,
    sandboxToken: null,
    orders: NO_ORDERS,
    order: null,
    cases: NO_CASES,
    dispute: null,
  }
}

function wrap(result: McpToolResult, isError = false): McpCallResult {
  return {
    ...result,
    content: [{ type: 'text', text: result.answer }],
    structuredContent: result,
    isError,
  }
}

function serverInfo(): Record<string, unknown> {
  const info = { name: 'refund-guard', version: '1' }
  const capabilities = { tools: {} }
  return { protocolVersion: '2024-11-05', capabilities, serverInfo: info }
}

function toolList(): Record<string, unknown> {
  const tools = [
    toolSpec(MCP_TOOL.START_SANDBOX, {}, []),
    toolSpec(MCP_TOOL.LIST_ORDERS, { sandboxToken: { type: 'string' } }, ['sandboxToken']),
    toolSpec(MCP_TOOL.READ_ORDER, { sandboxToken: { type: 'string' }, orderId: { type: 'string' } }, ['sandboxToken', 'orderId']),
    toolSpec(
      MCP_TOOL.FILE_CLAIM,
      {
        sandboxToken: { type: 'string' },
        orderId: { type: 'string' },
        userId: { type: 'string' },
        customerMessage: { type: 'string' },
        claim: { type: 'object' },
      },
      ['sandboxToken', 'orderId', 'userId', 'claim'],
    ),
    toolSpec(MCP_TOOL.READ_CASE, { sandboxToken: { type: 'string' }, disputeId: { type: 'string' } }, ['sandboxToken', 'disputeId']),
    toolSpec(MCP_TOOL.LIST_CASES, { sandboxToken: { type: 'string' } }, ['sandboxToken']),
    toolSpec(
      MCP_TOOL.DECIDE_CASE,
      {
        sandboxToken: { type: 'string' },
        disputeId: { type: 'string' },
        decision: { type: 'string' },
        expectedVersion: { type: 'number' },
        reason: { type: 'string' },
        lineIds: { type: 'array' },
      },
      ['sandboxToken', 'disputeId', 'decision', 'expectedVersion'],
    ),
  ]
  return { tools }
}

function toolSpec(
  name: string,
  properties: Record<string, { type: string }>,
  required: string[],
): Record<string, unknown> {
  const schema = { type: 'object', properties, required }
  return { name, inputSchema: schema }
}

function rpcResult(id: unknown, result: unknown): Record<string, unknown> {
  return { jsonrpc: '2.0', id, result }
}

function rpcError(id: unknown, code: number, message: string): Record<string, unknown> {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

export async function readRpc(request: Request): Promise<{ id: unknown; method: string; params: unknown }> {
  const body = asRecord(await request.json())
  return { id: body.id ?? null, method: textField(body, 'method'), params: body.params }
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return {}
  return value as Record<string, unknown>
}

function textField(record: Record<string, unknown>, name: string): string {
  const value = record[name]
  return typeof value === 'string' ? value : ''
}

function numberField(record: Record<string, unknown>, name: string): number | null {
  const value = record[name]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.filter((entry) => typeof entry === 'string')
}

function errorMessage(body: unknown): string {
  const error = asRecord(asRecord(body).error)
  const message = textField(error, 'message')
  return message === '' ? 'The request failed.' : message
}
