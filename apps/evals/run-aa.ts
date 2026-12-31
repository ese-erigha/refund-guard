import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CaseResult, Metrics } from './score.ts'

const RUN_COUNT = 5
const STAGING_URL = 'https://refund-guard-staging-api.ese-erigha.workers.dev'
const CASE_FIELDS = ['duplicate', 'valid', 'compliant', 'itemMatch', 'handoff'] as const
type CaseField = (typeof CASE_FIELDS)[number]
type CapturedRun = { metrics: Metrics; cases: CaseResult[] }
type CaseFlip = { id: string; suite: CaseResult['suite']; fields: CaseField[] }
type AaReport = {
  target: string
  runs: Array<{ run: number; metrics: Metrics; cases: CaseResult[] }>
  ranges: Record<keyof Metrics, { low: number; high: number }>
  flips: CaseFlip[]
}

function main(): void {
  const token = process.env.EVAL_TOKEN
  if (!token) throw new Error('EVAL_TOKEN is missing.')
  const base = process.env.EVAL_BASE_URL ?? STAGING_URL
  if (base !== STAGING_URL) throw new Error(`A/A runs must use ${STAGING_URL}.`)
  const tempDirectory = mkdtempSync(join(tmpdir(), 'refund-guard-aa-'))
  try {
    const runs = captureRuns(tempDirectory, token)
    const report = buildReport(runs)
    writeFileSync(new URL('./aa-report.json', import.meta.url), `${JSON.stringify(report, null, 2)}\n`)
    printSummary(report)
  } finally {
    rmSync(tempDirectory, { recursive: true, force: true })
  }
}

function captureRuns(directory: string, token: string): CapturedRun[] {
  const runs: CapturedRun[] = []
  for (let index = 0; index < RUN_COUNT; index += 1) {
    const output = join(directory, `run-${index + 1}.json`)
    console.log(`A/A run ${index + 1} of ${RUN_COUNT}`)
    const result = spawnSync(process.execPath, ['--experimental-strip-types', 'run-eval.ts'], {
      cwd: new URL('.', import.meta.url),
      env: {
        ...process.env,
        EVAL_TOKEN: token,
        EVAL_BASE_URL: STAGING_URL,
        EVAL_MODE: 'live',
        WRITE_BASELINE: 'false',
        AA_CAPTURE_FILE: output,
      },
      stdio: 'inherit',
    })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error(`A/A run ${index + 1} failed with exit code ${result.status}.`)
    runs.push(JSON.parse(readFileSync(output, 'utf8')) as CapturedRun)
  }
  return runs
}

function buildReport(runs: CapturedRun[]): AaReport {
  const ids = runs[0]?.cases.map((row) => row.id) ?? []
  for (const [index, run] of runs.entries()) {
    if (run.cases.map((row) => row.id).join('\n') !== ids.join('\n')) {
      throw new Error(`A/A run ${index + 1} scored a different dispute set.`)
    }
  }
  const metrics = Object.keys(runs[0].metrics) as (keyof Metrics)[]
  const ranges = Object.fromEntries(metrics.map((key) => {
    const values = runs.map((run) => run.metrics[key])
    return [key, { low: Math.min(...values), high: Math.max(...values) }]
  })) as AaReport['ranges']
  const flips = ids.flatMap((id) => {
    const rows = runs.map((run) => run.cases.find((row) => row.id === id))
    const initial = rows[0]
    if (!initial || rows.some((row) => !row)) throw new Error(`A/A report is missing case ${id}.`)
    const fields = CASE_FIELDS.filter((field) => new Set(rows.map((row) => row?.[field])).size > 1)
    return fields.length > 0 ? [{ id, suite: initial.suite, fields: [...fields] }] : []
  })
  return {
    target: STAGING_URL,
    runs: runs.map((run, index) => ({ run: index + 1, ...run })),
    ranges,
    flips,
  }
}

function printSummary(report: AaReport): void {
  console.log(`A/A runs ${report.runs.length}`)
  for (const [metric, range] of Object.entries(report.ranges)) {
    console.log(`${metric}.low ${range.low}`)
    console.log(`${metric}.high ${range.high}`)
  }
  for (const flip of report.flips) console.log(`flip ${flip.id} ${flip.fields.join(',')}`)
  if (report.flips.length === 0) console.log('flips none')
}

main()
