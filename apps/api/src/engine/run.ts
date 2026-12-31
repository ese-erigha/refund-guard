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
  READ_TOOL,
  REMEDY,
  RUN_STATUS,
  STEP_KIND,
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
  type PolicyReason,
  type RunStatus,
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
}

export type Plan =
  | { type: 'call_tool'; tool: string; args: { orderId?: string; trackingId?: string; userId?: string } }
  | { type: 'propose_resolution'; remedy: string; items: { lineId: string; claimType: string }[]; rationale: string }
  | { type: 'request_human'; reason: string; candidateLineIds: string[] }
  | { type: 'invalid' }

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
  }
}

export async function drive(
  run: RunRecord,
  commerce: MemoryCommerce,
  plan: (run: RunRecord) => Plan | Promise<Plan> = (record) => planScripted(record),
  client?: BriefClient,
  onProgress?: (run: RunRecord) => Promise<void>,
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
    const output = await plan(run)
    const checked = repairPlan(run, output)
    noteModel(run, checked)
    if (checked.type === 'invalid') {
      rejectInvalid(run)
      if (onProgress) await onProgress(run)
      continue
    }
    const guard = guardOutput(run, checked)
    if (guard) {
      noteViolation(run, guard)
      if (onProgress) await onProgress(run)
      continue
    }
    if (checked.type === 'call_tool') startTool(run, checked)
    else if (checked.type === 'request_human') handoff(run, checked)
    else await decide(run, commerce, checked)
    if (onProgress) await onProgress(run)
  }
  if (run.status === RUN_STATUS.AWAITING_APPROVAL && run.briefText === null) await writeReviewerBrief(run, client)
  if (onProgress) await onProgress(run)
  return run
}

export function planScripted(run: RunRecord): Plan {
  if (!succeeded(run, READ_TOOL.GET_ORDER)) {
    return { type: 'call_tool', tool: READ_TOOL.GET_ORDER, args: { orderId: run.input.orderId } }
  }
  if (run.input.claim?.handoffReason) {
    const lines = run.order?.lines.map((line) => line.lineId) ?? []
    return { type: 'request_human', reason: run.input.claim.handoffReason, candidateLineIds: lines }
  }
  const boxes = boxesToRead(run)
  for (const trackingId of boxes) {
    if (!succeeded(run, READ_TOOL.GET_SHIPMENT_TRACKING, trackingId)) {
      return { type: 'call_tool', tool: READ_TOOL.GET_SHIPMENT_TRACKING, args: { trackingId } }
    }
  }
  if (!succeeded(run, READ_TOOL.GET_USER_RISK_PROFILE)) {
    return { type: 'call_tool', tool: READ_TOOL.GET_USER_RISK_PROFILE, args: { userId: run.input.userId } }
  }
  const items = run.input.claim?.items ?? run.order?.lines.map((line) => ({ lineId: line.lineId, claimType: CLAIM_TYPE.OTHER })) ?? []
  return {
    type: 'propose_resolution',
    remedy: run.input.claim?.remedy ?? REMEDY.REFUND,
    items,
    rationale: 'The scripted planner matched the claim to the order.',
  }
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
    return { status: 409, run, code: 'NOT_AWAITING_APPROVAL' }
  }
  if (run.version !== expectedVersion) return { status: 409, run, code: 'VERSION_CONFLICT' }
  if (decision === 'reject') {
    addStep(run, { kind: STEP_KIND.DECISION, name: 'reject', status: STEP_STATUS.SUCCEEDED, input: { reason }, output: null, actor: 'visitor' })
    run.outcome = OUTCOME.REJECTED_BY_OPERATOR
    move(run, RUN_STATUS.COMPLETED)
    return { status: 200, run }
  }
  if (run.pendingAction && lineIds) return { status: 400, run, code: 'LINE_IDS' }
  if (!run.pendingAction && (!lineIds || lineIds.length === 0)) return { status: 400, run, code: 'LINE_IDS' }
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
  addStep(run, { kind: STEP_KIND.DECISION, name: 'approve', status: STEP_STATUS.SUCCEEDED, input: { lineIds }, output: null, actor: 'visitor' })
  move(run, RUN_STATUS.RUNNING)
  if (run.pendingAction) startStoredAction(run, run.pendingAction)
  await drive(run, commerce, () => ({ type: 'invalid' }))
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

function guardOutput(run: RunRecord, output: Plan): string | null {
  if (output.type === 'call_tool' && output.tool === READ_TOOL.GET_ORDER && output.args.orderId !== run.input.orderId) {
    return 'The order id does not match the dispute.'
  }
  if (output.type === 'call_tool' && output.tool === READ_TOOL.GET_ORDER && succeeded(run, READ_TOOL.GET_ORDER)) {
    return 'The order was already read.'
  }
  if (output.type === 'call_tool' && output.tool === READ_TOOL.GET_SHIPMENT_TRACKING && succeeded(run, READ_TOOL.GET_SHIPMENT_TRACKING, output.args.trackingId)) {
    return 'The box was already read.'
  }
  if (output.type === 'call_tool' && output.tool === READ_TOOL.GET_USER_RISK_PROFILE && output.args.userId !== run.input.userId) {
    return 'The user id does not match the dispute.'
  }
  if (output.type === 'call_tool' && output.tool === READ_TOOL.GET_USER_RISK_PROFILE && succeeded(run, READ_TOOL.GET_USER_RISK_PROFILE)) {
    return 'The customer was already read.'
  }
  if (output.type === 'propose_resolution') {
    if (!run.order) return 'The order was not read.'
    const seen = new Set<string>()
    for (const item of output.items) {
      if (seen.has(item.lineId)) return 'A line appears twice.'
      seen.add(item.lineId)
      const line = run.order.lines.find((entry) => entry.lineId === item.lineId)
      if (!line) return 'The line is not on the order.'
      if (!succeeded(run, READ_TOOL.GET_SHIPMENT_TRACKING, line.trackingId)) return 'The box was not read.'
    }
    if (!succeeded(run, READ_TOOL.GET_USER_RISK_PROFILE)) return 'The customer was not read.'
  }
  if (output.type === 'request_human') {
    if (!succeeded(run, READ_TOOL.GET_ORDER)) return 'The order was not read.'
    for (const lineId of output.candidateLineIds) {
      const line = run.order?.lines.find((entry) => entry.lineId === lineId)
      if (!line) return 'The line is not on the order.'
    }
  }
  return null
}

function noteModel(run: RunRecord, output: Plan): void {
  run.stepCount += 1
  if (run.modelMode === MODEL_MODE.LIVE) run.liveCalls += 1
  addStep(run, {
    kind: STEP_KIND.MODEL,
    name: output.type,
    status: STEP_STATUS.SUCCEEDED,
    input: null,
    output,
    actor: 'model',
    inputTokens: run.lastUsage?.inputTokens ?? 0,
    outputTokens: run.lastUsage?.outputTokens ?? 0,
    costMicros: run.lastUsage?.costMicros ?? 0,
    latencyMs: run.lastUsage?.latencyMs ?? 0,
  })
  run.lastUsage = null
}

function rejectInvalid(run: RunRecord): void {
  run.invalidStreak += 1
  addStep(run, {
    kind: STEP_KIND.ERROR,
    name: 'model',
    status: STEP_STATUS.FAILED,
    input: null,
    output: null,
    errorCode: FAILURE_REASON.INVALID_MODEL_OUTPUT,
    actor: 'system',
  })
  if (run.invalidStreak >= MAX_CONSECUTIVE_INVALID_OUTPUTS) fail(run, FAILURE_REASON.INVALID_MODEL_OUTPUT)
}

function noteViolation(run: RunRecord, message: string): void {
  addStep(run, {
    kind: STEP_KIND.ERROR,
    name: 'guard',
    status: STEP_STATUS.FAILED,
    input: null,
    output: null,
    errorCode: FAILURE_REASON.CONTRACT_VIOLATION,
    errorMessage: message,
    actor: 'system',
  })
  if (run.violationRepeat === message) fail(run, FAILURE_REASON.CONTRACT_VIOLATION)
  run.violationRepeat = message
}

function startTool(run: RunRecord, output: Extract<Plan, { type: 'call_tool' }>): void {
  addStep(run, {
    kind: STEP_KIND.TOOL,
    name: output.tool,
    status: STEP_STATUS.STARTED,
    attempt: 1,
    input: output.args,
    output: null,
    actor: 'system',
  })
}

function startStoredAction(run: RunRecord, action: PendingAction): void {
  addStep(run, {
    kind: STEP_KIND.TOOL,
    name: action.actionType,
    status: STEP_STATUS.STARTED,
    attempt: 1,
    idempotencyKey: action.idempotencyKey,
    input: action,
    output: null,
    actor: 'system',
  })
}

async function finishTool(run: RunRecord, commerce: MemoryCommerce, open: StepRecord): Promise<void> {
  if (open.name === ACTION_TYPE.REFUND || open.name === REMEDY.REFUND) {
    await finishRefund(run, commerce, open)
    return
  }
  const attempt = open.attempt
  const result = await readTool(run, commerce, open)
  if (result.kind === 'drift') {
    closeStep(run, open, STEP_STATUS.FAILED, null, FAILURE_REASON.CONTRACT_VIOLATION, 'The tool result did not match the schema.')
    fail(run, FAILURE_REASON.CONTRACT_VIOLATION)
    return
  }
  if (result.kind === 'ok') {
    closeStep(run, open, STEP_STATUS.SUCCEEDED, result.data, null, null)
    remember(run, open.name, result.data)
    return
  }
  closeStep(run, open, STEP_STATUS.FAILED, null, result.code, result.message)
  if (!result.retryable || attempt > TOOL_MAX_RETRIES) {
    fail(run, FAILURE_REASON.RETRIES_EXHAUSTED)
    return
  }
  addStep(run, {
    kind: STEP_KIND.TOOL,
    name: open.name,
    status: STEP_STATUS.STARTED,
    attempt: attempt + 1,
    input: open.input,
    output: null,
    actor: 'system',
  })
}

async function finishRefund(run: RunRecord, commerce: MemoryCommerce, open: StepRecord): Promise<void> {
  const action = run.pendingAction
  if (!action || !run.order) {
    fail(run, FAILURE_REASON.CONTRACT_VIOLATION)
    return
  }
  const result = commerce.refund({
    tenantId: run.tenantId,
    orderId: run.order.orderId,
    disputeId: run.disputeId,
    amountMinor: action.amountMinor,
    currency: action.currency,
    idempotencyKey: action.idempotencyKey,
    now: run.now,
  })
  if (!result.ok) {
    closeStep(run, open, STEP_STATUS.FAILED, null, result.error.code, result.error.message)
    if (result.error.retryable && open.attempt <= TOOL_MAX_RETRIES) {
      addStep(run, {
        kind: STEP_KIND.TOOL,
        name: open.name,
        status: STEP_STATUS.STARTED,
        attempt: open.attempt + 1,
        idempotencyKey: action.idempotencyKey,
        input: action,
        output: null,
        actor: 'system',
      })
      return
    }
    const again = commerce.refund({
      tenantId: run.tenantId,
      orderId: run.order.orderId,
      disputeId: run.disputeId,
      amountMinor: action.amountMinor,
      currency: action.currency,
      idempotencyKey: action.idempotencyKey,
      now: run.now,
    })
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
    addStep(run, {
      kind: STEP_KIND.ERROR,
      name: 'crash',
      status: STEP_STATUS.FAILED,
      errorMessage: 'The worker stopped after the refund.',
      actor: 'system',
    })
    return
  }
  closeStep(run, open, STEP_STATUS.SUCCEEDED, { ...result.data, replayed: result.replayed }, null, null)
  run.outcome = OUTCOME.REFUNDED
  run.amountMinor = action.amountMinor
  move(run, RUN_STATUS.COMPLETED)
}

async function readTool(run: RunRecord, commerce: MemoryCommerce, open: StepRecord): Promise<
  { kind: 'ok'; data: unknown } | { kind: 'fail'; code: string; message: string; retryable: boolean } | { kind: 'drift' }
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
  return { kind: 'fail', code: TOOL_ERROR_CODE.NOT_FOUND, message: 'The tool is unknown.', retryable: false }
}

function classify(result: { ok: boolean; data?: unknown; error?: { code: string; message: string; retryable: boolean } }): { kind: 'ok'; data: unknown } | { kind: 'fail'; code: string; message: string; retryable: boolean } | { kind: 'drift' } {
  if (!result.ok) {
    return { kind: 'fail', code: result.error?.code ?? TOOL_ERROR_CODE.UPSTREAM_ERROR, message: result.error?.message ?? 'The tool failed.', retryable: result.error?.retryable ?? false }
  }
  if (result.data && typeof result.data === 'object' && 'drifted' in result.data) return { kind: 'drift' }
  return { kind: 'ok', data: result.data }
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

async function decide(run: RunRecord, commerce: MemoryCommerce, output: Extract<Plan, { type: 'propose_resolution' }>): Promise<void> {
  if (!run.order) return
  const items = output.items.map((item) => {
    const line = run.order?.lines.find((entry) => entry.lineId === item.lineId)
    const shipment = line ? run.shipments[line.trackingId] : undefined
    return {
      lineId: item.lineId,
      claimType: item.claimType as ClaimType,
      amountMinor: line ? line.quantity * line.unitPriceMinor : 0,
      shipment: {
        status: (shipment?.status ?? 'in_transit') as 'in_transit',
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
  const policy = evaluatePolicy({
    orderUserId: run.order.userId,
    disputeUserId: run.input.userId,
    refundableMinor: run.order.totalMinor - run.order.refundedMinor,
    amountMinor: amount,
    currency: run.order.currency,
    riskTier: (run.riskTier ?? 'LOW') as 'LOW',
    items,
    now: run.now,
    autoApproveMaxMinor: DEMO_AUTO_APPROVE_MAX_MINOR,
    staleDeliveryDays: 14,
    policyCurrency: POLICY_CURRENCY,
    policyVersion: 'demo',
  })
  run.amountMinor = amount
  run.currency = run.order.currency
  run.policyDecision = policy.decision
  run.policyReasons = policy.reasons
  const extracted = confirmedPolicy()
  const clauses = extracted.status === 'confirmed' ? clausesForDecision(extracted.policy, policy.decision) : []
  addStep(run, {
    kind: STEP_KIND.POLICY,
    name: 'evaluate',
    status: STEP_STATUS.SUCCEEDED,
    input: { items },
    output: { ...policy, autoApproveMaxMinor: DEMO_AUTO_APPROVE_MAX_MINOR, clauses },
    actor: 'system',
  })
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

function repairPlan(run: RunRecord, output: Plan): Plan {
  if (output.type === 'request_human') return repairHandoff(run, output)
  if (output.type === 'propose_resolution') return repairUnreadComplaint(run, repairProposal(run, output))
  return output
}

const CLAIM_WORDS = [
  'lost',
  'missing',
  'never',
  'came',
  'arrived',
  'arrive',
  'delivered',
  'delivery',
  'damaged',
  'damage',
  'broken',
  'broke',
  'cracked',
  'smashed',
  'wrong',
  'late',
  'refund',
  'replace',
  'replacement',
  'problem',
  'issue',
  'approve',
  'stolen',
  'gone',
  'chipped',
  'dented',
  'torn',
]

function repairUnreadComplaint(run: RunRecord, output: Extract<Plan, { type: 'propose_resolution' }>): Plan {
  if (!run.order) return output
  if (run.input.claim?.items || run.input.claim?.handoffReason) return output
  if (complaintNamesCase(run)) return output
  const candidateLineIds = run.order.lines.map((line) => line.lineId)
  const names = run.order.lines.map((line) => line.description).join(', ')
  const reason = `The complaint does not name a problem with ${names}. A person must read it.`
  return { type: 'request_human', reason, candidateLineIds }
}

function complaintNamesCase(run: RunRecord): boolean {
  const message = run.input.customerMessage.toLowerCase()
  if (CLAIM_WORDS.some((word) => message.includes(word))) return true
  return (run.order?.lines ?? []).some((line) => lineWords(line.description).some((word) => message.includes(word)))
}

function lineWords(description: string): string[] {
  return description
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3)
}

function repairProposal(run: RunRecord, output: Extract<Plan, { type: 'propose_resolution' }>): Extract<Plan, { type: 'propose_resolution' }> {
  if (!run.order) return output
  const items = output.items.map((item) => {
    if (run.order?.lines.some((line) => line.lineId === item.lineId)) return item
    const matches = run.order?.lines.filter((line) => line.trackingId === item.lineId) ?? []
    const match = matches[0]
    if (matches.length !== 1 || !match) return item
    return { ...item, lineId: match.lineId }
  })
  return { ...output, items }
}

function repairHandoff(run: RunRecord, output: Extract<Plan, { type: 'request_human' }>): Extract<Plan, { type: 'request_human' }> {
  if (!run.order) return output
  const known = output.candidateLineIds.filter((lineId) => run.order?.lines.some((line) => line.lineId === lineId))
  const unique = [...new Set(known)]
  const candidateLineIds = unique.length > 0 ? unique : run.order.lines.map((line) => line.lineId)
  return { type: 'request_human', reason: cleanReason(run, output.reason), candidateLineIds }
}

function cleanReason(run: RunRecord, reason: string): string {
  const named = (run.order?.lines ?? []).reduce((text, line) => text.replaceAll(line.trackingId, line.description), reason)
  return named.replaceAll(run.input.orderId, 'the order').slice(0, 300)
}

function handoff(run: RunRecord, output: Extract<Plan, { type: 'request_human' }>): void {
  run.handoff = { reason: output.reason, candidateLineIds: output.candidateLineIds }
  run.policyDecision = POLICY_DECISION.REQUIRE_APPROVAL
  run.policyReasons = [POLICY_REASON.AGENT_REQUESTED_HUMAN]
  run.pendingAction = null
  addStep(run, {
    kind: STEP_KIND.POLICY,
    name: 'handoff',
    status: STEP_STATUS.SUCCEEDED,
    input: output,
    output: { decision: POLICY_DECISION.REQUIRE_APPROVAL, reasons: [POLICY_REASON.AGENT_REQUESTED_HUMAN] },
    actor: 'system',
  })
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
      role: 'system',
      content:
        'Write the reviewer brief. Reply with one JSON object and no other text. Use {"sentences":[{"text":"...","sourceSeqs":[1]}],"recommendation":"approve","recommendationReason":{"text":"...","sourceSeqs":[1]}}. recommendation is approve, reject, or unsure. Cite only seq values from the data. Copy each dollar amount from a cited step. When you write the $100.00 limit, cite the policy step. When two lines share a description and the complaint does not name one line, the plan already handed off. Do not invent a line.',
    },
    { role: 'user', content: JSON.stringify(briefSources(run.steps)) },
  ]
}

function storeTemplate(run: RunRecord, reason: string | null): void {
  const lines = templateLines(run)
  storeBrief(run, templateBrief(lines), reason)
}

function templateLines(run: RunRecord): string[] {
  const items =
    run.order?.lines.map((line) => {
      const status = run.shipments[line.trackingId]?.status ?? 'unknown'
      return `${line.description} (${formatMoney(line.unitPriceMinor)}), box ${status}`
    }) ?? []
  const total = run.order ? formatMoney(run.order.totalMinor) : formatMoney(0)
  return [...items, `Total ${total}.`, `Risk ${run.riskTier ?? 'unknown'}.`, run.policyReasons.join(', ')]
}

function storeBrief(run: RunRecord, brief: ReviewerBrief, reason: string | null): void {
  run.brief = brief
  run.briefGrounded = brief.grounded
  run.briefText = brief.sentences.map((sentence) => sentence.text).join(' ')
  addStep(run, {
    kind: STEP_KIND.BRIEF,
    name: brief.grounded ? 'model' : 'template',
    status: STEP_STATUS.SUCCEEDED,
    input: null,
    output: { grounded: brief.grounded },
    errorMessage: reason,
    actor: 'system',
  })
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
  addStep(run, {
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
    actor: 'system',
  })
}

function fail(run: RunRecord, reason: FailureReason): void {
  run.failureReason = reason
  run.outcome = null
  move(run, RUN_STATUS.FAILED)
}

function move(run: RunRecord, status: RunStatus): void {
  run.status = status
  run.version += 1
  addStep(run, { kind: STEP_KIND.TRANSITION, name: status, status: STEP_STATUS.SUCCEEDED, input: null, output: { version: run.version }, actor: 'system' })
}

function addStep(run: RunRecord, step: Partial<StepRecord> & { kind: string; status: string; actor: string }): void {
  run.steps.push({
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
  })
}
