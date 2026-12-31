import {
  ACTION_TYPE,
  CUSTOMER_MESSAGE_MAX_CHARS,
  DAY_MS,
  ERROR_CODE,
  OPERATOR_DECISION,
  OUTCOME,
  RUN_STATUS,
  SANDBOX_TTL_HOURS,
} from 'refund-guard-domain'

import { lineAmount, orderById, orderTotal, type CatalogOrder } from '../src/catalog/orders.ts'
import type { DisputeDetail, DisputeStep, WaitingRow } from '../src/services/api/dispute-types.ts'
import { buildScript, decisionStep, refundStep, STEP_MS, type Script } from './recorded-cases.ts'

export type StoreFailure = {
  ok: false
  status: number
  code: string
  message: string
}

export type OpenSuccess = {
  ok: true
  disputeId: string
  status: typeof RUN_STATUS.PENDING
  version: number
}

type Stored = {
  id: string
  order: CatalogOrder
  customerMessage: string
  claim: CatalogOrder['claim']
  startedAt: number
  version: number
  script: Script
  settled: DisputeDetail | null
}

const disputes: Stored[] = []
let disputeCount = 0
let tokenCount = 0

export function clearFixtures(): void {
  clearDisputes()
  tokenCount = 0
}

function clearDisputes(): void {
  disputes.length = 0
  disputeCount = 0
}

export function openDispute(body: unknown, now: number): OpenSuccess | StoreFailure {
  const complaint = readComplaint(body)
  if ('message' in complaint) return fail(400, ERROR_CODE.VALIDATION, complaint.message)
  const order = orderById(complaint.orderId)
  if (!order) return fail(404, ERROR_CODE.NOT_FOUND, 'The order was not found.')
  disputeCount += 1
  const id = `d_${disputeCount}`
  const scriptInput = {
    order,
    disputeId: id,
    customerMessage: complaint.customerMessage,
    fault: complaint.fault,
  }
  const script = buildScript(scriptInput)
  const stored: Stored = {
    id,
    order,
    customerMessage: complaint.customerMessage,
    claim: complaint.claim,
    startedAt: now,
    version: 1,
    script,
    settled: null,
  }
  disputes.push(stored)
  return { ok: true, disputeId: id, status: RUN_STATUS.PENDING, version: 1 }
}

export function readDispute(id: string, now: number): DisputeDetail | null {
  const stored = disputes.find((item) => item.id === id)
  if (!stored) return null
  return project(stored, now)
}

export function readDisputes(status: string | null, now: number): WaitingRow[] {
  const visible = disputes.map((stored) => project(stored, now))
  const filtered = status === null ? visible : visible.filter((item) => item.status === status)
  filtered.sort((left, right) => left.createdAt - right.createdAt || left.disputeId.localeCompare(right.disputeId))
  return filtered.map((item) => toSummary(item, disputes.find((stored) => stored.id === item.disputeId)))
}

export function resumeDispute(id: string, body: unknown, now: number): { status: number; body: unknown } | StoreFailure {
  const stored = disputes.find((item) => item.id === id)
  if (!stored) return fail(404, ERROR_CODE.NOT_FOUND, 'The dispute was not found.')
  const current = project(stored, now)
  if (current.status !== RUN_STATUS.AWAITING_APPROVAL) {
    return fail(409, ERROR_CODE.NOT_AWAITING_APPROVAL, 'The case is not waiting.')
  }
  const command = readResume(body)
  if ('message' in command) return fail(400, ERROR_CODE.VALIDATION, command.message)
  if (command.expectedVersion !== stored.version) {
    return fail(409, ERROR_CODE.VERSION_CONFLICT, 'expectedVersion does not match.')
  }
  if (command.decision === OPERATOR_DECISION.REJECT) return reject(stored, command.reason, now)
  return approve(stored, command.lineIds, now)
}

export function createSandbox(now: number): { sandboxToken: string; expiresAt: number } {
  tokenCount += 1
  return { sandboxToken: `sb_${tokenCount}`, expiresAt: now + SANDBOX_TTL_HOURS * (DAY_MS / 24) }
}

export function resetSandbox(now: number): { sandboxToken: string; expiresAt: number } {
  clearDisputes()
  tokenCount += 1
  const expiresAt = now + SANDBOX_TTL_HOURS * (DAY_MS / 24)
  return { sandboxToken: `sb_${tokenCount}`, expiresAt }
}

function approve(stored: Stored, lineIds: string[] | null, now: number): { status: number; body: DisputeDetail } | StoreFailure {
  const pending = stored.script.pendingAction
  if (pending && lineIds !== null) return fail(400, ERROR_CODE.VALIDATION, 'lineIds is not allowed.')
  if (!pending && (lineIds === null || lineIds.length === 0)) {
    return fail(400, ERROR_CODE.VALIDATION, 'lineIds is required.')
  }
  const amount = pending ? pending.amountMinor : amountFor(stored.order, lineIds ?? [])
  if (amount === null) return fail(400, ERROR_CODE.VALIDATION, 'lineIds is invalid.')
  const currency = pending?.currency ?? stored.order.currency
  const steps = [...stored.script.steps]
  const decision = decisionStep(nextSeq(steps), OPERATOR_DECISION.APPROVE)
  steps.push(decision)
  const key = pending?.idempotencyKey ?? `${stored.id}:${ACTION_TYPE.REFUND}:${nextSeq(steps)}`
  steps.push(refundStep(stored.id, nextSeq(steps), amount, currency, key))
  const detail = completed(stored, steps, OUTCOME.REFUNDED, amount, currency, now)
  stored.settled = detail
  stored.version = detail.version
  return { status: 200, body: detail }
}

function reject(stored: Stored, reason: string | null, now: number): { status: number; body: DisputeDetail } | StoreFailure {
  if (reason === null || reason.trim().length === 0) return fail(400, ERROR_CODE.VALIDATION, 'reason is required.')
  const steps = [...stored.script.steps]
  steps.push(decisionStep(nextSeq(steps), OPERATOR_DECISION.REJECT))
  const detail = completed(stored, steps, OUTCOME.REJECTED_BY_OPERATOR, stored.script.amountMinor, stored.script.currency, now)
  stored.settled = detail
  stored.version = detail.version
  return { status: 200, body: detail }
}

function completed(
  stored: Stored,
  steps: DisputeStep[],
  outcome: typeof OUTCOME.REFUNDED | typeof OUTCOME.REJECTED_BY_OPERATOR,
  amountMinor: number | null,
  currency: string | null,
  now: number,
): DisputeDetail {
  return {
    disputeId: stored.id,
    customerMessage: stored.customerMessage,
    claim: stored.claim,
    status: RUN_STATUS.COMPLETED,
    version: stored.version + 1,
    outcome,
    failureReason: null,
    policyDecision: stored.script.policyDecision,
    policyReasons: stored.script.policyReasons,
    amountMinor,
    currency,
    modelMode: stored.script.modelMode,
    budgetFallback: stored.script.budgetFallback,
    riskTier: stored.script.riskTier,
    pendingAction: null,
    handoff: stored.script.handoff,
    brief: stored.script.brief,
    createdAt: stored.startedAt,
    updatedAt: now,
    steps,
  }
}

function project(stored: Stored, now: number): DisputeDetail {
  if (stored.settled) return stored.settled
  const elapsed = Math.max(0, now - stored.startedAt)
  const count = Math.min(stored.script.steps.length, Math.floor(elapsed / STEP_MS))
  const done = count === stored.script.steps.length
  return {
    disputeId: stored.id,
    customerMessage: stored.customerMessage,
    claim: stored.claim,
    status: done ? stored.script.finalStatus : count === 0 ? RUN_STATUS.PENDING : RUN_STATUS.RUNNING,
    version: stored.version,
    outcome: done ? stored.script.outcome : null,
    failureReason: null,
    policyDecision: done ? stored.script.policyDecision : null,
    policyReasons: done ? stored.script.policyReasons : [],
    amountMinor: done ? stored.script.amountMinor : null,
    currency: done ? stored.script.currency : null,
    modelMode: stored.script.modelMode,
    budgetFallback: stored.script.budgetFallback,
    riskTier: done ? stored.script.riskTier : null,
    pendingAction: done ? stored.script.pendingAction : null,
    handoff: done ? stored.script.handoff : null,
    brief: done ? stored.script.brief : null,
    createdAt: stored.startedAt,
    updatedAt: now,
    steps: stored.script.steps.slice(0, count),
  }
}

function amountFor(order: CatalogOrder, lineIds: string[]): number | null {
  let total = 0
  for (const id of lineIds) {
    const entry = order.lines.find((line) => line.lineId === id)
    if (!entry) return null
    total += lineAmount(entry)
  }
  return Math.min(total, orderTotal(order))
}

function nextSeq(steps: DisputeStep[]): number {
  let max = 0
  for (const step of steps) {
    if (step.seq > max) max = step.seq
  }
  return max + 1
}

function toSummary(detail: DisputeDetail, stored: Stored | undefined): WaitingRow {
  return {
    disputeId: detail.disputeId,
    itemLabel: stored ? stored.order.lines.map((line) => line.description).join(', ') : null,
    orderId: stored?.order.orderId ?? null,
    complaint: stored?.customerMessage ?? null,
    status: detail.status,
    version: detail.version,
    outcome: detail.outcome,
    failureReason: detail.failureReason,
    policyDecision: detail.policyDecision,
    policyReasons: detail.policyReasons,
    amountMinor: detail.amountMinor,
    currency: detail.currency,
    modelMode: detail.modelMode,
    budgetFallback: detail.budgetFallback,
    riskTier: detail.riskTier,
    pendingAction: detail.pendingAction,
    handoff: detail.handoff,
    brief: detail.brief,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  }
}

function readComplaint(body: unknown): { orderId: string; customerMessage: string; claim: CatalogOrder['claim']; fault: boolean } | { message: string } {
  if (typeof body !== 'object' || body === null) return { message: 'The body must be an object.' }
  const record = body as Record<string, unknown>
  if (typeof record.orderId !== 'string' || record.orderId.length === 0) return { message: 'orderId is required.' }
  if (typeof record.customerMessage !== 'string') return { message: 'customerMessage is required.' }
  if (record.customerMessage.length > CUSTOMER_MESSAGE_MAX_CHARS) return { message: 'customerMessage is too long.' }
  const claim = readClaim(record.claim)
  if ('message' in claim) return claim
  const fault = readFault(record.chaos)
  if (typeof fault !== 'boolean') return fault
  return { orderId: record.orderId, customerMessage: record.customerMessage, claim, fault }
}

function readClaim(value: unknown): NonNullable<CatalogOrder['claim']> | { message: string } {
  if (typeof value !== 'object' || value === null) return { message: 'Pick at least one item and a reason.' }
  const claim = value as { items?: unknown; remedy?: unknown }
  if (!Array.isArray(claim.items) || claim.items.length === 0) return { message: 'Pick at least one item and a reason.' }
  const items: { lineId: string; claimType: string }[] = []
  for (const item of claim.items) {
    if (typeof item !== 'object' || item === null) return { message: 'Pick at least one item and a reason.' }
    const row = item as { lineId?: unknown; claimType?: unknown }
    if (typeof row.lineId !== 'string' || typeof row.claimType !== 'string') return { message: 'Pick at least one item and a reason.' }
    items.push({ lineId: row.lineId, claimType: row.claimType })
  }
  const parsed = { remedy: typeof claim.remedy === 'string' ? claim.remedy : undefined, items }
  return parsed
}

function readFault(value: unknown): boolean | { message: string } {
  if (value === undefined) return false
  if (typeof value !== 'object' || value === null) return { message: 'chaos is invalid.' }
  const chaos = value as Record<string, unknown>
  if (chaos.crashAfterCommit === true && chaos.tool === undefined) return false
  if (typeof chaos.tool !== 'string' || typeof chaos.mode !== 'string' || typeof chaos.count !== 'number') {
    return { message: 'chaos is invalid.' }
  }
  return true
}

function readResume(body: unknown): { decision: string; expectedVersion: number; reason: string | null; lineIds: string[] | null } | { message: string } {
  if (typeof body !== 'object' || body === null) return { message: 'The body must be an object.' }
  const record = body as Record<string, unknown>
  if (record.decision !== OPERATOR_DECISION.APPROVE && record.decision !== OPERATOR_DECISION.REJECT) {
    return { message: 'decision is required.' }
  }
  if (typeof record.expectedVersion !== 'number') return { message: 'expectedVersion is required.' }
  if (record.lineIds !== undefined && !Array.isArray(record.lineIds)) return { message: 'lineIds is invalid.' }
  const lineIds = Array.isArray(record.lineIds) ? record.lineIds.filter((id): id is string => typeof id === 'string') : null
  const reason = typeof record.reason === 'string' ? record.reason : null
  return { decision: record.decision, expectedVersion: record.expectedVersion, reason, lineIds }
}

function fail(status: number, code: string, message: string): StoreFailure {
  return { ok: false, status, code, message }
}
