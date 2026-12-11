import { RUN_STATUS, type RunStatus } from './sets.ts'

const ALLOWED: Record<RunStatus, readonly RunStatus[]> = {
  [RUN_STATUS.PENDING]: [RUN_STATUS.RUNNING],
  [RUN_STATUS.RUNNING]: [
    RUN_STATUS.RUNNING,
    RUN_STATUS.AWAITING_APPROVAL,
    RUN_STATUS.COMPLETED,
    RUN_STATUS.FAILED,
  ],
  [RUN_STATUS.AWAITING_APPROVAL]: [RUN_STATUS.RUNNING, RUN_STATUS.COMPLETED],
  [RUN_STATUS.COMPLETED]: [],
  [RUN_STATUS.FAILED]: [],
}

export function transitionRun(
  from: RunStatus,
  to: RunStatus,
  version: number,
): { status: RunStatus; version: number } {
  const allowed = ALLOWED[from]
  if (!allowed.includes(to)) {
    throw new Error(`Cannot move from ${from} to ${to}.`)
  }
  return { status: to, version: version + 1 }
}
