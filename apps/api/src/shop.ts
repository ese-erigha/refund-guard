import { createHmac, timingSafeEqual } from 'node:crypto'
import { MemoryCommerce, STALE_REFERENCE_NOW } from 'commerce'
import {
  CUSTOMER_MESSAGE_MAX_CHARS,
  MODEL_MODE,
  RUN_STATUS,
  SANDBOX_MAX_RUNS,
  SANDBOX_TTL_HOURS,
} from 'refund-guard-domain'
import { confirmedPolicy, createRun, drive, requestHash, resume, type DisputeBody, type RunRecord } from './engine/run.ts'

type Sandbox = { id: string; expiresAt: number; runs: number; isEval: boolean }

export class Shop {
  readonly commerce = new MemoryCommerce()
  private readonly sandboxes = new Map<string, Sandbox>()
  private readonly runs = new Map<string, RunRecord>()
  private sequence = 0

  private readonly evalToken: string
  private readonly signingKey: string

  constructor(evalToken: string, signingKey: string) {
    this.evalToken = evalToken
    this.signingKey = signingKey
  }

  createSandbox(header: string | undefined, now: number): { status: number; body: unknown } {
    if (header !== this.evalToken) return { status: 401, body: { error: { code: 'unauthorized', message: 'The evaluation token is missing.' } } }
    const policy = confirmedPolicy()
    if (policy.status !== 'confirmed') return { status: 500, body: { error: { code: 'policy', message: 'The policy could not be confirmed.' } } }
    this.sequence += 1
    const id = `sandbox-${this.sequence}`
    const expiresAt = now + SANDBOX_TTL_HOURS * 60 * 60 * 1000
    this.sandboxes.set(id, { id, expiresAt, runs: 0, isEval: true })
    this.commerce.seedSandbox(id)
    const token = this.sign(id, expiresAt)
    return { status: 201, body: { sandboxToken: token, expiresAt } }
  }

  async launch(token: string, scenarioId: string, chaos: { crashAfterCommit?: boolean; tool?: string; mode?: string; count?: number } | undefined, now: number) {
    const sandbox = this.readSandbox(token, now)
    if (!sandbox.ok) return sandbox
    if (sandbox.sandbox.runs >= SANDBOX_MAX_RUNS) {
      return { status: 429, body: { error: { code: 'rate_limited', message: 'The sandbox run cap is spent.' } } }
    }
    const scenario = this.commerce.scenario(sandbox.sandbox.id, scenarioId)
    if (!scenario) return { status: 404, body: { error: { code: 'not_found', message: 'The scenario was not found.' } } }
    if (chaos?.tool && chaos.mode && chaos.count) this.commerce.setChaosRule(sandbox.sandbox.id, chaos.tool, chaos.mode, chaos.count)
    const disputeId = `${scenarioId}-${sandbox.sandbox.runs + 1}`
    const body: DisputeBody = {
      disputeId,
      orderId: scenario.orderId,
      userId: scenario.userId,
      customerMessage: scenario.title,
      claim: scenario.claim,
    }
    sandbox.sandbox.runs += 1
    const run = createRun({
      tenantId: sandbox.sandbox.id,
      body,
      now: STALE_REFERENCE_NOW,
      modelMode: MODEL_MODE.SCRIPTED,
      budgetSpent: false,
      crashAfterCommit: chaos?.crashAfterCommit ?? false,
    })
    await drive(run, this.commerce)
    this.runs.set(this.key(sandbox.sandbox.id, disputeId), run)
    return { status: 202, body: { disputeId } }
  }

  async postDispute(token: string, body: DisputeBody, now: number) {
    const sandbox = this.readSandbox(token, now)
    if (!sandbox.ok) return sandbox
    if (body.customerMessage.length > CUSTOMER_MESSAGE_MAX_CHARS) {
      return { status: 400, body: { error: { code: 'bad_request', message: 'The message is too long.' } } }
    }
    const existing = this.runs.get(this.key(sandbox.sandbox.id, body.disputeId))
    if (existing && existing.requestHash === requestHash(body)) return { status: 200, body: this.summary(existing) }
    if (existing) return { status: 409, body: { error: { code: 'DISPUTE_ID_CONFLICT', message: 'The dispute id was reused.' } } }
    if (sandbox.sandbox.runs >= SANDBOX_MAX_RUNS) {
      return { status: 429, body: { error: { code: 'rate_limited', message: 'The sandbox run cap is spent.' } } }
    }
    sandbox.sandbox.runs += 1
    const run = createRun({
      tenantId: sandbox.sandbox.id,
      body,
      now,
      modelMode: MODEL_MODE.SCRIPTED,
      budgetSpent: false,
      crashAfterCommit: false,
    })
    this.runs.set(this.key(sandbox.sandbox.id, body.disputeId), run)
    const accepted = { disputeId: body.disputeId, status: RUN_STATUS.PENDING, version: 1 }
    await drive(run, this.commerce)
    return { status: 202, body: accepted }
  }

  getDispute(token: string, disputeId: string, now: number) {
    const sandbox = this.readSandbox(token, now)
    if (!sandbox.ok) return sandbox
    const run = this.runs.get(this.key(sandbox.sandbox.id, disputeId))
    if (!run) return { status: 404, body: { error: { code: 'not_found', message: 'The dispute was not found.' } } }
    return { status: 200, body: this.summary(run) }
  }

  async resumeDispute(token: string, disputeId: string, decision: string, expectedVersion: number, reason: string | undefined, lineIds: string[] | undefined, now: number) {
    const sandbox = this.readSandbox(token, now)
    if (!sandbox.ok) return sandbox
    const run = this.runs.get(this.key(sandbox.sandbox.id, disputeId))
    if (!run) return { status: 404, body: { error: { code: 'not_found', message: 'The dispute was not found.' } } }
    const result = await resume(run, this.commerce, decision, expectedVersion, reason, lineIds)
    if (result.status !== 200) {
      return { status: result.status, body: { error: { code: result.code ?? 'conflict', message: 'The dispute could not be resumed.' }, summary: this.summary(run) } }
    }
    return { status: 200, body: this.summary(run) }
  }

  private summary(run: RunRecord) {
    return {
      disputeId: run.disputeId,
      status: run.status,
      version: run.version,
      outcome: run.outcome,
      policyDecision: run.policyDecision,
      policyReasons: run.policyReasons,
      amountMinor: run.amountMinor,
      pendingAction: run.pendingAction,
      handoff: run.handoff,
      budgetFallback: run.budgetFallback,
      steps: run.steps,
    }
  }

  private readSandbox(token: string, now: number): { ok: true; sandbox: Sandbox } | { ok: false; status: number; body: unknown } {
    const parsed = this.parse(token)
    if (!parsed) return { ok: false, status: 401, body: { error: { code: 'unauthorized', message: 'The sandbox token is invalid.' } } }
    if (parsed.expiresAt <= now) return { ok: false, status: 401, body: { error: { code: 'unauthorized', message: 'The sandbox token is expired.' } } }
    const sandbox = this.sandboxes.get(parsed.id)
    if (!sandbox) return { ok: false, status: 401, body: { error: { code: 'unauthorized', message: 'The sandbox token is invalid.' } } }
    return { ok: true, sandbox }
  }

  private sign(id: string, expiresAt: number): string {
    const payload = `${id}.${expiresAt}`
    const sig = createHmac('sha256', this.signingKey).update(payload).digest('hex')
    return `${payload}.${sig}`
  }

  private parse(token: string): { id: string; expiresAt: number } | null {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const [id, expires, sig] = parts
    if (!id || !expires || !sig) return null
    const expected = createHmac('sha256', this.signingKey).update(`${id}.${expires}`).digest('hex')
    const left = Buffer.from(sig)
    const right = Buffer.from(expected)
    if (left.length !== right.length || !timingSafeEqual(left, right)) return null
    return { id, expiresAt: Number(expires) }
  }

  private key(tenantId: string, disputeId: string): string {
    return `${tenantId}:${disputeId}`
  }
}
