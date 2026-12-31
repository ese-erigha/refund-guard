import {
  ACTION_TYPE,
  CLAIM_TYPE,
  MODEL_MODE,
  OUTCOME,
  POLICY_DECISION,
  POLICY_REASON,
  READ_TOOL,
  RECOMMENDATION,
  REMEDY,
  RUN_STATUS,
  SHIPMENT_EVENT,
  SHIPMENT_STATUS,
  STEP_KIND,
  STEP_NAME,
  STEP_STATUS,
  TOOL_ERROR_CODE,
  type ClaimType,
  type ModelMode,
  type Outcome,
  type PolicyDecision,
  type PolicyReason,
  type RiskTier,
  type RunStatus,
  type ShipmentEventKind,
  type StepStatus,
} from 'refund-guard-domain'

import { ORDER_ID, lineAmount, orderTotal, type CatalogLine, type CatalogOrder } from '../src/catalog/orders.ts'
import type { DisputeBrief, DisputeStep, Handoff, PendingAction } from '../src/services/api/dispute-types.ts'
import { MODEL_ANSWER } from '../src/trace/model-answer.ts'
import { policyItem, type PolicyStepItem } from '../src/trace/policy-step.ts'

export const STEP_MS = 2_000

export type Script = {
  budgetFallback: boolean
  modelMode: ModelMode
  finalStatus: RunStatus
  outcome: Outcome | null
  policyDecision: PolicyDecision | null
  policyReasons: PolicyReason[]
  amountMinor: number | null
  currency: string | null
  riskTier: RiskTier
  pendingAction: PendingAction | null
  handoff: Handoff | null
  brief: DisputeBrief | null
  steps: DisputeStep[]
}

type BuildInput = {
  order: CatalogOrder
  disputeId: string
  customerMessage: string
  fault: boolean
}

type Seq = { next: number }

export function buildScript(input: BuildInput): Script {
  const script = scriptFor(input)
  if (!input.fault) return script
  return withFault(script)
}

export function refundStep(disputeId: string, seq: number, amountMinor: number, currency: string, key: string): DisputeStep {
  const output = {
    refundId: `r_${disputeId}`,
    amountMinor,
    currency,
    idempotencyKey: key,
    createdAt: 1_700_000_100_000,
    replayed: false,
  }
  const refundInput = {
    seq,
    name: ACTION_TYPE.REFUND,
    status: STEP_STATUS.SUCCEEDED,
    output,
    idempotencyKey: key,
  }
  return toolStep(refundInput)
}

export function decisionStep(seq: number, name: string): DisputeStep {
  const step: DisputeStep = {
    seq,
    kind: STEP_KIND.DECISION,
    name,
    status: STEP_STATUS.SUCCEEDED,
    attempt: 1,
    idempotencyKey: null,
    input: null,
    output: { decision: name },
    errorCode: null,
    errorMessage: null,
    latencyMs: 5,
    inputTokens: null,
    outputTokens: null,
  }
  return step
}

function scriptFor(input: BuildInput): Script {
  const id = input.order.orderId
  if (id === ORDER_ID.MUG) return mugScript(input)
  if (id === ORDER_ID.LAMP) return lampScript(input)
  if (id === ORDER_ID.TWO_BOX) return twoBoxScript(input)
  if (id === ORDER_ID.CUPS) return cupsScript(input)
  if (id === ORDER_ID.STALE) return staleScript(input)
  if (id === ORDER_ID.CRASH) return crashScript(input)
  return budgetScript(input)
}

function mugScript(input: BuildInput): Script {
  const line = firstLine(input.order)
  const amount = lineAmount(line)
  const claim = CLAIM_TYPE.LOST
  const built = labeled(input, 'Labeled the mug lost.', [{ lineId: line.lineId, claimType: claim }])
  const policyInput = {
    lineId: line.lineId,
    claimType: claim,
    amountMinor: amount,
    status: line.boxStatus,
    damageReported: line.damageReported,
  }
  const item = policyItem(policyInput)
  pushPolicy(built.steps, built.seq, POLICY_DECISION.AUTO_APPROVE, [POLICY_REASON.EVIDENCE_AND_LOW_RISK], [item])
  pushRefund(built.steps, built.seq, input, amount)
  return finished(input, {
    finalStatus: RUN_STATUS.COMPLETED,
    outcome: OUTCOME.REFUNDED,
    policyDecision: POLICY_DECISION.AUTO_APPROVE,
    policyReasons: [POLICY_REASON.EVIDENCE_AND_LOW_RISK],
    amountMinor: amount,
    steps: built.steps,
  })
}

function lampScript(input: BuildInput): Script {
  const line = firstLine(input.order)
  const amount = lineAmount(line)
  const built = labeled(input, 'Labeled the lamp lost.', [{ lineId: line.lineId, claimType: CLAIM_TYPE.LOST }])
  const item = itemFrom(line, CLAIM_TYPE.LOST)
  const policySeq = pushPolicy(built.steps, built.seq, POLICY_DECISION.REQUIRE_APPROVAL, [POLICY_REASON.AMOUNT_OVER_LIMIT], [item])
  const shipmentSeq = built.steps.find((step) => step.name === READ_TOOL.GET_SHIPMENT_TRACKING)?.seq ?? 2
  const brief = note(
    [
      ['The shipping note for the lamp ($450.00) says lost.', shipmentSeq],
      ['The amount is over the $100.00 limit.', policySeq],
    ],
    'The delivery company recorded the box as lost.',
    shipmentSeq,
    RECOMMENDATION.APPROVE,
  )
  return finished(input, {
    finalStatus: RUN_STATUS.AWAITING_APPROVAL,
    outcome: null,
    policyDecision: POLICY_DECISION.REQUIRE_APPROVAL,
    policyReasons: [POLICY_REASON.AMOUNT_OVER_LIMIT],
    amountMinor: amount,
    pendingAction: pending(input, amount, [line.lineId], built.steps.length + 1),
    brief,
    steps: built.steps,
  })
}

function twoBoxScript(input: BuildInput): Script {
  const [mug, lamp] = input.order.lines
  if (!mug || !lamp) return mugScript(input)
  const built = labeled(input, 'Labeled the mug damaged and the lamp lost.', [
    { lineId: mug.lineId, claimType: CLAIM_TYPE.DAMAGED },
    { lineId: lamp.lineId, claimType: CLAIM_TYPE.LOST },
  ])
  const items = [itemFrom(mug, CLAIM_TYPE.DAMAGED), itemFrom(lamp, CLAIM_TYPE.LOST)]
  const policySeq = pushPolicy(built.steps, built.seq, POLICY_DECISION.REQUIRE_APPROVAL, [POLICY_REASON.AMOUNT_OVER_LIMIT], items)
  const amount = lineAmount(mug) + lineAmount(lamp)
  const brief = note(
    [
      ['The mug ($28.00) has a damage report.', policySeq],
      ['The shipping note for the lamp ($120.00) says lost.', policySeq],
      ['The total is over the $100.00 limit.', policySeq],
    ],
    'A person should decide both items.',
    policySeq,
    RECOMMENDATION.APPROVE,
  )
  return finished(input, {
    finalStatus: RUN_STATUS.AWAITING_APPROVAL,
    outcome: null,
    policyDecision: POLICY_DECISION.REQUIRE_APPROVAL,
    policyReasons: [POLICY_REASON.AMOUNT_OVER_LIMIT],
    amountMinor: amount,
    pendingAction: pending(input, amount, [mug.lineId, lamp.lineId], built.steps.length + 1),
    brief,
    steps: built.steps,
  })
}

function cupsScript(input: BuildInput): Script {
  const ids = input.order.lines.map((entry) => entry.lineId)
  const built = reads(input)
  const human = {
    type: MODEL_ANSWER.REQUEST_HUMAN,
    reason: 'Two items match.',
    candidateLineIds: ids,
  }
  built.steps.push(modelStep(take(built.seq), input.customerMessage, human))
  pushPolicy(built.steps, built.seq, POLICY_DECISION.REQUIRE_APPROVAL, [POLICY_REASON.AGENT_REQUESTED_HUMAN], [])
  const orderSeq = built.steps.find((step) => step.name === READ_TOOL.GET_ORDER)?.seq ?? 1
  const brief = note([['Two items match.', orderSeq]], 'Two items match.', orderSeq, RECOMMENDATION.UNSURE)
  const handoff: Handoff = { reason: 'Two items match.', candidateLineIds: ids }
  return finished(input, {
    finalStatus: RUN_STATUS.AWAITING_APPROVAL,
    outcome: null,
    policyDecision: POLICY_DECISION.REQUIRE_APPROVAL,
    policyReasons: [POLICY_REASON.AGENT_REQUESTED_HUMAN],
    amountMinor: null,
    handoff,
    brief,
    steps: built.steps,
    pendingAction: null,
  })
}

function staleScript(input: BuildInput): Script {
  const line = firstLine(input.order)
  const built = labeled(input, 'Labeled the coat damaged.', [{ lineId: line.lineId, claimType: CLAIM_TYPE.DAMAGED }])
  pushPolicy(built.steps, built.seq, POLICY_DECISION.AUTO_DENY, [POLICY_REASON.HIGH_RISK_STALE_CLAIM], [itemFrom(line, CLAIM_TYPE.DAMAGED)])
  return finished(input, {
    finalStatus: RUN_STATUS.COMPLETED,
    outcome: OUTCOME.DENIED,
    policyDecision: POLICY_DECISION.AUTO_DENY,
    policyReasons: [POLICY_REASON.HIGH_RISK_STALE_CLAIM],
    amountMinor: lineAmount(line),
    steps: built.steps,
  })
}

function crashScript(input: BuildInput): Script {
  const line = firstLine(input.order)
  const amount = lineAmount(line)
  const built = labeled(input, 'Labeled the bowl lost.', [{ lineId: line.lineId, claimType: CLAIM_TYPE.LOST }])
  pushPolicy(built.steps, built.seq, POLICY_DECISION.AUTO_APPROVE, [POLICY_REASON.EVIDENCE_AND_LOW_RISK], [itemFrom(line, CLAIM_TYPE.LOST)])
  const refundSeq = take(built.seq)
  const key = `${input.disputeId}:${ACTION_TYPE.REFUND}:${refundSeq}`
  built.steps.push(refundStep(input.disputeId, refundSeq, amount, input.order.currency, key))
  built.steps.push(crashError(take(built.seq)))
  built.steps.push(ledgerStep(take(built.seq), input.disputeId, amount, input.order.currency))
  return finished(input, {
    finalStatus: RUN_STATUS.COMPLETED,
    outcome: OUTCOME.REFUNDED,
    policyDecision: POLICY_DECISION.AUTO_APPROVE,
    policyReasons: [POLICY_REASON.EVIDENCE_AND_LOW_RISK],
    amountMinor: amount,
    steps: built.steps,
  })
}

function budgetScript(input: BuildInput): Script {
  const script = plateScript(input)
  return { ...script, budgetFallback: true, modelMode: MODEL_MODE.SCRIPTED }
}

function plateScript(input: BuildInput): Script {
  const line = firstLine(input.order)
  const amount = lineAmount(line)
  const built = labeled(input, 'Labeled the plate damaged.', [{ lineId: line.lineId, claimType: CLAIM_TYPE.DAMAGED }])
  pushPolicy(built.steps, built.seq, POLICY_DECISION.AUTO_APPROVE, [POLICY_REASON.EVIDENCE_AND_LOW_RISK], [itemFrom(line, CLAIM_TYPE.DAMAGED)])
  pushRefund(built.steps, built.seq, input, amount)
  return finished(input, {
    finalStatus: RUN_STATUS.COMPLETED,
    outcome: OUTCOME.REFUNDED,
    policyDecision: POLICY_DECISION.AUTO_APPROVE,
    policyReasons: [POLICY_REASON.EVIDENCE_AND_LOW_RISK],
    amountMinor: amount,
    steps: built.steps,
  })
}

function labeled(
  input: BuildInput,
  rationale: string,
  items: { lineId: string; claimType: ClaimType }[],
): { steps: DisputeStep[]; seq: Seq } {
  const built = reads(input)
  const output = {
    type: MODEL_ANSWER.PROPOSE_RESOLUTION,
    remedy: REMEDY.REFUND,
    items,
    rationale,
  }
  built.steps.push(modelStep(take(built.seq), input.customerMessage, output))
  return built
}

function reads(input: BuildInput): { steps: DisputeStep[]; seq: Seq } {
  const seq: Seq = { next: 1 }
  const steps: DisputeStep[] = []
  const orderInput = { orderId: input.order.orderId }
  const orderStep = {
    seq: take(seq),
    name: READ_TOOL.GET_ORDER,
    status: STEP_STATUS.SUCCEEDED,
    input: orderInput,
    output: orderOutput(input.order),
  }
  const orderRead = toolStep(orderStep)
  steps.push(orderRead)
  for (const entry of input.order.lines) {
    const shipmentInput = { trackingId: entry.trackingId }
    const shipmentStep = {
      seq: take(seq),
      name: READ_TOOL.GET_SHIPMENT_TRACKING,
      status: STEP_STATUS.SUCCEEDED,
      input: shipmentInput,
      output: shipmentOutput(input.order, entry),
    }
    const shipmentRead = toolStep(shipmentStep)
    steps.push(shipmentRead)
  }
  const riskInput = { userId: input.order.userId }
  const riskStep = {
    seq: take(seq),
    name: READ_TOOL.GET_USER_RISK_PROFILE,
    status: STEP_STATUS.SUCCEEDED,
    input: riskInput,
    output: riskOutput(input.order),
  }
  const riskRead = toolStep(riskStep)
  steps.push(riskRead)
  return { steps, seq }
}

function pushPolicy(
  steps: DisputeStep[],
  seq: Seq,
  decision: PolicyDecision,
  reasons: PolicyReason[],
  items: PolicyStepItem[],
): number {
  const current = take(seq)
  const output = { decision, reasons, items }
  const step: DisputeStep = {
    seq: current,
    kind: STEP_KIND.POLICY,
    name: STEP_NAME.POLICY,
    status: STEP_STATUS.SUCCEEDED,
    attempt: 1,
    idempotencyKey: null,
    input: null,
    output,
    errorCode: null,
    errorMessage: null,
    latencyMs: 4,
    inputTokens: null,
    outputTokens: null,
  }
  steps.push(step)
  return current
}

function pushRefund(steps: DisputeStep[], seq: Seq, input: BuildInput, amountMinor: number): void {
  const current = take(seq)
  const key = `${input.disputeId}:${ACTION_TYPE.REFUND}:${current}`
  steps.push(refundStep(input.disputeId, current, amountMinor, input.order.currency, key))
}

function finished(
  input: BuildInput,
  fields: {
    finalStatus: RunStatus
    outcome: Outcome | null
    policyDecision: PolicyDecision | null
    policyReasons: PolicyReason[]
    amountMinor: number | null
    steps: DisputeStep[]
    pendingAction?: PendingAction | null
    handoff?: Handoff | null
    brief?: DisputeBrief | null
  },
): Script {
  return {
    budgetFallback: false,
    modelMode: fields.finalStatus === RUN_STATUS.AWAITING_APPROVAL ? MODEL_MODE.LIVE : MODEL_MODE.SCRIPTED,
    finalStatus: fields.finalStatus,
    outcome: fields.outcome,
    policyDecision: fields.policyDecision,
    policyReasons: fields.policyReasons,
    amountMinor: fields.amountMinor,
    currency: fields.amountMinor === null ? null : input.order.currency,
    riskTier: input.order.riskTier,
    pendingAction: fields.pendingAction ?? null,
    handoff: fields.handoff ?? null,
    brief: fields.brief ?? null,
    steps: fields.steps,
  }
}

function pending(input: BuildInput, amountMinor: number, lineIds: string[], stepIndex: number): PendingAction {
  return {
    actionType: ACTION_TYPE.REFUND,
    amountMinor,
    currency: input.order.currency,
    lineIds,
    idempotencyKey: `${input.disputeId}:${ACTION_TYPE.REFUND}:${stepIndex}`,
  }
}

function note(
  sentences: Array<[string, number]>,
  reason: string,
  reasonSeq: number,
  recommendation: (typeof RECOMMENDATION)[keyof typeof RECOMMENDATION],
): DisputeBrief {
  return {
    grounded: true,
    sentences: sentences.map(([text, sourceSeq]) => ({ text, sourceSeqs: [sourceSeq] })),
    recommendation,
    recommendationReason: { text: reason, sourceSeqs: [reasonSeq] },
  }
}

function withFault(script: Script): Script {
  const failureInput = {
    seq: 0,
    name: READ_TOOL.GET_ORDER,
    status: STEP_STATUS.FAILED,
    output: null,
    attempt: 1,
    errorCode: TOOL_ERROR_CODE.TIMEOUT,
    errorMessage: 'The lookup timed out.',
    latencyMs: 5_000,
  }
  const failure = toolStep(failureInput)
  const steps = script.steps.map((step) => {
    if (step.name !== READ_TOOL.GET_ORDER || step.status !== STEP_STATUS.SUCCEEDED) return step
    const retry: DisputeStep = { ...step, attempt: 2 }
    return retry
  })
  return { ...script, steps: [failure, ...steps] }
}

function crashError(seq: number): DisputeStep {
  return {
    seq,
    kind: STEP_KIND.ERROR,
    name: STEP_NAME.CRASH,
    status: STEP_STATUS.FAILED,
    attempt: 1,
    idempotencyKey: null,
    input: null,
    output: null,
    errorCode: null,
    errorMessage: 'The worker stopped after the refund.',
    latencyMs: null,
    inputTokens: null,
    outputTokens: null,
  }
}

function ledgerStep(seq: number, disputeId: string, amountMinor: number, currency: string): DisputeStep {
  const output = { found: true, replayed: true, refundId: `r_${disputeId}`, amountMinor, currency }
  const ledgerInput = { seq, name: STEP_NAME.GET_ACTION_BY_KEY, status: STEP_STATUS.SUCCEEDED, output }
  return toolStep(ledgerInput)
}

function itemFrom(entry: CatalogLine, claimType: ClaimType): PolicyStepItem {
  const itemInput = {
    lineId: entry.lineId,
    claimType,
    amountMinor: lineAmount(entry),
    status: entry.boxStatus,
    damageReported: entry.damageReported,
  }
  return policyItem(itemInput)
}

function firstLine(item: CatalogOrder): CatalogLine {
  const entry = item.lines[0]
  if (!entry) throw new Error('The order has no lines.')
  return entry
}

function take(seq: Seq): number {
  const current = seq.next
  seq.next += 1
  return current
}

function orderOutput(item: CatalogOrder): unknown {
  const lines = item.lines.map((entry) => ({
    lineId: entry.lineId,
    sku: entry.sku,
    description: entry.description,
    quantity: entry.quantity,
    unitPriceMinor: entry.unitPriceMinor,
    trackingId: entry.trackingId,
  }))
  return {
    orderId: item.orderId,
    userId: item.userId,
    currency: item.currency,
    placedAt: item.placedAt,
    totalMinor: orderTotal(item),
    refundedMinor: 0,
    lines,
  }
}

function shipmentOutput(item: CatalogOrder, entry: CatalogLine): unknown {
  const event = {
    kind: eventKind(entry),
    occurredAt: entry.deliveredAt ?? item.placedAt,
  }
  return {
    trackingId: entry.trackingId,
    orderId: item.orderId,
    carrier: entry.carrier,
    status: entry.boxStatus,
    deliveredAt: entry.deliveredAt,
    damageReported: entry.damageReported,
    events: [event],
  }
}

function eventKind(entry: CatalogLine): ShipmentEventKind {
  if (entry.damageReported) return SHIPMENT_EVENT.DAMAGE
  if (entry.boxStatus === SHIPMENT_STATUS.LOST) return SHIPMENT_EVENT.EXCEPTION
  return SHIPMENT_EVENT.DELIVERED
}

function riskOutput(item: CatalogOrder): unknown {
  return {
    userId: item.userId,
    accountCreatedAt: item.accountCreatedAt,
    returnsLast30Days: item.returnsLast30Days,
    riskTier: item.riskTier,
  }
}

function toolStep(input: {
  seq: number
  name: string
  status: StepStatus
  output: unknown
  input?: unknown
  attempt?: number
  idempotencyKey?: string | null
  errorCode?: string | null
  errorMessage?: string | null
  latencyMs?: number | null
}): DisputeStep {
  return {
    seq: input.seq,
    kind: STEP_KIND.TOOL,
    name: input.name,
    status: input.status,
    attempt: input.attempt ?? 1,
    idempotencyKey: input.idempotencyKey ?? null,
    input: input.input ?? null,
    output: input.output,
    errorCode: input.errorCode ?? null,
    errorMessage: input.errorMessage ?? null,
    latencyMs: input.latencyMs === undefined ? 20 : input.latencyMs,
    inputTokens: null,
    outputTokens: null,
  }
}

function modelStep(seq: number, customerMessage: string, output: unknown): DisputeStep {
  return {
    seq,
    kind: STEP_KIND.MODEL,
    name: null,
    status: STEP_STATUS.SUCCEEDED,
    attempt: 1,
    idempotencyKey: null,
    input: { customerMessage },
    output,
    errorCode: null,
    errorMessage: null,
    latencyMs: 80,
    inputTokens: 140,
    outputTokens: 40,
  }
}
