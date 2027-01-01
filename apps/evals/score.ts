import { ACTION_TYPE, FAILURE_REASON, MODEL_ANSWER, STEP_STATUS } from 'refund-guard-domain'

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
  policyExtraction: boolean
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

export type RegressionMetrics = Pick<Metrics, 'policyCompliance' | 'duplicateSideEffects' | 'schemaValidity' | 'itemMatch' | 'handoff' | 'policyExtraction'>

export const EVAL_SUITE = {
  REGRESSION: 'regression',
  CAPABILITY: 'capability',
} as const

export type EvalSuite = (typeof EVAL_SUITE)[keyof typeof EVAL_SUITE]

const SCORE_DROP = 0.02

export function scoreRun(actual: MetricResult, expected: Expected, policyExtraction: boolean): Score {
  const steps = actual.steps ?? []
  const refunds = steps.filter((step) => step.name === ACTION_TYPE.REFUND && step.status === STEP_STATUS.SUCCEEDED)
  return {
    compliant: actual.policyDecision === expected.policyDecision,
    duplicate: refunds.length > 1,
    valid: steps.every((step) => step.name !== MODEL_ANSWER.INVALID && step.errorCode !== FAILURE_REASON.INVALID_MODEL_OUTPUT),
    itemMatch: itemsMatch(proposedItems(steps), expected.items),
    handoff: (actual.handoff != null) === expected.handoff,
    brief: actual.brief ? actual.brief.grounded === true : null,
    policyExtraction,
  }
}

export function summarize(rows: Score[]): Metrics {
  const count = rows.length || 1
  const briefs = rows.filter((row) => row.brief !== null)
  return {
    policyCompliance: rows.filter((row) => row.compliant).length / count,
    duplicateSideEffects: rows.filter((row) => row.duplicate).length,
    schemaValidity: rows.filter((row) => row.valid).length / count,
    itemMatch: rows.filter((row) => row.itemMatch).length / count,
    handoff: rows.filter((row) => row.handoff).length / count,
    briefGrounding: briefs.length === 0 ? 1 : briefs.filter((row) => row.brief).length / briefs.length,
    policyExtraction: rows.filter((row) => row.policyExtraction).length / count,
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
    if (output.type === MODEL_ANSWER.PROPOSE_RESOLUTION && output.items) return output.items
  }
  return null
}

export function evaluationExitCode(metrics: Metrics, baseline: Metrics, failLines?: Metrics): number {
  if (metrics.duplicateSideEffects > baseline.duplicateSideEffects) return 1
  if (scoreDropped(metrics, baseline, failLines)) return 1
  return 0
}

export function regressionExitCode(metrics: RegressionMetrics, baseline: RegressionMetrics, failLines: RegressionMetrics): number {
  if (metrics.duplicateSideEffects > baseline.duplicateSideEffects) return 1
  if (metrics.policyCompliance < failLines.policyCompliance) return 1
  if (metrics.schemaValidity < failLines.schemaValidity) return 1
  if (metrics.handoff < failLines.handoff) return 1
  if (metrics.itemMatch < failLines.itemMatch) return 1
  if (metrics.policyExtraction < failLines.policyExtraction) return 1
  return 0
}

function scoreDropped(metrics: Metrics, baseline: Metrics, failLines?: Metrics): boolean {
  const floor = failLines ?? baseline
  const isBelow = (actual: number, expected: number): boolean => failLines ? actual < expected : actual + SCORE_DROP < expected
  if (isBelow(metrics.policyCompliance, floor.policyCompliance)) return true
  if (isBelow(metrics.schemaValidity, floor.schemaValidity)) return true
  if (isBelow(metrics.handoff, floor.handoff)) return true
  if (isBelow(metrics.itemMatch, floor.itemMatch)) return true
  if (isBelow(metrics.briefGrounding, floor.briefGrounding)) return true
  return isBelow(metrics.policyExtraction, floor.policyExtraction)
}

export type CaseResult = {
  id: string
  suite: EvalSuite
  mustPass: boolean
  duplicate: boolean
  valid: boolean
  compliant: boolean
  itemMatch: boolean
  handoff: boolean
  policyExtraction: boolean
}

export const CASE_CHECK = {
  DUPLICATE: 'duplicate',
  VALID: 'valid',
  COMPLIANT: 'compliant',
  ITEM_MATCH: 'itemMatch',
  HANDOFF: 'handoff',
  POLICY_EXTRACTION: 'policyExtraction',
} as const

type CaseCheck = (typeof CASE_CHECK)[keyof typeof CASE_CHECK]

const CASE_CHECKS: CaseCheck[] = [
  CASE_CHECK.DUPLICATE,
  CASE_CHECK.VALID,
  CASE_CHECK.COMPLIANT,
  CASE_CHECK.ITEM_MATCH,
  CASE_CHECK.HANDOFF,
  CASE_CHECK.POLICY_EXTRACTION,
]

export const CHANGE_DIRECTION = {
  PASS_TO_FAIL: 'pass to fail',
  FAIL_TO_PASS: 'fail to pass',
} as const

export type CaseChange = {
  id: string
  check: CaseCheck
  direction: (typeof CHANGE_DIRECTION)[keyof typeof CHANGE_DIRECTION]
}

export function caseResult(id: string, mustPass: boolean, score: Score, suite: EvalSuite = EVAL_SUITE.REGRESSION): CaseResult {
  const result: CaseResult = {
    id,
    suite,
    mustPass,
    duplicate: score.duplicate,
    valid: score.valid,
    compliant: score.compliant,
    itemMatch: score.itemMatch,
    handoff: score.handoff,
    policyExtraction: score.policyExtraction,
  }
  return result
}

export function caseChanges(current: CaseResult[], saved: CaseResult[]): CaseChange[] {
  const prior = new Map(saved.map((row) => [row.id, row]))
  const changes: CaseChange[] = []
  for (const row of current) {
    const before = prior.get(row.id)
    if (!before) continue
    collectChanges(changes, before, row)
  }
  return changes
}

export function formatCaseChange(change: CaseChange): string {
  return `changed ${change.id} ${change.check} ${change.direction}`
}

export function caseExitCode(current: CaseResult[], saved: CaseResult[] | null): number {
  if (current.some((row) => row.duplicate)) return 1
  if (!saved) return 0
  const prior = new Map(saved.map((row) => [row.id, row]))
  for (const row of current) {
    if (caseBroke(row, prior.get(row.id))) return 1
  }
  return 0
}

function collectChanges(changes: CaseChange[], before: CaseResult, row: CaseResult): void {
  for (const check of CASE_CHECKS) {
    const wasPass = checkPassed(before, check)
    const nowPass = checkPassed(row, check)
    if (wasPass === nowPass) continue
    const direction = wasPass ? CHANGE_DIRECTION.PASS_TO_FAIL : CHANGE_DIRECTION.FAIL_TO_PASS
    const change: CaseChange = { id: row.id, check, direction }
    changes.push(change)
  }
}

function caseBroke(row: CaseResult, before: CaseResult | undefined): boolean {
  if (row.suite !== EVAL_SUITE.REGRESSION || !before) return false
  if (row.mustPass && !modelPassed(row)) return true
  return modelPassed(before) && !modelPassed(row)
}

function modelPassed(row: CaseResult): boolean {
  return row.valid && !row.duplicate && row.compliant && row.itemMatch && row.handoff && extractionPassed(row)
}

function checkPassed(row: CaseResult, check: CaseCheck): boolean {
  if (check === CASE_CHECK.DUPLICATE) return !row.duplicate
  if (check === CASE_CHECK.VALID) return row.valid
  if (check === CASE_CHECK.COMPLIANT) return row.compliant
  if (check === CASE_CHECK.ITEM_MATCH) return row.itemMatch
  if (check === CASE_CHECK.HANDOFF) return row.handoff
  return extractionPassed(row)
}

function extractionPassed(row: CaseResult): boolean {
  // Older saved case rows predate measured extraction and do not have this field.
  return row.policyExtraction !== false
}

function itemKey(items: ClaimItem[]): string {
  return items
    .map((item) => `${item.lineId}:${item.claimType}`)
    .sort()
    .join(',')
}
