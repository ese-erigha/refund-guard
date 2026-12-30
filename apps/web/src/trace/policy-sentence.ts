import { CLAIM_TYPE, POLICY_REASON, type ClaimType, type PolicyReason } from 'refund-guard-domain'

export type PolicyLink = {
  text: string
  page: number
}

const PAGE = 1

const POLICY_WHY = {
  LIMIT: 'A refund over $100.00 waits for a person.',
  WINDOW: 'A high-risk claim more than 14 days after delivery, with no carrier problem, is denied.',
  EVIDENCE_LOST: 'A lost claim needs a lost box or a carrier exception.',
  EVIDENCE_DAMAGED: 'A damaged claim needs a damage report on the box.',
  EVIDENCE_OTHER: 'This claim type has no proof the rules accept.',
} as const

export function policyLinks(reasons: PolicyReason[], claimTypes: ClaimType[]): PolicyLink[] {
  const links: PolicyLink[] = []
  for (const reason of reasons) {
    for (const item of linksFor(reason, claimTypes)) links.push(item)
  }
  return links
}

function linksFor(reason: PolicyReason, claimTypes: ClaimType[]): PolicyLink[] {
  if (reason === POLICY_REASON.AMOUNT_OVER_LIMIT) return [link(POLICY_WHY.LIMIT)]
  if (reason === POLICY_REASON.HIGH_RISK_STALE_CLAIM) return [link(POLICY_WHY.WINDOW)]
  if (reason === POLICY_REASON.EVIDENCE_AND_LOW_RISK) return evidenceLinks(claimTypes)
  if (reason === POLICY_REASON.AGENT_REQUESTED_HUMAN) return [link('A person must choose the items.')]
  if (reason === POLICY_REASON.HIGH_RISK) return [link('The customer is high risk, so a person must decide.')]
  if (reason === POLICY_REASON.MEDIUM_RISK) return [link('The customer is medium risk, so a person must decide.')]
  if (reason === POLICY_REASON.NO_EVIDENCE) return [link('The shipping note does not match the complaint.')]
  return []
}

function evidenceLinks(claimTypes: ClaimType[]): PolicyLink[] {
  const links: PolicyLink[] = []
  if (claimTypes.includes(CLAIM_TYPE.DAMAGED)) links.push(link(POLICY_WHY.EVIDENCE_DAMAGED))
  if (claimTypes.includes(CLAIM_TYPE.LOST)) links.push(link(POLICY_WHY.EVIDENCE_LOST))
  if (claimTypes.includes(CLAIM_TYPE.OTHER)) links.push(link(POLICY_WHY.EVIDENCE_OTHER))
  return links
}

function link(text: string): PolicyLink {
  return { text, page: PAGE }
}
