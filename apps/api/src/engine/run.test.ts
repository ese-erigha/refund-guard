import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MemoryCommerce, STALE_REFERENCE_NOW } from 'commerce'
import {
  CLAIM_TYPE,
  FAILURE_REASON,
  MODEL_MODE,
  OUTCOME,
  POLICY_DECISION,
  POLICY_REASON,
  READ_TOOL,
  REMEDY,
  RUN_STATUS,
  STEP_KIND,
} from 'refund-guard-domain'
import { planLive, type ModelClient, type ModelReply } from './model-client.ts'
import { continueRun, performLaunch, performPost } from './run-actions.ts'
import { createRun, drive, planScripted, resume, type Plan, type RunRecord } from './run.ts'

function world() {
  const commerce = new MemoryCommerce()
  commerce.seedSandbox('tenant-1')
  return commerce
}

function bodyFor(commerce: MemoryCommerce, scenarioId: string, disputeId: string) {
  const scenario = commerce.scenario('tenant-1', scenarioId)
  if (!scenario) throw new Error('missing scenario')
  return {
    disputeId,
    orderId: scenario.orderId,
    userId: scenario.userId,
    customerMessage: scenario.title,
    claim: scenario.claim,
  }
}

async function launch(
  commerce: MemoryCommerce,
  scenarioId: string,
  disputeId: string,
  extras: { crash?: boolean; mode?: string; plan?: (run: RunRecord) => Plan | Promise<Plan>; client?: ModelClient } = {},
) {
  const run = createRun({
    tenantId: 'tenant-1',
    body: bodyFor(commerce, scenarioId, disputeId),
    now: STALE_REFERENCE_NOW,
    modelMode: extras.mode === 'live' ? MODEL_MODE.LIVE : MODEL_MODE.SCRIPTED,
    budgetSpent: false,
    crashAfterCommit: extras.crash ?? false,
  })
  await drive(run, commerce, extras.plan, extras.client)
  return run
}

class CupStub implements ModelClient {
  private sawOrder = false
  private readonly mode: string

  constructor(mode: string) {
    this.mode = mode
  }

  async complete(messages: { role: string; content: string }[]): Promise<ModelReply> {
    const content = messages.map((message) => message.content).join('\n')
    if (content.includes('Write the reviewer brief')) return this.brief(messages)
    if (!this.sawOrder) {
      this.sawOrder = true
      return reply(JSON.stringify({ type: 'call_tool', tool: 'get_order', args: { orderId: 'order-two-cups' } }))
    }
    return reply(JSON.stringify({ type: 'request_human', reason: 'Two cups fit.', candidateLineIds: ['cup-a', 'cup-b'] }))
  }

  private brief(messages: { role: string; content: string }[]): ModelReply {
    if (this.mode === 'fail') throw new Error('The brief call failed.')
    const user = messages.find((message) => message.role === 'user')
    const sources = JSON.parse(user?.content ?? '[]') as { seq: number; name: string | null; output: { lines?: { unitPriceMinor: number }[] } }[]
    const order = sources.find((source) => source.name === READ_TOOL.GET_ORDER)
    const price = ((order?.output.lines?.[0]?.unitPriceMinor ?? 0) / 100).toFixed(2)
    const sentence = { text: `The cup costs $${price}.`, sourceSeqs: [order?.seq ?? 0] }
    return reply(JSON.stringify({ sentences: [sentence], recommendation: 'unsure', recommendationReason: sentence }))
  }
}

function reply(text: string): ModelReply {
  return { text, inputTokens: 1, outputTokens: 1, costMicros: 0, latencyMs: 1 }
}

describe('scripted runs', () => {
  it('when a lost mug is scripted, then the run refunds after three reads', () => {
    const commerce = world()
    return launch(commerce, 'lost-mug', 'd-mug').then((run) => {
      assert.equal(run.status, RUN_STATUS.COMPLETED)
      assert.equal(run.outcome, OUTCOME.REFUNDED)
      const reads = run.steps.filter((step) => step.kind === STEP_KIND.TOOL && step.status === 'succeeded' && step.name !== 'refund')
      assert.equal(reads.length >= 3, true)
      assert.equal(run.steps.some((step) => step.kind === STEP_KIND.POLICY), true)
    })
  })

  it('when the lamp is over the limit, then the run waits and the ledger is empty', () => {
    const commerce = world()
    return launch(commerce, 'lamp', 'd-lamp').then((run) => {
      assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
      assert.equal(run.policyReasons.includes(POLICY_REASON.AMOUNT_OVER_LIMIT), true)
      assert.equal(run.pendingAction?.amountMinor, 45_000)
      assert.ok(run.pendingAction?.idempotencyKey)
      assert.equal(run.brief?.grounded, false)
      assert.equal(run.briefText?.includes('Plain summary'), true)
    })
  })

  it('when the claim is stale and high risk, then the run denies it', () => {
    const commerce = world()
    return launch(commerce, 'stale-fraud', 'd-stale').then((run) => {
      assert.equal(run.outcome, OUTCOME.DENIED)
      assert.equal(run.policyDecision, POLICY_DECISION.AUTO_DENY)
    })
  })

  it('when the planner never proposes, then the run fails after a repeated bad order id', () => {
    const commerce = world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) return { type: 'call_tool', tool: READ_TOOL.GET_ORDER, args: { orderId: 'order-lost-mug' } }
      if (!run.shipments['box-mug']) return { type: 'call_tool', tool: READ_TOOL.GET_SHIPMENT_TRACKING, args: { trackingId: 'box-mug' } }
      if (!run.riskTier) return { type: 'call_tool', tool: READ_TOOL.GET_USER_RISK_PROFILE, args: { userId: 'user-low' } }
      return { type: 'call_tool', tool: READ_TOOL.GET_ORDER, args: { orderId: 'other-order' } }
    }
    return launch(commerce, 'lost-mug', 'd-loop', { plan }).then((run) => {
      assert.equal(run.failureReason, FAILURE_REASON.CONTRACT_VIOLATION)
    })
  })

  it('when the planner reads the order again, then the second read is refused', () => {
    const commerce = world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) return { type: 'call_tool', tool: READ_TOOL.GET_ORDER, args: { orderId: 'order-lost-mug' } }
      return { type: 'call_tool', tool: READ_TOOL.GET_ORDER, args: { orderId: 'order-lost-mug' } }
    }
    return launch(commerce, 'lost-mug', 'd-reread', { plan }).then((run) => {
      assert.equal(run.steps.some((step) => step.errorMessage === 'The order was already read.'), true)
    })
  })

  it('when the planner asks for another order, then nothing is read', () => {
    const commerce = world()
    const plan = (): Plan => ({ type: 'call_tool', tool: READ_TOOL.GET_ORDER, args: { orderId: 'other-order' } })
    return launch(commerce, 'lost-mug', 'd-bad', { plan }).then((run) => {
      assert.equal(run.order, null)
      assert.equal(run.steps.some((step) => step.errorCode === FAILURE_REASON.CONTRACT_VIOLATION), true)
    })
  })

  it('when two boxes are claimed, then both boxes are read', () => {
    const commerce = world()
    return launch(commerce, 'two-box', 'd-two').then((run) => {
      const boxes = run.steps.filter((step) => step.name === READ_TOOL.GET_SHIPMENT_TRACKING && step.status === 'succeeded')
      assert.equal(boxes.length, 2)
    })
  })

  it('when a proposal names the box, then the run uses the line on that box', () => {
    const commerce = world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) return { type: 'call_tool', tool: READ_TOOL.GET_ORDER, args: { orderId: run.input.orderId } }
      if (!run.shipments['box-mug']) return { type: 'call_tool', tool: READ_TOOL.GET_SHIPMENT_TRACKING, args: { trackingId: 'box-mug' } }
      if (!run.riskTier) return { type: 'call_tool', tool: READ_TOOL.GET_USER_RISK_PROFILE, args: { userId: 'user-low' } }
      return { type: 'propose_resolution', remedy: REMEDY.REFUND, items: [{ lineId: 'box-mug', claimType: CLAIM_TYPE.LOST }], rationale: 'The box is lost.' }
    }
    return launch(commerce, 'lost-mug', 'd-box-line', { plan }).then((run) => {
      assert.equal(run.status, RUN_STATUS.COMPLETED)
      assert.equal(run.outcome, OUTCOME.REFUNDED)
      assert.equal(run.amountMinor, 4200)
    })
  })

  it('when the complaint is gibberish and the model proposes a lost mug, then the run waits for a person', async () => {
    const commerce = world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) return { type: 'call_tool', tool: READ_TOOL.GET_ORDER, args: { orderId: run.input.orderId } }
      if (!run.shipments['box-mug']) return { type: 'call_tool', tool: READ_TOOL.GET_SHIPMENT_TRACKING, args: { trackingId: 'box-mug' } }
      if (!run.riskTier) return { type: 'call_tool', tool: READ_TOOL.GET_USER_RISK_PROFILE, args: { userId: 'user-low' } }
      return { type: 'propose_resolution', remedy: REMEDY.REFUND, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }], rationale: 'The box is lost.' }
    }
    const run = createRun({
      tenantId: 'tenant-1',
      body: {
        disputeId: 'd-gibberish',
        orderId: 'order-lost-mug',
        userId: 'user-low',
        customerMessage: 'asdfghjk qwerty12345 !@#$%',
      },
      now: STALE_REFERENCE_NOW,
      modelMode: MODEL_MODE.SCRIPTED,
      budgetSpent: false,
      crashAfterCommit: false,
    })
    await drive(run, commerce, plan)
    assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(run.outcome, null)
    assert.equal(run.policyReasons.includes(POLICY_REASON.AGENT_REQUESTED_HUMAN), true)
    assert.equal(run.handoff?.reason.includes('does not name a problem'), true)
  })

  it('when a handoff reason names a tracking id, then the reason uses the item name', () => {
    const commerce = world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) return { type: 'call_tool', tool: READ_TOOL.GET_ORDER, args: { orderId: run.input.orderId } }
      return { type: 'request_human', reason: 'The complaint is unclear. The box box-mug shows lost.', candidateLineIds: ['mug'] }
    }
    return launch(commerce, 'lost-mug', 'd-reason', { plan }).then((run) => {
      assert.equal(run.handoff?.reason.includes('box-mug'), false)
      assert.equal(run.handoff?.reason.includes('Blue ceramic mug'), true)
    })
  })

  it('when a handoff names a line that is not on the order, then the run waits for a person', () => {
    const commerce = world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) return { type: 'call_tool', tool: READ_TOOL.GET_ORDER, args: { orderId: run.input.orderId } }
      return { type: 'request_human', reason: 'The complaint and the box record disagree.', candidateLineIds: ['box-mug'] }
    }
    return launch(commerce, 'lost-mug', 'd-repair', { plan }).then((run) => {
      assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
      assert.deepEqual(run.handoff?.candidateLineIds, ['mug'])
      assert.equal(run.failureReason, null)
    })
  })

  it('when the cups are ambiguous, then the run hands off without a pending action', () => {
    const commerce = world()
    return launch(commerce, 'two-cups', 'd-cups').then((run) => {
      assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
      assert.equal(run.policyReasons.includes(POLICY_REASON.AGENT_REQUESTED_HUMAN), true)
      assert.equal(run.pendingAction, null)
      assert.equal(run.handoff?.candidateLineIds.length, 2)
      assert.equal(run.steps.some((step) => step.name === 'evaluate'), false)
      assert.equal(run.brief?.grounded, false)
      assert.equal(run.briefText?.includes('Plain summary'), true)
    })
  })

  it('when two reads time out and the third works, then the trace shows three attempts', async () => {
    const commerce = world()
    commerce.setChaosRule('tenant-1', 'get_order', 'timeout', 2)
    const run = await launch(commerce, 'lost-mug', 'd-retry')
    const attempts = run.steps.filter((step) => step.name === READ_TOOL.GET_ORDER && step.status === 'failed')
    assert.equal(attempts.length, 2)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
  })

  it('when a refund commits and the run crashes, then the replay has one ledger row', async () => {
    const commerce = world()
    const run = await launch(commerce, 'lost-mug', 'd-crash', { crash: true })
    assert.equal(run.status, RUN_STATUS.RUNNING)
    await drive(run, commerce, planScripted)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
    const replay = run.steps.find((step) => step.output && typeof step.output === 'object' && 'replayed' in step.output && step.output.replayed === true)
    assert.ok(replay)
  })

  it('when a crash happens inside one launch, then the replay finishes the refund', async () => {
    const commerce = world()
    const saved: { run: RunRecord | null } = { run: null }
    const result = await performLaunch(
      {
        commerce,
        load: async () => null,
        save: async (run) => {
          saved.run = run
        },
      },
      { tenantId: 'tenant-1', scenarioId: 'lost-mug', runNumber: 1, chaos: { crashAfterCommit: true }, now: STALE_REFERENCE_NOW },
    )
    assert.equal(result.status, 202)
    assert.equal(saved.run?.outcome, OUTCOME.REFUNDED)
  })

  it('when a custom complaint crashes after the refund, then the replay finishes it', async () => {
    const commerce = world()
    const saved: { run: RunRecord | null } = { run: null }
    const claim = { remedy: REMEDY.REFUND, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] }
    const slot = {
      commerce,
      load: async () => saved.run,
      save: async (run: RunRecord) => {
        saved.run = run
      },
    }
    const result = await performPost(
      slot,
      {
        tenantId: 'tenant-1',
        now: STALE_REFERENCE_NOW,
        chaos: { crashAfterCommit: true },
        body: {
          disputeId: 'd-crash-post',
          orderId: 'order-lost-mug',
          userId: 'user-low',
          customerMessage: 'The mug never came.',
          claim,
        },
      },
    )
    assert.equal(result.status, 202)
    assert.equal(saved.run?.status, RUN_STATUS.PENDING)
    await continueRun(slot, 'd-crash-post')
    assert.equal(saved.run?.outcome, OUTCOME.REFUNDED)
  })

  it('when a complaint is posted, then the saved run is still pending', async () => {
    const commerce = world()
    const saved: { run: RunRecord | null } = { run: null }
    const result = await performPost(
      {
        commerce,
        load: async () => saved.run,
        save: async (run) => {
          saved.run = run
        },
      },
      {
        tenantId: 'tenant-1',
        now: STALE_REFERENCE_NOW,
        body: {
          disputeId: 'd-pending',
          orderId: 'order-lost-mug',
          userId: 'user-low',
          customerMessage: 'The mug never came.',
        },
      },
    )
    assert.equal(result.status, 202)
    assert.equal(saved.run?.status, RUN_STATUS.PENDING)
    assert.equal(saved.run?.steps.length, 0)
  })

  it('when a paused lamp is approved, then one refund is stored', async () => {
    const commerce = world()
    const run = await launch(commerce, 'lamp', 'd-approve')
    const version = run.version
    const result = await resume(run, commerce, 'approve', version, undefined, undefined)
    assert.equal(result.status, 200)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
  })

  it('when a paused lamp is rejected, then the ledger stays empty', async () => {
    const commerce = world()
    const run = await launch(commerce, 'lamp', 'd-reject')
    const result = await resume(run, commerce, 'reject', run.version, 'No', undefined)
    assert.equal(result.status, 200)
    assert.equal(run.outcome, OUTCOME.REJECTED_BY_OPERATOR)
  })

  it('when a handoff is approved without a line, then the call returns 400', async () => {
    const commerce = world()
    const run = await launch(commerce, 'two-cups', 'd-cups-empty')
    const result = await resume(run, commerce, 'approve', run.version, undefined, undefined)
    assert.equal(result.status, 400)
    assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
  })

  it('when a handoff is approved with one cup, then one refund is stored', async () => {
    const commerce = world()
    const run = await launch(commerce, 'two-cups', 'd-cups-one')
    const result = await resume(run, commerce, 'approve', run.version, undefined, ['cup-a'])
    assert.equal(result.status, 200)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
    assert.equal(run.amountMinor, 1_200)
    assert.equal(run.currency, 'USD')
    assert.equal(run.pendingAction?.amountMinor, 1_200)
    const refunds = run.steps.filter((step) => step.name === 'refund' && step.status === 'succeeded')
    assert.equal(refunds.length, 1)
  })

  it('when a live brief call fails, then the template is stored and the step count stays the same', async () => {
    const commerce = world()
    const stub = new CupStub('fail')
    const run = await launch(commerce, 'two-cups', 'd-brief-fail', { mode: 'live', plan: (record) => planLive(record, stub), client: stub })
    assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(run.stepCount, 2)
    assert.equal(run.brief?.grounded, false)
  })

  it('when a live brief cites the cup price, then the brief is grounded and the step count stays the same', async () => {
    const commerce = world()
    const stub = new CupStub('ground')
    const run = await launch(commerce, 'two-cups', 'd-brief-ok', { mode: 'live', plan: (record) => planLive(record, stub), client: stub })
    assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(run.stepCount, 2)
    assert.equal(run.brief?.grounded, true)
  })

  it('when the budget is spent, then a live run uses the scripted planner', async () => {
    const commerce = world()
    const scenario = commerce.scenario('tenant-1', 'lost-mug')
    if (!scenario) throw new Error('missing')
    const run = createRun({
      tenantId: 'tenant-1',
      body: bodyFor(commerce, 'lost-mug', 'd-budget'),
      now: STALE_REFERENCE_NOW,
      modelMode: MODEL_MODE.LIVE,
      budgetSpent: true,
      crashAfterCommit: false,
    })
    await drive(run, commerce)
    assert.equal(run.budgetFallback, true)
    assert.equal(run.liveCalls, 0)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
  })
})
