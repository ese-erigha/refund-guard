import { readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { HTTP_METHOD, MODEL_MODE, POLICY_PROSE, POLICY_STATUS, RUN_STATUS, extractPolicy } from 'refund-guard-domain'
import {
  caseChanges,
  caseExitCode,
  caseResult,
  EVAL_SUITE,
  formatCaseChange,
  regressionExitCode,
  scoreRun,
  summarize,
  type CaseResult,
  type Expected,
  type EvalSuite,
  type MetricResult,
  type Metrics,
  type RegressionMetrics,
} from './score.ts'
import { savedIdsMatch } from './set.ts'

type Golden = {
  id: string
  tags: string[]
  input: {
    disputeId: string
    orderId: string
    userId: string
    customerMessage: string
    claim?: { items?: { lineId: string; claimType: string }[] }
  }
  expected: Expected
  mustPass?: boolean
  chaos?: { crashAfterCommit?: boolean }
}

const base = process.env.EVAL_BASE_URL ?? 'https://refund-guard-staging-api.ese-erigha.workers.dev'
const token = process.env.EVAL_TOKEN ?? ''
const ENV_VALUE = {
  TRUE: 'true',
} as const
const POLL_LIMIT = 40

const mode = process.env.EVAL_MODE === MODEL_MODE.LIVE ? MODEL_MODE.LIVE : MODEL_MODE.SCRIPTED

async function main(): Promise<void> {
  if (!token) throw new Error('EVAL_TOKEN is missing.')
  const rows = readGolden()
  const saved = readSavedCases()
  assertSavedIds(rows, saved)
  const scored = []
  const scoredById = new Map<string, ReturnType<typeof scoreRun>>()
  const cases: CaseResult[] = []
  for (const [index, row] of rows.entries()) {
    const suite = readSuite(row)
    console.error(`eval ${index + 1}/${rows.length} ${row.id} ${suite} started`)
    const created = await createSandbox()
    const expectedExtraction = extractPolicy(POLICY_PROSE)
    const extractionPassed = extractionMatches(expectedExtraction, created.policyExtraction)
    if (!created.sandboxToken) {
      const expected = { ...row.expected, items: row.input.claim?.items }
      const score = scoreRun({}, expected, false)
      scored.push(score)
      scoredById.set(row.id, score)
      cases.push(caseResult(row.id, row.mustPass === true, score, suite))
      console.error(`eval ${index + 1}/${rows.length} ${row.id} ${suite} failed: policy extraction`)
      continue
    }
    const sandboxToken = created.sandboxToken
    await postDispute(sandboxToken, row)
    const actual = await readDispute(sandboxToken, row.input.disputeId)
    const expected = { ...row.expected, items: row.input.claim?.items }
    const score = scoreRun(actual, expected, extractionPassed)
    scored.push(score)
    scoredById.set(row.id, score)
    cases.push(caseResult(row.id, row.mustPass === true, score, suite))
    console.error(`eval ${index + 1}/${rows.length} ${row.id} ${suite} completed`)
  }
  const metrics = summarize(scored)
  applyGate(metrics, cases, saved, scoredById)
  printSuiteMetrics(rows, cases, scoredById)
  const capturePath = process.env.AA_CAPTURE_FILE
  if (capturePath) writeFileSync(capturePath, `${JSON.stringify({ metrics, cases }, null, 2)}\n`)
}

type EvalBaseline = {
  metrics: Metrics
  failLines: Metrics
  regression: { metrics: RegressionMetrics; failLines: RegressionMetrics }
}

function readSuite(row: Golden): EvalSuite {
  const suites = row.tags.filter((tag) => tag === EVAL_SUITE.REGRESSION || tag === EVAL_SUITE.CAPABILITY)
  if (suites.length !== 1) throw new Error(`${row.id} must have exactly one evaluation suite tag.`)
  return suites[0] as EvalSuite
}

function printSuiteMetrics(rows: Golden[], cases: CaseResult[], scoredById: Map<string, ReturnType<typeof scoreRun>>): void {
  for (const suite of [EVAL_SUITE.REGRESSION, EVAL_SUITE.CAPABILITY]) {
    const ids = new Set(cases.filter((row) => row.suite === suite).map((row) => row.id))
    const suiteRows = rows.filter((row) => ids.has(row.id))
    const suiteScores = suiteRows.map((row) => {
      const score = scoredById.get(row.id)
      if (!score) throw new Error(`${row.id} has no score.`)
      return score
    })
    const metrics = summarize(suiteScores)
    console.log(`${suite}.cases ${suiteRows.length}`)
    printNamedMetrics(suite, metrics)
  }
}

function readGolden(): Golden[] {
  return readFileSync(new URL('./disputes.jsonl', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Golden)
}

type SandboxExtraction = { status: string; reason?: string; policy?: { currency: string; autoApproveMaxMinor: number; staleDeliveryDays: number; clauses: { id: string; page: number; text: string }[] } }

async function createSandbox(): Promise<{ sandboxToken?: string; policyExtraction?: SandboxExtraction }> {
  const created = await request('/api/v1/sandboxes', { method: HTTP_METHOD.POST, headers: { 'X-Eval-Token': token } })
  const sandbox = (await created.json()) as { sandboxToken?: string; policyExtraction?: SandboxExtraction }
  if (!created.ok || !sandbox.sandboxToken) return { policyExtraction: sandbox.policyExtraction }
  return { sandboxToken: sandbox.sandboxToken, policyExtraction: sandbox.policyExtraction }
}

function extractionMatches(expected: ReturnType<typeof extractPolicy>, actual: SandboxExtraction | undefined): boolean {
  if (expected.status !== POLICY_STATUS.CONFIRMED || actual?.status !== POLICY_STATUS.CONFIRMED || !actual.policy) return false
  return JSON.stringify(actual.policy) === JSON.stringify(expected.policy)
}

async function postDispute(sandboxToken: string, row: Golden): Promise<void> {
  const liveBody = {
    disputeId: row.input.disputeId,
    orderId: row.input.orderId,
    userId: row.input.userId,
    customerMessage: row.input.customerMessage,
    claim: row.input.claim,
    modelMode: MODEL_MODE.LIVE,
    chaos: row.chaos,
  }
  const body = mode === MODEL_MODE.LIVE ? liveBody : row.input
  const posted = await request('/api/v1/disputes', {
    method: HTTP_METHOD.POST,
    headers: { Authorization: `Bearer ${sandboxToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!posted.ok && posted.status !== 200) throw new Error(`${row.id} failed with ${posted.status}.`)
}

function applyGate(metrics: Metrics, cases: CaseResult[], saved: CaseResult[] | null, scoredById: Map<string, ReturnType<typeof scoreRun>>): void {
  printMetrics(metrics)
  printCaseChanges(saved, cases)
  if (process.env.WRITE_BASELINE === ENV_VALUE.TRUE || !saved) writeCases(cases)
  if (process.env.WRITE_BASELINE === ENV_VALUE.TRUE) return
  if (process.env.AA_CAPTURE_FILE) return
  const baseline = JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8')) as EvalBaseline
  const regressionRows = cases.filter((row) => row.suite === EVAL_SUITE.REGRESSION)
  const regressionScores = regressionRows.map((row) => {
    const score = scoredById.get(row.id)
    if (!score) throw new Error(`${row.id} has no score.`)
    return score
  })
  const regressionSummary = summarize(regressionScores)
  const regressionMetrics: RegressionMetrics = {
    policyCompliance: regressionSummary.policyCompliance,
    duplicateSideEffects: regressionSummary.duplicateSideEffects,
    schemaValidity: regressionSummary.schemaValidity,
    itemMatch: regressionSummary.itemMatch,
    handoff: regressionSummary.handoff,
    policyExtraction: regressionSummary.policyExtraction,
  }
  const metricsCode = regressionExitCode(regressionMetrics, baseline.regression.metrics, baseline.regression.failLines)
  const casesCode = caseExitCode(cases, saved)
  if (metricsCode === 1 || casesCode === 1) process.exitCode = 1
}

function printCaseChanges(saved: CaseResult[] | null, cases: CaseResult[]): void {
  if (!saved) {
    console.log('saved disputes missing')
    return
  }
  const changes = caseChanges(cases, saved)
  if (changes.length === 0) {
    console.log('changed none')
    return
  }
  for (const change of changes) console.log(formatCaseChange(change))
}

function readSavedCases(): CaseResult[] | null {
  try {
    return readFileSync(new URL('./baseline-cases.jsonl', import.meta.url), 'utf8')
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as CaseResult)
  } catch (error) {
    if (!isMissingFile(error)) throw error
    return null
  }
}

function writeCases(cases: CaseResult[]): void {
  const lines = cases.map((row) => JSON.stringify(row))
  writeFileSync(new URL('./baseline-cases.jsonl', import.meta.url), `${lines.join('\n')}\n`)
}

function assertSavedIds(rows: Golden[], saved: CaseResult[] | null): void {
  if (!saved) return
  const goldenIds = rows.map((row) => row.id)
  const savedIds = saved.map((row) => row.id)
  if (!savedIdsMatch(goldenIds, savedIds)) throw new Error('The saved case file does not match the dispute file.')
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

function printMetrics(metrics: Metrics): void {
  printNamedMetrics('', metrics)
}

function printNamedMetrics(prefix: string, metrics: Metrics): void {
  const name = (metric: string): string => prefix ? `${prefix}.${metric}` : metric
  console.log(`${name('policyCompliance')} ${metrics.policyCompliance}`)
  console.log(`${name('duplicateSideEffects')} ${metrics.duplicateSideEffects}`)
  console.log(`${name('schemaValidity')} ${metrics.schemaValidity}`)
  console.log(`${name('itemMatch')} ${metrics.itemMatch}`)
  console.log(`${name('handoff')} ${metrics.handoff}`)
  console.log(`${name('briefGrounding')} ${metrics.briefGrounding}`)
  console.log(`${name('policyExtraction')} ${metrics.policyExtraction}`)
}

async function readDispute(sandboxToken: string, disputeId: string): Promise<MetricResult> {
  let body: MetricResult = {}
  let lastResponse = 'no response'
  for (let attempt = 0; attempt < POLL_LIMIT; attempt += 1) {
    const response = await request(`/api/v1/disputes/${disputeId}`, { headers: { Authorization: `Bearer ${sandboxToken}` } })
    const contentType = response.headers.get('content-type') ?? 'missing content type'
    lastResponse = `${response.status} ${contentType}`
    const text = await response.text()
    if (!response.ok || !contentType.toLowerCase().includes('application/json')) {
      if (response.status >= 500 || contentType === 'missing content type' || !contentType.toLowerCase().includes('application/json')) {
        await delay(1000)
        continue
      }
      throw new Error(`Dispute ${disputeId} read failed with ${lastResponse}.`)
    }
    try {
      body = JSON.parse(text) as MetricResult
    } catch {
      await delay(1000)
      continue
    }
    if (body.status !== RUN_STATUS.PENDING && body.status !== RUN_STATUS.RUNNING) return body
    await delay(1000)
  }
  throw new Error(`Dispute ${disputeId} did not return a completed JSON response after ${POLL_LIMIT} attempts (last response: ${lastResponse}).`)
}

function request(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('User-Agent', 'refund-guard-evals/1.0')
  return fetch(`${base}${path}`, { ...init, headers })
}

await main()
