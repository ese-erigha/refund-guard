import { ERROR_CODE, HTTP_METHOD } from 'refund-guard-domain'

import type { Shop } from '../shop.ts'
import { MCP_ACCESS, readMcpAccess, type McpTokens } from './mcp-auth.ts'
import { dispatchMcp, readRpc } from './mcp-server.ts'

const TOOL_CALL = 'tools/call'

export type McpRuntime = McpTokens & {
  shop: Shop
}

export async function handleMcp(request: Request, runtime: McpRuntime): Promise<Response> {
  try {
    const access = readMcpAccess(request.headers.get('Authorization'), runtime)
    if (request.method !== HTTP_METHOD.POST) return methodNotAllowed()
    const payload = await readRpc(request)
    if (access === MCP_ACCESS.PUBLIC && payload.method === TOOL_CALL) {
      const limited = await consumePublicToolCall(runtime.shop)
      if (limited) return limited
    }
    const dispatchInput = {
      shop: runtime.shop,
      id: payload.id,
      method: payload.method,
      params: payload.params,
      clientIp: request.headers.get('CF-Connecting-IP') ?? 'local',
      skipCreateLimit: access === MCP_ACCESS.OPERATOR,
      now: Date.now(),
    }
    const body = await dispatchMcp(dispatchInput)
    return Response.json(body)
  } catch (error) {
    if (isAuthFailure(error)) return Response.json(error.body, { status: error.status })
    const body = { error: { code: ERROR_CODE.BAD_REQUEST, message: 'The request is invalid.' } }
    return Response.json(body, { status: 400 })
  }
}

async function consumePublicToolCall(shop: Shop): Promise<Response | null> {
  const decision = await shop.consumePublicMcpCall(Date.now())
  if (decision.allowed) return null
  const headers = new Headers({ 'content-type': 'application/json', 'Retry-After': String(decision.retryAfterSeconds) })
  const body = { error: { code: ERROR_CODE.RATE_LIMITED, message: 'The hourly limit is reached.' } }
  return new Response(JSON.stringify(body), { status: 429, headers })
}

function methodNotAllowed(): Response {
  const body = { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }
  return Response.json(body, { status: 405 })
}

function isAuthFailure(error: unknown): error is { status: number; body: { error: { code: string; message: string } } } {
  if (typeof error !== 'object' || error === null) return false
  return 'status' in error && 'body' in error
}

export function missingMcpRuntime(shop: Shop): McpRuntime {
  const runtime = { shop, mcpToken: '', mcpPublicToken: '' }
  return runtime
}
