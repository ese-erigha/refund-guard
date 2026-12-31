import { readFileSync, writeFileSync } from 'node:fs'
import type { CaseResult, Metrics } from './score.ts'

type AARun = { run: number; metrics: Metrics; cases: CaseResult[] }
type AAReport = { runs: AARun[]; ranges: Record<keyof Metrics, { low: number; high: number }> }

const report = JSON.parse(readFileSync(new URL('./aa-report.json', import.meta.url), 'utf8')) as AAReport
if (report.runs.length !== 5) throw new Error(`Expected 5 A/A runs, found ${report.runs.length}.`)

const metricNames = Object.keys(report.runs[0].metrics) as (keyof Metrics)[]
const median: Metrics = Object.fromEntries(metricNames.map((name) => {
  const values = report.runs.map((run) => run.metrics[name]).sort((a, b) => a - b)
  return [name, values[Math.floor(values.length / 2)]]
})) as Metrics

const representative = report.runs
  .map((run) => ({
    run,
    distance: metricNames.reduce((total, name) => total + Math.abs(run.metrics[name] - median[name]), 0),
  }))
  .sort((a, b) => a.distance - b.distance || a.run.run - b.run.run)[0].run

const failLines = Object.fromEntries(metricNames.map((name) => [name, report.ranges[name].low])) as Metrics
failLines.duplicateSideEffects = 0
failLines.policyExtraction = 1

writeFileSync(new URL('./baseline.json', import.meta.url), `${JSON.stringify({ metrics: median, failLines }, null, 2)}\n`)
writeFileSync(new URL('./baseline-cases.jsonl', import.meta.url), `${representative.cases.map((row) => JSON.stringify(row)).join('\n')}\n`)
console.log(`Wrote median baseline using A/A run ${representative.run}.`)
console.log(`fail lines ${JSON.stringify(failLines)}`)
