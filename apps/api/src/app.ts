import { ERROR_CODE, HTTP_METHOD, POLICY_PROSE, renderPolicyPdf } from 'refund-guard-domain'
import { Hono } from 'hono'
import { MODEL_MODE } from 'refund-guard-domain'
import { LIST_LIMIT } from './engine/project-dispute.ts'
import type { DisputeBody } from './engine/run.ts'
import { handleMcp, missingMcpRuntime, type McpRuntime } from './mcp/handle-mcp.ts'
import { Shop } from './shop.ts'

export type ApiEnv = {
  WEB_ORIGIN: string
}

export function createApp(webOrigin: string, shop?: Shop, mcp?: McpRuntime): Hono {
  const app = new Hono()

  app.use('*', async (c, next) => {
    const origin = c.req.header('Origin')
    if (origin === webOrigin) {
      c.header('Access-Control-Allow-Origin', origin)
      c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
      c.header('Vary', 'Origin')
    }
    if (c.req.method === HTTP_METHOD.OPTIONS) return c.body(null, 204)
    await next()
  })

  app.get('/health', (c) => {
    const body = { ok: true }
    return c.json(body)
  })
  app.get('/api/v1/policy/document', () => {
    const bytes = renderPolicyPdf(POLICY_PROSE)
    const headers = { 'content-type': 'application/pdf' }
    const init = { headers }
    const response = new Response(bytes, init)
    return response
  })

  if (shop) mountShop(app, shop)
  mountMcp(app, shop, mcp)

  app.all('/api/v1/*', (c) => {
    const body = {
      error: {
        code: ERROR_CODE.NOT_FOUND,
        message: 'The resource was not found.',
      },
    }
    return c.json(body, 404)
  })

  return app
}

function mountMcp(app: Hono, shop: Shop | undefined, mcp: McpRuntime | undefined): void {
  app.all('/mcp', async (c) => {
    if (!shop) {
      const runtime = missingMcpRuntime(new Shop('', ''))
      return handleMcp(c.req.raw, runtime)
    }
    const runtime = mcp ?? missingMcpRuntime(shop)
    return handleMcp(c.req.raw, runtime)
  })
}

function mountShop(app: Hono, shop: Shop): void {
  app.post('/api/v1/sandboxes', async (c) => {
    const raw = await readJson(c.req)
    const turnstileToken = typeof raw.turnstileToken === 'string' ? raw.turnstileToken : undefined
    const createInput = {
      evalHeader: c.req.header('X-Eval-Token'),
      turnstileToken,
      clientIp: c.req.header('CF-Connecting-IP') ?? 'local',
      now: Date.now(),
    }
    const result = await shop.createSandbox(createInput)
    if (result.status === 429) c.header('Retry-After', '60')
    return c.json(result.body, result.status as 201)
  })
  app.post('/api/v1/sandboxes/reset', async (c) => {
    const result = await shop.resetSandbox(bearer(c.req.header('Authorization')), c.req.header('CF-Connecting-IP') ?? 'local', Date.now())
    if (result.status === 429) c.header('Retry-After', '60')
    return c.json(result.body, result.status as 201)
  })
  app.get('/api/v1/orders', async (c) => {
    const token = bearer(c.req.header('Authorization'))
    const result = await shop.listOrders(token, Date.now())
    return c.json(result.body, result.status as 200)
  })
  app.get('/api/v1/orders/:orderId', async (c) => {
    const token = bearer(c.req.header('Authorization'))
    const result = await shop.getOrder(token, c.req.param('orderId'), Date.now())
    return c.json(result.body, result.status as 200)
  })
  app.post('/api/v1/scenarios/:scenarioId/runs', async (c) => {
    const token = bearer(c.req.header('Authorization'))
    const body = await readJson(c.req)
    const modelMode = body.modelMode === MODEL_MODE.LIVE ? MODEL_MODE.LIVE : MODEL_MODE.SCRIPTED
    const chaos = readChaos(body.chaos)
    const result = await shop.launch(token, c.req.param('scenarioId'), chaos, Date.now(), modelMode)
    return c.json(result.body, result.status as 202)
  })
  app.post('/api/v1/disputes', async (c) => {
    const token = bearer(c.req.header('Authorization'))
    const raw = (await c.req.json()) as DisputeBody & { modelMode?: string; chaos?: { crashAfterCommit?: boolean; tool?: string; mode?: string; count?: number } }
    const modelMode = raw.modelMode === MODEL_MODE.LIVE ? MODEL_MODE.LIVE : MODEL_MODE.SCRIPTED
    const body: DisputeBody = {
      disputeId: raw.disputeId,
      orderId: raw.orderId,
      userId: raw.userId,
      customerMessage: typeof raw.customerMessage === 'string' ? raw.customerMessage : '',
      claim: raw.claim,
    }
    const result = await shop.postDispute(token, body, Date.now(), modelMode, raw.chaos)
    return c.json(result.body, result.status as 202)
  })
  app.get('/api/v1/disputes', async (c) => {
    const token = bearer(c.req.header('Authorization'))
    const status = c.req.query('status') ?? null
    const cursor = c.req.query('cursor') ?? null
    const limit = Number(c.req.query('limit') ?? LIST_LIMIT.DEFAULT)
    const result = await shop.listDisputes(token, status, cursor, Number.isFinite(limit) ? limit : LIST_LIMIT.DEFAULT, Date.now())
    return c.json(result.body, result.status as 200)
  })
  app.get('/api/v1/disputes/:disputeId', async (c) => {
    const token = bearer(c.req.header('Authorization'))
    const result = await shop.getDispute(token, c.req.param('disputeId'), Date.now())
    return c.json(result.body, result.status as 200)
  })
  app.post('/api/v1/disputes/:disputeId/resume', async (c) => {
    const token = bearer(c.req.header('Authorization'))
    const body = (await c.req.json()) as { decision: string; expectedVersion: number; reason?: string; lineIds?: string[] }
    const result = await shop.resumeDispute(token, c.req.param('disputeId'), body.decision, body.expectedVersion, body.reason, body.lineIds, Date.now())
    return c.json(result.body, result.status as 200)
  })
}

function bearer(header: string | undefined): string {
  if (!header?.startsWith('Bearer ')) return ''
  return header.slice('Bearer '.length)
}

function readChaos(value: unknown): { crashAfterCommit?: boolean; tool?: string; mode?: string; count?: number } | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  return value as { crashAfterCommit?: boolean; tool?: string; mode?: string; count?: number }
}

async function readJson(request: { json(): Promise<unknown> }): Promise<Record<string, unknown>> {
  try {
    const body = await request.json()
    if (typeof body === 'object' && body !== null) return body as Record<string, unknown>
    return {}
  } catch {
    return {}
  }
}
