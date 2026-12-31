import { useEffect, useState, type FormEvent } from 'react'
import { CHAOS_MODE, CLAIM_TYPE, READ_TOOL, REMEDY, type ClaimType } from 'refund-guard-domain'

import { claimLabel, lineListName, lineStatusLabel, orderItemLabel } from '../catalog/labels.ts'
import type { FileComplaint, WaitingRow } from '../services/api/dispute-types.ts'
import { formatMinor } from '../catalog/money.ts'
import { navigate } from '../routing/navigate.ts'
import { listDisputes, sendComplaint, sendComplaintWithFault } from '../services/api/disputes.service.ts'
import type { ShopLine, ShopOrder } from '../services/api/order-types.ts'
import { getOrder } from '../services/api/orders.service.ts'
import { BackLink } from '../ui/back-link.tsx'
import { Button } from '../ui/button.tsx'
import { EmptyState } from '../ui/empty-state.tsx'
import { PageGuide } from '../ui/page-guide.tsx'
import { ListSkeleton } from '../ui/skeleton.tsx'

type LineDraft = {
  checked: boolean
  claimType: ClaimType | ''
}

export function OrderScreen({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<ShopOrder | null>(null)
  const [draft, setDraft] = useState('')
  const [lines, setLines] = useState<Record<string, LineDraft>>({})
  const [fault, setFault] = useState(false)
  const [crash, setCrash] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    let stopped = false
    async function openOrder(): Promise<void> {
      const [caseResult, orderResult] = await Promise.all([listDisputes(), getOrder(orderId)])
      if (stopped) return
      if (caseResult.ok) {
        const latest = latestCase(orderId, caseResult.body.disputes)
        if (latest) {
          navigate(`/cases/${latest.disputeId}`)
          return
        }
      }
      if (!orderResult.ok) {
        setMissing(true)
        setReady(true)
        return
      }
      setOrder(orderResult.body)
      setLines(emptyDrafts(orderResult.body.lines))
      setCrash(orderResult.body.crashAfterCommit)
      setReady(true)
    }
    void openOrder()
    return () => {
      stopped = true
    }
  }, [orderId])

  if (!ready) return <ListSkeleton />
  if (missing || !order) return <EmptyState title="This order was not found." />

  const items = selectedItems(lines)
  const canSend = items.length > 0 && items.every((item) => item.claimType !== '')

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!canSend || !order) return
    setSending(true)
    setError(null)
    const claimItems = items.map((item) => ({ lineId: item.lineId, claimType: item.claimType as ClaimType }))
    const input = {
      orderId: order.orderId,
      userId: order.userId,
      customerMessage: draft.trim(),
      claim: { remedy: REMEDY.REFUND, items: claimItems },
      chaos: complaintChaos(fault, crash),
    }
    const result = fault ? await sendComplaintWithFault(input) : await sendComplaint(input)
    setSending(false)
    if (!result.ok) {
      setError(result.error.message)
      return
    }
    navigate(`/cases/${result.body.disputeId}`)
  }

  return (
    <section>
      <BackLink href="/" className="mb-6">
        Back to orders
      </BackLink>
      <PageGuide
        page="order"
        text="Pick the item and the reason. A comment is optional. Then send."
      />
      <h1 className="mt-6 text-3xl font-semibold tracking-[-0.03em] text-ink">{orderItemLabel(order)}</h1>
      <form className="mt-8" onSubmit={(event) => void submit(event)}>
        <div className="surface-card overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-sunken text-xs tracking-wide text-mute">
              <tr>
                <th className="px-5 py-3 font-medium">Item</th>
                <th className="px-5 py-3 font-medium">Qty</th>
                <th className="px-5 py-3 font-medium">Price</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {order.lines.map((line) => (
                <ClaimRow
                  key={line.lineId}
                  line={line}
                  lines={order.lines}
                  currency={order.currency}
                  draft={lines[line.lineId] ?? { checked: false, claimType: '' }}
                  onChange={(next) => setLines((current) => ({ ...current, [line.lineId]: next }))}
                />
              ))}
            </tbody>
          </table>
        </div>
        <label className="mt-8 block text-sm text-mute" htmlFor="complaint">
          Comment (optional)
        </label>
        <div className="mt-2 rounded-xl border border-line bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent">
          <textarea
            id="complaint"
            className="field-control min-h-32 w-full resize-y bg-transparent px-3 py-3 text-sm text-ink outline-none"
            value={draft}
            placeholder="Add a comment if you want."
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
        <details className="mt-4 text-sm text-mute">
          <summary className="cursor-pointer">Demo options</summary>
          <div className="mt-3 flex items-center gap-2 text-ink">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={fault} onChange={(event) => setFault(event.target.checked)} />
              Make the first order check fail
            </label>
            <Hint text="When we start, we check this order. This makes that first check fail. We wait, check again, and still finish. Leave this off for a normal complaint." />
          </div>
          <div className="mt-3 flex items-center gap-2 text-ink">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={crash} onChange={(event) => setCrash(event.target.checked)} />
              Show that the refund is not sent twice
            </label>
            <Hint text="The refund goes out once. This demo then stops the complaint and continues it. The app finds the refund that already went out, so it does not send the money again. Leave this off for a normal complaint." />
          </div>
        </details>
        {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
        <div className="mt-4">
          <Button type="submit" disabled={sending || !canSend}>
            {sending ? 'Sending...' : 'Send'}
          </Button>
        </div>
      </form>
    </section>
  )
}

function ClaimRow({
  line,
  lines,
  currency,
  draft,
  onChange,
}: {
  line: ShopLine
  lines: ShopLine[]
  currency: string
  draft: LineDraft
  onChange: (next: LineDraft) => void
}) {
  return (
    <tr>
      <td className="px-5 py-4 text-ink">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.checked}
            onChange={(event) => onChange({ checked: event.target.checked, claimType: event.target.checked ? draft.claimType : '' })}
          />
          {lineListName(lines, line)}
        </label>
      </td>
      <td className="px-5 py-4 text-ink">{line.quantity}</td>
      <td className="px-5 py-4 font-mono text-ink">{formatMinor(line.quantity * line.unitPriceMinor, currency)}</td>
      <td className="px-5 py-4 text-ink">{lineStatusLabel(line)}</td>
      <td className="px-5 py-4 text-ink">
        <select
          className="rounded-lg border border-line bg-surface px-2 py-1 text-sm"
          disabled={!draft.checked}
          value={draft.claimType}
          onChange={(event) => onChange({ checked: true, claimType: event.target.value as ClaimType })}
        >
          <option value="">Pick a reason</option>
          <option value={CLAIM_TYPE.LOST}>{claimLabel(CLAIM_TYPE.LOST)}</option>
          <option value={CLAIM_TYPE.DAMAGED}>{claimLabel(CLAIM_TYPE.DAMAGED)}</option>
          <option value={CLAIM_TYPE.OTHER}>{claimLabel(CLAIM_TYPE.OTHER)}</option>
        </select>
      </td>
    </tr>
  )
}

function emptyDrafts(lines: ShopLine[]): Record<string, LineDraft> {
  const drafts: Record<string, LineDraft> = {}
  for (const line of lines) drafts[line.lineId] = { checked: false, claimType: '' }
  return drafts
}

function selectedItems(lines: Record<string, LineDraft>): { lineId: string; claimType: ClaimType | '' }[] {
  return Object.entries(lines)
    .filter(([, draft]) => draft.checked)
    .map(([lineId, draft]) => ({ lineId, claimType: draft.claimType }))
}

function latestCase(orderId: string, cases: WaitingRow[]): WaitingRow | null {
  const matches = cases.filter((row) => row.orderId === orderId)
  if (matches.length === 0) return null
  return matches.reduce((latest, row) => (row.updatedAt >= latest.updatedAt ? row : latest))
}

function Hint({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-line text-[10px] text-mute"
        aria-label={text}
      >
        ?
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute left-full top-1/2 z-10 ml-2 hidden w-72 -translate-y-1/2 rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink shadow-card group-hover:block group-focus-within:block"
      >
        {text}
      </span>
    </span>
  )
}

function complaintChaos(fault: boolean, crash: boolean): FileComplaint['chaos'] {
  if (!fault && !crash) return undefined
  const chaos: NonNullable<FileComplaint['chaos']> = {}
  if (fault) {
    chaos.tool = READ_TOOL.GET_ORDER
    chaos.mode = CHAOS_MODE.TIMEOUT
    chaos.count = 1
  }
  if (crash) chaos.crashAfterCommit = true
  return chaos
}
