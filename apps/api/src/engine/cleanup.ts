import type { SqlDatabase } from './tenant-directory.ts'

type ExpiredRow = { id: string }

export async function deleteExpiredTenants(db: SqlDatabase, now: number): Promise<string[]> {
  const expired = await db.prepare('SELECT id FROM tenant WHERE expires_at <= ?').bind(now).all<ExpiredRow>()
  const ids = expired.results.map((row) => row.id)
  for (const id of ids) {
    await db.prepare('DELETE FROM dispute_index WHERE tenant_id = ?').bind(id).run()
    await db.prepare('DELETE FROM policy_document WHERE tenant_id = ?').bind(id).run()
    await db.prepare('DELETE FROM tenant WHERE id = ?').bind(id).run()
  }
  return ids
}

export function purgeDue(expiresAt: number, now: number): boolean {
  return now >= expiresAt
}
