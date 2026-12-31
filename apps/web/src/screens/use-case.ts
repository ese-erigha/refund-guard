import { useEffect, useRef, useState } from 'react'
import { CONSOLE_POLL_MS, RUN_STATUS } from 'refund-guard-domain'

import type { DisputeDetail } from '../services/api/dispute-types.ts'
import { getDispute } from '../services/api/disputes.service.ts'

export const CASE_PHASE = {
  LOADING: 'loading',
  MISSING: 'missing',
  ERROR: 'error',
  READY: 'ready',
} as const

export type CaseState =
  | { phase: typeof CASE_PHASE.LOADING }
  | { phase: typeof CASE_PHASE.MISSING }
  | { phase: typeof CASE_PHASE.ERROR; message: string }
  | { phase: typeof CASE_PHASE.READY; detail: DisputeDetail }

export function needsCasePoll(status: string, brief: DisputeDetail['brief']): boolean {
  if (status === RUN_STATUS.PENDING || status === RUN_STATUS.RUNNING) return true
  return status === RUN_STATUS.AWAITING_APPROVAL && brief === null
}

export function useCase(disputeId: string): CaseState & { applyDetail: (detail: DisputeDetail) => void } {
  const loading: CaseState = { phase: CASE_PHASE.LOADING }
  const [state, setState] = useState<CaseState>(loading)
  const epoch = useRef(0)
  const timer = useRef(0)

  useEffect(() => {
    let stopped = false
    epoch.current += 1
    const ticket = epoch.current

    async function load(): Promise<void> {
      const result = await getDispute(disputeId)
      if (stopped || ticket !== epoch.current) return
      if (!result.ok) {
        if (result.status === 404) {
          const missing: CaseState = { phase: CASE_PHASE.MISSING }
          setState(missing)
        } else {
          const failed: CaseState = { phase: CASE_PHASE.ERROR, message: result.error.message }
          setState(failed)
        }
        return
      }
      const ready: CaseState = { phase: CASE_PHASE.READY, detail: result.body }
      setState(ready)
      if (needsCasePoll(result.body.status, result.body.brief)) {
        timer.current = window.setTimeout(() => void load(), CONSOLE_POLL_MS)
      }
    }

    void load()
    return () => {
      stopped = true
      window.clearTimeout(timer.current)
    }
  }, [disputeId])

  function applyDetail(detail: DisputeDetail): void {
    epoch.current += 1
    window.clearTimeout(timer.current)
    const ready: CaseState = { phase: CASE_PHASE.READY, detail }
    setState(ready)
  }

  return { ...state, applyDetail }
}
