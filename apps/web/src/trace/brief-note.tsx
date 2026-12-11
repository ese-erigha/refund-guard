import { RECOMMENDATION, type Recommendation } from 'refund-guard-domain'

import { briefLabel } from '../approval/decision-state.ts'
import type { DisputeBrief } from '../services/api/dispute-types.ts'

export function BriefNote({ brief }: { brief: DisputeBrief }) {
  const label = briefLabel(brief.grounded)
  const reason = brief.recommendationReason.text
  const repeated = brief.sentences.some((sentence) => sentence.text === reason)
  return (
    <section className="surface-card mt-6 px-5 py-4">
      {label ? <p className="mb-2 text-sm font-medium text-warning">{label}</p> : null}
      {brief.sentences.map((sentence) => {
        const seq = sentence.sourceSeqs[0]
        return (
          <p key={sentence.text} className="text-sm text-ink">
            {seq === undefined ? sentence.text : <a href={`#step-${seq}`}>{sentence.text}</a>}
          </p>
        )
      })}
      {repeated ? null : (
        <p className="mt-2 text-sm text-mute">
          Recommendation: {recommendationLabel(brief.recommendation)}. {reason}
        </p>
      )}
    </section>
  )
}

function recommendationLabel(value: Recommendation): string {
  if (value === RECOMMENDATION.APPROVE) return 'Approve'
  if (value === RECOMMENDATION.REJECT) return 'Reject'
  return 'Unsure'
}
