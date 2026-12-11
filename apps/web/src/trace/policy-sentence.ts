import { CLAIM_TYPE, POLICY_REASON, POLICY_SENTENCE, type ClaimType, type PolicyReason } from 'refund-guard-domain'

export type PolicyLink = {
  text: string
  page: number
}

const PAGE = 1

export function policyLinks(reasons: PolicyReason[], claimTypes: ClaimType[]): PolicyLink[] {
  const links: PolicyLink[] = []
  for (const reason of reasons) {
    for (const link of linksFor(reason, claimTypes)) links.push(link)
  }
  return links
}

function linksFor(reason: PolicyReason, claimTypes: ClaimType[]): PolicyLink[] {
  if (reason === POLICY_REASON.AMOUNT_OVER_LIMIT) return [link(POLICY_SENTENCE.LIMIT)]
  if (reason === POLICY_REASON.HIGH_RISK_STALE_CLAIM) return [link(POLICY_SENTENCE.WINDOW)]
  if (reason === POLICY_REASON.EVIDENCE_AND_LOW_RISK) return evidenceLinks(claimTypes)
  return []
}

function evidenceLinks(claimTypes: ClaimType[]): PolicyLink[] {
  const links: PolicyLink[] = []
  if (claimTypes.includes(CLAIM_TYPE.DAMAGED)) links.push(link(POLICY_SENTENCE.EVIDENCE_DAMAGED))
  if (claimTypes.includes(CLAIM_TYPE.LOST)) links.push(link(POLICY_SENTENCE.EVIDENCE_LOST))
  if (claimTypes.includes(CLAIM_TYPE.OTHER)) links.push(link(POLICY_SENTENCE.EVIDENCE_OTHER))
  return links
}

function link(text: string): PolicyLink {
  return { text, page: PAGE }
}
