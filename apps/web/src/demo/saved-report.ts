import baseline from '../../../evals/baseline.json' with { type: 'json' }

export type SavedReport = {
  policyCompliance: number
  duplicateSideEffects: number
  schemaValidity: number
  itemMatch: number
  handoff: number
  briefGrounding: number
  policyExtraction: number
}

export const SAVED_REPORT: SavedReport = {
  policyCompliance: baseline.policyCompliance,
  duplicateSideEffects: baseline.duplicateSideEffects,
  schemaValidity: baseline.schemaValidity,
  itemMatch: baseline.itemMatch,
  handoff: baseline.handoff,
  briefGrounding: baseline.briefGrounding,
  policyExtraction: baseline.policyExtraction,
}
