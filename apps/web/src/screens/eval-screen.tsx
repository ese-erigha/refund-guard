import { SAVED_REPORT } from '../demo/saved-report.ts'
import { BackLink } from '../ui/back-link.tsx'

const SCORE_ROWS = [
  ['The refund rules were followed', SAVED_REPORT.policyCompliance],
  ['A refund was sent twice', SAVED_REPORT.duplicateSideEffects],
  ['The reply had the right shape', SAVED_REPORT.schemaValidity],
  ['The right items were named', SAVED_REPORT.itemMatch],
  ['Unclear complaints went to a person', SAVED_REPORT.handoff],
  ['The review note matched the records', SAVED_REPORT.briefGrounding],
  ['The policy PDF was read correctly', SAVED_REPORT.policyExtraction],
] as const

export function EvalScreen() {
  return (
    <section>
      <BackLink href="/" className="mb-6">
        Back to orders
      </BackLink>
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">Scores</h1>
      <p className="mt-2 text-mute">These scores are from the last saved API run. They are not a claim that every dispute passed.</p>
      <ul className="surface-card mt-8 divide-y divide-line">
        {SCORE_ROWS.map(([label, value]) => (
          <li key={label} className="flex items-center justify-between px-5 py-3 text-sm">
            <span className="text-ink">{label}</span>
            <span className="font-mono text-ink">{scoreLabel(value)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function scoreLabel(value: number): string {
  return `${Math.round(value * 100)}%`
}
