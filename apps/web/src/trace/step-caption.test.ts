import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ACTION_TYPE, FAILURE_REASON, READ_TOOL, STEP_KIND, STEP_NAME, STEP_STATUS } from 'refund-guard-domain'

import { buildScript } from '../../fixtures/recorded-cases.ts'
import { ORDER_ID, orderById } from '../catalog/orders.ts'
import type { DisputeStep } from '../services/api/dispute-types.ts'
import { MODEL_ANSWER } from './model-answer.ts'
import { traceRows } from './step-caption.ts'

describe('trace captions', () => {
  it('when the lost mug finishes, then each line names the item and the refund', () => {
    const lines = captions(ORDER_ID.MUG, 'The mug never came.')
    assert.deepEqual(lines, [
      'Read the order: Blue ceramic mug, $42.00.',
      'Read the shipping note for Blue ceramic mug: Lost.',
      'Read the customer: Low risk.',
      'Matched the complaint: Blue ceramic mug, lost, $42.00.',
      'Checked the policy: refund allowed. The claim is $42.00, the customer is low risk, and the shipping note matches.',
      'Sent the refund: $42.00.',
    ])
  })

  it('when the lamp is over the limit, then the last lines ask for a decision', () => {
    const lines = captions(ORDER_ID.LAMP, 'The lamp never came.')
    assert.equal(lines.at(-2), 'Checked the policy: waiting for your decision. The amount is over $100.00.')
    assert.equal(lines.at(-1), 'Waiting for your decision: the amount is $450.00, which is over the $100.00 limit. Approve or reject.')
  })

  it('when one item waits after a handoff, then the line asks to approve or reject', () => {
    const order = orderById(ORDER_ID.MUG)
    assert.ok(order)
    const scriptInput = { order, disputeId: 'd-one', customerMessage: 'The mug never came.', fault: false }
    const script = buildScript(scriptInput)
    const steps = script.steps.filter((step) => step.kind !== STEP_KIND.POLICY && step.name !== ACTION_TYPE.REFUND)
    const handoff: DisputeStep = {
      seq: 20,
      kind: STEP_KIND.MODEL,
      name: MODEL_ANSWER.REQUEST_HUMAN,
      status: STEP_STATUS.SUCCEEDED,
      attempt: 1,
      idempotencyKey: null,
      input: null,
      output: { type: MODEL_ANSWER.REQUEST_HUMAN, reason: 'Check.', candidateLineIds: ['mug'] },
      errorCode: null,
      errorMessage: null,
      latencyMs: null,
      inputTokens: null,
      outputTokens: null,
    }
    const lines = traceRows([...steps, handoff]).flatMap((row) => row.lines)
    assert.equal(lines.at(-1), 'Waiting for your decision: Check.')
  })

  it('when two cups match, then the shipping lines use first and second', () => {
    const lines = captions(ORDER_ID.CUPS, 'One cup is cracked.')
    assert.equal(lines[1], 'Read the shipping note for the first White cup: Delivered | Nov 15, 2023, damage note.')
    assert.equal(lines[2], 'Read the shipping note for the second White cup: Delivered | Nov 15, 2023, damage note.')
    assert.equal(lines.at(-1), 'Waiting for your decision: Two items match.')
  })

  it('when the coat is denied, then the policy line names the denial', () => {
    const lines = captions(ORDER_ID.STALE, 'The coat was damaged.')
    assert.equal(lines.includes('Read the customer: High risk. 4 returns in the last 30 days.'), true)
    assert.equal(
      lines.at(-1),
      'Checked the policy: denied. The box was delivered more than 14 days ago, the customer is high risk, and the carrier logged no exception.',
    )
  })

  it('when the refund demo pauses, then the list shows one payment', () => {
    const lines = captions(ORDER_ID.CRASH, 'The bowl never came.')
    assert.equal(lines.includes('Sent the refund: $42.00.'), true)
    assert.equal(lines.includes('The run paused after the refund.'), true)
    assert.equal(lines.includes('Checked the refund already sent: $42.00. No second payment.'), true)
  })

  it('when a recovered guard error sits before a handoff, then the error line stays hidden', () => {
    const order = orderById(ORDER_ID.MUG)
    assert.ok(order)
    const scriptInput = { order, disputeId: 'd-hide', customerMessage: 'The mug never came.', fault: false }
    const script = buildScript(scriptInput)
    const error: DisputeStep = {
      seq: 19,
      kind: STEP_KIND.ERROR,
      name: STEP_NAME.GUARD,
      status: STEP_STATUS.FAILED,
      attempt: 1,
      idempotencyKey: null,
      input: null,
      output: null,
      errorCode: FAILURE_REASON.CONTRACT_VIOLATION,
      errorMessage: 'The order was already read.',
      latencyMs: null,
      inputTokens: null,
      outputTokens: null,
    }
    const handoff: DisputeStep = {
      seq: 20,
      kind: STEP_KIND.MODEL,
      name: MODEL_ANSWER.REQUEST_HUMAN,
      status: STEP_STATUS.SUCCEEDED,
      attempt: 1,
      idempotencyKey: null,
      input: null,
      output: { type: MODEL_ANSWER.REQUEST_HUMAN, reason: 'Check.', candidateLineIds: ['mug'] },
      errorCode: null,
      errorMessage: null,
      latencyMs: null,
      inputTokens: null,
      outputTokens: null,
    }
    const lines = traceRows([...script.steps.filter((step) => step.kind !== STEP_KIND.POLICY && step.name !== ACTION_TYPE.REFUND), error, handoff]).flatMap((row) => row.lines)
    assert.equal(lines.some((line) => line.includes('already read')), false)
  })

  it('when the policy step has no item amounts, then the approve line uses the proposed price', () => {
    const order = orderById(ORDER_ID.MUG)
    assert.ok(order)
    const scriptInput = { order, disputeId: 'd-amount', customerMessage: 'The mug never came.', fault: false }
    const script = buildScript(scriptInput)
    const steps = script.steps.map((step) => {
      if (step.kind !== STEP_KIND.POLICY || !step.output || typeof step.output !== 'object') return step
      const output = { ...(step.output as Record<string, unknown>) }
      delete output.items
      return { ...step, output }
    })
    const lines = traceRows(steps).flatMap((row) => row.lines)
    assert.equal(lines.includes('Checked the policy: refund allowed. The claim is $42.00, the customer is low risk, and the shipping note matches.'), true)
  })

  it('when a lookup starts and then finishes, then only the finished line stays', () => {
    const order = orderById(ORDER_ID.MUG)
    assert.ok(order)
    const scriptInput = { order, disputeId: 'd-live', customerMessage: 'The mug never came.', fault: false }
    const script = buildScript(scriptInput)
    const started = { ...startedOrder(), seq: 1 }
    const call = { ...callTool(), seq: 0 }
    const finished = script.steps.map((step) => ({ ...step, seq: step.seq + 1 }))
    const rows = traceRows([call, started, ...finished])
    const lines = rows.flatMap((row) => row.lines)
    assert.equal(lines.includes('Reading the order.'), false)
    assert.equal(lines.includes('Named the item.'), false)
    assert.equal(lines[0], 'Read the order: Blue ceramic mug, $42.00.')
  })
})

function captions(orderId: string, customerMessage: string): string[] {
  const order = orderById(orderId)
  assert.ok(order)
  const scriptInput = { order, disputeId: 'd-caption', customerMessage, fault: false }
  const script = buildScript(scriptInput)
  return traceRows(script.steps).flatMap((row) => row.lines)
}

function startedOrder(): DisputeStep {
  return {
    seq: 1,
    kind: STEP_KIND.TOOL,
    name: READ_TOOL.GET_ORDER,
    status: STEP_STATUS.STARTED,
    attempt: 1,
    idempotencyKey: null,
    input: { orderId: ORDER_ID.MUG },
    output: null,
    errorCode: null,
    errorMessage: null,
    latencyMs: null,
    inputTokens: null,
    outputTokens: null,
  }
}

function callTool(): DisputeStep {
  return {
    seq: 0,
    kind: STEP_KIND.MODEL,
    name: MODEL_ANSWER.CALL_TOOL,
    status: STEP_STATUS.SUCCEEDED,
    attempt: 1,
    idempotencyKey: null,
    input: null,
    output: { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args: { orderId: ORDER_ID.MUG } },
    errorCode: null,
    errorMessage: null,
    latencyMs: null,
    inputTokens: null,
    outputTokens: null,
  }
}
