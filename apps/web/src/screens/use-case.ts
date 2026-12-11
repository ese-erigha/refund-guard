import { useEffect, useRef, useState } from 'react'
import { CONSOLE_POLL_MS, RUN_STATUS } from 'refund-guard-domain'

import type { DisputeDetail } from '../services/api/dispute-types.ts'
import { getDispute } from '../services/api/disputes.service.ts'

export type CaseState =
  | { phase: 'loading' }
  | { phase: 'missing' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; detail: DisputeDetail }

export function useCase(disputeId: string): CaseState & { applyDetail: (detail: DisputeDetail) => void } {
  const [state, setState] = useState<CaseState>({ phase: 'loading' })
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
        if (result.status === 404) setState({ phase: 'missing' })
        else setState({ phase: 'error', message: result.error.message })
        return
      }
      setState({ phase: 'ready', detail: result.body })
      const status = result.body.status
      if (status === RUN_STATUS.PENDING || status === RUN_STATUS.RUNNING) {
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
    setState({ phase: 'ready', detail })
  }

  return { ...state, applyDetail }
}
