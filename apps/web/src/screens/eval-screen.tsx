import { SAVED_REPORT } from '../demo/saved-report.ts'
import { BackLink } from '../ui/back-link.tsx'

const SCORE_ROWS = [
  ['Policy compliance', SAVED_REPORT.policyCompliance],
  ['Duplicate refunds', SAVED_REPORT.duplicateSideEffects],
  ['Schema validity', SAVED_REPORT.schemaValidity],
  ['Item match', SAVED_REPORT.itemMatch],
  ['Handoff', SAVED_REPORT.handoff],
  ['Brief grounding', SAVED_REPORT.briefGrounding],
  ['Policy extraction', SAVED_REPORT.policyExtraction],
] as const

export function EvalScreen() {
  return (
    <section>
      <BackLink href="/" className="mb-6">
        Back to orders
      </BackLink>
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">Scores</h1>
      <p className="mt-2 text-mute">These are the saved API scores. They are not a claim that every dispute passed.</p>
      <ul className="surface-card mt-8 divide-y divide-line">
        {SCORE_ROWS.map(([label, value]) => (
          <li key={label} className="flex items-center justify-between px-5 py-3 text-sm">
            <span className="text-ink">{label}</span>
            <span className="font-mono text-ink">{value}</span>
          </li>
        ))}
      </ul>
      <h2 className="mt-8 text-sm font-medium text-mute">Disputes that changed</h2>
      <ul className="mt-3 space-y-2">
        {SAVED_REPORT.changes.map((line) => (
          <li key={line} className="font-mono text-xs text-ink">
            {line}
          </li>
        ))}
      </ul>
    </section>
  )
}
