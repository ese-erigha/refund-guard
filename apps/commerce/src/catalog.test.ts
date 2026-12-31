import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildScenarios } from './catalog.ts'
import { MemoryCommerce } from './memory.ts'

describe('scenario catalog', () => {
  it('when the shop is seeded, then it holds twenty scenarios and every line names a box', async () => {
    const scenarios = buildScenarios()
    assert.equal(scenarios.length, 20)
    const boxes = scenarios.flatMap((scenario) => scenario.lines.map((line) => line.trackingId))
    assert.equal(boxes.every((id) => id.length > 0), true)
    assert.equal(new Set(boxes).size, boxes.length)
    const tooMany = scenarios.some((scenario) => new Set(scenario.lines.map((line) => line.trackingId)).size > 3)
    assert.equal(tooMany, false)
    const commerce = new MemoryCommerce()
    await commerce.seedSandbox('tenant-1')
    assert.equal((await commerce.listScenarios('tenant-1')).length, 20)
    assert.equal((await commerce.listOrders('tenant-1')).length, 20)
    await commerce.deleteTenant('tenant-1')
    assert.equal((await commerce.listScenarios('tenant-1')).length, 0)
  })
})
