import { OUTCOME, RUN_STATUS } from 'refund-guard-domain'

import { REVIEWER_LINE, showsDecision } from '../approval/decision-state.ts'
import { DecisionPanel } from '../approval/decision-panel.tsx'
import { formatMinor } from '../catalog/money.ts'
import { BudgetBanner } from '../demo/budget-banner.tsx'
import type { DisputeDetail } from '../services/api/dispute-types.ts'
import { BriefNote } from '../trace/brief-note.tsx'
import { MatchedList } from '../trace/matched-list.tsx'
import { PolicyLinks } from '../trace/policy-links.tsx'
import { readCaseHeading, readMatchedItems } from '../trace/read-trace.ts'
import { StepList } from '../trace/step-list.tsx'
import { BackLink } from '../ui/back-link.tsx'
import { EmptyState } from '../ui/empty-state.tsx'
import { ListSkeleton } from '../ui/skeleton.tsx'
import { PageGuide } from '../ui/page-guide.tsx'
import { StatusBadge } from '../ui/status-badge.tsx'
import { useCase } from './use-case.ts'

export function CaseScreen({ disputeId }: { disputeId: string }) {
  const state = useCase(disputeId)
  return (
    <section>
      <BackLink href="/" className="mb-6">
        Back to orders
      </BackLink>
      {state.phase === 'loading' ? <ListSkeleton /> : null}
      {state.phase === 'missing' ? <EmptyState title="This case was not found." /> : null}
      {state.phase === 'error' ? <EmptyState title={state.message} /> : null}
      {state.phase === 'ready' ? <CaseBody detail={state.detail} onDecided={state.applyDetail} /> : null}
    </section>
  )
}

const CASE_GUIDE =
  'The complaint is what the customer wrote. The shipping note is what the delivery company recorded about the box.'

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
  const heading = readCaseHeading(detail.steps, detail.disputeId)
  return (
    <article>
      <PageGuide page="case-note" text={CASE_GUIDE} />
      {detail.budgetFallback ? <BudgetBanner /> : null}
      <CaseTitle title={heading.title} detail={detail} showBadge={!review} />
      {resultLine(detail)}
      <ComplaintText text={heading.complaint} />
      <MatchedList detail={detail} />
      <PolicyLinks reasons={detail.policyReasons} claimTypes={claimTypes} />
      {readOnly && showsDecision(detail.status) ? <p className="mt-6 text-ink">Waiting for a person.</p> : null}
      {review ? <ReviewBlock detail={detail} onDecided={onDecided} /> : null}
      <section className="mt-8">
        <h2 className="text-sm font-medium text-mute">What the system did</h2>
        <StepList steps={detail.steps} loading={working} />
      </section>
    </article>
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

function ComplaintText({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <section className="mt-8">
      <h2 className="text-sm font-medium text-mute">Complaint</h2>
      <p className="mt-2 text-ink">{text}</p>
    </section>
  )
}

function ReviewBlock({ detail, onDecided }: { detail: DisputeDetail; onDecided: (detail: DisputeDetail) => void }) {
  return (
    <section className="mt-8 rounded-2xl bg-warning-tint px-5 py-5">
      <h2 className="text-lg text-ink">Review</h2>
      <p className="mt-1 text-sm text-ink">{REVIEWER_LINE}</p>
      {detail.brief ? <BriefNote brief={detail.brief} /> : null}
      <DecisionPanel key={detail.disputeId} detail={detail} onDecided={onDecided} />
    </section>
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
  if (detail.outcome === OUTCOME.DENIED) return 'Denied.'
  if (detail.outcome === OUTCOME.REJECTED_BY_OPERATOR) return 'Rejected.'
  return 'Failed.'
}
