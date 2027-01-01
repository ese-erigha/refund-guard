import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CLAIM_TYPE, HTTP_METHOD, MODEL_MODE, OUTCOME, RUN_STATUS, SHIPMENT_STATUS } from 'refund-guard-domain'
import { MemorySpendGuard } from './engine/spend-guard.ts'
import { MemoryRunDirectory } from './engine/run-directory.ts'
import { MemoryTenantDirectory } from './engine/tenant-directory.ts'
import { createApp } from './app.ts'
import { Shop } from './shop.ts'

const ORIGIN = 'https://refund-guard-staging-web.ese-erigha.workers.dev'

async function startSandboxes(app: ReturnType<typeof createApp>, count: number, clientIp: string): Promise<number[]> {
  const statuses: number[] = []
  for (let index = 0; index < count; index += 1) {
    const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': clientIp }
    const payload = { turnstileToken: 'ok' }
    const init = { method: HTTP_METHOD.POST, headers, body: JSON.stringify(payload) }
    const response = await app.request('http://localhost/api/v1/sandboxes', init)
    statuses.push(response.status)
  }
  return statuses
}

function shop(): Shop {
  return new Shop('eval-token', 'signing-key')
}

function guardedShop(verifyTurnstile: (token: string) => Promise<boolean>, limit = 30): Shop {
  const guards = { verifyTurnstile, createLimiter: new MemoryLimiter(limit) }
  return new Shop('eval-token', 'signing-key', undefined, guards)
}

class MemoryLimiter {
  private readonly counts = new Map<string, number>()
  private readonly max: number

  constructor(max: number) {
    this.max = max
  }

  async limit(input: { key: string }): Promise<{ success: boolean }> {
    const next = (this.counts.get(input.key) ?? 0) + 1
    this.counts.set(input.key, next)
    return { success: next <= this.max }
  }
}

describe('sandbox routes', () => {
  it('when the evaluation token is sent, then a sandbox is created', async () => {
    const app = createApp(ORIGIN, shop())
    const response = await app.request('http://localhost/api/v1/sandboxes', { method: HTTP_METHOD.POST, headers: { 'X-Eval-Token': 'eval-token' } })
    assert.equal(response.status, 201)
    const body = (await response.json()) as { sandboxToken: string; policyExtraction?: { status: string; policy?: { autoApproveMaxMinor: number; staleDeliveryDays: number; clauses: unknown[] } } }
    assert.equal(body.sandboxToken.includes('.'), true)
    assert.equal(body.policyExtraction?.status, 'confirmed')
    assert.equal(body.policyExtraction?.policy?.autoApproveMaxMinor, 10_000)
    assert.equal(body.policyExtraction?.policy?.staleDeliveryDays, 14)
    assert.equal(body.policyExtraction?.policy?.clauses.length, 5)
  })

  it('when the message is the same dispute again, then the second call returns 200', async () => {
    const store = shop()
    const app = createApp(ORIGIN, store)
    const createHeaders = { 'X-Eval-Token': 'eval-token' }
    const createInit = { method: HTTP_METHOD.POST, headers: createHeaders }
    const created = await app.request('http://localhost/api/v1/sandboxes', createInit)
    const token = ((await created.json()) as { sandboxToken: string }).sandboxToken
    const claim = { items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] }
    const dispute = { disputeId: 'custom-1', orderId: 'order-lost-mug', userId: 'user-low', customerMessage: 'The mug is lost.', claim }
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    const init = { method: HTTP_METHOD.POST, headers, body: JSON.stringify(dispute) }
    const first = await app.request('http://localhost/api/v1/disputes', init)
    const second = await app.request('http://localhost/api/v1/disputes', init)
    assert.equal(first.status, 202)
    assert.equal(second.status, 200)
  })

  it('when one copy creates the shop, then another copy runs the complaint', async () => {
    const stores = { tenants: new MemoryTenantDirectory(), runs: new MemoryRunDirectory() }
    const first = new Shop('eval-token', 'signing-key', stores)
    const second = new Shop('eval-token', 'signing-key', stores)
    const createInput = { evalHeader: 'eval-token', clientIp: '203.0.113.5', now: 1_700_000_000_000 }
    const created = await first.createSandbox(createInput)
    const token = (created.body as { sandboxToken: string }).sandboxToken
    const launched = await second.launch(token, 'lost-mug', undefined, 1_700_000_000_001)
    assert.equal(launched.status, 202)
    const third = new Shop('eval-token', 'signing-key', stores)
    const read = await third.getDispute(token, 'lost-mug-1', 1_700_000_000_002)
    const body = read.body as { status: string; outcome: string; steps: unknown[] }
    assert.equal(read.status, 200)
    assert.equal(body.status, RUN_STATUS.COMPLETED)
    assert.equal(body.outcome, OUTCOME.REFUNDED)
    assert.equal(body.steps.length > 0, true)
  })

  it('when the visitor check fails, then sandbox creation returns 401', async () => {
    const store = guardedShop(async () => false)
    const app = createApp(ORIGIN, store)
    const headers = { 'Content-Type': 'application/json' }
    const payload = { turnstileToken: 'bad' }
    const init = { method: HTTP_METHOD.POST, headers, body: JSON.stringify(payload) }
    const response = await app.request('http://localhost/api/v1/sandboxes', init)
    assert.equal(response.status, 401)
  })

  it('when the visitor check passes, then a sandbox is created', async () => {
    const app = createApp(ORIGIN, guardedShop(async () => true))
    const headers = { 'Content-Type': 'application/json' }
    const payload = { turnstileToken: 'ok' }
    const init = { method: HTTP_METHOD.POST, headers, body: JSON.stringify(payload) }
    const response = await app.request('http://localhost/api/v1/sandboxes', init)
    assert.equal(response.status, 201)
    const body = (await response.json()) as Record<string, unknown>
    assert.equal('policyExtraction' in body, false)
  })

  it('when one address starts 30 sandboxes, then each start returns 201', async () => {
    const app = createApp(ORIGIN, guardedShop(async () => true, 30))
    const statuses = await startSandboxes(app, 30, '203.0.113.9')
    assert.deepEqual(statuses, Array.from({ length: 30 }, () => 201))
  })

  it('when the start limit is spent, then the next sandbox returns 429', async () => {
    const app = createApp(ORIGIN, guardedShop(async () => true, 1))
    const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' }
    const payload = { turnstileToken: 'ok' }
    const body = JSON.stringify(payload)
    const init = { method: HTTP_METHOD.POST, headers, body }
    const first = await app.request('http://localhost/api/v1/sandboxes', init)
    const second = await app.request('http://localhost/api/v1/sandboxes', init)
    assert.equal(first.status, 201)
    assert.equal(second.status, 429)
    assert.equal(second.headers.get('Retry-After'), '60')
  })

  it('when the visitor starts over, then the new token replaces the sandbox', async () => {
    const app = createApp(ORIGIN, guardedShop(async () => true))
    const headers = { 'Content-Type': 'application/json' }
    const payload = { turnstileToken: 'ok' }
    const init = { method: HTTP_METHOD.POST, headers, body: JSON.stringify(payload) }
    const created = await app.request('http://localhost/api/v1/sandboxes', init)
    const first = (await created.json()) as { sandboxToken: string }
    const resetHeaders = { Authorization: `Bearer ${first.sandboxToken}` }
    const resetInit = { method: HTTP_METHOD.POST, headers: resetHeaders }
    const reset = await app.request('http://localhost/api/v1/sandboxes/reset', resetInit)
    const second = (await reset.json()) as { sandboxToken: string }
    assert.equal(reset.status, 201)
    assert.equal(second.sandboxToken === first.sandboxToken, false)
  })

  it('when the guard refuses another run, then launch returns 429', async () => {
    const guards = {
      verifyTurnstile: async () => true,
      spend: { takeRun: async () => false, reserve: async () => true, takeMcpCall: async () => ({ allowed: true as const }) },
    }
    const store = new Shop('eval-token', 'signing-key', undefined, guards)
    const createInput = { turnstileToken: 'ok', clientIp: '203.0.113.20', now: 1_700_000_000_000 }
    const created = await store.createSandbox(createInput)
    const token = (created.body as { sandboxToken: string }).sandboxToken
    const launched = await store.launch(token, 'lost-mug', undefined, 1_700_000_000_001, MODEL_MODE.LIVE)
    assert.equal(launched.status, 429)
  })

  it('when the daily budget is zero, then a live launch uses the scripted planner', async () => {
    const runs = new MemoryRunDirectory()
    const stores = { runs, tenants: new MemoryTenantDirectory() }
    const guards = {
      verifyTurnstile: async () => true,
      spend: new MemorySpendGuard(0),
    }
    const store = new Shop('eval-token', 'signing-key', stores, guards)
    const createInput = { turnstileToken: 'ok', clientIp: '203.0.113.21', now: 1_700_000_000_000 }
    const created = await store.createSandbox(createInput)
    const token = (created.body as { sandboxToken: string }).sandboxToken
    const launched = await store.launch(token, 'lost-mug', undefined, 1_700_000_000_001, MODEL_MODE.LIVE)
    assert.equal(launched.status, 202)
    const read = await store.getDispute(token, 'lost-mug-1', 1_700_000_000_002)
    const body = read.body as { outcome: string; budgetFallback: boolean }
    assert.equal(body.outcome, OUTCOME.REFUNDED)
    assert.equal(body.budgetFallback, true)
  })

  it('when a sandbox lists orders, then the visitor sees the seven shop orders', async () => {
    const app = createApp(ORIGIN, shop())
    const created = await app.request('http://localhost/api/v1/sandboxes', { method: HTTP_METHOD.POST, headers: { 'X-Eval-Token': 'eval-token' } })
    const token = ((await created.json()) as { sandboxToken: string }).sandboxToken
    const response = await app.request('http://localhost/api/v1/orders', { headers: { Authorization: `Bearer ${token}` } })
    const body = (await response.json()) as { orders: { orderId: string }[] }
    assert.equal(response.status, 200)
    assert.equal(body.orders.length, 7)
    assert.equal(body.orders.some((order) => order.orderId === 'order-lost-mug'), true)
  })

  it('when a sandbox reads one order, then the lines include the box status', async () => {
    const app = createApp(ORIGIN, shop())
    const created = await app.request('http://localhost/api/v1/sandboxes', { method: HTTP_METHOD.POST, headers: { 'X-Eval-Token': 'eval-token' } })
    const token = ((await created.json()) as { sandboxToken: string }).sandboxToken
    const response = await app.request('http://localhost/api/v1/orders/order-lost-mug', { headers: { Authorization: `Bearer ${token}` } })
    const body = (await response.json()) as { orderId: string; lines: { boxStatus: string }[] }
    assert.equal(response.status, 200)
    assert.equal(body.orderId, 'order-lost-mug')
    assert.equal(body.lines[0]?.boxStatus, SHIPMENT_STATUS.LOST)
  })

  it('when the token is forged, then the dispute route returns 401', async () => {
    const app = createApp(ORIGIN, shop())
    const response = await app.request('http://localhost/api/v1/disputes/missing', { headers: { Authorization: 'Bearer forged.1.nope' } })
    assert.equal(response.status, 401)
  })
})
