import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

const FETCH_CALL = /\bfetch\s*\(/

describe('fetch boundary', () => {
  it('when the web source is scanned, then only http-client.ts calls fetch', () => {
    const root = join(import.meta.dirname, '../src')
    const files = walk(root).filter((file) => file.endsWith('.ts') || file.endsWith('.tsx'))
    const callers = files.filter((file) => FETCH_CALL.test(readFileSync(file, 'utf8')))
    assert.deepEqual(
      callers.map((file) => file.slice(root.length + 1)),
      ['services/api/http-client.ts'],
    )
  })
})

function walk(dir: string): string[] {
  const found: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) found.push(...walk(path))
    else found.push(path)
  }
  return found
}
