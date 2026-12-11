import { useState, type FormEvent } from 'react'

import { boxLabel } from '../catalog/labels.ts'
import { formatMinor } from '../catalog/money.ts'
import { lineAmount, orderById } from '../catalog/orders.ts'
import { AppLink } from '../routing/app-link.tsx'
import { navigate } from '../routing/navigate.ts'
import { sendComplaint, sendComplaintWithFault } from '../services/api/disputes.service.ts'
import { Button } from '../ui/button.tsx'
import { EmptyState } from '../ui/empty-state.tsx'

export function OrderScreen({ orderId }: { orderId: string }) {
  const order = orderById(orderId)
  const [draft, setDraft] = useState('')
  const [fault, setFault] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!order) return <EmptyState title="This order was not found." />

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const customerMessage = draft.trim()
    if (customerMessage.length === 0 || !order) return
    setSending(true)
    setError(null)
    const input = { orderId: order.orderId, customerMessage }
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
      <p className="font-mono text-sm text-mute">{order.orderId}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-ink">Order</h1>
      <ul className="surface-card mt-8 divide-y divide-line overflow-hidden">
        {order.lines.map((line) => (
          <li key={line.lineId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
            <span className="text-ink">{line.description}</span>
            <span className="font-mono text-ink">{formatMinor(lineAmount(line), order.currency)}</span>
            <span className="text-mute">{boxLabel(line)}</span>
          </li>
        ))}
      </ul>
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
        <label className="mt-4 flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={fault} onChange={(event) => setFault(event.target.checked)} />
          Fail the first lookup once.
        </label>
        {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
        <div className="mt-4">
          <Button type="submit" disabled={sending || draft.trim().length === 0}>
            Send
          </Button>
        </div>
      </form>
      <p className="mt-6 text-sm">
        <AppLink href="/" className="text-mute">
          All orders
        </AppLink>
      </p>
    </section>
  )
}
