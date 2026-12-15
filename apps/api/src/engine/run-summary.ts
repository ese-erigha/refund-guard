import type { RunRecord } from './run.ts'

export type ActionResult = { status: number; body: unknown }

export function runSummary(run: RunRecord) {
  return {
    disputeId: run.disputeId,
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

export function notFound(message: string): ActionResult {
  return { status: 404, body: { error: { code: 'not_found', message } } }
}
