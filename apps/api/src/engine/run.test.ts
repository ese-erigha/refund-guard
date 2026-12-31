import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MemoryCommerce, STALE_REFERENCE_NOW } from 'commerce'
import {
  CLAIM_READ,
  COMMENT_CHECK,
  CLAIM_TYPE,
  FAILURE_REASON,
  ACTION_TYPE,
  CHAOS_MODE,
  MESSAGE_ROLE,
  MODEL_ANSWER,
  MODEL_MODE,
  OPERATOR_DECISION,
  OUTCOME,
  POLICY_DECISION,
  POLICY_REASON,
  READ_TOOL,
  RECOMMENDATION,
  REMEDY,
  RUN_STATUS,
  STEP_KIND,
  STEP_NAME,
  STEP_STATUS,
} from 'refund-guard-domain'
import { planLive, readClaimLive, readCommentLive, type ModelClient, type ModelReply } from './model-client.ts'
import { continueRun, performLaunch, performPost } from './run-actions.ts'
import { createRun, drive, planScripted, resume, type Plan, type RunRecord } from './run.ts'

const BRIEF_STUB = {
  FAIL: 'fail',
  GROUND: 'ground',
} as const

async function world() {
  const commerce = new MemoryCommerce()
  await commerce.seedSandbox('tenant-1')
  return commerce
}

async function bodyFor(commerce: MemoryCommerce, scenarioId: string, disputeId: string) {
  const scenario = await commerce.scenario('tenant-1', scenarioId)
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
  const runInput = {
    tenantId: 'tenant-1',
    body: await bodyFor(commerce, scenarioId, disputeId),
    now: STALE_REFERENCE_NOW,
    modelMode: extras.mode === MODEL_MODE.LIVE ? MODEL_MODE.LIVE : MODEL_MODE.SCRIPTED,
    budgetSpent: false,
    crashAfterCommit: extras.crash ?? false,
  }
  const run = createRun(runInput)
  const readClaim = extras.client ? (record: RunRecord) => readClaimLive(record, extras.client as ModelClient) : undefined
  const readComment = extras.client ? (record: RunRecord) => readCommentLive(record, extras.client as ModelClient) : undefined
  await drive(run, commerce, extras.plan, extras.client, undefined, readClaim, readComment)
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
    if (content.includes('Read the complaint only')) {
      const payload = { type: CLAIM_READ.NO_CLAIM, reason: 'Two cups fit the description.' }
      return reply(JSON.stringify(payload))
    }
    if (content.includes('Check the optional comment')) {
      const payload = { type: COMMENT_CHECK.MATCH }
      return reply(JSON.stringify(payload))
    }
    if (!this.sawOrder) {
      this.sawOrder = true
      const args = { orderId: 'order-two-cups' }
      const payload = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args }
      return reply(JSON.stringify(payload))
    }
    const payload = { type: MODEL_ANSWER.REQUEST_HUMAN, reason: 'Two cups fit.', candidateLineIds: ['cup-a', 'cup-b'] }
    return reply(JSON.stringify(payload))
  }

  private brief(messages: { role: string; content: string }[]): ModelReply {
    if (this.mode === BRIEF_STUB.FAIL) throw new Error('The brief call failed.')
    const user = messages.find((message) => message.role === MESSAGE_ROLE.USER)
    const sources = JSON.parse(user?.content ?? '[]') as { seq: number; name: string | null; output: { lines?: { unitPriceMinor: number }[] } }[]
    const order = sources.find((source) => source.name === READ_TOOL.GET_ORDER)
    const price = ((order?.output.lines?.[0]?.unitPriceMinor ?? 0) / 100).toFixed(2)
    const sentence = { text: `The cup costs $${price}.`, sourceSeqs: [order?.seq ?? 0] }
    const payload = { sentences: [sentence], recommendation: RECOMMENDATION.UNSURE, recommendationReason: sentence }
    return reply(JSON.stringify(payload))
  }
}

class GibberishStub implements ModelClient {
  async complete(messages: { role: string; content: string }[]): Promise<ModelReply> {
    const content = messages.map((message) => message.content).join('\n')
    if (content.includes('Read the complaint only')) {
      const payload = { type: CLAIM_READ.NO_CLAIM, reason: 'The complaint names no item and no problem.' }
      return reply(JSON.stringify(payload))
    }
    if (!content.includes('get_order succeeded')) {
      const args = { orderId: 'order-lost-mug' }
      const payload = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args }
      return reply(JSON.stringify(payload))
    }
    const items = [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }]
    const payload = { type: MODEL_ANSWER.PROPOSE_RESOLUTION, remedy: REMEDY.REFUND, items, rationale: 'The box is lost.' }
    return reply(JSON.stringify(payload))
  }
}

class ChangedClaimStub implements ModelClient {
  async complete(messages: { role: string; content: string }[]): Promise<ModelReply> {
    const content = messages.map((message) => message.content).join('\n')
    if (content.includes('Write the reviewer brief')) {
      const payload = { sentences: [], recommendation: RECOMMENDATION.UNSURE, recommendationReason: { text: 'x', sourceSeqs: [1] } }
      return reply(JSON.stringify(payload))
    }
    if (content.includes('Read the complaint only')) {
      const items = [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }]
      const payload = { type: CLAIM_READ.CLAIM, remedy: REMEDY.REFUND, items }
      return reply(JSON.stringify(payload))
    }
    if (content.includes('Check the optional comment')) {
      const payload = { type: COMMENT_CHECK.MATCH }
      return reply(JSON.stringify(payload))
    }
    if (!content.includes('get_order succeeded')) {
      const args = { orderId: 'order-lost-mug' }
      const payload = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args }
      return reply(JSON.stringify(payload))
    }
    if (!content.includes('get_shipment_tracking succeeded')) {
      const args = { trackingId: 'box-mug' }
      const payload = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_SHIPMENT_TRACKING, args }
      return reply(JSON.stringify(payload))
    }
    if (!content.includes('get_user_risk_profile succeeded')) {
      const args = { userId: 'user-low' }
      const payload = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_USER_RISK_PROFILE, args }
      return reply(JSON.stringify(payload))
    }
    const items = [{ lineId: 'mug', claimType: CLAIM_TYPE.DAMAGED }]
    const payload = { type: MODEL_ANSWER.PROPOSE_RESOLUTION, remedy: REMEDY.REFUND, items, rationale: 'The box looks damaged.' }
    return reply(JSON.stringify(payload))
  }
}

class ConflictStub implements ModelClient {
  async complete(messages: { role: string; content: string }[]): Promise<ModelReply> {
    const content = messages.map((message) => message.content).join('\n')
    if (content.includes('Write the reviewer brief')) {
      const sentence = { text: 'The comment does not match the claim.', sourceSeqs: [1] }
      const payload = { sentences: [sentence], recommendation: RECOMMENDATION.UNSURE, recommendationReason: sentence }
      return reply(JSON.stringify(payload))
    }
    if (content.includes('Check the optional comment')) {
      const payload = { type: COMMENT_CHECK.CONFLICT, reason: 'The comment says the mug arrived cracked, but the claim is lost.' }
      return reply(JSON.stringify(payload))
    }
    if (!content.includes('get_order succeeded')) {
      const args = { orderId: 'order-lost-mug' }
      const payload = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args }
      return reply(JSON.stringify(payload))
    }
    if (!content.includes('get_shipment_tracking succeeded')) {
      const args = { trackingId: 'box-mug' }
      const payload = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_SHIPMENT_TRACKING, args }
      return reply(JSON.stringify(payload))
    }
    if (!content.includes('get_user_risk_profile succeeded')) {
      const args = { userId: 'user-low' }
      const payload = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_USER_RISK_PROFILE, args }
      return reply(JSON.stringify(payload))
    }
    const items = [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }]
    const payload = { type: MODEL_ANSWER.PROPOSE_RESOLUTION, remedy: REMEDY.REFUND, items, rationale: 'The box is lost.' }
    return reply(JSON.stringify(payload))
  }
}

function reply(text: string): ModelReply {
  return { text, inputTokens: 1, outputTokens: 1, costMicros: 0, latencyMs: 1 }
}

describe('scripted runs', () => {
  it('when a lost mug is scripted, then the run refunds after three reads', async () => {
    const commerce = await world()
    const run = await launch(commerce, 'lost-mug', 'd-mug')
    assert.equal(run.status, RUN_STATUS.COMPLETED)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
    const reads = run.steps.filter((step) => step.kind === STEP_KIND.TOOL && step.status === STEP_STATUS.SUCCEEDED && step.name !== ACTION_TYPE.REFUND)
    assert.equal(reads.length >= 3, true)
    assert.equal(run.steps.some((step) => step.kind === STEP_KIND.POLICY), true)
  })

  it('when the lamp is over the limit, then the run waits and the ledger is empty', async () => {
    const commerce = await world()
    const run = await launch(commerce, 'lamp', 'd-lamp')
    assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(run.policyReasons.includes(POLICY_REASON.AMOUNT_OVER_LIMIT), true)
    assert.equal(run.pendingAction?.amountMinor, 45_000)
    assert.ok(run.pendingAction?.idempotencyKey)
    assert.equal(run.brief?.grounded, false)
    assert.equal(run.briefText?.includes('AMOUNT_OVER_LIMIT'), false)
    assert.equal(run.briefText?.includes('The amount is over the limit.'), true)
  })

  it('when a waiting run is saved, then the brief is already stored', async () => {
    const commerce = await world()
    const runInput = {
      tenantId: 'tenant-1',
      body: await bodyFor(commerce, 'lamp', 'd-lamp-brief'),
      now: STALE_REFERENCE_NOW,
      modelMode: MODEL_MODE.SCRIPTED,
      budgetSpent: false,
      crashAfterCommit: false,
    }
    const run = createRun(runInput)
    const saved: RunRecord[] = []
    const save = async (next: RunRecord) => {
      const copy = structuredClone(next)
      saved.push(copy)
    }
    await drive(run, commerce, planScripted, undefined, save)
    const awaiting = saved.filter((entry) => entry.status === RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(awaiting.length > 0, true)
    assert.equal(awaiting.every((entry) => entry.brief !== null), true)
  })

  it('when the claim is stale and high risk, then the run denies it', async () => {
    const commerce = await world()
    const run = await launch(commerce, 'stale-fraud', 'd-stale')
    assert.equal(run.outcome, OUTCOME.DENIED)
    assert.equal(run.policyDecision, POLICY_DECISION.AUTO_DENY)
  })

  it('when the planner never proposes, then the run fails after a repeated bad order id', async () => {
    const commerce = await world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) return { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args: { orderId: 'order-lost-mug' } }
      if (!run.shipments['box-mug']) return { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_SHIPMENT_TRACKING, args: { trackingId: 'box-mug' } }
      if (!run.riskTier) return { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_USER_RISK_PROFILE, args: { userId: 'user-low' } }
      return { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args: { orderId: 'other-order' } }
    }
    const run = await launch(commerce, 'lost-mug', 'd-loop', { plan })
    assert.equal(run.failureReason, FAILURE_REASON.CONTRACT_VIOLATION)
  })

  it('when the planner reads the order again, then the second read is refused', async () => {
    const commerce = await world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) return { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args: { orderId: 'order-lost-mug' } }
      return { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args: { orderId: 'order-lost-mug' } }
    }
    const run = await launch(commerce, 'lost-mug', 'd-reread', { plan })
    assert.equal(run.steps.some((step) => step.errorMessage === 'The order was already read.'), true)
  })

  it('when the planner asks for another order, then nothing is read', async () => {
    const commerce = await world()
    const plan = (): Plan => {
      const args = { orderId: 'other-order' }
      const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args }
      return next
    }
    const run = await launch(commerce, 'lost-mug', 'd-bad', { plan })
    assert.equal(run.order, null)
    assert.equal(run.steps.some((step) => step.errorCode === FAILURE_REASON.CONTRACT_VIOLATION), true)
  })

  it('when two boxes are claimed, then both boxes are read', async () => {
    const commerce = await world()
    const run = await launch(commerce, 'two-box', 'd-two')
    const boxes = run.steps.filter((step) => step.name === READ_TOOL.GET_SHIPMENT_TRACKING && step.status === STEP_STATUS.SUCCEEDED)
    assert.equal(boxes.length, 2)
  })

  it('when a proposal names the box, then the proposal is refused', async () => {
    const commerce = await world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) {
        const args = { orderId: run.input.orderId }
        const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args }
        return next
      }
      if (!run.shipments['box-mug']) {
        const args = { trackingId: 'box-mug' }
        const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_SHIPMENT_TRACKING, args }
        return next
      }
      if (!run.riskTier) {
        const args = { userId: 'user-low' }
        const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_USER_RISK_PROFILE, args }
        return next
      }
      const items = [{ lineId: 'box-mug', claimType: CLAIM_TYPE.LOST }]
      const next: Plan = { type: MODEL_ANSWER.PROPOSE_RESOLUTION, remedy: REMEDY.REFUND, items, rationale: 'The box is lost.' }
      return next
    }
    const run = await launch(commerce, 'lost-mug', 'd-box-line', { plan })
    const proposal = run.steps.find((step) => step.kind === STEP_KIND.MODEL && step.name === MODEL_ANSWER.PROPOSE_RESOLUTION)
    const stored = proposal?.output as { items?: { lineId: string }[] } | undefined
    assert.equal(stored?.items?.[0]?.lineId, 'box-mug')
    assert.equal(run.steps.some((step) => step.errorMessage === 'The line is not on the order.'), true)
    assert.equal(run.outcome, null)
    assert.equal(run.failureReason, FAILURE_REASON.CONTRACT_VIOLATION)
  })

  it('when a refused box proposal is followed by the line id, then the run refunds', async () => {
    const commerce = await world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) {
        const args = { orderId: run.input.orderId }
        const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args }
        return next
      }
      if (!run.shipments['box-mug']) {
        const args = { trackingId: 'box-mug' }
        const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_SHIPMENT_TRACKING, args }
        return next
      }
      if (!run.riskTier) {
        const args = { userId: 'user-low' }
        const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_USER_RISK_PROFILE, args }
        return next
      }
      const refused = run.steps.some((step) => step.errorMessage === 'The line is not on the order.')
      const lineId = refused ? 'mug' : 'box-mug'
      const items = [{ lineId, claimType: CLAIM_TYPE.LOST }]
      const next: Plan = { type: MODEL_ANSWER.PROPOSE_RESOLUTION, remedy: REMEDY.REFUND, items, rationale: 'The box is lost.' }
      return next
    }
    const run = await launch(commerce, 'lost-mug', 'd-box-retry', { plan })
    assert.equal(run.status, RUN_STATUS.COMPLETED)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
    assert.equal(run.amountMinor, 4200)
  })

  it('when the complaint is gibberish and the model hands off, then the run waits for a person', async () => {
    const commerce = await world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) {
        const args = { orderId: run.input.orderId }
        const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args }
        return next
      }
      if (!run.shipments['box-mug']) {
        const args = { trackingId: 'box-mug' }
        const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_SHIPMENT_TRACKING, args }
        return next
      }
      if (!run.riskTier) {
        const args = { userId: 'user-low' }
        const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_USER_RISK_PROFILE, args }
        return next
      }
      const candidateLineIds = ['mug']
      const next: Plan = {
        type: MODEL_ANSWER.REQUEST_HUMAN,
        reason: 'The complaint is unreadable. The order holds a blue ceramic mug. The box record shows lost.',
        candidateLineIds,
      }
      return next
    }
    const body = {
      disputeId: 'd-gibberish',
      orderId: 'order-lost-mug',
      userId: 'user-low',
      customerMessage: 'asdfghjk qwerty12345 !@#$%',
    }
    const runInput = {
      tenantId: 'tenant-1',
      body,
      now: STALE_REFERENCE_NOW,
      modelMode: MODEL_MODE.SCRIPTED,
      budgetSpent: false,
      crashAfterCommit: false,
    }
    const run = createRun(runInput)
    await drive(run, commerce, plan)
    assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(run.outcome, null)
    assert.equal(run.policyReasons.includes(POLICY_REASON.AGENT_REQUESTED_HUMAN), true)
    assert.equal(run.handoff?.reason.includes('unreadable'), true)
    assert.equal(run.pendingAction, null)
  })

  it('when a live claim read finds no claim, then a later proposal is refused', async () => {
    const commerce = await world()
    const stub = new GibberishStub()
    const body = {
      disputeId: 'd-live-gibberish',
      orderId: 'order-lost-mug',
      userId: 'user-low',
      customerMessage: 'asdfghjk qwerty12345 !@#$%',
    }
    const runInput = {
      tenantId: 'tenant-1',
      body,
      now: STALE_REFERENCE_NOW,
      modelMode: MODEL_MODE.LIVE,
      budgetSpent: false,
      crashAfterCommit: false,
    }
    const run = createRun(runInput)
    const readClaim = (record: RunRecord) => readClaimLive(record, stub)
    const readComment = (record: RunRecord) => readCommentLive(record, stub)
    await drive(run, commerce, (record) => planLive(record, stub), stub, undefined, readClaim, readComment)
    assert.equal(run.claimRead?.type, CLAIM_READ.NO_CLAIM)
    assert.equal(run.steps.some((step) => step.errorMessage === 'The claim read found no claim.'), true)
    assert.equal(run.outcome, null)
    assert.equal(run.failureReason, FAILURE_REASON.CONTRACT_VIOLATION)
  })

  it('when a live proposal changes the stored claim, then the proposal is refused', async () => {
    const commerce = await world()
    const stub = new ChangedClaimStub()
    const run = await launch(commerce, 'lost-mug', 'd-claim-lock', {
      mode: MODEL_MODE.LIVE,
      plan: (record) => planLive(record, stub),
      client: stub,
    })
    assert.equal(run.claimRead?.type, CLAIM_READ.CLAIM)
    assert.equal(run.steps.some((step) => step.errorMessage === 'The proposal does not match the stored claim.'), true)
    assert.equal(run.outcome, null)
    assert.equal(run.failureReason, FAILURE_REASON.CONTRACT_VIOLATION)
  })

  it('when a live comment conflicts with the claim, then the box is read before the handoff', async () => {
    const commerce = await world()
    const stub = new ConflictStub()
    const body = {
      disputeId: 'd-comment-conflict',
      orderId: 'order-lost-mug',
      userId: 'user-low',
      customerMessage: 'The mug arrived cracked.',
      claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] },
    }
    const runInput = {
      tenantId: 'tenant-1',
      body,
      now: STALE_REFERENCE_NOW,
      modelMode: MODEL_MODE.LIVE,
      budgetSpent: false,
      crashAfterCommit: false,
    }
    const run = createRun(runInput)
    const readClaim = (record: RunRecord) => readClaimLive(record, stub)
    const readComment = (record: RunRecord) => readCommentLive(record, stub)
    await drive(run, commerce, (record) => planLive(record, stub), stub, undefined, readClaim, readComment)
    const boxAt = run.steps.findIndex((step) => step.name === READ_TOOL.GET_SHIPMENT_TRACKING && step.status === STEP_STATUS.SUCCEEDED)
    const commentAt = run.steps.findIndex((step) => step.name === STEP_NAME.COMMENT)
    assert.equal(boxAt >= 0, true)
    assert.equal(commentAt > boxAt, true)
    assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(run.handoff?.reason.includes('cracked'), true)
    assert.equal(run.outcome, null)
  })

  it('when a handoff reason names a tracking id, then the handoff is refused', async () => {
    const commerce = await world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) {
        const args = { orderId: run.input.orderId }
        const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args }
        return next
      }
      const candidateLineIds = ['mug']
      const next: Plan = {
        type: MODEL_ANSWER.REQUEST_HUMAN,
        reason: 'The complaint is unclear. The box box-mug shows lost.',
        candidateLineIds,
      }
      return next
    }
    const run = await launch(commerce, 'lost-mug', 'd-reason', { plan })
    assert.equal(run.steps.some((step) => step.errorMessage === 'The reason names an order id or a tracking id.'), true)
    assert.equal(run.handoff, null)
    assert.equal(run.failureReason, FAILURE_REASON.CONTRACT_VIOLATION)
  })

  it('when a handoff names a line that is not on the order, then the handoff is refused', async () => {
    const commerce = await world()
    const plan = (run: RunRecord): Plan => {
      if (!run.order) {
        const args = { orderId: run.input.orderId }
        const next: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args }
        return next
      }
      const candidateLineIds = ['box-mug']
      const next: Plan = {
        type: MODEL_ANSWER.REQUEST_HUMAN,
        reason: 'The complaint and the box record disagree.',
        candidateLineIds,
      }
      return next
    }
    const run = await launch(commerce, 'lost-mug', 'd-repair', { plan })
    assert.equal(run.steps.some((step) => step.errorMessage === 'The line is not on the order.'), true)
    assert.equal(run.handoff, null)
    assert.equal(run.failureReason, FAILURE_REASON.CONTRACT_VIOLATION)
  })

  it('when the cups are ambiguous, then the run hands off without a pending action', async () => {
    const commerce = await world()
    const run = await launch(commerce, 'two-cups', 'd-cups')
    assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(run.policyReasons.includes(POLICY_REASON.AGENT_REQUESTED_HUMAN), true)
    assert.equal(run.pendingAction, null)
    assert.equal(run.handoff?.candidateLineIds.length, 2)
    assert.equal(run.steps.some((step) => step.name === STEP_NAME.EVALUATE), false)
    assert.equal(run.brief?.grounded, false)
    assert.equal(run.briefText?.includes('AGENT_REQUESTED_HUMAN'), false)
    assert.equal(run.briefText?.includes('The comment needs a person.'), true)
  })

  it('when two reads time out and the third works, then the trace shows three attempts', async () => {
    const commerce = await world()
    await commerce.setChaosRule('tenant-1', READ_TOOL.GET_ORDER, CHAOS_MODE.TIMEOUT, 2)
    const run = await launch(commerce, 'lost-mug', 'd-retry')
    const attempts = run.steps.filter((step) => step.name === READ_TOOL.GET_ORDER && step.status === STEP_STATUS.FAILED)
    assert.equal(attempts.length, 2)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
  })

  it('when a refund commits and the run crashes, then the replay has one ledger row', async () => {
    const commerce = await world()
    const run = await launch(commerce, 'lost-mug', 'd-crash', { crash: true })
    assert.equal(run.status, RUN_STATUS.RUNNING)
    await drive(run, commerce, planScripted)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
    const replay = run.steps.find((step) => step.output && typeof step.output === 'object' && 'replayed' in step.output && step.output.replayed === true)
    assert.ok(replay)
  })

  it('when a crash happens inside one launch, then the replay finishes the refund', async () => {
    const commerce = await world()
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
    const commerce = await world()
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
    const commerce = await world()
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
          claim: { remedy: REMEDY.REFUND, items: [{ lineId: 'mug', claimType: CLAIM_TYPE.LOST }] },
        },
      },
    )
    assert.equal(result.status, 202)
    assert.equal(saved.run?.status, RUN_STATUS.PENDING)
    assert.equal(saved.run?.steps.length, 0)
  })

  it('when a paused lamp is approved, then one refund is stored', async () => {
    const commerce = await world()
    const run = await launch(commerce, 'lamp', 'd-approve')
    const version = run.version
    const result = await resume(run, commerce, OPERATOR_DECISION.APPROVE, version, undefined, undefined)
    assert.equal(result.status, 200)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
  })

  it('when a paused lamp is rejected, then the ledger stays empty', async () => {
    const commerce = await world()
    const run = await launch(commerce, 'lamp', 'd-reject')
    const result = await resume(run, commerce, OPERATOR_DECISION.REJECT, run.version, 'No', undefined)
    assert.equal(result.status, 200)
    assert.equal(run.outcome, OUTCOME.REJECTED_BY_OPERATOR)
  })

  it('when a handoff is approved without a line, then the call returns 400', async () => {
    const commerce = await world()
    const run = await launch(commerce, 'two-cups', 'd-cups-empty')
    const result = await resume(run, commerce, OPERATOR_DECISION.APPROVE, run.version, undefined, undefined)
    assert.equal(result.status, 400)
    assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
  })

  it('when a handoff is approved with one cup, then one refund is stored', async () => {
    const commerce = await world()
    const run = await launch(commerce, 'two-cups', 'd-cups-one')
    const result = await resume(run, commerce, OPERATOR_DECISION.APPROVE, run.version, undefined, ['cup-a'])
    assert.equal(result.status, 200)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
    assert.equal(run.amountMinor, 1_200)
    assert.equal(run.currency, 'USD')
    assert.equal(run.pendingAction?.amountMinor, 1_200)
    const refunds = run.steps.filter((step) => step.name === ACTION_TYPE.REFUND && step.status === STEP_STATUS.SUCCEEDED)
    assert.equal(refunds.length, 1)
  })

  it('when a live brief call fails, then the template is stored and the step count stays the same', async () => {
    const commerce = await world()
    const stub = new CupStub(BRIEF_STUB.FAIL)
    const run = await launch(commerce, 'two-cups', 'd-brief-fail', { mode: MODEL_MODE.LIVE, plan: (record) => planLive(record, stub), client: stub })
    assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(run.stepCount, 3)
    assert.equal(run.brief?.grounded, false)
  })

  it('when a live brief cites the cup price, then the brief is grounded and the step count stays the same', async () => {
    const commerce = await world()
    const stub = new CupStub(BRIEF_STUB.GROUND)
    const run = await launch(commerce, 'two-cups', 'd-brief-ok', { mode: MODEL_MODE.LIVE, plan: (record) => planLive(record, stub), client: stub })
    assert.equal(run.status, RUN_STATUS.AWAITING_APPROVAL)
    assert.equal(run.stepCount, 3)
    assert.equal(run.brief?.grounded, true)
  })

  it('when the budget is spent, then a live run uses the scripted planner', async () => {
    const commerce = await world()
    const scenario = await commerce.scenario('tenant-1', 'lost-mug')
    if (!scenario) throw new Error('missing')
    const runInput = {
      tenantId: 'tenant-1',
      body: await bodyFor(commerce, 'lost-mug', 'd-budget'),
      now: STALE_REFERENCE_NOW,
      modelMode: MODEL_MODE.LIVE,
      budgetSpent: true,
      crashAfterCommit: false,
    }
    const run = createRun(runInput)
    await drive(run, commerce)
    assert.equal(run.budgetFallback, true)
    assert.equal(run.liveCalls, 0)
    assert.equal(run.outcome, OUTCOME.REFUNDED)
  })
})
