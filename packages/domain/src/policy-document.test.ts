import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEMO_AUTO_APPROVE_MAX_MINOR, DEMO_STALE_DELIVERY_DAYS } from './constants.ts'
import {
  POLICY_PROSE,
  POLICY_SENTENCE,
  citationIsValid,
  clausesForDecision,
  confirmExtraction,
  extractPolicy,
  readPolicyText,
  renderPolicyPdf,
} from './policy-document.ts'
import { POLICY_CLAUSE_ID, POLICY_DECISION, POLICY_STATUS } from './sets.ts'

describe('policy document', () => {
  it('when the prose is rendered, then the text layer contains each sentence', () => {
    const text = readPolicyText(renderPolicyPdf(POLICY_PROSE))
    assert.equal(text.includes(POLICY_SENTENCE.LIMIT), true)
    assert.equal(text.includes(POLICY_SENTENCE.WINDOW), true)
    assert.equal(text.includes(POLICY_SENTENCE.EVIDENCE_LOST), true)
    assert.equal(text.includes(POLICY_SENTENCE.EVIDENCE_DAMAGED), true)
    assert.equal(text.includes(POLICY_SENTENCE.EVIDENCE_OTHER), true)
  })

  it('when the extractor reads the demo text, then it returns the demo limit and window', () => {
    const extracted = extractPolicy(readPolicyText(renderPolicyPdf(POLICY_PROSE)))
    assert.equal(extracted.status, POLICY_STATUS.CONFIRMED)
    if (extracted.status !== POLICY_STATUS.CONFIRMED) return
    assert.equal(extracted.policy.autoApproveMaxMinor, DEMO_AUTO_APPROVE_MAX_MINOR)
    assert.equal(extracted.policy.staleDeliveryDays, DEMO_STALE_DELIVERY_DAYS)
  })

  it('when the text omits the dollar limit, then the extraction needs review', () => {
    const text = POLICY_PROSE.replace(POLICY_SENTENCE.LIMIT, 'The shop reviews every claim.')
    const extracted = extractPolicy(text)
    assert.equal(extracted.status, POLICY_STATUS.NEEDS_REVIEW)
    if (extracted.status !== POLICY_STATUS.NEEDS_REVIEW) return
    assert.equal('policy' in extracted, false)
  })

  it('when the live numbers differ, then the extraction needs review', () => {
    const scripted = extractPolicy(POLICY_PROSE)
    const live = extractPolicy(POLICY_PROSE.replace('$100.00', '$50.00'))
    const confirmed = confirmExtraction(scripted, live)
    assert.equal(confirmed.status, POLICY_STATUS.NEEDS_REVIEW)
  })

  it('when the live evidence clauses differ, then the extraction needs review', () => {
    const scripted = extractPolicy(POLICY_PROSE)
    const live = extractPolicy(POLICY_PROSE.replace(POLICY_SENTENCE.EVIDENCE_LOST, 'A lost item has evidence when the carrier logged an exception.'))
    const confirmed = confirmExtraction(scripted, live)
    assert.equal(confirmed.status, POLICY_STATUS.NEEDS_REVIEW)
  })

  it('when the decision approves, then the citations include the limit and the evidence clauses', () => {
    const extracted = extractPolicy(POLICY_PROSE)
    assert.equal(extracted.status, POLICY_STATUS.CONFIRMED)
    if (extracted.status !== POLICY_STATUS.CONFIRMED) return
    const ids = clausesForDecision(extracted.policy, POLICY_DECISION.AUTO_APPROVE).map((clause) => clause.id)
    assert.equal(ids.includes(POLICY_CLAUSE_ID.LIMIT), true)
    assert.equal(ids.includes(POLICY_CLAUSE_ID.EVIDENCE_DAMAGED), true)
  })

  it('when the page text does not contain the clause, then the citation is rejected', () => {
    const extracted = extractPolicy(POLICY_PROSE)
    assert.equal(extracted.status, POLICY_STATUS.CONFIRMED)
    if (extracted.status !== POLICY_STATUS.CONFIRMED) return
    const clause = extracted.policy.clauses[0]
    assert.ok(clause)
    assert.equal(citationIsValid('A page with no policy sentence.', clause), false)
  })
})
