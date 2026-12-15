import { useState, type FormEvent } from 'react'
import { CHAOS_MODE, READ_TOOL } from 'refund-guard-domain'

import { lineDeliveryLabel, orderItemLabel } from '../catalog/labels.ts'
import type { FileComplaint } from '../services/api/dispute-types.ts'
import { formatMinor } from '../catalog/money.ts'
import { lineAmount, orderById } from '../catalog/orders.ts'
import { navigate } from '../routing/navigate.ts'
import { sendComplaint, sendComplaintWithFault } from '../services/api/disputes.service.ts'
import { BackLink } from '../ui/back-link.tsx'
import { Button } from '../ui/button.tsx'
import { EmptyState } from '../ui/empty-state.tsx'
import { PageGuide } from '../ui/page-guide.tsx'

export function OrderScreen({ orderId }: { orderId: string }) {
  const order = orderById(orderId)
  const [draft, setDraft] = useState('')
  const [fault, setFault] = useState(false)
  const [crash, setCrash] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!order) return <EmptyState title="This order was not found." />

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const customerMessage = draft.trim()
    if (customerMessage.length === 0 || !order) return
    setSending(true)
    setError(null)
    const input = {
      orderId: order.filedOrderId ?? order.orderId,
      userId: order.userId,
      customerMessage,
      claim: order.claim,
      chaos: complaintChaos(fault, crash || order.crashAfterCommit === true),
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
        text="Write what went wrong in your own words, then send. You do not pick a category."
      />
      <p className="mt-6 font-mono text-sm text-mute">{order.orderId}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-ink">{orderItemLabel(order)}</h1>
      <div className="surface-card mt-8 overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-sunken text-xs tracking-wide text-mute">
            <tr>
              <th className="px-5 py-3 font-medium">Item</th>
              <th className="px-5 py-3 font-medium">Qty</th>
              <th className="px-5 py-3 font-medium">Price</th>
              <th className="px-5 py-3 font-medium">Delivery</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {order.lines.map((line) => (
              <tr key={line.lineId}>
                <td className="px-5 py-4 text-ink">{line.description}</td>
                <td className="px-5 py-4 text-ink">{line.quantity}</td>
                <td className="px-5 py-4 font-mono text-ink">{formatMinor(lineAmount(line), order.currency)}</td>
                <td className="px-5 py-4 text-ink">{lineDeliveryLabel(line)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="mt-8" onSubmit={(event) => void submit(event)}>
        <label className="block text-sm text-mute" htmlFor="complaint">
          Complaint
        </label>
        <div className="mt-2 rounded-xl border border-line bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent">
          <textarea
            id="complaint"
            className="field-control min-h-32 w-full resize-y bg-transparent px-3 py-3 text-sm text-ink outline-none"
            value={draft}
            placeholder="What went wrong?"
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
        <details className="mt-4 text-sm text-mute">
          <summary className="cursor-pointer">Demo: make a lookup fail</summary>
          <p className="mt-3">
            A lookup is the case reading this order. Turn this on and that first read fails. The case reads the order again and then continues. Leave it off for a normal complaint.
          </p>
          <label className="mt-3 flex items-center gap-2 text-ink">
            <input type="checkbox" checked={fault} onChange={(event) => setFault(event.target.checked)} />
            Fail the first lookup once.
          </label>
          <label className="mt-3 flex items-center gap-2 text-ink">
            <input type="checkbox" checked={crash || order.crashAfterCommit === true} onChange={(event) => setCrash(event.target.checked)} />
            Stop once after the refund is sent.
          </label>
        </details>
        {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
        <div className="mt-4">
          <Button type="submit" disabled={sending || draft.trim().length === 0}>
            Send
          </Button>
        </div>
      </form>
    </section>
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
