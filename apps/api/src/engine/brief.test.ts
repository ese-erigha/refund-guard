import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { POLICY_CLAUSE_ID, POLICY_SENTENCE, RECOMMENDATION, STEP_KIND, STEP_STATUS } from 'refund-guard-domain'
import { groundingFailure, templateBrief, type BriefSource } from './brief.ts'

const limitClause = { id: POLICY_CLAUSE_ID.LIMIT, page: 1, text: POLICY_SENTENCE.LIMIT }

function source(seq: number, kind: string, output: unknown, status: string = STEP_STATUS.SUCCEEDED, refSeq: number | null = null): BriefSource {
  return { seq, kind, name: kind, status, refSeq, output }
}

const order = source(4, STEP_KIND.TOOL, { lines: [{ description: 'Desk lamp', unitPriceMinor: 45_000 }] }, STEP_STATUS.SUCCEEDED, 3)
const policy = source(6, STEP_KIND.POLICY, { autoApproveMaxMinor: 10_000, clauses: [limitClause] })
const failed = source(8, STEP_KIND.TOOL, { unitPriceMinor: 1_500 }, STEP_STATUS.FAILED, 7)

function brief(text: string, sourceSeqs: number[]) {
  return {
    sentences: [{ text, sourceSeqs }],
    recommendation: RECOMMENDATION.UNSURE,
    recommendationReason: { text, sourceSeqs },
  }
}

describe('reviewer brief', () => {
  it('when a brief cites a missing step, then the check rejects it', () => {
    const failure = groundingFailure([order], brief('The lamp costs $450.00.', [99]))
    assert.equal(failure, 'The cited step does not exist.')
  })

  it('when a brief cites a failed step, then the check rejects it', () => {
    const failure = groundingFailure([failed], brief('The mug costs $15.00.', [8]))
    assert.equal(failure, 'The cited step is not a source.')
  })

  it('when a brief states a dollar amount that the cited steps do not hold, then the check rejects it', () => {
    const failure = groundingFailure([order], brief('The lamp costs $12.34.', [4]))
    assert.equal(failure, 'A dollar amount is not in the cited steps.')
  })

  it('when a brief states the dollar limit and cites the limit clause, then the check accepts it', () => {
    const failure = groundingFailure([policy], brief('The limit is $100.00.', [6]))
    assert.equal(failure, null)
  })

  it('when a brief quotes a line the cited order does not contain, then the check rejects it', () => {
    const failure = groundingFailure([order], brief('The "Missing bowl" costs $450.00.', [4]))
    assert.equal(failure, 'A quoted line is not in the cited order.')
  })

  it('when a brief states the dollar limit without the limit clause, then the check rejects it', () => {
    const priced = source(6, STEP_KIND.POLICY, { autoApproveMaxMinor: 10_000, clauses: [] })
    const failure = groundingFailure([priced], brief('The limit is $100.00.', [6]))
    assert.equal(failure, 'The dollar limit does not cite the limit clause.')
  })

  it('when the template brief is built, then it uses the given lines and no machine label', () => {
    const brief = templateBrief(['The amount is over the limit.'])
    assert.equal(brief.grounded, false)
    assert.equal(brief.sentences[0]?.text, 'The amount is over the limit.')
    assert.equal(brief.sentences.some((sentence) => sentence.text === 'Plain summary.'), false)
  })
})
