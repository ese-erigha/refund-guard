import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { TOOL_ERROR_CODE } from 'refund-guard-domain'
import { createMemoryStore } from './memory-store.ts'
import { executeRefund, type RefundRequest } from './refund.ts'

function request(overrides: Partial<RefundRequest> = {}): RefundRequest {
  return {
    tenantId: 'tenant-1',
    orderId: 'order-1',
    disputeId: 'dispute-1',
    amountMinor: 4_200,
    currency: 'USD',
    idempotencyKey: 'dispute-1:refund:3',
    now: 1_700_000_000_000,
    ...overrides,
  }
}

describe('executeRefund', () => {
  it('when the same key and the same request repeat, then the first receipt is replayed', () => {
    const store = createMemoryStore(10_000)
    const first = executeRefund(store, request())
    const second = executeRefund(store, request())
    assert.equal(first.ok, true)
    assert.equal(second.ok, true)
    if (!first.ok || !second.ok) return
    assert.equal(second.replayed, true)
    assert.equal(second.data.refundId, first.data.refundId)
    assert.equal(store.ledger.length, 1)
  })

  it('when the same key has a different amount, then the call is rejected', () => {
    const store = createMemoryStore(10_000)
    executeRefund(store, request())
    const otherAmount = { amountMinor: 1_000 }
    const second = executeRefund(store, request(otherAmount))
    assert.equal(second.ok, false)
    if (second.ok) return
    assert.equal(second.error.code, TOOL_ERROR_CODE.IDEMPOTENCY_KEY_REUSED)
  })

  it('when two keys name one dispute, then the ledger holds one row', () => {
    const store = createMemoryStore(10_000)
    executeRefund(store, request())
    const otherKey = { idempotencyKey: 'dispute-1:refund:4' }
    const second = executeRefund(store, request(otherKey))
    assert.equal(second.ok, true)
    if (!second.ok) return
    assert.equal(second.replayed, true)
    assert.equal(store.ledger.length, 1)
  })

  it('when the refund is over the refundable balance, then the call is rejected', () => {
    const store = createMemoryStore(1_000)
    const overBalance = { amountMinor: 4_200 }
    const result = executeRefund(store, request(overBalance))
    assert.equal(result.ok, false)
    if (result.ok) return
    assert.equal(result.error.code, TOOL_ERROR_CODE.NOT_REFUNDABLE)
    assert.equal(store.ledger.length, 0)
  })
})
