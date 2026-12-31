import { SAVED_REPORT } from '../demo/saved-report.ts'
import { BackLink } from '../ui/back-link.tsx'

const SCORE_ROWS = [
  ['The refund rules were followed', SAVED_REPORT.policyCompliance],
  ['A refund was sent twice', SAVED_REPORT.duplicateSideEffects, true],
  ['The reply had the right shape', SAVED_REPORT.schemaValidity],
  ['The right items were named', SAVED_REPORT.itemMatch],
  ['Unclear complaints went to a person', SAVED_REPORT.handoff],
  ['The review note matched the records', SAVED_REPORT.briefGrounding],
  ['The policy PDF was read correctly', SAVED_REPORT.policyExtraction],
] as const

const SUITE_SCORE_ROWS = [
  ['Policy compliance', 'policyCompliance'],
  ['Duplicate refunds', 'duplicateSideEffects'],
  ['Schema validity', 'schemaValidity'],
  ['Item match', 'itemMatch'],
  ['Handoff', 'handoff'],
  ['Policy extraction', 'policyExtraction'],
] as const

export function EvalScreen() {
  return (
    <section>
      <BackLink href="/" className="mb-6">
        Back to orders
      </BackLink>
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">Scores</h1>
      <p className="mt-2 text-mute">These overall scores come from the saved median baseline. They are not a claim that every dispute passed.</p>
      <ul className="surface-card mt-8 divide-y divide-line">
        {SCORE_ROWS.map(([label, value, isCount]) => (
          <li key={label} className="flex items-center justify-between px-5 py-3 text-sm">
            <span className="text-ink">{label}</span>
            <span className="font-mono text-ink">{scoreLabel(value, isCount)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-8 text-sm text-mute">Regression scores gate pull requests. Capability scores show current gaps and do not block a pull request by themselves.</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <SuiteScores name="Regression" suite={SAVED_REPORT.suites.regression} />
        <SuiteScores name="Capability" suite={SAVED_REPORT.suites.capability} />
      </div>
    </section>
  )
}

function SuiteScores({ name, suite }: { name: string; suite: typeof SAVED_REPORT.suites.regression }) {
  return (
    <section className="surface-card p-5">
      <h2 className="text-lg font-semibold text-ink">{name} suite</h2>
      <p className="mt-1 text-sm text-mute">{suite.cases} disputes</p>
      <ul className="mt-4 divide-y divide-line">
        {SUITE_SCORE_ROWS.map(([label, metric]) => (
          <li key={metric} className="flex items-center justify-between py-3 text-sm">
            <span className="text-ink">{label}</span>
            <span className="font-mono text-ink">{scoreLabel(suite.metrics[metric], metric === 'duplicateSideEffects')}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function scoreLabel(value: number, isCount = false): string {
  if (isCount) return String(value)
  return `${Math.round(value * 100)}%`
}
