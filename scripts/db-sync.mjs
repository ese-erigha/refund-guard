// Each database folder under infra/migrations holds its SQL files.
// This script checks that meta/_journal.json lists those files.
// When a journal is already in sync, the script changes no file and exits 0.

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const migrationsDir = join(root, 'infra/migrations')
const folders = ['commerce', 'control']

for (const folder of folders) {
  checkFolder(join(migrationsDir, folder), folder)
}

function checkFolder(folderDir, folder) {
  const journalPath = join(folderDir, 'meta/_journal.json')
  const sqlFiles = readdirSync(folderDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
  const expected = sqlFiles.map((name) => name.slice(0, -'.sql'.length))
  const journal = JSON.parse(readFileSync(journalPath, 'utf8'))
  const tags = Array.isArray(journal.entries) ? journal.entries.map((entry) => entry.tag) : []
  const sameLength = tags.length === expected.length
  const sameTags = sameLength && tags.every((tag, index) => tag === expected[index])
  if (sameTags) return
  console.error(`The ${folder} migration journal does not list the SQL files in order.`)
  console.error(`SQL: ${expected.join(', ') || '(none)'}`)
  console.error(`Journal: ${tags.join(', ') || '(none)'}`)
  console.error(`Update infra/migrations/${folder}/meta/_journal.json. The SQL file is the migration.`)
  process.exit(1)
}
