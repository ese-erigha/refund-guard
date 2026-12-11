import type { Outcome, RunStatus } from 'refund-guard-domain'

import { STATUS_TONE, statusTone, type StatusTone } from './status-tone.ts'

const TONE_CLASS: Record<StatusTone, string> = {
  [STATUS_TONE.WORKING]: 'bg-accent-tint text-accent',
  [STATUS_TONE.WAITING]: 'bg-warning-tint text-warning',
  [STATUS_TONE.REFUNDED]: 'bg-success-tint text-success',
  [STATUS_TONE.DANGER]: 'bg-danger-tint text-danger',
}

export function StatusBadge({ status, outcome }: { status: RunStatus; outcome: Outcome | null }) {
  const view = statusTone(status, outcome)
  return (
    <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${TONE_CLASS[view.tone]}`}>
      {view.label}
    </span>
  )
}
