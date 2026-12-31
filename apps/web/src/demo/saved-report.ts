import baseline from '../../../evals/baseline.json' with { type: 'json' }

export type SavedReport = {
  policyCompliance: number
  duplicateSideEffects: number
  schemaValidity: number
  itemMatch: number
  handoff: number
  briefGrounding: number
  policyExtraction: number
  suites: {
    regression: SavedSuite
    capability: SavedSuite
  }
}

type SavedSuite = {
  cases: number
  metrics: Pick<SavedReport, 'policyCompliance' | 'duplicateSideEffects' | 'schemaValidity' | 'itemMatch' | 'handoff' | 'policyExtraction'>
}

export const SAVED_REPORT: SavedReport = {
  policyCompliance: baseline.metrics.policyCompliance,
  duplicateSideEffects: baseline.metrics.duplicateSideEffects,
  schemaValidity: baseline.metrics.schemaValidity,
  itemMatch: baseline.metrics.itemMatch,
  handoff: baseline.metrics.handoff,
  briefGrounding: baseline.metrics.briefGrounding,
  policyExtraction: baseline.metrics.policyExtraction,
  suites: baseline.suites,
}
