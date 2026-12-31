import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

import { savedIdsMatch } from './set.ts'

describe('saved set', () => {
  it('when the saved case file is read, then it lists the same dispute ids as the golden set', () => {
    const goldenIds = readIds('./disputes.jsonl')
    const savedIds = readIds('./baseline-cases.jsonl')
    assert.equal(savedIdsMatch(goldenIds, savedIds), true)
  })

  it('when the saved ids omit the last dispute, then the sets do not match', () => {
    assert.equal(savedIdsMatch(['g01', 'g02'], ['g01']), false)
  })
})

function readIds(path: string): string[] {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => (JSON.parse(line) as { id: string }).id)
}
