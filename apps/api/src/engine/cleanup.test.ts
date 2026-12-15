import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { deleteExpiredTenants, purgeDue } from './cleanup.ts'
import type { SqlDatabase } from './tenant-directory.ts'

describe('sandbox cleanup', () => {
  it('when a sandbox is past its expiry, then the cleanup deletes its rows', async () => {
    const db = new MemoryDb([{ id: 'old' }, { id: 'fresh' }])
    const removed = await deleteExpiredTenants(db as unknown as SqlDatabase, 100)
    assert.deepEqual(removed, ['old'])
    assert.deepEqual(db.tenants, ['fresh'])
  })

  it('when the deadline has passed, then the run storage is due for purge', () => {
    assert.equal(purgeDue(100, 100), true)
    assert.equal(purgeDue(100, 99), false)
  })
})

class MemoryDb {
  tenants: string[]
  private bound = ''

  constructor(rows: { id: string }[]) {
    this.tenants = rows.map((row) => row.id)
  }

  prepare(query: string) {
    const statement = {
      bind: (id: unknown) => {
        this.bound = String(id)
        return statement
      },
      run: async () => {
        if (query.startsWith('DELETE FROM tenant')) this.tenants = this.tenants.filter((item) => item !== this.bound)
      },
      first: async () => null,
      all: async <T>() => {
        if (!query.includes('expires_at')) return { results: [] as T[] }
        const results = this.tenants.filter((item) => item === 'old').map((item) => ({ id: item }))
        return { results: results as T[] }
      },
    }
    return statement
  }

  async batch() {
    return undefined
  }
}
