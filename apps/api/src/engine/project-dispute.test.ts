import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { RUN_STATUS } from 'refund-guard-domain'
import { MemoryDisputeIndex, messageFromRun, stuckDisputeIds } from './project-dispute.ts'
import type { RunRecord } from './run.ts'

describe('dispute index', () => {
  it('when a later version arrives first, then an older version does not replace it', () => {
    const index = new MemoryDisputeIndex()
    index.project(sample(7, RUN_STATUS.COMPLETED))
    index.project(sample(5, RUN_STATUS.RUNNING))
    const [row] = index.list('tenant-1', null)
    assert.equal(row?.version, 7)
    assert.equal(row?.status, RUN_STATUS.COMPLETED)
  })

  it('when a run completes, then the list shows completed', () => {
    const index = new MemoryDisputeIndex()
    index.project(sample(2, RUN_STATUS.COMPLETED))
    const [row] = index.list('tenant-1', RUN_STATUS.COMPLETED)
    assert.equal(row?.disputeId, 'lost-mug-1')
    assert.equal(row?.status, RUN_STATUS.COMPLETED)
  })

  it('when a run is still working after the window, then it is stuck', () => {
    const ids = stuckDisputeIds(
      [{ status: RUN_STATUS.RUNNING, updatedAt: 1_000, disputeId: 'lost-mug-1' }],
      1_000 + 16 * 60 * 1000,
    )
    assert.deepEqual(ids, ['lost-mug-1'])
  })
})

function sample(version: number, status: string) {
  const run = {
    tenantId: 'tenant-1',
    disputeId: 'lost-mug-1',
    version,
    status,
    outcome: null,
    failureReason: null,
    policyDecision: null,
    policyReasons: [],
    amountMinor: 4200,
    currency: 'USD',
    riskTier: null,
    steps: [],
    input: { disputeId: 'lost-mug-1', orderId: 'order-lost-mug', userId: 'user-low', customerMessage: '' },
  } as unknown as RunRecord
  return messageFromRun(run, 1, 1_700_000_000_000)
}
