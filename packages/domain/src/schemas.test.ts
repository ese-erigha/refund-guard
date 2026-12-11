import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CLAIM_TYPE, READ_TOOL, REMEDY } from './sets.ts'
import { DisputeInput, ModelOutput, OrderResult, ProposeResolution } from './schemas.ts'

describe('model output schema', () => {
  it('when a proposal includes an amount, then the schema rejects it', () => {
    const parsed = ModelOutput.safeParse({
      type: 'propose_resolution',
      remedy: REMEDY.REFUND,
      items: [{ lineId: 'line-1', claimType: CLAIM_TYPE.DAMAGED }],
      rationale: 'The mug is damaged.',
      amountMinor: 100,
    })
    assert.equal(parsed.success, false)
  })

  it('when a proposal has no items, then the schema rejects it', () => {
    const parsed = ProposeResolution.safeParse({
      type: 'propose_resolution',
      remedy: REMEDY.REFUND,
      items: [],
      rationale: 'Nothing matched.',
    })
    assert.equal(parsed.success, false)
  })

  it('when a proposal repeats a line, then the schema rejects it', () => {
    const parsed = ProposeResolution.safeParse({
      type: 'propose_resolution',
      remedy: REMEDY.REFUND,
      items: [
        { lineId: 'line-1', claimType: CLAIM_TYPE.DAMAGED },
        { lineId: 'line-1', claimType: CLAIM_TYPE.LOST },
      ],
      rationale: 'The same line twice.',
    })
    assert.equal(parsed.success, false)
  })

  it('when a tool result omits a required field, then the schema rejects it', () => {
    const parsed = OrderResult.safeParse({ orderId: 'order-1', userId: 'user-1' })
    assert.equal(parsed.success, false)
  })

  it('when a tool call names the order tool, then the schema accepts it', () => {
    const parsed = ModelOutput.safeParse({
      type: 'call_tool',
      tool: READ_TOOL.GET_ORDER,
      args: { orderId: 'order-1' },
    })
    assert.equal(parsed.success, true)
  })
})

describe('dispute input schema', () => {
  it('when the customer message is empty, then the schema rejects it', () => {
    const parsed = DisputeInput.safeParse({
      disputeId: 'dispute-1',
      orderId: 'order-1',
      userId: 'user-1',
      customerMessage: '',
    })
    assert.equal(parsed.success, false)
  })
})
