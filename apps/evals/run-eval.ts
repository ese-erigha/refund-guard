import { readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { HTTP_METHOD, MODEL_MODE, RUN_STATUS } from 'refund-guard-domain'
import {
  caseChanges,
  caseExitCode,
  caseResult,
  evaluationExitCode,
  formatCaseChange,
  scoreRun,
  summarize,
  type CaseResult,
  type Expected,
  type MetricResult,
  type Metrics,
} from './score.ts'
import { savedIdsMatch } from './set.ts'

type Golden = {
  id: string
  input: {
    disputeId: string
    orderId: string
    userId: string
    customerMessage: string
    claim?: { items?: { lineId: string; claimType: string }[] }
  }
  expected: Expected
  mustPass?: boolean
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
  const cases: CaseResult[] = []
  for (const row of rows) {
    const sandboxToken = await createSandbox()
    await postDispute(sandboxToken, row)
    const actual = await readDispute(sandboxToken, row.input.disputeId)
    const expected = { ...row.expected, items: row.input.claim?.items }
    const score = scoreRun(actual, expected)
    scored.push(score)
    cases.push(caseResult(row.id, row.mustPass === true, score))
  }
  const metrics = summarize(scored, 1)
  applyGate(metrics, cases, saved)
}

function readGolden(): Golden[] {
  return readFileSync(new URL('./disputes.jsonl', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Golden)
}

async function createSandbox(): Promise<string> {
  const created = await request('/api/v1/sandboxes', { method: HTTP_METHOD.POST, headers: { 'X-Eval-Token': token } })
  const sandbox = (await created.json()) as { sandboxToken?: string }
  if (!created.ok || !sandbox.sandboxToken) throw new Error(`Sandbox create failed with ${created.status}.`)
  return sandbox.sandboxToken
}

async function postDispute(sandboxToken: string, row: Golden): Promise<void> {
  const liveBody = {
    disputeId: row.input.disputeId,
    orderId: row.input.orderId,
    userId: row.input.userId,
    customerMessage: row.input.customerMessage,
    claim: row.input.claim,
    modelMode: MODEL_MODE.LIVE,
  }
  const body = mode === MODEL_MODE.LIVE ? liveBody : row.input
  const posted = await request('/api/v1/disputes', {
    method: HTTP_METHOD.POST,
    headers: { Authorization: `Bearer ${sandboxToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!posted.ok && posted.status !== 200) throw new Error(`${row.id} failed with ${posted.status}.`)
}

function applyGate(metrics: Metrics, cases: CaseResult[], saved: CaseResult[] | null): void {
  printMetrics(metrics)
  printCaseChanges(saved, cases)
  if (process.env.WRITE_BASELINE === ENV_VALUE.TRUE || !saved) writeCases(cases)
  if (process.env.WRITE_BASELINE === ENV_VALUE.TRUE) {
    writeFileSync(new URL('./baseline.json', import.meta.url), `${JSON.stringify(metrics, null, 2)}\n`)
    return
  }
  const baseline = JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8')) as Metrics
  const metricsCode = evaluationExitCode(metrics, baseline)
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
  console.log(`policyCompliance ${metrics.policyCompliance}`)
  console.log(`duplicateSideEffects ${metrics.duplicateSideEffects}`)
  console.log(`schemaValidity ${metrics.schemaValidity}`)
  console.log(`itemMatch ${metrics.itemMatch}`)
  console.log(`handoff ${metrics.handoff}`)
  console.log(`briefGrounding ${metrics.briefGrounding}`)
  console.log(`policyExtraction ${metrics.policyExtraction}`)
}

async function readDispute(sandboxToken: string, disputeId: string): Promise<MetricResult> {
  let body: MetricResult = {}
  for (let attempt = 0; attempt < POLL_LIMIT; attempt += 1) {
    const response = await request(`/api/v1/disputes/${disputeId}`, { headers: { Authorization: `Bearer ${sandboxToken}` } })
    body = (await response.json()) as MetricResult
    if (body.status !== RUN_STATUS.PENDING && body.status !== RUN_STATUS.RUNNING) return body
    await delay(1000)
  }
  return body
}

function request(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('User-Agent', 'refund-guard-evals/1.0')
  return fetch(`${base}${path}`, { ...init, headers })
}

await main()
