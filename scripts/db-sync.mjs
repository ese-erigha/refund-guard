// The SQL files under infra/migrations are the migrations.
// This script checks that meta/_journal.json lists each SQL file.
// When the journal is already in sync, the script changes no file and exits 0.

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const migrationsDir = join(root, 'infra/migrations')
const journalPath = join(migrationsDir, 'meta/_journal.json')

const sqlFiles = readdirSync(migrationsDir)
  .filter((name) => name.endsWith('.sql'))
  .sort()
const expected = sqlFiles.map((name) => name.slice(0, -'.sql'.length))

const journal = JSON.parse(readFileSync(journalPath, 'utf8'))
const tags = Array.isArray(journal.entries) ? journal.entries.map((entry) => entry.tag) : []

const sameLength = tags.length === expected.length
const sameTags = sameLength && tags.every((tag, index) => tag === expected[index])

if (!sameTags) {
  console.error('The migration journal does not list the SQL files in order.')
  console.error(`SQL: ${expected.join(', ') || '(none)'}`)
  console.error(`Journal: ${tags.join(', ') || '(none)'}`)
  console.error('Update infra/migrations/meta/_journal.json. The SQL file is the migration.')
  process.exit(1)
}
