import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ERROR_CODE, HTTP_METHOD } from 'refund-guard-domain'

import { MemorySpendGuard } from '../engine/spend-guard.ts'
import { Shop } from '../shop.ts'
import { handleMcp, type McpRuntime } from './handle-mcp.ts'
import { MCP_TOOL } from './mcp-server.ts'

const tokens = { mcpToken: 'operator-token', mcpPublicToken: 'public-token' }

describe('handleMcp', () => {
  it('when both tokens are missing, then the route says the token is not set', async () => {
    const runtime = runtimeWith(new Shop('eval-token', 'signing-key'), '', '')
    const response = await handleMcp(new Request('https://api.example/mcp'), runtime)
    const body = (await response.json()) as { error: { message: string } }
    assert.equal(response.status, 401)
    assert.equal(body.error.message, 'The MCP token is not set.')
  })

  it('when the public token lists tools, then the route returns the RefundGuard tools', async () => {
    const runtime = runtimeWith(new Shop('eval-token', 'signing-key'), tokens.mcpToken, tokens.mcpPublicToken)
    const response = await postMcp(runtime, tokens.mcpPublicToken, 'tools/list')
    const body = (await response.json()) as { result: { tools: { name: string }[] } }
    assert.equal(response.status, 200)
    assert.deepEqual(
      body.result.tools.map((tool) => tool.name),
      [
        MCP_TOOL.START_SANDBOX,
        MCP_TOOL.LIST_ORDERS,
        MCP_TOOL.READ_ORDER,
        MCP_TOOL.FILE_CLAIM,
        MCP_TOOL.READ_CASE,
        MCP_TOOL.LIST_CASES,
        MCP_TOOL.DECIDE_CASE,
      ],
    )
  })

  it('when the public token starts a sandbox, then the result includes a sandbox token', async () => {
    const runtime = runtimeWith(new Shop('eval-token', 'signing-key'), tokens.mcpToken, tokens.mcpPublicToken)
    const params = { name: MCP_TOOL.START_SANDBOX, arguments: {} }
    const response = await postMcp(runtime, tokens.mcpPublicToken, 'tools/call', params)
    const body = (await response.json()) as { result: { sandboxToken: string; isError: boolean; content: { text: string }[] } }
    assert.equal(response.status, 200)
    assert.equal(body.result.isError, false)
    assert.equal(typeof body.result.sandboxToken, 'string')
    assert.equal(body.result.content[0]?.text, 'The sandbox is ready.')
  })

  it('when the public token lists orders, then the result comes from the seeded shop', async () => {
    const runtime = runtimeWith(new Shop('eval-token', 'signing-key'), tokens.mcpToken, tokens.mcpPublicToken)
    const started = await postMcp(runtime, tokens.mcpPublicToken, 'tools/call', { name: MCP_TOOL.START_SANDBOX, arguments: {} })
    const startBody = (await started.json()) as { result: { sandboxToken: string } }
    const params = { name: MCP_TOOL.LIST_ORDERS, arguments: { sandboxToken: startBody.result.sandboxToken } }
    const response = await postMcp(runtime, tokens.mcpPublicToken, 'tools/call', params)
    const body = (await response.json()) as { result: { isError: boolean; orders: { orderId: string }[] } }
    assert.equal(response.status, 200)
    assert.equal(body.result.isError, false)
    assert.equal(body.result.orders.some((order) => order.orderId === 'order-lost-mug'), true)
    assert.equal(body.result.orders.length, 7)
  })

  it('when the public token is over the hourly cap, then the response is 429', async () => {
    const spend = new MemorySpendGuard(1_000)
    const guards = { spend }
    const shop = new Shop('eval-token', 'signing-key', undefined, guards)
    const runtime = runtimeWith(shop, tokens.mcpToken, tokens.mcpPublicToken)
    await fillMcpHour(spend)
    const params = { name: MCP_TOOL.START_SANDBOX, arguments: {} }
    const response = await postMcp(runtime, tokens.mcpPublicToken, 'tools/call', params)
    const body = (await response.json()) as { error: { code: string } }
    assert.equal(response.status, 429)
    assert.equal(body.error.code, ERROR_CODE.RATE_LIMITED)
  })

  it('when the operator token calls a tool, then the public cap is not used', async () => {
    const spend = new MemorySpendGuard(1_000)
    const guards = { spend }
    const shop = new Shop('eval-token', 'signing-key', undefined, guards)
    const runtime = runtimeWith(shop, tokens.mcpToken, tokens.mcpPublicToken)
    await fillMcpHour(spend)
    const params = { name: MCP_TOOL.START_SANDBOX, arguments: {} }
    const response = await postMcp(runtime, tokens.mcpToken, 'tools/call', params)
    assert.equal(response.status, 200)
  })

  it('when the request is not POST, then the route returns 405', async () => {
    const runtime = runtimeWith(new Shop('eval-token', 'signing-key'), tokens.mcpToken, tokens.mcpPublicToken)
    const request = new Request('https://api.example/mcp', {
      headers: { Authorization: 'Bearer public-token' },
    })
    const response = await handleMcp(request, runtime)
    assert.equal(response.status, 405)
  })
})

function runtimeWith(shop: Shop, mcpToken: string, mcpPublicToken: string): McpRuntime {
  return { shop, mcpToken, mcpPublicToken }
}

async function fillMcpHour(spend: MemorySpendGuard): Promise<void> {
  for (let count = 0; count < 30; count += 1) {
    await spend.takeMcpCall(Date.now())
  }
}

function postMcp(runtime: McpRuntime, token: string, method: string, params?: unknown) {
  const payload = { jsonrpc: '2.0', id: 1, method, params }
  const request = new Request('https://api.example/mcp', {
    method: HTTP_METHOD.POST,
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return handleMcp(request, runtime)
}
