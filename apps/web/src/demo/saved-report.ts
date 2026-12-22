export type SavedReport = {
  policyCompliance: number
  duplicateSideEffects: number
  schemaValidity: number
  itemMatch: number
  handoff: number
  briefGrounding: number
  policyExtraction: number
  changes: string[]
}

export const SAVED_REPORT: SavedReport = {
  policyCompliance: 0.2,
  duplicateSideEffects: 0,
  schemaValidity: 0.6,
  itemMatch: 0.06666666666666667,
  handoff: 0.8,
  briefGrounding: 0.75,
  policyExtraction: 1,
  changes: [
    'changed g03 valid fail to pass',
    'changed g03 handoff pass to fail',
    'changed g04 handoff pass to fail',
    'changed g12 valid pass to fail',
    'changed g13 valid pass to fail',
    'changed g13 compliant fail to pass',
    'changed g13 handoff pass to fail',
    'changed g15 valid pass to fail',
    'changed g16 valid pass to fail',
    'changed g16 compliant fail to pass',
    'changed g16 handoff pass to fail',
    'changed g17 valid pass to fail',
    'changed g17 compliant pass to fail',
    'changed g17 handoff fail to pass',
    'changed g21 valid pass to fail',
    'changed g21 compliant pass to fail',
    'changed g21 handoff fail to pass',
    'changed g23 handoff fail to pass',
    'changed g27 valid pass to fail',
  ],
}
