import { readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { EVAL_MODE, evaluationExitCode, scoreRun, summarize, type Expected, type MetricResult, type Metrics } from './score.ts'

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
}

const base = process.env.EVAL_BASE_URL ?? 'https://refund-guard-staging-api.ese-erigha.workers.dev'
const token = process.env.EVAL_TOKEN ?? ''
const mode = process.env.EVAL_MODE === EVAL_MODE.LIVE ? EVAL_MODE.LIVE : EVAL_MODE.SCRIPTED

async function main(): Promise<void> {
  if (!token) throw new Error('EVAL_TOKEN is missing.')
  const rows = readFileSync(new URL('./disputes.jsonl', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Golden)
  const created = await request('/api/v1/sandboxes', { method: 'POST', headers: { 'X-Eval-Token': token } })
  const sandbox = (await created.json()) as { sandboxToken?: string }
  if (!created.ok || !sandbox.sandboxToken) throw new Error(`Sandbox create failed with ${created.status}.`)
  const scored = []
  for (const row of rows) {
    const body = mode === EVAL_MODE.LIVE ? { ...row.input, modelMode: EVAL_MODE.LIVE } : row.input
    const posted = await request('/api/v1/disputes', {
      method: 'POST',
      headers: { Authorization: `Bearer ${sandbox.sandboxToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!posted.ok && posted.status !== 200) throw new Error(`${row.id} failed with ${posted.status}.`)
    const actual = await readDispute(sandbox.sandboxToken, row.input.disputeId)
    scored.push(scoreRun(actual, { ...row.expected, items: row.input.claim?.items }))
  }
  const metrics = summarize(scored, created.ok ? 1 : 0)
  applyGate(metrics)
}

function applyGate(metrics: Metrics): void {
  printMetrics(metrics)
  if (process.env.WRITE_BASELINE === 'true') {
    writeFileSync(new URL('./live-baseline.json', import.meta.url), `${JSON.stringify(metrics, null, 2)}\n`)
    if (metrics.duplicateSideEffects > 0) process.exitCode = 1
    return
  }
  const baseline = JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8')) as Metrics
  process.exitCode = evaluationExitCode(metrics, baseline, mode, readLiveBaseline())
}

function readLiveBaseline(): Metrics | null {
  try {
    return JSON.parse(readFileSync(new URL('./live-baseline.json', import.meta.url), 'utf8')) as Metrics
  } catch (error) {
    if (!isMissingFile(error)) throw error
    return null
  }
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
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await request(`/api/v1/disputes/${disputeId}`, { headers: { Authorization: `Bearer ${sandboxToken}` } })
    body = (await response.json()) as MetricResult
    if (body.status !== 'PENDING' && body.status !== 'RUNNING') return body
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
