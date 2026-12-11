import { useEffect, useState } from 'react'

import { reasonLabel, riskLabel, waitingLabel } from '../catalog/labels.ts'
import { formatMinor } from '../catalog/money.ts'
import { AppLink } from '../routing/app-link.tsx'
import type { DisputeSummary } from '../services/api/dispute-types.ts'
import { listWaitingDisputes } from '../services/api/disputes.service.ts'
import { EmptyState } from '../ui/empty-state.tsx'
import { ListSkeleton } from '../ui/skeleton.tsx'

const QUEUE_PHASE = {
  LOADING: 'loading',
  ERROR: 'error',
  READY: 'ready',
} as const

type QueuePhase = (typeof QUEUE_PHASE)[keyof typeof QUEUE_PHASE]

export function QueueScreen() {
  const [phase, setPhase] = useState<QueuePhase>(QUEUE_PHASE.LOADING)
  const [rows, setRows] = useState<DisputeSummary[]>([])
  const [message, setMessage] = useState('')

  useEffect(() => {
    let stopped = false
    async function load(): Promise<void> {
      const result = await listWaitingDisputes()
      if (stopped) return
      if (!result.ok) {
        setMessage(result.error.message)
        setPhase(QUEUE_PHASE.ERROR)
        return
      }
      setRows(result.body.disputes)
      setPhase(QUEUE_PHASE.READY)
    }
    void load()
    return () => {
      stopped = true
    }
  }, [])

  return (
    <section>
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">Queue</h1>
      <p className="mt-2 text-mute">Cases still waiting, oldest first.</p>
      <div className="mt-8">
        {phase === QUEUE_PHASE.LOADING ? <ListSkeleton /> : null}
        {phase === QUEUE_PHASE.ERROR ? <EmptyState title={message} /> : null}
        {phase === QUEUE_PHASE.READY && rows.length === 0 ? <EmptyState title="No cases are waiting." /> : null}
        {phase === QUEUE_PHASE.READY && rows.length > 0 ? <QueueList rows={rows} /> : null}
      </div>
    </section>
  )
}

function QueueList({ rows }: { rows: DisputeSummary[] }) {
  const now = Date.now()
  return (
    <ul className="surface-card divide-y divide-line overflow-hidden">
      {rows.map((row) => (
        <li key={row.disputeId}>
          <AppLink href={`/cases/${row.disputeId}`} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 hover:bg-sunken">
            <span className="font-mono text-sm text-ink">{row.disputeId}</span>
            <span className="font-mono text-sm text-ink">{amountLabel(row)}</span>
            <span className="text-sm text-mute">{row.riskTier ? riskLabel(row.riskTier) : ''}</span>
            <span className="min-w-32 flex-1 text-sm text-ink">{row.policyReasons.map((reason) => reasonLabel(reason)).join(', ')}</span>
            <span className="text-sm text-mute">{waitingLabel(row.createdAt, now)}</span>
          </AppLink>
        </li>
      ))}
    </ul>
  )
}

function amountLabel(row: DisputeSummary): string {
  if (row.amountMinor === null || row.currency === null) return ''
  return formatMinor(row.amountMinor, row.currency)
}
