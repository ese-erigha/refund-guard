import { createHash } from 'node:crypto'
import {
  ACTION_TYPE,
  CLAIM_TYPE,
  FAILURE_REASON,
  MAX_CONSECUTIVE_INVALID_OUTPUTS,
  MAX_STEPS,
  MODEL_MODE,
  OUTCOME,
  DEMO_AUTO_APPROVE_MAX_MINOR,
  POLICY_CURRENCY,
  POLICY_DECISION,
  POLICY_PROSE,
  POLICY_REASON,
  DEMO_STALE_DELIVERY_DAYS,
  CLAIM_READ,
  COMMENT_CHECK,
  ERROR_CODE,
  MESSAGE_ROLE,
  MODEL_ANSWER,
  OPERATOR_DECISION,
  POLICY_STATUS,
  READ_TOOL,
  REMEDY,
  RISK_TIER,
  RUN_STATUS,
  SHIPMENT_STATUS,
  STEP_ACTOR,
  STEP_KIND,
  STEP_NAME,
  type ShipmentStatus,
  STEP_STATUS,
  TOOL_ERROR_CODE,
  TOOL_MAX_RETRIES,
  clausesForDecision,
  evaluatePolicy,
  extractPolicy,
  readPolicyText,
  renderPolicyPdf,
  type ClaimType,
  type FailureReason,
  type ModelMode,
  type Outcome,
  type PolicyDecision,
  type PolicyInput,
  type PolicyReason,
  type RiskTier,
  type RunStatus,
  isMember,
} from 'refund-guard-domain'
import { carrierException, type MemoryCommerce, type OrderView, type ShipmentView } from 'commerce'
import { briefSources, groundingFailure, parseBrief, templateBrief, type ReviewerBrief } from './brief.ts'

export type BriefClient = {
  complete(messages: { role: string; content: string }[]): Promise<{ text: string }>
}

export type ClaimHint = {
  remedy?: string
  items?: { lineId: string; claimType: string }[]
  handoffReason?: string
}

export type DisputeBody = {
  disputeId: string
  orderId: string
  userId: string
  customerMessage: string
  claim?: ClaimHint
}

export type StepRecord = {
  seq: number
  refSeq: number | null
  kind: string
  name: string | null
  status: string
  attempt: number
  idempotencyKey: string | null
  input: unknown
  output: unknown
  errorCode: string | null
  errorMessage: string | null
  actor: string
  inputTokens: number | null
  outputTokens: number | null
  costMicros: number | null
  latencyMs: number | null
}

export type PendingAction = {
  actionType: string
  amountMinor: number
  currency: string
  lineIds: string[]
  idempotencyKey: string
}

export type RunRecord = {
  tenantId: string
  disputeId: string
  status: RunStatus
  version: number
  stepCount: number
  invalidStreak: number
  modelMode: ModelMode
  budgetFallback: boolean
  requestHash: string
  input: DisputeBody
  amountMinor: number | null
  currency: string | null
  riskTier: string | null
  policyDecision: PolicyDecision | null
  policyReasons: PolicyReason[]
  pendingAction: PendingAction | null
  handoff: { reason: string; candidateLineIds: string[] } | null
  briefGrounded: boolean | null
  briefText: string | null
  brief: ReviewerBrief | null
  outcome: Outcome | null
  failureReason: FailureReason | null
  steps: StepRecord[]
  order: OrderView | null
  shipments: Record<string, ShipmentView>
  violationRepeat: string | null
  crashAfterCommit: boolean
  chaos: { tool?: string; mode?: string; count?: number } | null
  hold: boolean
  now: number
  budgetSpent: boolean
  liveCalls: number
  lastUsage: { inputTokens: number; outputTokens: number; costMicros: number; latencyMs: number } | null
  claimRead: ClaimAnswer | null
  commentCheck: CommentAnswer | null
}

export type CommentAnswer =
  | { type: typeof COMMENT_CHECK.MATCH }
  | { type: typeof COMMENT_CHECK.CONFLICT; reason: string }
  | { type: typeof MODEL_ANSWER.INVALID }

export type ClaimAnswer =
  | { type: typeof CLAIM_READ.CLAIM; remedy: string; items: { lineId: string; claimType: string }[] }
  | { type: typeof CLAIM_READ.NO_CLAIM; reason: string }
  | { type: typeof MODEL_ANSWER.INVALID }

export type Plan =
  | { type: typeof MODEL_ANSWER.CALL_TOOL; tool: string; args: { orderId?: string; trackingId?: string; userId?: string } }
  | { type: typeof MODEL_ANSWER.PROPOSE_RESOLUTION; remedy: string; items: { lineId: string; claimType: string }[]; rationale: string }
  | { type: typeof MODEL_ANSWER.REQUEST_HUMAN; reason: string; candidateLineIds: string[] }
  | { type: typeof MODEL_ANSWER.INVALID }

export function requestHash(body: DisputeBody): string {
  return createHash('sha256').update(JSON.stringify(body)).digest('hex')
}

export function confirmedPolicy() {
  return extractPolicy(readPolicyText(renderPolicyPdf(POLICY_PROSE)))
}

export function createRun(input: {
  tenantId: string
  body: DisputeBody
  now: number
  modelMode: ModelMode
  budgetSpent: boolean
  crashAfterCommit: boolean
  chaos?: { tool?: string; mode?: string; count?: number } | null
}): RunRecord {
  const mode = input.budgetSpent && input.modelMode === MODEL_MODE.LIVE ? MODEL_MODE.SCRIPTED : input.modelMode
  return {
    tenantId: input.tenantId,
    disputeId: input.body.disputeId,
    status: RUN_STATUS.PENDING,
    version: 1,
    stepCount: 0,
    invalidStreak: 0,
    modelMode: mode,
    budgetFallback: mode === MODEL_MODE.SCRIPTED && input.budgetSpent,
    requestHash: requestHash(input.body),
    input: input.body,
    amountMinor: null,
    currency: null,
    riskTier: null,
    policyDecision: null,
    policyReasons: [],
    pendingAction: null,
    handoff: null,
    briefGrounded: null,
    briefText: null,
    brief: null,
    outcome: null,
    failureReason: null,
    steps: [],
    order: null,
    shipments: {},
    violationRepeat: null,
    crashAfterCommit: input.crashAfterCommit,
    chaos: input.chaos ?? null,
    hold: false,
    now: input.now,
    budgetSpent: input.budgetSpent,
    liveCalls: 0,
    lastUsage: null,
    claimRead: null,
    commentCheck: null,
  }
}

export async function drive(
  run: RunRecord,
  commerce: MemoryCommerce,
  plan: (run: RunRecord) => Plan | Promise<Plan> = (record) => planScripted(record),
  client?: BriefClient,
  onProgress?: (run: RunRecord) => Promise<void>,
  readClaim?: (run: RunRecord) => ClaimAnswer | Promise<ClaimAnswer>,
  readComment?: (run: RunRecord) => CommentAnswer | Promise<CommentAnswer>,
): Promise<RunRecord> {
  run.hold = false
  if (run.status === RUN_STATUS.PENDING) move(run, RUN_STATUS.RUNNING)
  if (onProgress) await onProgress(run)
  while (run.status === RUN_STATUS.RUNNING && !run.hold) {
    const open = openStep(run)
    if (open) {
      await finishTool(run, commerce, open)
      if (onProgress) await onProgress(run)
      continue
    }
    if (run.stepCount >= MAX_STEPS) {
      fail(run, FAILURE_REASON.MAX_STEPS_EXCEEDED)
      if (onProgress) await onProgress(run)
      continue
    }
    if (needsClaimRead(run)) {
      await takeClaimRead(run, readClaim)
      if (onProgress) await onProgress(run)
      continue
    }
    if (needsCommentCheck(run)) {
      await takeCommentCheck(run, readComment)
      if (onProgress) await onProgress(run)
      continue
    }
    const output = await plan(run)
    noteModel(run, output)
    if (output.type === MODEL_ANSWER.INVALID) {
      rejectInvalid(run)
      if (onProgress) await onProgress(run)
      continue
    }
    const guard = guardOutput(run, output)
    if (guard) {
      noteViolation(run, guard)
      if (onProgress) await onProgress(run)
      continue
    }
    if (output.type === MODEL_ANSWER.CALL_TOOL) startTool(run, output)
    else if (output.type === MODEL_ANSWER.REQUEST_HUMAN) handoff(run, output)
    else await decide(run, commerce, output)
    if (needsBrief(run)) await writeReviewerBrief(run, client)
    if (onProgress) await onProgress(run)
  }
  if (needsBrief(run)) await writeReviewerBrief(run, client)
  if (onProgress) await onProgress(run)
  return run
}

export function planScripted(run: RunRecord): Plan {
  if (!succeeded(run, READ_TOOL.GET_ORDER)) {
    const args = { orderId: run.input.orderId }
    const plan: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_ORDER, args }
    return plan
  }
  if (run.input.claim?.handoffReason) {
    const candidateLineIds = run.order?.lines.map((line) => line.lineId) ?? []
    const plan: Plan = { type: MODEL_ANSWER.REQUEST_HUMAN, reason: run.input.claim.handoffReason, candidateLineIds }
    return plan
  }
  const boxes = boxesToRead(run)
  for (const trackingId of boxes) {
    if (!succeeded(run, READ_TOOL.GET_SHIPMENT_TRACKING, trackingId)) {
      const args = { trackingId }
      const plan: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_SHIPMENT_TRACKING, args }
      return plan
    }
  }
  if (!succeeded(run, READ_TOOL.GET_USER_RISK_PROFILE)) {
    const args = { userId: run.input.userId }
    const plan: Plan = { type: MODEL_ANSWER.CALL_TOOL, tool: READ_TOOL.GET_USER_RISK_PROFILE, args }
    return plan
  }
  const items = run.input.claim?.items ?? run.order?.lines.map((line) => ({ lineId: line.lineId, claimType: CLAIM_TYPE.OTHER })) ?? []
  const plan: Plan = {
    type: MODEL_ANSWER.PROPOSE_RESOLUTION,
    remedy: run.input.claim?.remedy ?? REMEDY.REFUND,
    items,
    rationale: 'The scripted planner matched the claim to the order.',
  }
  return plan
}

function invalidPlan(): Plan {
  const plan: Plan = { type: MODEL_ANSWER.INVALID }
  return plan
}

export async function resume(
  run: RunRecord,
  commerce: MemoryCommerce,
  decision: string,
  expectedVersion: number,
  reason: string | undefined,
  lineIds: string[] | undefined,
): Promise<{ status: number; run: RunRecord; code?: string }> {
  if (run.status !== RUN_STATUS.AWAITING_APPROVAL) {
    return { status: 409, run, code: ERROR_CODE.NOT_AWAITING_APPROVAL }
  }
  if (run.version !== expectedVersion) return { status: 409, run, code: ERROR_CODE.VERSION_CONFLICT }
  if (decision === OPERATOR_DECISION.REJECT) {
    const rejectStep = {
      kind: STEP_KIND.DECISION,
      name: OPERATOR_DECISION.REJECT,
      status: STEP_STATUS.SUCCEEDED,
      input: { reason },
      output: null,
      actor: STEP_ACTOR.VISITOR,
    }
    addStep(run, rejectStep)
    run.outcome = OUTCOME.REJECTED_BY_OPERATOR
    move(run, RUN_STATUS.COMPLETED)
    return { status: 200, run }
  }
  if (run.pendingAction && lineIds) return { status: 400, run, code: ERROR_CODE.LINE_IDS }
  if (!run.pendingAction && (!lineIds || lineIds.length === 0)) return { status: 400, run, code: ERROR_CODE.LINE_IDS }
  if (!run.pendingAction && lineIds) {
    const amount = cappedAmount(run, lineIds)
    run.amountMinor = amount
    run.currency = run.order?.currency ?? POLICY_CURRENCY
    run.pendingAction = {
      actionType: ACTION_TYPE.REFUND,
      amountMinor: amount,
      currency: run.order?.currency ?? POLICY_CURRENCY,
      lineIds,
      idempotencyKey: `${run.disputeId}:${ACTION_TYPE.REFUND}:${run.steps.length}`,
    }
  }
  const approveStep = {
    kind: STEP_KIND.DECISION,
    name: OPERATOR_DECISION.APPROVE,
    status: STEP_STATUS.SUCCEEDED,
    input: { lineIds },
    output: null,
    actor: STEP_ACTOR.VISITOR,
  }
  addStep(run, approveStep)
  move(run, RUN_STATUS.RUNNING)
  if (run.pendingAction) startStoredAction(run, run.pendingAction)
  await drive(run, commerce, invalidPlan)
  return { status: 200, run }
}

function boxesToRead(run: RunRecord): string[] {
  const wanted = new Set(run.input.claim?.items?.map((item) => item.lineId) ?? run.order?.lines.map((line) => line.lineId) ?? [])
  const ids = run.order?.lines.filter((line) => wanted.has(line.lineId)).map((line) => line.trackingId) ?? []
  return [...new Set(ids)]
}

function succeeded(run: RunRecord, name: string, trackingId?: string): boolean {
  return run.steps.some((step) => {
    if (step.name !== name || step.status !== STEP_STATUS.SUCCEEDED) return false
    if (!trackingId) return true
    const input = step.input as { trackingId?: string } | null
    return input?.trackingId === trackingId
  })
}

const GUARD_MESSAGE = {
  ORDER_MISMATCH: 'The order id does not match the dispute.',
  ORDER_READ: 'The order was already read.',
  BOX_READ: 'The box was already read.',
  USER_MISMATCH: 'The user id does not match the dispute.',
  CUSTOMER_READ: 'The customer was already read.',
  ORDER_MISSING: 'The order was not read.',
  LINE_TWICE: 'A line appears twice.',
  LINE_MISSING: 'The line is not on the order.',
  BOX_MISSING: 'The box was not read.',
  CUSTOMER_MISSING: 'The customer was not read.',
  CANDIDATE_EMPTY: 'The handoff names no line.',
  CANDIDATE_TWICE: 'A candidate line appears twice.',
  REASON_ID: 'The reason names an order id or a tracking id.',
  CLAIM_MISSING: 'The claim was not read.',
  CLAIM_EMPTY: 'The claim read found no claim.',
  CLAIM_CHANGED: 'The proposal does not match the stored claim.',
} as const

function guardOutput(run: RunRecord, output: Plan): string | null {
  const tool = guardTool(run, output)
  if (tool) return tool
  const proposal = guardProposal(run, output)
  if (proposal) return proposal
  return guardHandoff(run, output)
}

function guardTool(run: RunRecord, output: Plan): string | null {
  if (output.type !== MODEL_ANSWER.CALL_TOOL) return null
  if (output.tool === READ_TOOL.GET_ORDER && output.args.orderId !== run.input.orderId) return GUARD_MESSAGE.ORDER_MISMATCH
  if (output.tool === READ_TOOL.GET_ORDER && succeeded(run, READ_TOOL.GET_ORDER)) return GUARD_MESSAGE.ORDER_READ
  if (output.tool === READ_TOOL.GET_SHIPMENT_TRACKING && succeeded(run, READ_TOOL.GET_SHIPMENT_TRACKING, output.args.trackingId)) {
    return GUARD_MESSAGE.BOX_READ
  }
  if (output.tool === READ_TOOL.GET_USER_RISK_PROFILE && output.args.userId !== run.input.userId) return GUARD_MESSAGE.USER_MISMATCH
  if (output.tool === READ_TOOL.GET_USER_RISK_PROFILE && succeeded(run, READ_TOOL.GET_USER_RISK_PROFILE)) return GUARD_MESSAGE.CUSTOMER_READ
  return null
}

function needsClaimRead(run: RunRecord): boolean {
  if (!succeeded(run, READ_TOOL.GET_ORDER)) return false
  if (run.claimRead != null) return false
  if (formClaim(run)) return true
  return run.modelMode === MODEL_MODE.LIVE
}

function formClaim(run: RunRecord): ClaimAnswer | null {
  const items = run.input.claim?.items
  if (!items || items.length === 0) return null
  const claim: ClaimAnswer = {
    type: CLAIM_READ.CLAIM,
    remedy: run.input.claim?.remedy ?? REMEDY.REFUND,
    items,
  }
  return claim
}

async function takeClaimRead(run: RunRecord, readClaim: ((run: RunRecord) => ClaimAnswer | Promise<ClaimAnswer>) | undefined): Promise<void> {
  const fromForm = formClaim(run)
  if (fromForm && fromForm.type !== MODEL_ANSWER.INVALID) {
    noteFormClaim(run, fromForm)
    const guard = guardClaim(run, fromForm)
    if (guard) {
      noteViolation(run, guard)
      return
    }
    run.claimRead = fromForm
    return
  }
  if (!readClaim) {
    const missing: ClaimAnswer = { type: MODEL_ANSWER.INVALID }
    noteClaim(run, missing)
    rejectInvalid(run)
    return
  }
  const answer = await readClaim(run)
  noteClaim(run, answer)
  if (answer.type === MODEL_ANSWER.INVALID) {
    rejectInvalid(run)
    return
  }
  const guard = guardClaim(run, answer)
  if (guard) {
    noteViolation(run, guard)
    return
  }
  run.claimRead = answer
  run.invalidStreak = 0
}

function guardClaim(run: RunRecord, answer: Exclude<ClaimAnswer, { type: typeof MODEL_ANSWER.INVALID }>): string | null {
  if (answer.type === CLAIM_READ.NO_CLAIM) {
    if (reasonNamesId(run, answer.reason)) return GUARD_MESSAGE.REASON_ID
    return null
  }
  const seen = new Set<string>()
  for (const item of answer.items) {
    if (seen.has(item.lineId)) return GUARD_MESSAGE.LINE_TWICE
    seen.add(item.lineId)
    const line = run.order?.lines.find((entry) => entry.lineId === item.lineId)
    if (!line) return GUARD_MESSAGE.LINE_MISSING
  }
  return null
}

function needsCommentCheck(run: RunRecord): boolean {
  if (run.modelMode !== MODEL_MODE.LIVE) return false
  if (run.claimRead?.type !== CLAIM_READ.CLAIM) return false
  if (run.commentCheck != null) return false
  if (run.input.customerMessage.trim().length === 0) return false
  return readsFinished(run)
}

function readsFinished(run: RunRecord): boolean {
  if (!succeeded(run, READ_TOOL.GET_ORDER)) return false
  if (!succeeded(run, READ_TOOL.GET_USER_RISK_PROFILE)) return false
  return boxesToRead(run).every((trackingId) => succeeded(run, READ_TOOL.GET_SHIPMENT_TRACKING, trackingId))
}

async function takeCommentCheck(
  run: RunRecord,
  readComment: ((run: RunRecord) => CommentAnswer | Promise<CommentAnswer>) | undefined,
): Promise<void> {
  if (!readComment) {
    const missing: CommentAnswer = { type: MODEL_ANSWER.INVALID }
    noteComment(run, missing)
    rejectInvalid(run)
    return
  }
  const answer = await readComment(run)
  noteComment(run, answer)
  if (answer.type === MODEL_ANSWER.INVALID) {
    rejectInvalid(run)
    return
  }
  if (answer.type === COMMENT_CHECK.CONFLICT) {
    if (reasonNamesId(run, answer.reason)) {
      noteViolation(run, GUARD_MESSAGE.REASON_ID)
      return
    }
    run.commentCheck = answer
    const candidateLineIds = run.claimRead?.type === CLAIM_READ.CLAIM ? run.claimRead.items.map((item) => item.lineId) : []
    const output: Extract<Plan, { type: typeof MODEL_ANSWER.REQUEST_HUMAN }> = {
      type: MODEL_ANSWER.REQUEST_HUMAN,
      reason: answer.reason,
      candidateLineIds,
    }
    handoff(run, output)
    return
  }
  run.commentCheck = answer
  run.invalidStreak = 0
}

function noteFormClaim(run: RunRecord, output: ClaimAnswer): void {
  run.stepCount += 1
  const claimStep = {
    kind: STEP_KIND.MODEL,
    name: STEP_NAME.CLAIM,
    status: STEP_STATUS.SUCCEEDED,
    input: null,
    output,
    actor: STEP_ACTOR.SYSTEM,
  }
  addStep(run, claimStep)
}

function noteComment(run: RunRecord, output: CommentAnswer): void {
  run.stepCount += 1
  if (run.modelMode === MODEL_MODE.LIVE) run.liveCalls += 1
  const commentStep = {
    kind: STEP_KIND.MODEL,
    name: STEP_NAME.COMMENT,
    status: STEP_STATUS.SUCCEEDED,
    input: null,
    output,
    actor: STEP_ACTOR.MODEL,
    inputTokens: run.lastUsage?.inputTokens ?? 0,
    outputTokens: run.lastUsage?.outputTokens ?? 0,
    costMicros: run.lastUsage?.costMicros ?? 0,
    latencyMs: run.lastUsage?.latencyMs ?? 0,
  }
  addStep(run, commentStep)
  run.lastUsage = null
}

function noteClaim(run: RunRecord, output: ClaimAnswer): void {
  run.stepCount += 1
  if (run.modelMode === MODEL_MODE.LIVE) run.liveCalls += 1
  const claimStep = {
    kind: STEP_KIND.MODEL,
    name: STEP_NAME.CLAIM,
    status: STEP_STATUS.SUCCEEDED,
    input: null,
    output,
    actor: STEP_ACTOR.MODEL,
    inputTokens: run.lastUsage?.inputTokens ?? 0,
    outputTokens: run.lastUsage?.outputTokens ?? 0,
    costMicros: run.lastUsage?.costMicros ?? 0,
    latencyMs: run.lastUsage?.latencyMs ?? 0,
  }
  addStep(run, claimStep)
  run.lastUsage = null
}

function guardProposal(run: RunRecord, output: Plan): string | null {
  if (output.type !== MODEL_ANSWER.PROPOSE_RESOLUTION) return null
  if (!run.order) return GUARD_MESSAGE.ORDER_MISSING
  const locked = guardStoredClaim(run, output)
  if (locked) return locked
  const seen = new Set<string>()
  for (const item of output.items) {
    if (seen.has(item.lineId)) return GUARD_MESSAGE.LINE_TWICE
    seen.add(item.lineId)
    const line = run.order.lines.find((entry) => entry.lineId === item.lineId)
    if (!line) return GUARD_MESSAGE.LINE_MISSING
    if (!succeeded(run, READ_TOOL.GET_SHIPMENT_TRACKING, line.trackingId)) return GUARD_MESSAGE.BOX_MISSING
  }
  if (!succeeded(run, READ_TOOL.GET_USER_RISK_PROFILE)) return GUARD_MESSAGE.CUSTOMER_MISSING
  return null
}

function guardStoredClaim(run: RunRecord, output: Extract<Plan, { type: typeof MODEL_ANSWER.PROPOSE_RESOLUTION }>): string | null {
  if (run.modelMode !== MODEL_MODE.LIVE) return null
  if (!run.claimRead) return GUARD_MESSAGE.CLAIM_MISSING
  if (run.claimRead.type === CLAIM_READ.NO_CLAIM) return GUARD_MESSAGE.CLAIM_EMPTY
  if (run.claimRead.type !== CLAIM_READ.CLAIM) return GUARD_MESSAGE.CLAIM_MISSING
  if (output.remedy !== run.claimRead.remedy) return GUARD_MESSAGE.CLAIM_CHANGED
  if (output.items.length !== run.claimRead.items.length) return GUARD_MESSAGE.CLAIM_CHANGED
  for (const item of output.items) {
    const stored = run.claimRead.items.find((entry) => entry.lineId === item.lineId)
    if (!stored || stored.claimType !== item.claimType) return GUARD_MESSAGE.CLAIM_CHANGED
  }
  return null
}

function guardHandoff(run: RunRecord, output: Plan): string | null {
  if (output.type !== MODEL_ANSWER.REQUEST_HUMAN) return null
  if (!succeeded(run, READ_TOOL.GET_ORDER)) return GUARD_MESSAGE.ORDER_MISSING
  if (output.candidateLineIds.length === 0) return GUARD_MESSAGE.CANDIDATE_EMPTY
  const seen = new Set<string>()
  for (const lineId of output.candidateLineIds) {
    if (seen.has(lineId)) return GUARD_MESSAGE.CANDIDATE_TWICE
    seen.add(lineId)
    const line = run.order?.lines.find((entry) => entry.lineId === lineId)
    if (!line) return GUARD_MESSAGE.LINE_MISSING
  }
  if (reasonNamesId(run, output.reason)) return GUARD_MESSAGE.REASON_ID
  return null
}

function reasonNamesId(run: RunRecord, reason: string): boolean {
  if (reason.includes(run.input.orderId)) return true
  return (run.order?.lines ?? []).some((line) => reason.includes(line.trackingId))
}

function noteModel(run: RunRecord, output: Plan): void {
  run.stepCount += 1
  if (run.modelMode === MODEL_MODE.LIVE) run.liveCalls += 1
  const modelStep = {
    kind: STEP_KIND.MODEL,
    name: output.type,
    status: STEP_STATUS.SUCCEEDED,
    input: null,
    output,
    actor: STEP_ACTOR.MODEL,
    inputTokens: run.lastUsage?.inputTokens ?? 0,
    outputTokens: run.lastUsage?.outputTokens ?? 0,
    costMicros: run.lastUsage?.costMicros ?? 0,
    latencyMs: run.lastUsage?.latencyMs ?? 0,
  }
  addStep(run, modelStep)
  run.lastUsage = null
}

function rejectInvalid(run: RunRecord): void {
  run.invalidStreak += 1
  const invalidStep = {
    kind: STEP_KIND.ERROR,
    name: STEP_NAME.MODEL,
    status: STEP_STATUS.FAILED,
    input: null,
    output: null,
    errorCode: FAILURE_REASON.INVALID_MODEL_OUTPUT,
    actor: STEP_ACTOR.SYSTEM,
  }
  addStep(run, invalidStep)
  if (run.invalidStreak >= MAX_CONSECUTIVE_INVALID_OUTPUTS) fail(run, FAILURE_REASON.INVALID_MODEL_OUTPUT)
}

function noteViolation(run: RunRecord, message: string): void {
  const guardStep = {
    kind: STEP_KIND.ERROR,
    name: STEP_NAME.GUARD,
    status: STEP_STATUS.FAILED,
    input: null,
    output: null,
    errorCode: FAILURE_REASON.CONTRACT_VIOLATION,
    errorMessage: message,
    actor: STEP_ACTOR.SYSTEM,
  }
  addStep(run, guardStep)
  if (run.violationRepeat === message) fail(run, FAILURE_REASON.CONTRACT_VIOLATION)
  run.violationRepeat = message
}

function startTool(run: RunRecord, output: Extract<Plan, { type: typeof MODEL_ANSWER.CALL_TOOL }>): void {
  const toolStep = {
    kind: STEP_KIND.TOOL,
    name: output.tool,
    status: STEP_STATUS.STARTED,
    attempt: 1,
    input: output.args,
    output: null,
    actor: STEP_ACTOR.SYSTEM,
  }
  addStep(run, toolStep)
}

function startStoredAction(run: RunRecord, action: PendingAction): void {
  const actionStep = {
    kind: STEP_KIND.TOOL,
    name: action.actionType,
    status: STEP_STATUS.STARTED,
    attempt: 1,
    idempotencyKey: action.idempotencyKey,
    input: action,
    output: null,
    actor: STEP_ACTOR.SYSTEM,
  }
  addStep(run, actionStep)
}

async function finishTool(run: RunRecord, commerce: MemoryCommerce, open: StepRecord): Promise<void> {
  if (open.name === ACTION_TYPE.REFUND || open.name === REMEDY.REFUND) {
    await finishRefund(run, commerce, open)
    return
  }
  const attempt = open.attempt
  const result = await readTool(run, commerce, open)
  if (result.kind === CALL_RESULT.DRIFT) {
    closeStep(run, open, STEP_STATUS.FAILED, null, FAILURE_REASON.CONTRACT_VIOLATION, 'The tool result did not match the schema.')
    fail(run, FAILURE_REASON.CONTRACT_VIOLATION)
    return
  }
  if (result.kind === CALL_RESULT.OK) {
    closeStep(run, open, STEP_STATUS.SUCCEEDED, result.data, null, null)
    remember(run, open.name, result.data)
    return
  }
  closeStep(run, open, STEP_STATUS.FAILED, null, result.code, result.message)
  if (!result.retryable || attempt > TOOL_MAX_RETRIES) {
    fail(run, FAILURE_REASON.RETRIES_EXHAUSTED)
    return
  }
  const retryStep = {
    kind: STEP_KIND.TOOL,
    name: open.name,
    status: STEP_STATUS.STARTED,
    attempt: attempt + 1,
    input: open.input,
    output: null,
    actor: STEP_ACTOR.SYSTEM,
  }
  addStep(run, retryStep)
}

async function finishRefund(run: RunRecord, commerce: MemoryCommerce, open: StepRecord): Promise<void> {
  const action = run.pendingAction
  if (!action || !run.order) {
    fail(run, FAILURE_REASON.CONTRACT_VIOLATION)
    return
  }
  const refundInput = {
    tenantId: run.tenantId,
    orderId: run.order.orderId,
    disputeId: run.disputeId,
    amountMinor: action.amountMinor,
    currency: action.currency,
    idempotencyKey: action.idempotencyKey,
    now: run.now,
  }
  const result = commerce.refund(refundInput)
  if (!result.ok) {
    closeStep(run, open, STEP_STATUS.FAILED, null, result.error.code, result.error.message)
    if (result.error.retryable && open.attempt <= TOOL_MAX_RETRIES) {
      const refundRetry = {
        kind: STEP_KIND.TOOL,
        name: open.name,
        status: STEP_STATUS.STARTED,
        attempt: open.attempt + 1,
        idempotencyKey: action.idempotencyKey,
        input: action,
        output: null,
        actor: STEP_ACTOR.SYSTEM,
      }
      addStep(run, refundRetry)
      return
    }
    const again = commerce.refund(refundInput)
    if (again.ok) {
      closeStep(run, open, STEP_STATUS.SUCCEEDED, again.data, null, null)
      run.outcome = OUTCOME.REFUNDED
      move(run, RUN_STATUS.COMPLETED)
      return
    }
    run.hold = true
    return
  }
  if (run.crashAfterCommit) {
    run.crashAfterCommit = false
    run.hold = true
    const crashStep = {
      kind: STEP_KIND.ERROR,
      name: STEP_NAME.CRASH,
      status: STEP_STATUS.FAILED,
      errorMessage: 'The worker stopped after the refund.',
      actor: STEP_ACTOR.SYSTEM,
    }
    addStep(run, crashStep)
    return
  }
  closeStep(run, open, STEP_STATUS.SUCCEEDED, { ...result.data, replayed: result.replayed }, null, null)
  run.outcome = OUTCOME.REFUNDED
  run.amountMinor = action.amountMinor
  move(run, RUN_STATUS.COMPLETED)
}

const CALL_RESULT = {
  OK: 'ok',
  FAIL: 'fail',
  DRIFT: 'drift',
} as const

async function readTool(run: RunRecord, commerce: MemoryCommerce, open: StepRecord): Promise<
  { kind: typeof CALL_RESULT.OK; data: unknown } | { kind: typeof CALL_RESULT.FAIL; code: string; message: string; retryable: boolean } | { kind: typeof CALL_RESULT.DRIFT }
> {
  const input = open.input as { orderId?: string; trackingId?: string; userId?: string }
  if (open.name === READ_TOOL.GET_ORDER && input.orderId) {
    const result = commerce.getOrder(run.tenantId, input.orderId)
    return classify(result)
  }
  if (open.name === READ_TOOL.GET_SHIPMENT_TRACKING && input.trackingId) {
    const result = commerce.getShipment(run.tenantId, input.trackingId)
    return classify(result)
  }
  if (open.name === READ_TOOL.GET_USER_RISK_PROFILE && input.userId) {
    const result = commerce.getRisk(run.tenantId, input.userId)
    return classify(result)
  }
  return { kind: CALL_RESULT.FAIL, code: TOOL_ERROR_CODE.NOT_FOUND, message: 'The tool is unknown.', retryable: false }
}

function classify(result: { ok: boolean; data?: unknown; error?: { code: string; message: string; retryable: boolean } }): { kind: typeof CALL_RESULT.OK; data: unknown } | { kind: typeof CALL_RESULT.FAIL; code: string; message: string; retryable: boolean } | { kind: typeof CALL_RESULT.DRIFT } {
  if (!result.ok) {
    return { kind: CALL_RESULT.FAIL, code: result.error?.code ?? TOOL_ERROR_CODE.UPSTREAM_ERROR, message: result.error?.message ?? 'The tool failed.', retryable: result.error?.retryable ?? false }
  }
  if (result.data && typeof result.data === 'object' && 'drifted' in result.data) return { kind: CALL_RESULT.DRIFT }
  return { kind: CALL_RESULT.OK, data: result.data }
}

function readShipmentStatus(value: string | undefined): ShipmentStatus {
  if (value && isMember(SHIPMENT_STATUS, value)) return value
  return SHIPMENT_STATUS.IN_TRANSIT
}

function readRiskTier(value: string | null): RiskTier {
  if (value && isMember(RISK_TIER, value)) return value
  return RISK_TIER.LOW
}

function remember(run: RunRecord, name: string | null, data: unknown): void {
  if (name === READ_TOOL.GET_ORDER) run.order = data as OrderView
  if (name === READ_TOOL.GET_SHIPMENT_TRACKING) {
    const shipment = data as ShipmentView
    run.shipments[shipment.trackingId] = shipment
  }
  if (name === READ_TOOL.GET_USER_RISK_PROFILE) {
    const risk = data as { riskTier: string }
    run.riskTier = risk.riskTier
  }
}

async function decide(run: RunRecord, commerce: MemoryCommerce, output: Extract<Plan, { type: typeof MODEL_ANSWER.PROPOSE_RESOLUTION }>): Promise<void> {
  if (!run.order) return
  const items = output.items.map((item) => {
    const line = run.order?.lines.find((entry) => entry.lineId === item.lineId)
    const shipment = line ? run.shipments[line.trackingId] : undefined
    return {
      lineId: item.lineId,
      claimType: item.claimType as ClaimType,
      amountMinor: line ? line.quantity * line.unitPriceMinor : 0,
      shipment: {
        status: readShipmentStatus(shipment?.status),
        deliveredAt: shipment?.deliveredAt ?? null,
        damageReported: shipment?.damageReported ?? false,
        hasCarrierException: carrierException(shipment?.events ?? []),
      },
    }
  })
  const amount = Math.min(
    items.reduce((sum, item) => sum + item.amountMinor, 0),
    run.order.totalMinor - run.order.refundedMinor,
  )
  const policyInput: PolicyInput = {
    orderUserId: run.order.userId,
    disputeUserId: run.input.userId,
    refundableMinor: run.order.totalMinor - run.order.refundedMinor,
    amountMinor: amount,
    currency: run.order.currency,
    riskTier: readRiskTier(run.riskTier),
    items,
    now: run.now,
    autoApproveMaxMinor: DEMO_AUTO_APPROVE_MAX_MINOR,
    staleDeliveryDays: DEMO_STALE_DELIVERY_DAYS,
    policyCurrency: POLICY_CURRENCY,
    policyVersion: 'demo',
  }
  const policy = evaluatePolicy(policyInput)
  run.amountMinor = amount
  run.currency = run.order.currency
  run.policyDecision = policy.decision
  run.policyReasons = policy.reasons
  const extracted = confirmedPolicy()
  const clauses = extracted.status === POLICY_STATUS.CONFIRMED ? clausesForDecision(extracted.policy, policy.decision) : []
  const policyStep = {
    kind: STEP_KIND.POLICY,
    name: STEP_NAME.EVALUATE,
    status: STEP_STATUS.SUCCEEDED,
    input: { items },
    output: { ...policy, autoApproveMaxMinor: DEMO_AUTO_APPROVE_MAX_MINOR, clauses },
    actor: STEP_ACTOR.SYSTEM,
  }
  addStep(run, policyStep)
  if (policy.decision === POLICY_DECISION.AUTO_DENY) {
    run.outcome = OUTCOME.DENIED
    move(run, RUN_STATUS.COMPLETED)
    return
  }
  const action: PendingAction = {
    actionType: output.remedy === REMEDY.REPLACEMENT ? ACTION_TYPE.REPLACEMENT : ACTION_TYPE.REFUND,
    amountMinor: amount,
    currency: run.order.currency,
    lineIds: output.items.map((item) => item.lineId),
    idempotencyKey: `${run.disputeId}:${ACTION_TYPE.REFUND}:${run.steps.length}`,
  }
  run.pendingAction = action
  if (policy.decision === POLICY_DECISION.REQUIRE_APPROVAL) {
    move(run, RUN_STATUS.AWAITING_APPROVAL)
    return
  }
  startStoredAction(run, action)
  await finishTool(run, commerce, openStep(run) as StepRecord)
}

function handoff(run: RunRecord, output: Extract<Plan, { type: typeof MODEL_ANSWER.REQUEST_HUMAN }>): void {
  run.handoff = { reason: output.reason, candidateLineIds: output.candidateLineIds }
  run.policyDecision = POLICY_DECISION.REQUIRE_APPROVAL
  run.policyReasons = [POLICY_REASON.AGENT_REQUESTED_HUMAN]
  run.pendingAction = null
  const handoffStep = {
    kind: STEP_KIND.POLICY,
    name: STEP_NAME.HANDOFF,
    status: STEP_STATUS.SUCCEEDED,
    input: output,
    output: { decision: POLICY_DECISION.REQUIRE_APPROVAL, reasons: [POLICY_REASON.AGENT_REQUESTED_HUMAN] },
    actor: STEP_ACTOR.SYSTEM,
  }
  addStep(run, handoffStep)
  move(run, RUN_STATUS.AWAITING_APPROVAL)
}

async function writeReviewerBrief(run: RunRecord, client: BriefClient | undefined): Promise<void> {
  const stepCount = run.stepCount
  if (run.modelMode !== MODEL_MODE.LIVE || !client) {
    storeTemplate(run, null)
    return
  }
  try {
    const reply = await client.complete(briefMessages(run))
    run.liveCalls += 1
    const parsed = parseBrief(reply.text)
    if (!parsed) {
      storeTemplate(run, 'The brief was not valid.')
      run.stepCount = stepCount
      return
    }
    const failure = groundingFailure(run.steps, parsed)
    if (failure) {
      storeTemplate(run, failure)
      run.stepCount = stepCount
      return
    }
    storeBrief(run, { ...parsed, grounded: true }, null)
  } catch {
    run.liveCalls += 1
    storeTemplate(run, 'The brief call failed.')
  }
  run.stepCount = stepCount
}

function briefMessages(run: RunRecord): { role: string; content: string }[] {
  return [
    {
      role: MESSAGE_ROLE.SYSTEM,
      content:
        'Write the reviewer brief. Reply with one JSON object and no other text. Use {"sentences":[{"text":"...","sourceSeqs":[1]}],"recommendation":"approve","recommendationReason":{"text":"...","sourceSeqs":[1]}}. recommendation is approve, reject, or unsure. Cite only a seq that appears in the data. A started step, a model step, and a transition are not sources. Copy each dollar amount from a cited step. When you write a dollar amount, cite a step that holds that amount. When you write the $100.00 limit, cite the policy step. When two lines share a description and the complaint does not name one line, the plan already handed off. Do not invent a line.',
    },
    { role: MESSAGE_ROLE.USER, content: JSON.stringify(briefSources(run.steps)) },
  ]
}

function storeTemplate(run: RunRecord, reason: string | null): void {
  const lines = templateLines(run)
  storeBrief(run, templateBrief(lines), reason)
}

function needsBrief(run: RunRecord): boolean {
  return run.status === RUN_STATUS.AWAITING_APPROVAL && run.briefText === null
}

function templateLines(run: RunRecord): string[] {
  const items = run.order?.lines.map((line) => itemBriefLine(run, line)) ?? []
  const total = run.order ? formatMoney(run.order.totalMinor) : formatMoney(0)
  const reasons = run.policyReasons.map((reason) => reasonBriefLine(reason))
  return [...items, `The order total is ${total}.`, riskBriefLine(run.riskTier), ...reasons]
}

function itemBriefLine(run: RunRecord, line: OrderView['lines'][number]): string {
  const status = run.shipments[line.trackingId]?.status
  return `${line.description}, ${formatMoney(line.unitPriceMinor)}, box ${boxBriefWord(status)}.`
}

function boxBriefWord(status: string | undefined): string {
  if (status === SHIPMENT_STATUS.LOST) return 'lost'
  if (status === SHIPMENT_STATUS.DELIVERED) return 'delivered'
  if (status === SHIPMENT_STATUS.IN_TRANSIT) return 'in transit'
  if (status === SHIPMENT_STATUS.RETURNED) return 'returned'
  return 'unknown'
}

function riskBriefLine(riskTier: string | null): string {
  if (riskTier === RISK_TIER.LOW) return 'The customer is low risk.'
  if (riskTier === RISK_TIER.MEDIUM) return 'The customer is medium risk.'
  if (riskTier === RISK_TIER.HIGH) return 'The customer is high risk.'
  return 'The customer risk is unknown.'
}

function reasonBriefLine(reason: string): string {
  if (reason === POLICY_REASON.AMOUNT_OVER_LIMIT) return 'The amount is over the limit.'
  if (reason === POLICY_REASON.AGENT_REQUESTED_HUMAN) return 'The comment needs a person.'
  if (reason === POLICY_REASON.HIGH_RISK) return 'The customer is high risk.'
  if (reason === POLICY_REASON.MEDIUM_RISK) return 'The customer is medium risk.'
  if (reason === POLICY_REASON.NO_EVIDENCE) return 'The shipping note does not back the claim.'
  if (reason === POLICY_REASON.HIGH_RISK_STALE_CLAIM) return 'The claim is late and the customer is high risk.'
  if (reason === POLICY_REASON.UNSUPPORTED_CURRENCY) return 'The currency is not supported.'
  if (reason === POLICY_REASON.POLICY_UNCONFIRMED) return 'The policy is not confirmed.'
  if (reason === POLICY_REASON.ORDER_USER_MISMATCH) return 'The order does not belong to this customer.'
  if (reason === POLICY_REASON.NOTHING_REFUNDABLE) return 'Nothing is left to refund.'
  return 'A person must decide.'
}

function storeBrief(run: RunRecord, brief: ReviewerBrief, reason: string | null): void {
  run.brief = brief
  run.briefGrounded = brief.grounded
  run.briefText = brief.sentences.map((sentence) => sentence.text).join(' ')
  const briefStep = {
    kind: STEP_KIND.BRIEF,
    name: brief.grounded ? STEP_NAME.MODEL : STEP_NAME.TEMPLATE,
    status: STEP_STATUS.SUCCEEDED,
    input: null,
    output: { grounded: brief.grounded },
    errorMessage: reason,
    actor: STEP_ACTOR.SYSTEM,
  }
  addStep(run, briefStep)
}

function cappedAmount(run: RunRecord, lineIds: string[]): number {
  if (!run.order) return 0
  const sum = run.order.lines
    .filter((line) => lineIds.includes(line.lineId))
    .reduce((total, line) => total + line.quantity * line.unitPriceMinor, 0)
  return Math.min(sum, run.order.totalMinor - run.order.refundedMinor)
}

function formatMoney(minor: number): string {
  return `$${(minor / 100).toFixed(2)}`
}

function openStep(run: RunRecord): StepRecord | undefined {
  return [...run.steps].reverse().find((step) => step.kind === STEP_KIND.TOOL && step.status === STEP_STATUS.STARTED && !run.steps.some((other) => other.refSeq === step.seq))
}

function closeStep(run: RunRecord, open: StepRecord, status: string, output: unknown, errorCode: string | null, errorMessage: string | null): void {
  const close = {
    kind: STEP_KIND.TOOL,
    name: open.name,
    status,
    attempt: open.attempt,
    refSeq: open.seq,
    idempotencyKey: open.idempotencyKey,
    input: open.input,
    output,
    errorCode,
    errorMessage,
    actor: STEP_ACTOR.SYSTEM,
  }
  addStep(run, close)
}

function fail(run: RunRecord, reason: FailureReason): void {
  run.failureReason = reason
  run.outcome = null
  move(run, RUN_STATUS.FAILED)
}

function move(run: RunRecord, status: RunStatus): void {
  run.status = status
  run.version += 1
  const version = { version: run.version }
  const transition = { kind: STEP_KIND.TRANSITION, name: status, status: STEP_STATUS.SUCCEEDED, input: null, output: version, actor: STEP_ACTOR.SYSTEM }
  addStep(run, transition)
}

function addStep(run: RunRecord, step: Partial<StepRecord> & { kind: string; status: string; actor: string }): void {
  const record: StepRecord = {
    seq: run.steps.length + 1,
    refSeq: step.refSeq ?? null,
    kind: step.kind,
    name: step.name ?? null,
    status: step.status,
    attempt: step.attempt ?? 1,
    idempotencyKey: step.idempotencyKey ?? null,
    input: step.input ?? null,
    output: step.output ?? null,
    errorCode: step.errorCode ?? null,
    errorMessage: step.errorMessage ?? null,
    actor: step.actor,
    inputTokens: step.inputTokens ?? null,
    outputTokens: step.outputTokens ?? null,
    costMicros: step.costMicros ?? null,
    latencyMs: step.latencyMs ?? null,
  }
  run.steps.push(record)
}
