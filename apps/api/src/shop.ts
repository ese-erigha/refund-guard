import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { MemoryCommerce, type Commerce } from 'commerce'
import { ERROR_CODE, HTTP_METHOD, MODEL_MODE, POLICY_PROSE, SANDBOX_MAX_RUNS, SANDBOX_TTL_HOURS, confirmExtraction, extractPolicy, readPolicyText, renderPolicyPdf } from 'refund-guard-domain'
import { LIST_LIMIT, listDisputes } from './engine/project-dispute.ts'
import { MemoryTenantDirectory, type PolicyRow, type SqlDatabase, type TenantDirectory, type TenantRow } from './engine/tenant-directory.ts'
import { MemoryRunDirectory, type RunDirectory } from './engine/run-directory.ts'
import type { SpendGuard } from './engine/spend-guard.ts'
import type { ChaosInput } from './engine/run-actions.ts'
import type { DisputeBody } from './engine/run.ts'

type ShopStores = {
  tenants: TenantDirectory
  runs: RunDirectory
  index?: SqlDatabase
  commerce?: Commerce
}

type CreateLimiter = {
  limit(input: { key: string }): Promise<{ success: boolean }>
}

type ShopGuards = {
  turnstileSecret?: string
  verifyTurnstile?: (token: string) => Promise<boolean>
  createLimiter?: CreateLimiter
  runLimiter?: CreateLimiter
  spend?: SpendGuard
}

export type SandboxCreateInput = {
  evalHeader?: string
  turnstileToken?: string
  clientIp: string
  now: number
}

export class Shop {
  private readonly evalToken: string
  private readonly signingKey: string
  private readonly tenants: TenantDirectory
  private readonly runs: RunDirectory
  private readonly index: SqlDatabase | null
  private readonly commerce: Commerce
  private readonly guards: ShopGuards

  constructor(evalToken: string, signingKey: string, stores?: ShopStores, guards?: ShopGuards) {
    this.evalToken = evalToken
    this.signingKey = signingKey
    this.commerce = stores?.commerce ?? commerceFrom(stores?.runs)
    this.tenants = stores?.tenants ?? new MemoryTenantDirectory()
    this.runs = stores?.runs ?? new MemoryRunDirectory(memoryCommerce(this.commerce))
    this.index = stores?.index ?? null
    this.guards = guards ?? {}
  }

  async createSandbox(input: SandboxCreateInput): Promise<{ status: number; body: unknown }> {
    if (secretMatches(input.evalHeader, this.evalToken)) return this.insertSandbox(true, input.now)
    const limited = await this.takeCreateSlot(input.clientIp)
    if (limited) return limited
    const allowed = await this.admitVisitor(input.turnstileToken)
    if (!allowed) return fail(401, ERROR_CODE.UNAUTHORIZED, 'The visitor check failed.')
    return this.insertSandbox(false, input.now)
  }

  async createMcpSandbox(clientIp: string, now: number, skipLimit: boolean): Promise<{ status: number; body: unknown }> {
    if (!skipLimit) {
      const limited = await this.takeCreateSlot(clientIp)
      if (limited) return limited
    }
    return this.insertSandbox(false, now)
  }

  async listOrders(token: string, now: number): Promise<{ status: number; body: unknown }> {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    await this.ensureShop(sandbox.tenant.id)
    const orders = await this.commerce.listShopOrders(sandbox.tenant.id)
    return { status: 200, body: { orders } }
  }

  async getOrder(token: string, orderId: string, now: number): Promise<{ status: number; body: unknown }> {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    await this.ensureShop(sandbox.tenant.id)
    const order = await this.commerce.getShopOrder(sandbox.tenant.id, orderId)
    if (!order) return fail(404, ERROR_CODE.NOT_FOUND, 'The order was not found.')
    return { status: 200, body: order }
  }

  private async ensureShop(tenantId: string): Promise<void> {
    const seeded = await this.commerce.listScenarios(tenantId)
    if (seeded.length === 0) await this.commerce.seedSandbox(tenantId)
  }

  async consumePublicMcpCall(now: number): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> {
    if (!this.guards.spend) return { allowed: true }
    return this.guards.spend.takeMcpCall(now)
  }

  async resetSandbox(token: string, clientIp: string, now: number): Promise<{ status: number; body: unknown }> {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    if (!sandbox.tenant.isEval) {
      const limited = await this.takeCreateSlot(clientIp)
      if (limited) return limited
    }
    return this.insertSandbox(sandbox.tenant.isEval, now)
  }

  private async insertSandbox(isEval: boolean, now: number): Promise<{ status: number; body: unknown }> {
    const pdf = renderPolicyPdf(POLICY_PROSE)
    const extracted = extractPolicy(readPolicyText(pdf))
    const expected = extractPolicy(POLICY_PROSE)
    const confirmed = confirmExtraction(expected, extracted)
    if (!('policy' in confirmed)) {
      const result = fail(500, ERROR_CODE.POLICY, 'The policy could not be confirmed.')
      return isEval ? { ...result, body: { ...(result.body as Record<string, unknown>), policyExtraction: extracted } } : result
    }
    const id = randomUUID()
    const expiresAt = now + SANDBOX_TTL_HOURS * 60 * 60 * 1000
    const row: TenantRow = { id, isEval, expiresAt, createdAt: now, updatedAt: now, runCount: 0 }
    const policy: PolicyRow = {
      pdf,
      status: confirmed.status,
      policyJson: JSON.stringify(confirmed.policy),
      reviewReason: null,
    }
    await this.tenants.insert(row, policy)
    await this.commerce.seedSandbox(id)
    const body = { sandboxToken: signToken(id, expiresAt, this.signingKey), expiresAt }
    return { status: 201, body: isEval ? { ...body, policyExtraction: extracted } : body }
  }

  private async admitVisitor(token: string | undefined): Promise<boolean> {
    if (!token) return false
    if (this.guards.verifyTurnstile) return this.guards.verifyTurnstile(token)
    if (!this.guards.turnstileSecret) return false
    return verifyTurnstileToken(token, this.guards.turnstileSecret)
  }

  private async takeCreateSlot(clientIp: string): Promise<{ status: number; body: unknown } | null> {
    if (!this.guards.createLimiter) return null
    const limitInput = { key: clientIp }
    const slot = await this.guards.createLimiter.limit(limitInput)
    if (slot.success) return null
    return fail(429, ERROR_CODE.RATE_LIMITED, 'The sandbox start limit is spent.')
  }

  async launch(
    token: string,
    scenarioId: string,
    chaos: { crashAfterCommit?: boolean; tool?: string; mode?: string; count?: number } | undefined,
    now: number,
    modelMode?: string,
  ) {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    if (!sandbox.tenant.isEval) {
      const blocked = await this.blockRun(sandbox.tenant.id)
      if (blocked) return blocked
    }
    const budgetSpent = await this.budgetSpent(sandbox.tenant.isEval, modelMode, now)
    if (sandbox.tenant.runCount >= SANDBOX_MAX_RUNS) return fail(429, ERROR_CODE.RATE_LIMITED, 'The sandbox run cap is spent.')
    const runNumber = await this.tenants.takeRunNumber(sandbox.tenant.id, now)
    if (runNumber === null) return fail(401, ERROR_CODE.UNAUTHORIZED, 'The sandbox token is invalid.')
    const request = { tenantId: sandbox.tenant.id, scenarioId, runNumber, chaos, now, modelMode, budgetSpent }
    try {
      const result = await this.runs.launch(request)
      await this.flushResult(sandbox.tenant.id, result)
      return result
    } catch (error) {
      console.error(error)
      throw error
    }
  }

  async postDispute(token: string, body: DisputeBody, now: number, modelMode?: string, chaos?: ChaosInput) {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    if (!sandbox.tenant.isEval) {
      const blocked = await this.blockRun(sandbox.tenant.id)
      if (blocked) return blocked
    }
    const budgetSpent = await this.budgetSpent(sandbox.tenant.isEval, modelMode, now)
    if (sandbox.tenant.runCount >= SANDBOX_MAX_RUNS) return fail(429, ERROR_CODE.RATE_LIMITED, 'The sandbox run cap is spent.')
    const postInput = { tenantId: sandbox.tenant.id, body, now, modelMode, chaos, budgetSpent }
    const result = await this.runs.post(postInput)
    if (result.status === 202) await this.tenants.takeRunNumber(sandbox.tenant.id, now)
    await this.flushResult(sandbox.tenant.id, result)
    return result
  }

  async listDisputes(token: string, status: string | null, cursor: string | null, limit: number, now: number) {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    if (!this.index) return { status: 200, body: { disputes: [], nextCursor: null } }
    const capped = Math.min(Math.max(limit, 1), LIST_LIMIT.MAX)
    const rows = await listDisputes(this.index, sandbox.tenant.id, status, parseCursor(cursor), capped)
    const disputes = await Promise.all(rows.map((row) => this.withCaseFacts(sandbox.tenant.id, row)))
    const last = rows.at(-1)
    const nextCursor = last ? `${last.updatedAt}|${last.disputeId}` : null
    return { status: 200, body: { disputes, nextCursor } }
  }

  private async withCaseFacts(tenantId: string, row: { disputeId: string }): Promise<unknown> {
    const read = await this.runs.read(tenantId, row.disputeId)
    if (read.status !== 200 || typeof read.body !== 'object' || read.body === null) return row
    return { ...row, ...read.body, steps: undefined }
  }

  async getDispute(token: string, disputeId: string, now: number) {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    const result = await this.runs.read(sandbox.tenant.id, disputeId)
    await this.runs.flush(sandbox.tenant.id, disputeId)
    return result
  }

  async resumeDispute(token: string, disputeId: string, decision: string, expectedVersion: number, reason: string | undefined, lineIds: string[] | undefined, now: number) {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    const request = { tenantId: sandbox.tenant.id, disputeId, decision, expectedVersion, reason, lineIds }
    const result = await this.runs.resume(request)
    await this.flushResult(sandbox.tenant.id, result)
    return result
  }

  private async blockRun(tenantId: string): Promise<{ status: number; body: unknown } | null> {
    if (this.guards.spend && !(await this.guards.spend.takeRun(tenantId))) {
      return fail(429, ERROR_CODE.RATE_LIMITED, 'The sandbox run cap is spent.')
    }
    if (!this.guards.runLimiter) return null
    const limitInput = { key: tenantId }
    const slot = await this.guards.runLimiter.limit(limitInput)
    if (slot.success) return null
    return fail(429, ERROR_CODE.RATE_LIMITED, 'The sandbox run limit is spent.')
  }

  private async budgetSpent(isEval: boolean, modelMode: string | undefined, now: number): Promise<boolean> {
    if (isEval || modelMode !== MODEL_MODE.LIVE || !this.guards.spend) return false
    const reserved = await this.guards.spend.reserve(now)
    return !reserved
  }

  private async flushResult(tenantId: string, result: { status: number; body: unknown }): Promise<void> {
    if (typeof result.body !== 'object' || result.body === null || !('disputeId' in result.body)) return
    const disputeId = result.body.disputeId
    if (typeof disputeId !== 'string') return
    await this.runs.flush(tenantId, disputeId)
  }

  private async readTenant(token: string, now: number): Promise<{ ok: true; tenant: TenantRow } | { ok: false; status: number; body: unknown }> {
    const parsed = parseToken(token, this.signingKey)
    if (!parsed) return { ok: false, ...fail(401, ERROR_CODE.UNAUTHORIZED, 'The sandbox token is invalid.') }
    if (parsed.expiresAt <= now) return { ok: false, ...fail(401, ERROR_CODE.UNAUTHORIZED, 'The sandbox token is expired.') }
    const tenant = await this.tenants.read(parsed.id)
    if (!tenant) return { ok: false, ...fail(401, ERROR_CODE.UNAUTHORIZED, 'The sandbox token is invalid.') }
    return { ok: true, tenant }
  }
}

function commerceFrom(runs: RunDirectory | undefined): Commerce {
  if (runs instanceof MemoryRunDirectory) return runs.commerce
  return new MemoryCommerce()
}

function memoryCommerce(commerce: Commerce): MemoryCommerce {
  if (commerce instanceof MemoryCommerce) return commerce
  return new MemoryCommerce()
}

function parseCursor(cursor: string | null): { updatedAt: number; disputeId: string } | null {
  if (cursor === null || cursor.length === 0) return null
  const split = cursor.indexOf('|')
  if (split <= 0) return null
  const updatedAt = Number(cursor.slice(0, split))
  const disputeId = cursor.slice(split + 1)
  if (!Number.isFinite(updatedAt) || disputeId.length === 0) return null
  return { updatedAt, disputeId }
}

function secretMatches(header: string | undefined, secret: string): boolean {
  if (!header || secret.length === 0) return false
  const left = Buffer.from(header)
  const right = Buffer.from(secret)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

async function verifyTurnstileToken(token: string, secret: string): Promise<boolean> {
  const fields = { secret, response: token }
  const body = new URLSearchParams(fields)
  const init = { method: HTTP_METHOD.POST, body }
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', init)
  if (!response.ok) return false
  const payload = (await response.json()) as { success?: boolean }
  return payload.success === true
}

function fail(status: number, code: string, message: string): { status: number; body: unknown } {
  return { status, body: { error: { code, message } } }
}

function signToken(id: string, expiresAt: number, signingKey: string): string {
  const payload = `${id}.${expiresAt}`
  const sig = createHmac('sha256', signingKey).update(payload).digest('hex')
  return `${payload}.${sig}`
}

function parseToken(token: string, signingKey: string): { id: string; expiresAt: number } | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [id, expires, sig] = parts
  if (!id || !expires || !sig) return null
  const expected = createHmac('sha256', signingKey).update(`${id}.${expires}`).digest('hex')
  const left = Buffer.from(sig)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null
  return { id, expiresAt: Number(expires) }
}
