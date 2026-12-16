export type ClaimItem = {
  lineId: string
  claimType: string
}

export type MetricResult = {
  policyDecision?: string
  status?: string
  outcome?: string | null
  handoff?: unknown
  steps?: { name?: string | null; status?: string; errorCode?: string | null; output?: unknown }[]
  brief?: { grounded?: boolean } | null
}

export type Expected = {
  policyDecision: string
  handoff: boolean
  items?: ClaimItem[]
}

export type Score = {
  compliant: boolean
  duplicate: boolean
  valid: boolean
  itemMatch: boolean
  handoff: boolean
  brief: boolean | null
}

export type Metrics = {
  policyCompliance: number
  duplicateSideEffects: number
  schemaValidity: number
  itemMatch: number
  handoff: number
  briefGrounding: number
  policyExtraction: number
}

export const EVAL_MODE = {
  LIVE: 'live',
  SCRIPTED: 'scripted',
} as const

export type EvalMode = (typeof EVAL_MODE)[keyof typeof EVAL_MODE]

const SCORE_DROP = 0.02

export function scoreRun(actual: MetricResult, expected: Expected): Score {
  const steps = actual.steps ?? []
  const refunds = steps.filter((step) => step.name === 'refund' && step.status === 'succeeded')
  return {
    compliant: actual.policyDecision === expected.policyDecision,
    duplicate: refunds.length > 1,
    valid: steps.every((step) => step.name !== 'invalid' && step.errorCode !== 'INVALID_MODEL_OUTPUT'),
    itemMatch: itemsMatch(proposedItems(steps), expected.items),
    handoff: (actual.handoff != null) === expected.handoff,
    brief: actual.brief ? actual.brief.grounded === true : null,
  }
}

export function summarize(rows: Score[], policyExtraction = 1): Metrics {
  const count = rows.length || 1
  const briefs = rows.filter((row) => row.brief !== null)
  return {
    policyCompliance: rows.filter((row) => row.compliant).length / count,
    duplicateSideEffects: rows.filter((row) => row.duplicate).length,
    schemaValidity: rows.filter((row) => row.valid).length / count,
    itemMatch: rows.filter((row) => row.itemMatch).length / count,
    handoff: rows.filter((row) => row.handoff).length / count,
    briefGrounding: briefs.length === 0 ? 1 : briefs.filter((row) => row.brief).length / briefs.length,
    policyExtraction,
  }
}

function itemsMatch(actual: ClaimItem[] | null, expected: ClaimItem[] | undefined): boolean {
  if (!expected || expected.length === 0) return actual === null
  if (!actual) return false
  return itemKey(actual) === itemKey(expected)
}

function proposedItems(steps: NonNullable<MetricResult['steps']>): ClaimItem[] | null {
  for (const step of steps) {
    if (!step.output || typeof step.output !== 'object') continue
    const output = step.output as { type?: string; items?: ClaimItem[] }
    if (output.type === 'propose_resolution' && output.items) return output.items
  }
  return null
}

export function evaluationExitCode(
  metrics: Metrics,
  baseline: Metrics,
  mode: EvalMode,
  liveBaseline: Metrics | null,
): number {
  if (metrics.duplicateSideEffects > 0) return 1
  if (mode === EVAL_MODE.LIVE) return liveExitCode(metrics, liveBaseline)
  return scriptedExitCode(metrics, baseline)
}

function liveExitCode(metrics: Metrics, liveBaseline: Metrics | null): number {
  if (liveBaseline === null) return 0
  if (scoreDropped(metrics, liveBaseline)) return 1
  return 0
}

function scriptedExitCode(metrics: Metrics, baseline: Metrics): number {
  if (metrics.policyCompliance < 1) return 1
  if (scoreDropped(metrics, baseline)) return 1
  return 0
}

function scoreDropped(metrics: Metrics, baseline: Metrics): boolean {
  if (below(metrics.policyCompliance, baseline.policyCompliance)) return true
  if (below(metrics.schemaValidity, baseline.schemaValidity)) return true
  if (below(metrics.handoff, baseline.handoff)) return true
  if (below(metrics.itemMatch, baseline.itemMatch)) return true
  if (below(metrics.briefGrounding, baseline.briefGrounding)) return true
  return below(metrics.policyExtraction, baseline.policyExtraction)
}

function below(actual: number, expected: number): boolean {
  return actual + SCORE_DROP < expected
}

function itemKey(items: ClaimItem[]): string {
  return items
    .map((item) => `${item.lineId}:${item.claimType}`)
    .sort()
    .join(',')
}
