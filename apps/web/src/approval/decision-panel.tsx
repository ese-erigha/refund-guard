import { useState } from 'react'
import { OPERATOR_DECISION } from 'refund-guard-domain'

import { formatMinor } from '../catalog/money.ts'
import type { DisputeDetail, ResumeBody } from '../services/api/dispute-types.ts'
import { resumeDispute } from '../services/api/disputes.service.ts'
import { readOrderLines } from '../trace/read-trace.ts'
import { BUTTON_VARIANT, Button } from '../ui/button.tsx'
import { canApproveSelected, canReject } from './decision-state.ts'

export function DecisionPanel({ detail, onDecided }: { detail: DisputeDetail; onDecided: (detail: DisputeDetail) => void }) {
  const handoff = detail.handoff
  const [checked, setChecked] = useState<string[]>(() => [...(handoff?.candidateLineIds ?? [])])
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lines = readOrderLines(detail.steps)
  const currency = detail.currency ?? 'USD'
  const approveDisabled = pending || (handoff !== null && !canApproveSelected(checked))
  const rejectDisabled = pending || !canReject(reason)

  async function approve(): Promise<void> {
    const body: ResumeBody = handoff
      ? { decision: OPERATOR_DECISION.APPROVE, expectedVersion: detail.version, lineIds: [...checked] }
      : { decision: OPERATOR_DECISION.APPROVE, expectedVersion: detail.version }
    await send(body)
  }

  async function reject(): Promise<void> {
    const body: ResumeBody = {
      decision: OPERATOR_DECISION.REJECT,
      expectedVersion: detail.version,
      reason: reason.trim(),
    }
    await send(body)
  }

  async function send(body: ResumeBody): Promise<void> {
    setPending(true)
    setError(null)
    const result = await resumeDispute(detail.disputeId, body)
    setPending(false)
    if (!result.ok) {
      setError(result.error.message)
      return
    }
    onDecided(result.body)
  }

  return (
    <section className="mt-6">
      {handoff ? <p className="mb-4 text-sm text-ink">{handoff.reason}</p> : null}
      {handoff ? (
        <ul className="surface-card divide-y divide-line overflow-hidden">
          {lines.map((line) => (
            <li key={line.lineId} className="px-5 py-3">
              <label className="flex items-center justify-between gap-4 text-sm">
                <span className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={checked.includes(line.lineId)}
                    onChange={() => toggle(line.lineId, checked, setChecked)}
                  />
                  <span>{line.description}</span>
                </span>
                <span className="font-mono">{formatMinor(line.amountMinor, currency)}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-4 rounded-xl border border-line bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent">
        <label className="block">
          <span className="sr-only">Reason</span>
          <textarea
            className="field-control min-h-24 w-full resize-y bg-transparent px-3 py-3 text-sm outline-none"
            value={reason}
            placeholder="Reason for a rejection"
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      </div>
      {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
      <div className="mt-4 flex gap-3">
        <Button type="button" disabled={approveDisabled} onClick={() => void approve()}>
          {handoff ? 'Approve selected' : 'Approve'}
        </Button>
        <Button type="button" variant={BUTTON_VARIANT.SECONDARY} disabled={rejectDisabled} onClick={() => void reject()}>
          Reject
        </Button>
      </div>
    </section>
  )
}

function toggle(lineId: string, checked: string[], setChecked: (ids: string[]) => void): void {
  if (checked.includes(lineId)) {
    setChecked(checked.filter((id) => id !== lineId))
    return
  }
  setChecked([...checked, lineId])
}
