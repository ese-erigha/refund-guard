import {
  ACTION_TYPE,
  CLAIM_READ,
  CLAIM_TYPE,
  COMMENT_CHECK,
  DEMO_AUTO_APPROVE_MAX_MINOR,
  FAILURE_REASON,
  OPERATOR_DECISION,
  OrderResult,
  POLICY_DECISION,
  POLICY_REASON,
  ProposeResolution,
  READ_TOOL,
  RiskResult,
  STEP_KIND,
  STEP_NAME,
  STEP_STATUS,
  ShipmentResult,
  isMember,
  type PolicyReason,
} from 'refund-guard-domain'

import { lineSentenceName, riskLabel, shippingNoteLabel } from '../catalog/labels.ts'
import { formatMinor } from '../catalog/money.ts'
import type { DisputeStep } from '../services/api/dispute-types.ts'
import { MODEL_ANSWER } from './model-answer.ts'
import { readOrderLines } from './read-trace.ts'

export type TraceRow = {
  seq: number
  lines: string[]
  meta: string | null
}

export function traceRows(steps: DisputeStep[]): TraceRow[] {
  return visibleSteps(steps).map((step) => rowFor(step, steps))
}

function visibleSteps(steps: DisputeStep[]): DisputeStep[] {
  return steps.filter((step) => isVisible(step, steps))
}

function isVisible(step: DisputeStep, steps: DisputeStep[]): boolean {
  if (step.kind === STEP_KIND.TRANSITION || step.kind === STEP_KIND.BRIEF) return false
  if (isCallTool(step)) return false
  if (isHandoffPolicy(step)) return false
  if (step.kind === STEP_KIND.TOOL && step.status === STEP_STATUS.STARTED) return !hasClose(step, steps)
  if (step.kind === STEP_KIND.ERROR && step.name !== STEP_NAME.CRASH && recovered(step, steps)) return false
  return true
}

function recovered(step: DisputeStep, steps: DisputeStep[]): boolean {
  return steps.some((entry) => entry.seq > step.seq && entry.status === STEP_STATUS.SUCCEEDED && entry.kind !== STEP_KIND.TRANSITION)
}

function rowFor(step: DisputeStep, steps: DisputeStep[]): TraceRow {
  return { seq: step.seq, lines: captionLines(step, steps), meta: null }
}

function captionLines(step: DisputeStep, steps: DisputeStep[]): string[] {
  if (step.kind === STEP_KIND.ERROR) return [errorCaption(step)]
  if (step.kind === STEP_KIND.TOOL) return [toolCaption(step, steps)]
  if (step.kind === STEP_KIND.MODEL) return [modelCaption(step, steps)]
  if (step.kind === STEP_KIND.POLICY) return policyCaptions(step, steps)
  if (step.kind === STEP_KIND.DECISION) return [decisionCaption(step)]
  if (step.status === STEP_STATUS.FAILED) return [step.errorMessage ?? 'The case stopped.']
  return ['The case stopped.']
}

function toolCaption(step: DisputeStep, steps: DisputeStep[]): string {
  if (step.name === READ_TOOL.GET_ORDER) return orderCaption(step, steps)
  if (step.name === READ_TOOL.GET_SHIPMENT_TRACKING) return shipmentCaption(step, steps)
  if (step.name === READ_TOOL.GET_USER_RISK_PROFILE) return riskCaption(step)
  if (step.name === ACTION_TYPE.REFUND || step.name === STEP_NAME.GET_ACTION_BY_KEY) return refundCaption(step, steps)
  if (step.status === STEP_STATUS.FAILED) return step.errorMessage ?? 'The case stopped.'
  return 'The case stopped.'
}

function orderCaption(step: DisputeStep, steps: DisputeStep[]): string {
  if (step.status === STEP_STATUS.STARTED) return 'Reading the order.'
  if (step.status === STEP_STATUS.FAILED) return failedOrderCaption(step, steps)
  if (earlierSuccess(step, steps, READ_TOOL.GET_ORDER)) return 'Read the order again: same items.'
  const items = orderItems(step)
  if (items.length === 0) return 'Read the order.'
  return `Read the order: ${items.join('. ')}.`
}

function failedOrderCaption(step: DisputeStep, steps: DisputeStep[]): string {
  if (laterOrderRead(step, steps)) return 'The first order check failed. Checking again.'
  return 'The case stopped: the order could not be read.'
}

function shipmentCaption(step: DisputeStep, steps: DisputeStep[]): string {
  const item = itemForTracking(step, steps)
  const name = item ? lineSentenceName(readOrderLines(steps), item) : 'this item'
  if (step.status === STEP_STATUS.STARTED) return `Reading the shipping note for ${name}.`
  if (step.status === STEP_STATUS.FAILED) return `The shipping note for ${name} could not be read. Checking again.`
  const parsed = ShipmentResult.safeParse(step.output)
  if (!parsed.success) return `Read the shipping note for ${name}.`
  const noteInput = {
    boxStatus: parsed.data.status,
    deliveredAt: parsed.data.deliveredAt,
    damageReported: parsed.data.damageReported,
  }
  const record = shippingNoteLabel(noteInput)
  return `Read the shipping note for ${name}: ${record}.`
}

function riskCaption(step: DisputeStep): string {
  if (step.status === STEP_STATUS.STARTED) return 'Reading the customer.'
  if (step.status === STEP_STATUS.FAILED) return 'The customer record could not be read. Checking again.'
  const parsed = RiskResult.safeParse(step.output)
  if (!parsed.success) return 'Read the customer.'
  const risk = riskLabel(parsed.data.riskTier)
  if (parsed.data.returnsLast30Days < 1) return `Read the customer: ${risk}.`
  return `Read the customer: ${risk}. ${parsed.data.returnsLast30Days} returns in the last 30 days.`
}

function refundCaption(step: DisputeStep, steps: DisputeStep[]): string {
  const amount = refundAmount(step, steps)
  if (step.status === STEP_STATUS.STARTED) return 'Sending the refund.'
  if (step.status === STEP_STATUS.FAILED) return 'The refund could not be sent. Checking again.'
  if (isReplayed(step) || step.name === STEP_NAME.GET_ACTION_BY_KEY) {
    if (amount === null) return 'Checked the refund already sent. No second payment.'
    return `Checked the refund already sent: ${amount}. No second payment.`
  }
  if (amount === null) return 'Sent the refund.'
  return `Sent the refund: ${amount}.`
}

function modelCaption(step: DisputeStep, steps: DisputeStep[]): string {
  if (!isRecord(step.output)) return 'The case stopped: the reply could not be read.'
  if (step.output.type === MODEL_ANSWER.REQUEST_HUMAN) return waitingCaption(steps, step)
  if (step.output.type === MODEL_ANSWER.PROPOSE_RESOLUTION) return matchedCaption(step, steps)
  if (step.output.type === CLAIM_READ.CLAIM) return claimCaption(step, steps)
  if (step.output.type === CLAIM_READ.NO_CLAIM) return 'The complaint does not name a claim.'
  if (step.output.type === COMMENT_CHECK.MATCH) return 'The comment matches the claim.'
  if (step.output.type === COMMENT_CHECK.CONFLICT) return 'The comment does not match the claim.'
  return 'The case stopped: the reply could not be read.'
}

function claimCaption(step: DisputeStep, steps: DisputeStep[]): string {
  if (!isRecord(step.output) || !Array.isArray(step.output.items)) return 'Stored the claim.'
  const lines = readOrderLines(steps)
  const parts = step.output.items.flatMap((item) => {
    if (!isRecord(item) || typeof item.lineId !== 'string' || typeof item.claimType !== 'string') return []
    const matched = { lineId: item.lineId, claimType: item.claimType }
    return [matchedPart(matched, lines, steps)]
  })
  if (parts.length === 0) return 'Stored the claim.'
  return `Stored the claim: ${parts.join('. ')}.`
}

function matchedCaption(step: DisputeStep, steps: DisputeStep[]): string {
  const parsed = ProposeResolution.safeParse(step.output)
  if (!parsed.success) return 'Matched the complaint.'
  const lines = readOrderLines(steps)
  const parts = parsed.data.items.map((item) => matchedPart(item, lines, steps))
  return `Matched the complaint: ${parts.join('. ')}.`
}

function matchedPart(
  item: { lineId: string; claimType: string },
  lines: { lineId: string; description: string; amountMinor: number }[],
  steps: DisputeStep[],
): string {
  const line = lines.find((entry) => entry.lineId === item.lineId)
  const name = line ? lineSentenceName(lines, line) : 'this item'
  const claim = claimWord(item.claimType)
  const amount = line ? formatMinor(line.amountMinor, orderCurrency(steps)) : null
  if (amount === null) return `${name}, ${claim}`
  return `${name}, ${claim}, ${amount}`
}

function waitingCaption(steps: DisputeStep[], step?: DisputeStep): string {
  const reason = handoffReason(step)
  if (reason) return `Waiting for your decision: ${reason}`
  const lines = readOrderLines(steps)
  const shared = lines.some((line) => lines.filter((entry) => entry.description === line.description).length > 1)
  if (shared && lines.length > 1) {
    return 'Waiting for your decision: two items match the complaint. Pick the item to refund, or reject.'
  }
  if (lines.length === 1) return 'Waiting for your decision. Approve or reject.'
  return 'Waiting for your decision: the complaint and the shipping notes need a check. Pick the items, or reject.'
}

function handoffReason(step: DisputeStep | undefined): string | null {
  if (!step || !isRecord(step.output) || typeof step.output.reason !== 'string') return null
  const reason = step.output.reason.trim()
  if (reason.length === 0) return null
  return reason
}

function policyCaptions(step: DisputeStep, steps: DisputeStep[]): string[] {
  const decision = policyDecision(step)
  const reasons = policyReasons(step)
  if (decision === POLICY_DECISION.AUTO_APPROVE) return [approvedPolicy(step, steps)]
  if (decision === POLICY_DECISION.AUTO_DENY) return [deniedPolicy(reasons)]
  const amount = policyAmount(step, steps)
  const first = `Checked the policy: waiting for your decision. ${policyWaitReason(reasons, amount)}`
  const second = `Waiting for your decision: ${waitingDetail(reasons, amount)} Approve or reject.`
  return [first, second]
}

function approvedPolicy(step: DisputeStep, steps: DisputeStep[]): string {
  const amount = policyAmount(step, steps) ?? 'the claim'
  return `Checked the policy: refund allowed. The claim is ${amount}, the customer is low risk, and the shipping note matches.`
}

function deniedPolicy(reasons: PolicyReason[]): string {
  if (reasons.includes(POLICY_REASON.HIGH_RISK_STALE_CLAIM)) {
    return 'Checked the policy: denied. The box was delivered more than 14 days ago, the customer is high risk, and the carrier logged no exception.'
  }
  if (reasons.includes(POLICY_REASON.ORDER_USER_MISMATCH)) return 'Checked the policy: denied. The order does not belong to this customer.'
  if (reasons.includes(POLICY_REASON.NOTHING_REFUNDABLE)) return 'Checked the policy: denied. Nothing is left to refund.'
  return 'Checked the policy: denied.'
}

function policyWaitReason(reasons: PolicyReason[], amount: string | null): string {
  if (reasons.includes(POLICY_REASON.AMOUNT_OVER_LIMIT)) return `The amount is over ${limitText()}.`
  if (reasons.includes(POLICY_REASON.HIGH_RISK)) return 'The customer is high risk.'
  if (reasons.includes(POLICY_REASON.MEDIUM_RISK)) return 'The customer is medium risk.'
  if (reasons.includes(POLICY_REASON.NO_EVIDENCE)) return 'The shipping note does not match the complaint.'
  if (reasons.includes(POLICY_REASON.UNSUPPORTED_CURRENCY)) return 'The order is not in US dollars.'
  if (amount !== null) return `The amount is ${amount}.`
  return 'A person must decide.'
}

function waitingDetail(reasons: PolicyReason[], amount: string | null): string {
  if (reasons.includes(POLICY_REASON.AMOUNT_OVER_LIMIT) && amount !== null) {
    return `the amount is ${amount}, which is over the ${limitText()} limit.`
  }
  return `${policyWaitReason(reasons, amount)}`
}

function decisionCaption(step: DisputeStep): string {
  if (step.name === OPERATOR_DECISION.REJECT) return 'You rejected the complaint. No refund was sent.'
  return 'You approved the refund.'
}

function errorCaption(step: DisputeStep): string {
  if (step.name === STEP_NAME.CRASH) return 'The run paused after the refund.'
  if (step.errorCode === FAILURE_REASON.INVALID_MODEL_OUTPUT) return 'The case stopped: the reply could not be read.'
  if (step.errorMessage) return `The case stopped: ${step.errorMessage}`
  return 'The case stopped.'
}

function orderItems(step: DisputeStep): string[] {
  const parsed = OrderResult.safeParse(step.output)
  if (!parsed.success) return []
  return parsed.data.lines.map((line) => `${line.description}, ${formatMinor(line.quantity * line.unitPriceMinor, parsed.data.currency)}`)
}

function itemForTracking(step: DisputeStep, steps: DisputeStep[]): { lineId: string; description: string } | null {
  const trackingId = trackingFrom(step)
  if (trackingId === null) return null
  const order = lastOrder(steps)
  if (!order) return null
  const parsed = OrderResult.safeParse(order.output)
  if (!parsed.success) return null
  const line = parsed.data.lines.find((entry) => entry.trackingId === trackingId)
  if (!line) return null
  return { lineId: line.lineId, description: line.description }
}

function trackingFrom(step: DisputeStep): string | null {
  if (isRecord(step.input) && typeof step.input.trackingId === 'string') return step.input.trackingId
  const parsed = ShipmentResult.safeParse(step.output)
  if (!parsed.success) return null
  return parsed.data.trackingId
}

function lastOrder(steps: DisputeStep[]): DisputeStep | null {
  const found = [...steps].reverse().find(
    (step) => step.kind === STEP_KIND.TOOL && step.name === READ_TOOL.GET_ORDER && step.status === STEP_STATUS.SUCCEEDED,
  )
  return found ?? null
}

function orderCurrency(steps: DisputeStep[]): string {
  const order = lastOrder(steps)
  const parsed = order ? OrderResult.safeParse(order.output) : null
  if (!parsed || !parsed.success) return 'USD'
  return parsed.data.currency
}

function refundAmount(step: DisputeStep, steps: DisputeStep[]): string | null {
  if (isRecord(step.output) && typeof step.output.amountMinor === 'number') {
    const currency = typeof step.output.currency === 'string' ? step.output.currency : orderCurrency(steps)
    return formatMinor(step.output.amountMinor, currency)
  }
  return policyAmountFromSteps(steps)
}

function policyAmount(step: DisputeStep, steps: DisputeStep[]): string | null {
  const items = policyItems(step)
  if (items.length > 0) {
    const total = items.reduce((sum, item) => sum + item, 0)
    return formatMinor(total, orderCurrency(steps))
  }
  return proposedAmount(steps) ?? policyAmountFromSteps(steps)
}

function proposedAmount(steps: DisputeStep[]): string | null {
  const proposal = [...steps].reverse().find((step) => step.kind === STEP_KIND.MODEL && isRecord(step.output) && step.output.type === MODEL_ANSWER.PROPOSE_RESOLUTION)
  const parsed = proposal ? ProposeResolution.safeParse(proposal.output) : null
  if (!parsed || !parsed.success) return null
  const lines = readOrderLines(steps)
  const amounts = parsed.data.items.flatMap((item) => {
    const line = lines.find((entry) => entry.lineId === item.lineId)
    return line ? [line.amountMinor] : []
  })
  if (amounts.length === 0) return null
  const total = amounts.reduce((sum, item) => sum + item, 0)
  return formatMinor(total, orderCurrency(steps))
}

function policyAmountFromSteps(steps: DisputeStep[]): string | null {
  const policy = [...steps].reverse().find((step) => step.kind === STEP_KIND.POLICY)
  if (!policy) return null
  const items = policyItems(policy)
  if (items.length === 0) return null
  const total = items.reduce((sum, item) => sum + item, 0)
  return formatMinor(total, orderCurrency(steps))
}

function policyItems(step: DisputeStep): number[] {
  if (!isRecord(step.output) || !Array.isArray(step.output.items)) return []
  return step.output.items.flatMap((item) => (isRecord(item) && typeof item.amountMinor === 'number' ? [item.amountMinor] : []))
}

function policyDecision(step: DisputeStep): string | null {
  if (!isRecord(step.output) || typeof step.output.decision !== 'string') return null
  return step.output.decision
}

function policyReasons(step: DisputeStep): PolicyReason[] {
  if (!isRecord(step.output) || !Array.isArray(step.output.reasons)) return []
  return step.output.reasons.filter((reason): reason is PolicyReason => typeof reason === 'string' && isMember(POLICY_REASON, reason))
}

function claimWord(claimType: string): string {
  if (claimType === CLAIM_TYPE.DAMAGED) return 'damaged'
  if (claimType === CLAIM_TYPE.LOST) return 'lost'
  return 'other'
}

function isCallTool(step: DisputeStep): boolean {
  return step.kind === STEP_KIND.MODEL && isRecord(step.output) && step.output.type === MODEL_ANSWER.CALL_TOOL
}

function isHandoffPolicy(step: DisputeStep): boolean {
  return step.kind === STEP_KIND.POLICY && policyReasons(step).includes(POLICY_REASON.AGENT_REQUESTED_HUMAN)
}

function hasClose(step: DisputeStep, steps: DisputeStep[]): boolean {
  return steps.some(
    (other) =>
      other.seq > step.seq &&
      other.kind === STEP_KIND.TOOL &&
      other.name === step.name &&
      other.attempt === step.attempt &&
      other.status !== STEP_STATUS.STARTED,
  )
}

function earlierSuccess(step: DisputeStep, steps: DisputeStep[], name: string): boolean {
  return steps.some((other) => other.seq < step.seq && other.name === name && other.status === STEP_STATUS.SUCCEEDED)
}

function laterOrderRead(step: DisputeStep, steps: DisputeStep[]): boolean {
  return steps.some((other) => other.seq > step.seq && other.name === READ_TOOL.GET_ORDER)
}

function isReplayed(step: DisputeStep): boolean {
  return isRecord(step.output) && step.output.replayed === true
}

function limitText(): string {
  return formatMinor(DEMO_AUTO_APPROVE_MAX_MINOR, 'USD')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
