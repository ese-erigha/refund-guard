import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CLAIM_READ, CLAIM_TYPE, MODEL_ANSWER, READ_TOOL, REMEDY } from './sets.ts'
import { ClaimRead, DisputeInput, ModelOutput, OrderResult, ProposeResolution } from './schemas.ts'

describe('model output schema', () => {
  it('when a proposal includes an amount, then the schema rejects it', () => {
    const payload = {
      type: MODEL_ANSWER.PROPOSE_RESOLUTION,
      remedy: REMEDY.REFUND,
      items: [{ lineId: 'line-1', claimType: CLAIM_TYPE.DAMAGED }],
      rationale: 'The mug is damaged.',
      amountMinor: 100,
    }
    const parsed = ModelOutput.safeParse(payload)
    assert.equal(parsed.success, false)
  })

  it('when a proposal has no items, then the schema rejects it', () => {
    const payload = {
      type: MODEL_ANSWER.PROPOSE_RESOLUTION,
      remedy: REMEDY.REFUND,
      items: [],
      rationale: 'Nothing matched.',
    }
    const parsed = ProposeResolution.safeParse(payload)
    assert.equal(parsed.success, false)
  })

  it('when a proposal repeats a line, then the schema rejects it', () => {
    const payload = {
      type: MODEL_ANSWER.PROPOSE_RESOLUTION,
      remedy: REMEDY.REFUND,
      items: [
        { lineId: 'line-1', claimType: CLAIM_TYPE.DAMAGED },
        { lineId: 'line-1', claimType: CLAIM_TYPE.LOST },
      ],
      rationale: 'The same line twice.',
    }
    const parsed = ProposeResolution.safeParse(payload)
    assert.equal(parsed.success, false)
  })

  it('when a tool result omits a required field, then the schema rejects it', () => {
    const payload = { orderId: 'order-1', userId: 'user-1' }
    const parsed = OrderResult.safeParse(payload)
    assert.equal(parsed.success, false)
  })

  it('when a claim read finds no claim, then the schema accepts it', () => {
    const payload = { type: CLAIM_READ.NO_CLAIM, reason: 'The complaint names no item and no problem.' }
    const parsed = ClaimRead.safeParse(payload)
    assert.equal(parsed.success, true)
  })

  it('when a tool call names the order tool, then the schema accepts it', () => {
    const payload = {
      type: MODEL_ANSWER.CALL_TOOL,
      tool: READ_TOOL.GET_ORDER,
      args: { orderId: 'order-1' },
    }
    const parsed = ModelOutput.safeParse(payload)
    assert.equal(parsed.success, true)
  })
})

describe('dispute input schema', () => {
  it('when the customer message is empty, then the schema accepts it', () => {
    const payload = {
      disputeId: 'dispute-1',
      orderId: 'order-1',
      userId: 'user-1',
      customerMessage: '',
    }
    const parsed = DisputeInput.safeParse(payload)
    assert.equal(parsed.success, true)
  })
})
