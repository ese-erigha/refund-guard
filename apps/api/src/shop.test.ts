import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { OUTCOME, RUN_STATUS } from 'refund-guard-domain'
import { MemoryRunDirectory } from './engine/run-directory.ts'
import { MemoryTenantDirectory } from './engine/tenant-directory.ts'
import { createApp } from './app.ts'
import { Shop } from './shop.ts'

const ORIGIN = 'https://refund-guard-staging-web.ese-erigha.workers.dev'

function shop(): Shop {
  return new Shop('eval-token', 'signing-key')
}

describe('sandbox routes', () => {
  it('when the evaluation token is sent, then a sandbox is created', async () => {
    const app = createApp(ORIGIN, shop())
    const response = await app.request('http://localhost/api/v1/sandboxes', { method: 'POST', headers: { 'X-Eval-Token': 'eval-token' } })
    assert.equal(response.status, 201)
    const body = (await response.json()) as { sandboxToken: string }
    assert.equal(body.sandboxToken.includes('.'), true)
  })

  it('when the message is the same dispute again, then the second call returns 200', async () => {
    const store = shop()
    const app = createApp(ORIGIN, store)
    const created = await app.request('http://localhost/api/v1/sandboxes', { method: 'POST', headers: { 'X-Eval-Token': 'eval-token' } })
    const token = ((await created.json()) as { sandboxToken: string }).sandboxToken
    const dispute = { disputeId: 'custom-1', orderId: 'order-lost-mug', userId: 'user-low', customerMessage: 'The mug is lost.' }
    const first = await app.request('http://localhost/api/v1/disputes', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(dispute),
    })
    const second = await app.request('http://localhost/api/v1/disputes', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(dispute),
    })
    assert.equal(first.status, 202)
    assert.equal(second.status, 200)
  })

  it('when one copy creates the shop, then another copy runs the complaint', async () => {
    const stores = { tenants: new MemoryTenantDirectory(), runs: new MemoryRunDirectory() }
    const first = new Shop('eval-token', 'signing-key', stores)
    const second = new Shop('eval-token', 'signing-key', stores)
    const created = await first.createSandbox('eval-token', 1_700_000_000_000)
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

  it('when the token is forged, then the dispute route returns 401', async () => {
    const app = createApp(ORIGIN, shop())
    const response = await app.request('http://localhost/api/v1/disputes/missing', { headers: { Authorization: 'Bearer forged.1.nope' } })
    assert.equal(response.status, 401)
  })
})
