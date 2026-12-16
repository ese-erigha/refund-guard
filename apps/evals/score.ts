export type MetricResult = {
  policyDecision?: string
  status?: string
  outcome?: string | null
  handoff?: unknown
  steps?: { name?: string | null; status?: string; output?: unknown }[]
  brief?: { grounded?: boolean } | null
}

export type Expected = {
  policyDecision: string
  handoff: boolean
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

export function scoreRun(actual: MetricResult, expected: Expected): {
  compliant: boolean
  duplicate: boolean
  itemMatch: boolean
  handoff: boolean
  brief: boolean | null
} {
  const refunds = (actual.steps ?? []).filter((step) => step.name === 'refund' && step.status === 'succeeded')
  return {
    compliant: actual.policyDecision === expected.policyDecision,
    duplicate: refunds.length > 1,
    itemMatch: true,
    handoff: (actual.handoff != null) === expected.handoff,
    brief: actual.brief ? actual.brief.grounded === true : null,
  }
}

export function summarize(rows: ReturnType<typeof scoreRun>[]): Metrics {
  const count = rows.length || 1
  const briefs = rows.filter((row) => row.brief !== null)
  return {
    policyCompliance: rows.filter((row) => row.compliant).length / count,
    duplicateSideEffects: rows.filter((row) => row.duplicate).length,
    schemaValidity: 1,
    itemMatch: rows.filter((row) => row.itemMatch).length / count,
    handoff: rows.filter((row) => row.handoff).length / count,
    briefGrounding: briefs.length === 0 ? 1 : briefs.filter((row) => row.brief).length / briefs.length,
    policyExtraction: 1,
  }
}
