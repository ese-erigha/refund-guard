import { ERROR_CODE } from 'refund-guard-domain'
import type { RunRecord } from './run.ts'

export type ActionResult = { status: number; body: unknown }

export function runSummary(run: RunRecord) {
  return {
    disputeId: run.disputeId,
    orderId: run.input.orderId,
    itemLabel: itemLabel(run),
    complaint: run.input.customerMessage,
    customerMessage: run.input.customerMessage,
    claim: run.input.claim ?? null,
    status: run.status,
    version: run.version,
    outcome: run.outcome,
    policyDecision: run.policyDecision,
    policyReasons: run.policyReasons,
    amountMinor: run.amountMinor,
    currency: run.currency,
    pendingAction: run.pendingAction,
    handoff: run.handoff,
    brief: run.brief,
    budgetFallback: run.budgetFallback,
    steps: run.steps,
  }
}

function itemLabel(run: RunRecord): string | null {
  if (!run.order) return null
  return run.order.lines.map((line) => line.description).join(', ')
}

export function notFound(message: string): ActionResult {
  return { status: 404, body: { error: { code: ERROR_CODE.NOT_FOUND, message } } }
}
