import {
  Brief,
  DEMO_AUTO_APPROVE_MAX_MINOR,
  POLICY_CLAUSE_ID,
  RECOMMENDATION,
  STEP_KIND,
  STEP_STATUS,
  citationIsValid,
  type PolicyClause,
} from 'refund-guard-domain'

export type BriefSentence = {
  text: string
  sourceSeqs: number[]
}

export type ReviewerBrief = {
  grounded: boolean
  sentences: BriefSentence[]
  recommendation: string
  recommendationReason: BriefSentence
}

export type BriefSource = {
  seq: number
  kind: string
  name: string | null
  status: string
  refSeq: number | null
  output: unknown
}

const MONEY = /\$\d+\.\d{2}/g
const QUOTED = /"([^"]+)"/g

export function parseBrief(text: string): Omit<ReviewerBrief, 'grounded'> | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
  const result = Brief.safeParse(parsed)
  if (!result.success) return null
  return result.data
}

export function groundingFailure(steps: BriefSource[], brief: Omit<ReviewerBrief, 'grounded'>): string | null {
  const sentences = [...brief.sentences, brief.recommendationReason]
  for (const sentence of sentences) {
    const failure = sentenceFailure(steps, sentence)
    if (failure) return failure
  }
  return null
}

export function templateBrief(lines: string[]): ReviewerBrief {
  const sourceSeqs = [1]
  const sentences = [{ text: 'Plain summary.', sourceSeqs }, ...lines.map((text) => ({ text, sourceSeqs }))]
  return {
    grounded: false,
    sentences,
    recommendation: RECOMMENDATION.UNSURE,
    recommendationReason: { text: 'This summary makes no recommendation.', sourceSeqs },
  }
}

export function briefSources(steps: BriefSource[]): BriefSource[] {
  return steps.filter(isBriefSource)
}

function sentenceFailure(steps: BriefSource[], sentence: BriefSentence): string | null {
  const cited = citedSources(steps, sentence.sourceSeqs)
  if (typeof cited === 'string') return cited
  const amounts = amountsIn(cited)
  for (const amount of sentence.text.match(MONEY) ?? []) {
    if (!amounts.has(amount)) return 'A dollar amount is not in the cited steps.'
    if (amount === formatMinor(DEMO_AUTO_APPROVE_MAX_MINOR) && !citesLimit(cited)) {
      return 'The dollar limit does not cite the limit clause.'
    }
  }
  for (const match of sentence.text.matchAll(QUOTED)) {
    const quoted = match[1] ?? ''
    if (!descriptionsIn(cited).has(quoted)) return 'A quoted line is not in the cited order.'
  }
  return null
}

function citedSources(steps: BriefSource[], seqs: number[]): BriefSource[] | string {
  const cited: BriefSource[] = []
  for (const seq of seqs) {
    const step = steps.find((entry) => entry.seq === seq)
    if (!step) return 'The cited step does not exist.'
    if (!isBriefSource(step)) return 'The cited step is not a source.'
    cited.push(step)
  }
  return cited
}

function isBriefSource(step: BriefSource): boolean {
  if (step.status !== STEP_STATUS.SUCCEEDED) return false
  if (step.kind === STEP_KIND.POLICY) return true
  return step.kind === STEP_KIND.TOOL && step.refSeq !== null
}

function citesLimit(steps: BriefSource[]): boolean {
  return steps.some((step) => {
    if (step.kind !== STEP_KIND.POLICY || !step.output || typeof step.output !== 'object') return false
    const clauses = (step.output as { clauses?: PolicyClause[] }).clauses ?? []
    return clauses.some((clause) => clause.id === POLICY_CLAUSE_ID.LIMIT && citationIsValid(clause.text, clause))
  })
}

function amountsIn(steps: BriefSource[]): Set<string> {
  const amounts = new Set<string>()
  for (const step of steps) collectAmounts(step.output, amounts)
  return amounts
}

function collectAmounts(value: unknown, amounts: Set<string>): void {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const entry of value) collectAmounts(entry, amounts)
    return
  }
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'number' && key.endsWith('Minor')) amounts.add(formatMinor(entry))
    else collectAmounts(entry, amounts)
  }
}

function descriptionsIn(steps: BriefSource[]): Set<string> {
  const descriptions = new Set<string>()
  for (const step of steps) collectDescriptions(step.output, descriptions)
  return descriptions
}

function collectDescriptions(value: unknown, descriptions: Set<string>): void {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const entry of value) collectDescriptions(entry, descriptions)
    return
  }
  const record = value as { description?: unknown }
  if (typeof record.description === 'string') descriptions.add(record.description)
  for (const entry of Object.values(record)) collectDescriptions(entry, descriptions)
}

function formatMinor(minor: number): string {
  return `$${(minor / 100).toFixed(2)}`
}
