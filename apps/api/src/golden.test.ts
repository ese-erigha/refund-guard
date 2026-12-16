import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { Shop } from './shop.ts'
import { STALE_REFERENCE_NOW } from 'commerce'

type Golden = {
  id: string
  input: {
    disputeId: string
    orderId: string
    userId: string
    customerMessage: string
    claim?: { remedy?: string; items?: { lineId: string; claimType: string }[]; handoffReason?: string }
  }
  expected: {
    policyDecision: string
    status: string
    outcome: string | null
    amountMinor: number | null
    handoff: boolean
  }
}

export function readGolden(path: string): Golden[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Golden)
}

export async function mismatches(rows: Golden[]): Promise<string[]> {
  const found: string[] = []
  for (const row of rows) {
    const shop = new Shop('eval-token', 'signing-key')
    const created = await shop.createSandbox({ evalHeader: 'eval-token', clientIp: '203.0.113.40', now: STALE_REFERENCE_NOW })
    const token = (created.body as { sandboxToken: string }).sandboxToken
    const posted = await shop.postDispute(token, row.input, STALE_REFERENCE_NOW)
    if (posted.status !== 202 && posted.status !== 200) {
      found.push(`${row.id} post ${posted.status}`)
      continue
    }
    const read = await shop.getDispute(token, row.input.disputeId, STALE_REFERENCE_NOW + 1)
    const body = read.body as {
      policyDecision: string
      status: string
      outcome: string | null
      amountMinor: number | null
      handoff: unknown
    }
    const handoff = body.handoff !== null
    if (body.policyDecision !== row.expected.policyDecision) found.push(`${row.id} decision`)
    if (body.status !== row.expected.status) found.push(`${row.id} status`)
    if (body.outcome !== row.expected.outcome) found.push(`${row.id} outcome`)
    if (body.amountMinor !== row.expected.amountMinor) found.push(`${row.id} amount`)
    if (handoff !== row.expected.handoff) found.push(`${row.id} handoff`)
  }
  return found
}

describe('golden disputes', () => {
  it('when the 30 golden disputes run in scripted mode, then each one matches its policy', async () => {
    const rows = readGolden(fileURLToPath(new URL('../../../apps/evals/disputes.jsonl', import.meta.url)))
    const found = await mismatches(rows)
    assert.deepEqual(found, [])
  })
})
