import { useState } from 'react'
import { OPERATOR_DECISION, type ShipmentStatus } from 'refund-guard-domain'

import { formatMinor } from '../catalog/money.ts'
import type { DisputeDetail, ResumeBody } from '../services/api/dispute-types.ts'
import { resumeDispute } from '../services/api/disputes.service.ts'
import { lineListName, shippingNoteLabel } from '../catalog/labels.ts'
import { readLineRecords } from '../trace/read-trace.ts'
import { BUTTON_VARIANT, Button } from '../ui/button.tsx'
import { canApproveSelected, canReject } from './decision-state.ts'

export function DecisionPanel({ detail, onDecided }: { detail: DisputeDetail; onDecided: (detail: DisputeDetail) => void }) {
  const handoff = detail.handoff
  const [checked, setChecked] = useState<string[]>(() => [...(handoff?.candidateLineIds ?? [])])
  const [reason, setReason] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lines = readLineRecords(detail.steps)
  const currency = detail.currency ?? 'USD'
  const approveDisabled = pending || (handoff !== null && !canApproveSelected(checked))
  const rejectDisabled = pending || (rejecting && !canReject(reason))

  async function approve(): Promise<void> {
    const body: ResumeBody = handoff
      ? { decision: OPERATOR_DECISION.APPROVE, expectedVersion: detail.version, lineIds: [...checked] }
      : { decision: OPERATOR_DECISION.APPROVE, expectedVersion: detail.version }
    await send(body)
  }

  async function reject(): Promise<void> {
    if (!rejecting) {
      setRejecting(true)
      return
    }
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
                  <span>{lineListName(lines, line)}</span>
                </span>
                <span className="text-mute">{line.shipmentRead ? shippingNoteLabel(noteInput(line)) : 'Shipping note not read'}</span>
                <span className="font-mono">{formatMinor(line.amountMinor, currency)}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {rejecting ? (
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
      ) : null}
      {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
      <div className="mt-4 flex gap-3">
        <Button type="button" disabled={approveDisabled} onClick={() => void approve()}>
          {approveLabel(pending, handoff !== null)}
        </Button>
        <Button type="button" variant={BUTTON_VARIANT.SECONDARY} disabled={rejectDisabled} onClick={() => void reject()}>
          {rejectLabel(pending, rejecting)}
        </Button>
      </div>
    </section>
  )
}

function noteInput(line: { status: ShipmentStatus; deliveredAt: number | null; damageReported: boolean }) {
  const input = { boxStatus: line.status, deliveredAt: line.deliveredAt, damageReported: line.damageReported }
  return input
}

function approveLabel(pending: boolean, handoff: boolean): string {
  if (pending) return 'Approving...'
  if (handoff) return 'Approve selected'
  return 'Approve'
}

function rejectLabel(pending: boolean, rejecting: boolean): string {
  if (pending && rejecting) return 'Rejecting...'
  if (rejecting) return 'Confirm reject'
  return 'Reject'
}

function toggle(lineId: string, checked: string[], setChecked: (ids: string[]) => void): void {
  if (checked.includes(lineId)) {
    setChecked(checked.filter((id) => id !== lineId))
    return
  }
  setChecked([...checked, lineId])
}
