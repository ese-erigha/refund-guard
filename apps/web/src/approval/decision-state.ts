import { RUN_STATUS, type RunStatus } from 'refund-guard-domain'

export const BUDGET_BANNER =
  'The live model budget for today is spent. This case uses the saved script. The refund rules are the same.'

export const REVIEWER_LINE = 'Approve or reject this complaint.'

export function showsDecision(status: RunStatus): boolean {
  return status === RUN_STATUS.AWAITING_APPROVAL
}

export function canReject(reason: string): boolean {
  return reason.trim().length > 0
}

export function canApproveSelected(lineIds: string[]): boolean {
  return lineIds.length > 0
}

export function briefLabel(grounded: boolean): string | null {
  if (grounded) return null
  return 'Plain summary'
}
