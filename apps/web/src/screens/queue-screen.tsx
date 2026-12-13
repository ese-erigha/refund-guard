import { useEffect, useState } from 'react'

import { filedLabel, reasonLabel } from '../catalog/labels.ts'
import { formatMinor } from '../catalog/money.ts'
import { AppLink } from '../routing/app-link.tsx'
import type { WaitingRow } from '../services/api/dispute-types.ts'
import { listWaitingDisputes } from '../services/api/disputes.service.ts'
import { BackLink } from '../ui/back-link.tsx'
import { EmptyState } from '../ui/empty-state.tsx'
import { PageGuide } from '../ui/page-guide.tsx'
import { ListSkeleton } from '../ui/skeleton.tsx'

const QUEUE_PHASE = {
  LOADING: 'loading',
  ERROR: 'error',
  READY: 'ready',
} as const

type QueuePhase = (typeof QUEUE_PHASE)[keyof typeof QUEUE_PHASE]

export function QueueScreen() {
  const [phase, setPhase] = useState<QueuePhase>(QUEUE_PHASE.LOADING)
  const [rows, setRows] = useState<WaitingRow[]>([])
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
      <BackLink href="/" className="mb-6">
        Back to orders
      </BackLink>
      <PageGuide
        page="queue"
        text="These are complaints that still need a person. Open a row to review it. A finished refund is not listed here."
      />
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">Needs review</h1>
      <p className="mt-2 text-mute">Oldest first. Open a row to decide it.</p>
      <div className="mt-8">
        {phase === QUEUE_PHASE.LOADING ? <ListSkeleton /> : null}
        {phase === QUEUE_PHASE.ERROR ? <EmptyState title={message} /> : null}
        {phase === QUEUE_PHASE.READY && rows.length === 0 ? <EmptyState title="No cases need a review." /> : null}
        {phase === QUEUE_PHASE.READY && rows.length > 0 ? <QueueList rows={rows} /> : null}
      </div>
    </section>
  )
}

function QueueList({ rows }: { rows: WaitingRow[] }) {
  const now = Date.now()
  return (
    <div className="surface-card overflow-hidden">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line bg-sunken text-xs tracking-wide text-mute">
          <tr>
            <th className="px-5 py-3 font-medium">Order</th>
            <th className="px-5 py-3 font-medium">Complaint</th>
            <th className="px-5 py-3 font-medium">Amount</th>
            <th className="px-5 py-3 font-medium">Why it waits</th>
            <th className="px-5 py-3 font-medium">Filed</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.disputeId} className="hover:bg-sunken">
              <td className="px-5 py-4">
                <AppLink href={`/cases/${row.disputeId}`} className="text-ink">
                  {row.itemLabel ?? row.disputeId}
                </AppLink>
                {row.orderId ? <p className="mt-1 whitespace-nowrap font-mono text-xs text-mute">{row.orderId}</p> : null}
              </td>
              <td className="max-w-xs px-5 py-4 text-ink" title={row.complaint ?? undefined}>
                <span className="line-clamp-2">{complaintPreview(row.complaint)}</span>
              </td>
              <td className="px-5 py-4 font-mono text-ink">{amountLabel(row)}</td>
              <td className="px-5 py-4 text-ink">{row.policyReasons.map((reason) => reasonLabel(reason)).join(', ')}</td>
              <td className="px-5 py-4 text-mute">{filedLabel(row.createdAt, now)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const COMPLAINT_PREVIEW = 90

function complaintPreview(text: string | null): string {
  if (text === null) return ''
  const compact = text.replace(/\s+/g, ' ').trim()
  if (compact.length <= COMPLAINT_PREVIEW) return compact
  return `${compact.slice(0, COMPLAINT_PREVIEW - 1)}…`
}

function amountLabel(row: WaitingRow): string {
  if (row.amountMinor === null || row.currency === null) return ''
  return formatMinor(row.amountMinor, row.currency)
}
