import { readFileSync, writeFileSync } from 'node:fs'
import { EVAL_SUITE, type CaseResult, type EvalSuite, type Metrics, type RegressionMetrics } from './score.ts'

type AARun = { run: number; metrics: Metrics; cases: CaseResult[] }
type AAReport = { runs: AARun[]; ranges: Record<keyof Metrics, { low: number; high: number }> }
type SuiteMetrics = Pick<Metrics, 'policyCompliance' | 'duplicateSideEffects' | 'schemaValidity' | 'itemMatch' | 'handoff' | 'policyExtraction'>
type SavedSuite = { cases: number; metrics: SuiteMetrics }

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

const regressionRuns = report.runs.map((run) => ({ run, metrics: summarizeRegression(run.cases) }))
const regressionMetricNames = Object.keys(regressionRuns[0].metrics) as (keyof RegressionMetrics)[]
const regressionMedian = Object.fromEntries(regressionMetricNames.map((name) => {
  const values = regressionRuns.map((entry) => entry.metrics[name]).sort((a, b) => a - b)
  return [name, values[Math.floor(values.length / 2)]]
})) as RegressionMetrics
const regressionFailLines = Object.fromEntries(regressionMetricNames.map((name) => {
  const values = regressionRuns.map((entry) => entry.metrics[name])
  return [name, Math.min(...values)]
})) as RegressionMetrics
regressionFailLines.duplicateSideEffects = 0
regressionFailLines.policyExtraction = 1
const suites = {
  regression: summarizeSuite(representative.cases, EVAL_SUITE.REGRESSION, median.policyExtraction),
  capability: summarizeSuite(representative.cases, EVAL_SUITE.CAPABILITY, median.policyExtraction),
}

writeFileSync(new URL('./baseline.json', import.meta.url), `${JSON.stringify({
  metrics: median,
  failLines,
  regression: { metrics: regressionMedian, failLines: regressionFailLines },
  suites,
}, null, 2)}\n`)
writeFileSync(new URL('./baseline-cases.jsonl', import.meta.url), `${representative.cases.map((row) => JSON.stringify(row)).join('\n')}\n`)
console.log(`Wrote median baseline using A/A run ${representative.run}.`)
console.log(`fail lines ${JSON.stringify(failLines)}`)
console.log(`regression fail lines ${JSON.stringify(regressionFailLines)}`)

function summarizeRegression(cases: CaseResult[]): RegressionMetrics {
  const rows = cases.filter((row) => row.suite === 'regression')
  const count = rows.length || 1
  return {
    policyCompliance: rows.filter((row) => row.compliant).length / count,
    duplicateSideEffects: rows.filter((row) => row.duplicate).length,
    schemaValidity: rows.filter((row) => row.valid).length / count,
    itemMatch: rows.filter((row) => row.itemMatch).length / count,
    handoff: rows.filter((row) => row.handoff).length / count,
    policyExtraction: 1,
  }
}

function summarizeSuite(cases: CaseResult[], suite: EvalSuite, policyExtraction: number): SavedSuite {
  const rows = cases.filter((row) => row.suite === suite)
  const count = rows.length || 1
  const metrics: SuiteMetrics = {
    policyCompliance: rows.filter((row) => row.compliant).length / count,
    duplicateSideEffects: rows.filter((row) => row.duplicate).length,
    schemaValidity: rows.filter((row) => row.valid).length / count,
    itemMatch: rows.filter((row) => row.itemMatch).length / count,
    handoff: rows.filter((row) => row.handoff).length / count,
    policyExtraction,
  }
  return { cases: rows.length, metrics }
}
