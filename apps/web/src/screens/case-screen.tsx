import { OUTCOME, RUN_STATUS } from 'refund-guard-domain'

import { REVIEWER_LINE, showsDecision } from '../approval/decision-state.ts'
import { DecisionPanel } from '../approval/decision-panel.tsx'
import { formatMinor } from '../catalog/money.ts'
import { BudgetBanner } from '../demo/budget-banner.tsx'
import type { DisputeDetail } from '../services/api/dispute-types.ts'
import { BriefNote } from '../trace/brief-note.tsx'
import { MatchedList } from '../trace/matched-list.tsx'
import { PolicyLinks } from '../trace/policy-links.tsx'
import { readMatchedItems } from '../trace/read-trace.ts'
import { StepList } from '../trace/step-list.tsx'
import { EmptyState } from '../ui/empty-state.tsx'
import { ListSkeleton } from '../ui/skeleton.tsx'
import { StatusBadge } from '../ui/status-badge.tsx'
import { useCase } from './use-case.ts'

export function CaseScreen({ disputeId }: { disputeId: string }) {
  const state = useCase(disputeId)
  if (state.phase === 'loading') return <ListSkeleton />
  if (state.phase === 'missing') return <EmptyState title="This case was not found." />
  if (state.phase === 'error') return <EmptyState title={state.message} />
  return <CaseBody detail={state.detail} onDecided={state.applyDetail} />
}

function CaseBody({ detail, onDecided }: { detail: DisputeDetail; onDecided: (detail: DisputeDetail) => void }) {
  const waiting = showsDecision(detail.status)
  const working = detail.status === RUN_STATUS.PENDING || detail.status === RUN_STATUS.RUNNING
  const claimTypes = readMatchedItems(detail.steps).map((item) => item.claimType)
  return (
    <article>
      {detail.budgetFallback ? <BudgetBanner /> : null}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-mono text-2xl text-ink">{detail.disputeId}</h1>
        <StatusBadge status={detail.status} outcome={detail.outcome} />
      </header>
      <p className="mt-2 text-sm text-mute">Version {detail.version}</p>
      {detail.amountMinor !== null && detail.currency !== null ? (
        <p className="mt-4 font-mono text-3xl text-ink">{formatMinor(detail.amountMinor, detail.currency)}</p>
      ) : null}
      {waiting && detail.brief ? <BriefNote brief={detail.brief} /> : null}
      <StepList steps={detail.steps} loading={working} />
      <MatchedList detail={detail} />
      <PolicyLinks reasons={detail.policyReasons} claimTypes={claimTypes} />
      {ending(detail)}
      {waiting ? <p className="mt-8 text-lg text-ink">{REVIEWER_LINE}</p> : null}
      {waiting ? <DecisionPanel key={detail.disputeId} detail={detail} onDecided={onDecided} /> : null}
    </article>
  )
}

function ending(detail: DisputeDetail) {
  if (detail.status !== RUN_STATUS.COMPLETED && detail.status !== RUN_STATUS.FAILED) return null
  if (detail.outcome === OUTCOME.REFUNDED || detail.outcome === OUTCOME.REPLACED) {
    const amount = detail.amountMinor
    const currency = detail.currency
    const paid = amount !== null && currency !== null ? formatMinor(amount, currency) : ''
    return <p className="mt-6 text-lg text-ink">Refunded {paid}.</p>
  }
  if (detail.outcome === OUTCOME.DENIED) return <p className="mt-6 text-lg text-ink">Denied.</p>
  if (detail.outcome === OUTCOME.REJECTED_BY_OPERATOR) return <p className="mt-6 text-lg text-ink">Rejected.</p>
  return <p className="mt-6 text-lg text-ink">Failed.</p>
}
