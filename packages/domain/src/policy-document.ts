import { DEMO_AUTO_APPROVE_MAX_MINOR, DEMO_STALE_DELIVERY_DAYS, POLICY_CURRENCY } from './constants.ts'
import { POLICY_CLAUSE_ID, POLICY_DECISION, POLICY_STATUS, type PolicyDecision } from './sets.ts'

export const POLICY_SENTENCE = {
  LIMIT: 'The automatic approval limit is $100.00.',
  WINDOW: 'A high-risk claim is stale when delivery was more than 14 days ago.',
  EVIDENCE_LOST: 'A lost item has evidence when the box status is lost or the carrier logged an exception.',
  EVIDENCE_DAMAGED: 'A damaged item has evidence when the box has a damage report.',
  EVIDENCE_OTHER: 'An other item never has evidence.',
} as const

export const POLICY_PROSE = [
  POLICY_SENTENCE.LIMIT,
  POLICY_SENTENCE.WINDOW,
  POLICY_SENTENCE.EVIDENCE_LOST,
  POLICY_SENTENCE.EVIDENCE_DAMAGED,
  POLICY_SENTENCE.EVIDENCE_OTHER,
].join('\n')

export type PolicyClause = { id: string; page: number; text: string }

export type ExtractedPolicy = {
  currency: typeof POLICY_CURRENCY
  autoApproveMaxMinor: number
  staleDeliveryDays: number
  clauses: PolicyClause[]
}

export type PolicyExtraction =
  | { status: typeof POLICY_STATUS.CONFIRMED; policy: ExtractedPolicy }
  | { status: typeof POLICY_STATUS.NEEDS_REVIEW; reason: string }

const PDF_PAGE = 1

export function renderPolicyPdf(prose: string): Uint8Array {
  const lines = prose.split('\n')
  const commands = lines
    .map((line, index) => {
      const y = 720 - index * 18
      return `BT /F1 12 Tf 72 ${y} Td (${escapePdfText(line)}) Tj ET`
    })
    .join('\n')
  return encodePdf(commands)
}

export function readPolicyText(bytes: Uint8Array): string {
  const source = new TextDecoder().decode(bytes)
  const parts: string[] = []
  const pattern = /\((?:\\.|[^\\)])*\) Tj/g
  for (const match of source.matchAll(pattern)) {
    const raw = match[0]
    const close = raw.lastIndexOf(')')
    parts.push(unescapePdfText(raw.slice(1, close)))
  }
  return parts.join('\n')
}

export function extractPolicy(text: string): PolicyExtraction {
  const limits = [...text.matchAll(/The automatic approval limit is \$(\d+)\.(\d{2})\./g)]
  const windows = [...text.matchAll(/more than (\d+) days/g)]
  if (limits.length !== 1) return { status: POLICY_STATUS.NEEDS_REVIEW, reason: 'The dollar limit is missing or repeated.' }
  if (windows.length !== 1) return { status: POLICY_STATUS.NEEDS_REVIEW, reason: 'The delivery window is missing or repeated.' }
  const limitMatch = limits[0]
  const windowMatch = windows[0]
  if (limitMatch === undefined || windowMatch === undefined) {
    return { status: POLICY_STATUS.NEEDS_REVIEW, reason: 'The dollar limit is missing or repeated.' }
  }
  const dollars = limitMatch[1]
  const cents = limitMatch[2]
  const days = windowMatch[1]
  if (dollars === undefined || cents === undefined || days === undefined) {
    return { status: POLICY_STATUS.NEEDS_REVIEW, reason: 'The dollar limit is missing or repeated.' }
  }
  const clauses = clausesIn(text)
  if (clauses === null) return { status: POLICY_STATUS.NEEDS_REVIEW, reason: 'An evidence sentence is missing.' }
  return {
    status: POLICY_STATUS.CONFIRMED,
    policy: {
      currency: POLICY_CURRENCY,
      autoApproveMaxMinor: Number(dollars) * 100 + Number(cents),
      staleDeliveryDays: Number(days),
      clauses,
    },
  }
}

export function confirmExtraction(scripted: PolicyExtraction, live: PolicyExtraction): PolicyExtraction {
  if (scripted.status !== POLICY_STATUS.CONFIRMED || live.status !== POLICY_STATUS.CONFIRMED) {
    return { status: POLICY_STATUS.NEEDS_REVIEW, reason: 'The live extraction does not match the scripted extraction.' }
  }
  if (scripted.policy.autoApproveMaxMinor !== live.policy.autoApproveMaxMinor) {
    return { status: POLICY_STATUS.NEEDS_REVIEW, reason: 'The live extraction does not match the scripted extraction.' }
  }
  if (scripted.policy.staleDeliveryDays !== live.policy.staleDeliveryDays) {
    return { status: POLICY_STATUS.NEEDS_REVIEW, reason: 'The live extraction does not match the scripted extraction.' }
  }
  if (scripted.policy.currency !== live.policy.currency || scripted.policy.clauses.length !== live.policy.clauses.length) {
    return { status: POLICY_STATUS.NEEDS_REVIEW, reason: 'The live extraction does not match the scripted extraction.' }
  }
  for (const [index, clause] of scripted.policy.clauses.entries()) {
    const liveClause = live.policy.clauses[index]
    if (!liveClause || clause.id !== liveClause.id || clause.page !== liveClause.page || clause.text !== liveClause.text) {
      return { status: POLICY_STATUS.NEEDS_REVIEW, reason: 'The live extraction does not match the scripted extraction.' }
    }
  }
  return scripted
}

export function clausesForDecision(policy: ExtractedPolicy, decision: PolicyDecision): PolicyClause[] {
  if (decision !== POLICY_DECISION.AUTO_APPROVE) return []
  return policy.clauses.filter(
    (clause) => clause.id === POLICY_CLAUSE_ID.LIMIT || clause.id === POLICY_CLAUSE_ID.EVIDENCE_LOST || clause.id === POLICY_CLAUSE_ID.EVIDENCE_DAMAGED || clause.id === POLICY_CLAUSE_ID.EVIDENCE_OTHER,
  )
}

export function citationIsValid(pageText: string, clause: PolicyClause): boolean {
  return pageText.includes(clause.text)
}

function clausesIn(text: string): PolicyClause[] | null {
  const pairs = [
    [POLICY_CLAUSE_ID.LIMIT, POLICY_SENTENCE.LIMIT],
    [POLICY_CLAUSE_ID.WINDOW, POLICY_SENTENCE.WINDOW],
    [POLICY_CLAUSE_ID.EVIDENCE_LOST, POLICY_SENTENCE.EVIDENCE_LOST],
    [POLICY_CLAUSE_ID.EVIDENCE_DAMAGED, POLICY_SENTENCE.EVIDENCE_DAMAGED],
    [POLICY_CLAUSE_ID.EVIDENCE_OTHER, POLICY_SENTENCE.EVIDENCE_OTHER],
  ] as const
  const clauses: PolicyClause[] = []
  for (const [id, sentence] of pairs) {
    if (!text.includes(sentence)) return null
    const clause = { id, page: PDF_PAGE, text: sentence }
    clauses.push(clause)
  }
  return clauses
}

function escapePdfText(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)')
}

function unescapePdfText(value: string): string {
  return value.replaceAll('\\(', '(').replaceAll('\\)', ')').replaceAll('\\\\', '\\')
}

function encodePdf(content: string): Uint8Array {
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${content.length} >> stream\n${content}\nendstream\nendobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ]
  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  for (const object of objects) {
    offsets.push(body.length)
    body += object
  }
  const xrefAt = body.length
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) {
    xref += `${String(offset).padStart(10, '0')} 00000 n \n`
  }
  const trailer = `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`
  return new TextEncoder().encode(body + xref + trailer)
}

export const DEMO_POLICY_LIMIT_MINOR = DEMO_AUTO_APPROVE_MAX_MINOR
export const DEMO_POLICY_WINDOW_DAYS = DEMO_STALE_DELIVERY_DAYS
