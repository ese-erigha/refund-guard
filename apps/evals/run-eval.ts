import { readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { scoreRun, summarize, type Expected, type MetricResult, type Metrics } from './score.ts'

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
const live = process.env.EVAL_MODE === 'live'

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
    const body = live ? { ...row.input, modelMode: 'live' } : row.input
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
  printMetrics(metrics)
  if (process.env.WRITE_BASELINE === 'true') {
    writeFileSync(new URL('./baseline.json', import.meta.url), `${JSON.stringify(metrics, null, 2)}\n`)
    if (metrics.duplicateSideEffects > 0) process.exitCode = 1
    return
  }
  const baseline = JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8')) as Metrics
  if (metrics.duplicateSideEffects > 0) process.exitCode = 1
  if (metrics.policyCompliance < 1 && !live) process.exitCode = 1
  if (below(metrics.policyCompliance, baseline.policyCompliance)) process.exitCode = 1
  if (below(metrics.schemaValidity, baseline.schemaValidity)) process.exitCode = 1
  if (below(metrics.handoff, baseline.handoff)) process.exitCode = 1
  if (below(metrics.itemMatch, baseline.itemMatch)) process.exitCode = 1
  if (below(metrics.briefGrounding, baseline.briefGrounding)) process.exitCode = 1
  if (below(metrics.policyExtraction, baseline.policyExtraction)) process.exitCode = 1
}

function below(actual: number, expected: number): boolean {
  return actual + 0.02 < expected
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
