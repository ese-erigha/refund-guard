import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { SANDBOX_MAX_RUNS } from 'refund-guard-domain'
import { MemorySpendGuard } from './spend-guard.ts'

const DAY = 1_700_000_000_000

describe('spend guard', () => {
  it('when a sandbox starts run 51, then the guard refuses it', async () => {
    const guard = new MemorySpendGuard(1_000)
    let last = true
    for (let count = 0; count < SANDBOX_MAX_RUNS; count += 1) {
      last = await guard.takeRun('tenant-1')
    }
    assert.equal(last, true)
    assert.equal(await guard.takeRun('tenant-1'), false)
  })

  it('when the daily budget is zero, then a live run is refused', async () => {
    const guard = new MemorySpendGuard(0)
    assert.equal(await guard.reserve(DAY), false)
  })

  it('when the day changes, then the budget is available again', async () => {
    const guard = new MemorySpendGuard(1)
    assert.equal(await guard.reserve(DAY), true)
    assert.equal(await guard.reserve(DAY + 1_000), false)
    assert.equal(await guard.reserve(DAY + 86_400_000), true)
  })

  it('when the public MCP hour is spent, then the next call is refused', async () => {
    const guard = new MemorySpendGuard(1_000)
    await fillMcpHour(guard, DAY)
    const blocked = await guard.takeMcpCall(DAY)
    assert.equal(blocked.allowed, false)
  })
})

async function fillMcpHour(guard: MemorySpendGuard, now: number): Promise<void> {
  for (let count = 0; count < 30; count += 1) {
    await guard.takeMcpCall(now)
  }
}
