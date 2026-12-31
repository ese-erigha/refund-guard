import { CLAIM_TYPE, OUTCOME, RUN_STATUS, type ShipmentStatus } from 'refund-guard-domain'

import { REVIEWER_LINE, showsDecision } from '../approval/decision-state.ts'
import { DecisionPanel } from '../approval/decision-panel.tsx'
import { formatMinor } from '../catalog/money.ts'
import { BudgetBanner } from '../demo/budget-banner.tsx'
import type { DisputeDetail } from '../services/api/dispute-types.ts'
import { claimLabel, lineListName, shippingNoteLabel } from '../catalog/labels.ts'
import { BriefNote } from '../trace/brief-note.tsx'
import { PolicyLinks } from '../trace/policy-links.tsx'
import { readCaseHeading, readLineRecords, readMatchedItems } from '../trace/read-trace.ts'
import { StepList } from '../trace/step-list.tsx'
import { BackLink } from '../ui/back-link.tsx'
import { EmptyState } from '../ui/empty-state.tsx'
import { ListSkeleton } from '../ui/skeleton.tsx'
import { PageGuide } from '../ui/page-guide.tsx'
import { StatusBadge } from '../ui/status-badge.tsx'
import { CASE_PHASE, useCase } from './use-case.ts'

export function CaseScreen({ disputeId }: { disputeId: string }) {
  const state = useCase(disputeId)
  return (
    <section>
      <BackLink href="/" className="mb-6">
        Back to orders
      </BackLink>
      {state.phase === CASE_PHASE.LOADING ? <ListSkeleton /> : null}
      {state.phase === CASE_PHASE.MISSING ? <EmptyState title="This case was not found." /> : null}
      {state.phase === CASE_PHASE.ERROR ? <EmptyState title={state.message} /> : null}
      {state.phase === CASE_PHASE.READY ? <CaseBody detail={state.detail} onDecided={state.applyDetail} /> : null}
    </section>
  )
}

const CASE_GUIDE =
  'The claim is the item and the reason you picked. The shipping note is what the delivery company recorded about the box.'

export function CaseBody({
  detail,
  onDecided,
  readOnly = false,
}: {
  detail: DisputeDetail
  onDecided: (detail: DisputeDetail) => void
  readOnly?: boolean
}) {
  const review = showsDecision(detail.status) && !readOnly
  const working = detail.status === RUN_STATUS.PENDING || detail.status === RUN_STATUS.RUNNING
  const claimTypes = readMatchedItems(detail.steps).map((item) => item.claimType)
  const heading = readCaseHeading(detail.steps, detail.customerMessage)
  return (
    <article>
      <PageGuide page="case-note" text={CASE_GUIDE} />
      {detail.budgetFallback ? <BudgetBanner /> : null}
      <CaseTitle title={heading.title} detail={detail} showBadge={!review} />
      {working ? <WorkingNote /> : null}
      {resultLine(detail)}
      <ClaimText detail={detail} />
      <ComplaintText text={heading.complaint} />
      {working ? <StepSection steps={detail.steps} loading={working} /> : null}
      {review ? <ReviewBlock detail={detail} onDecided={onDecided} /> : null}
      {readOnly && showsDecision(detail.status) ? <WaitingReview detail={detail} /> : null}
      {review || working ? null : <PolicyLinks reasons={detail.policyReasons} claimTypes={claimTypes} />}
      {working ? null : <StepSection steps={detail.steps} loading={false} />}
    </article>
  )
}

function WorkingNote() {
  return (
    <p className="mt-6 flex items-center gap-3 text-ink">
      <span className="spinner" aria-hidden="true" />
      Working on this complaint.
    </p>
  )
}

function StepSection({ steps, loading }: { steps: DisputeDetail['steps']; loading: boolean }) {
  return (
    <section className="mt-8">
      <h2 className="text-sm font-medium text-mute">What the system did</h2>
      <StepList steps={steps} loading={loading} />
    </section>
  )
}

function CaseTitle({ title, detail, showBadge }: { title: string; detail: DisputeDetail; showBadge: boolean }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">{title}</h1>
      {showBadge ? <StatusBadge status={detail.status} outcome={detail.outcome} /> : null}
    </header>
  )
}

function ClaimText({ detail }: { detail: DisputeDetail }) {
  const items = detail.claim?.items ?? []
  if (items.length === 0) return null
  const records = readLineRecords(detail.steps)
  return (
    <section className="mt-8">
      <h2 className="text-sm font-medium text-mute">Claim</h2>
      {items.map((item) => (
        <p key={item.lineId} className="mt-2 text-ink">
          {claimName(records, item.lineId)}: {claimWord(item.claimType)}
        </p>
      ))}
    </section>
  )
}

function claimName(records: { lineId: string; description: string }[], lineId: string): string {
  const line = records.find((entry) => entry.lineId === lineId)
  if (!line) return lineId
  return lineListName(records, line)
}

function ComplaintText({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <section className="mt-8">
      <h2 className="text-sm font-medium text-mute">Comment</h2>
      <p className="mt-2 text-ink">{text}</p>
    </section>
  )
}

function ReviewBlock({ detail, onDecided }: { detail: DisputeDetail; onDecided: (detail: DisputeDetail) => void }) {
  return (
    <section className="mt-8 rounded-2xl bg-warning-tint px-5 py-5">
      <h2 className="text-lg text-ink">Review</h2>
      <p className="mt-1 text-sm text-ink">{REVIEWER_LINE}</p>
      <ReviewSummary detail={detail} />
      {detail.brief ? <BriefNote brief={detail.brief} /> : null}
      <DecisionPanel key={detail.disputeId} detail={detail} onDecided={onDecided} />
    </section>
  )
}

function WaitingReview({ detail }: { detail: DisputeDetail }) {
  return (
    <section className="mt-8">
      <p className="text-ink">Waiting for your decision.</p>
      {detail.brief ? <BriefNote brief={detail.brief} /> : null}
    </section>
  )
}

function ReviewSummary({ detail }: { detail: DisputeDetail }) {
  const records = readLineRecords(detail.steps)
  return (
    <div className="mt-4 text-sm text-ink">
      {records.map((line) => (
        <p key={line.lineId} className="mt-1">
          {lineListName(records, line)}: {line.shipmentRead ? shippingNoteLabel(noteInput(line)) : 'Shipping note not read'}
        </p>
      ))}
      {detail.handoff ? <p className="mt-3">{detail.handoff.reason}</p> : null}
      {detail.handoff ? <p className="mt-1">{handoffLine(records)}</p> : null}
    </div>
  )
}

function resultLine(detail: DisputeDetail) {
  if (detail.status !== RUN_STATUS.COMPLETED && detail.status !== RUN_STATUS.FAILED) return null
  return <p className="mt-6 text-lg text-ink">{endingText(detail)}</p>
}

function endingText(detail: DisputeDetail): string {
  if (detail.outcome === OUTCOME.REFUNDED || detail.outcome === OUTCOME.REPLACED) {
    const amount = detail.amountMinor
    const currency = detail.currency
    if (amount === null || !currency) return 'Refunded.'
    return `Refunded ${formatMinor(amount, currency)}.`
  }
  if (detail.outcome === OUTCOME.DENIED) return 'Denied. No refund was sent.'
  if (detail.outcome === OUTCOME.REJECTED_BY_OPERATOR) return 'Rejected. No refund was sent.'
  return 'The case stopped. No refund was sent.'
}

function noteInput(line: { status: ShipmentStatus; deliveredAt: number | null; damageReported: boolean }) {
  const input = { boxStatus: line.status, deliveredAt: line.deliveredAt, damageReported: line.damageReported }
  return input
}

function claimWord(claimType: string): string {
  if (claimType === CLAIM_TYPE.LOST || claimType === CLAIM_TYPE.DAMAGED || claimType === CLAIM_TYPE.OTHER) {
    return claimLabel(claimType)
  }
  return claimType
}

function handoffLine(records: { description: string }[]): string {
  const shared = records.some((line) => records.filter((entry) => entry.description === line.description).length > 1)
  if (shared && records.length > 1) return 'Two items match. Pick the item to refund, or reject.'
  if (records.length === 1) return 'Approve or reject this complaint.'
  return 'The complaint and the shipping notes need a check. Pick the items, or reject.'
}
