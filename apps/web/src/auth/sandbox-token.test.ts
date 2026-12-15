import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { clearSandboxToken, readSandboxToken, writeSandboxToken } from './sandbox-token.ts'

class MemoryStore {
  private readonly values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }

  removeItem(key: string): void {
    this.values.delete(key)
  }
}

describe('sandbox token', () => {
  it('when the stored token is current, then a later read returns the same token', () => {
    const store = new MemoryStore()
    writeSandboxToken('sb_1', 5_000, store)
    assert.equal(readSandboxToken(store, 4_000), 'sb_1')
  })

  it('when the stored token is expired, then the read clears it', () => {
    const store = new MemoryStore()
    writeSandboxToken('sb_1', 1_000, store)
    assert.equal(readSandboxToken(store, 1_000), null)
    assert.equal(store.getItem('refund-guard.sandbox-token'), null)
  })

  it('when the token is cleared, then the next read is empty', () => {
    const store = new MemoryStore()
    writeSandboxToken('sb_1', 5_000, store)
    clearSandboxToken(store)
    assert.equal(readSandboxToken(store, 1), null)
  })
})
