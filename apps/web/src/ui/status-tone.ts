import { OUTCOME, RUN_STATUS, type Outcome, type RunStatus } from 'refund-guard-domain'

export const STATUS_TONE = {
  WORKING: 'working',
  WAITING: 'waiting',
  REFUNDED: 'refunded',
  DANGER: 'danger',
} as const

export type StatusTone = (typeof STATUS_TONE)[keyof typeof STATUS_TONE]

export function statusTone(status: RunStatus, outcome: Outcome | null): { label: string; tone: StatusTone } {
  if (status === RUN_STATUS.PENDING || status === RUN_STATUS.RUNNING) {
    return { label: 'Working', tone: STATUS_TONE.WORKING }
  }
  if (status === RUN_STATUS.AWAITING_APPROVAL) return { label: 'Needs review', tone: STATUS_TONE.WAITING }
  if (status === RUN_STATUS.FAILED) return { label: 'Failed', tone: STATUS_TONE.DANGER }
  if (outcome === OUTCOME.REFUNDED || outcome === OUTCOME.REPLACED) {
    return { label: 'Refunded', tone: STATUS_TONE.REFUNDED }
  }
  if (outcome === OUTCOME.REJECTED_BY_OPERATOR) return { label: 'Rejected', tone: STATUS_TONE.DANGER }
  return { label: 'Denied', tone: STATUS_TONE.DANGER }
}
