import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { POLICY_PROSE, SANDBOX_MAX_RUNS, SANDBOX_TTL_HOURS, extractPolicy, readPolicyText, renderPolicyPdf } from 'refund-guard-domain'
import { LIST_LIMIT, listDisputes } from './engine/project-dispute.ts'
import { POLICY_ROW_STATUS, MemoryTenantDirectory, type PolicyRow, type SqlDatabase, type TenantDirectory, type TenantRow } from './engine/tenant-directory.ts'
import { MemoryRunDirectory, type RunDirectory } from './engine/run-directory.ts'
import type { DisputeBody } from './engine/run.ts'

const SHOP_CODE = {
  UNAUTHORIZED: 'unauthorized',
  RATE_LIMITED: 'rate_limited',
  POLICY: 'policy',
} as const

type ShopStores = {
  tenants: TenantDirectory
  runs: RunDirectory
  index?: SqlDatabase
}

export class Shop {
  private readonly evalToken: string
  private readonly signingKey: string
  private readonly tenants: TenantDirectory
  private readonly runs: RunDirectory
  private readonly index: SqlDatabase | null

  constructor(evalToken: string, signingKey: string, stores?: ShopStores) {
    this.evalToken = evalToken
    this.signingKey = signingKey
    this.tenants = stores?.tenants ?? new MemoryTenantDirectory()
    this.runs = stores?.runs ?? new MemoryRunDirectory()
    this.index = stores?.index ?? null
  }

  async createSandbox(header: string | undefined, now: number): Promise<{ status: number; body: unknown }> {
    if (header !== this.evalToken) return fail(401, SHOP_CODE.UNAUTHORIZED, 'The evaluation token is missing.')
    const pdf = renderPolicyPdf(POLICY_PROSE)
    const extracted = extractPolicy(readPolicyText(pdf))
    if (extracted.status !== POLICY_ROW_STATUS.CONFIRMED) return fail(500, SHOP_CODE.POLICY, 'The policy could not be confirmed.')
    const id = randomUUID()
    const expiresAt = now + SANDBOX_TTL_HOURS * 60 * 60 * 1000
    const row: TenantRow = { id, isEval: true, expiresAt, createdAt: now, updatedAt: now, runCount: 0 }
    const policy: PolicyRow = {
      pdf,
      status: POLICY_ROW_STATUS.CONFIRMED,
      policyJson: JSON.stringify(extracted.policy),
      reviewReason: null,
    }
    await this.tenants.insert(row, policy)
    return { status: 201, body: { sandboxToken: signToken(id, expiresAt, this.signingKey), expiresAt } }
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
    if (sandbox.tenant.runCount >= SANDBOX_MAX_RUNS) return fail(429, SHOP_CODE.RATE_LIMITED, 'The sandbox run cap is spent.')
    const runNumber = await this.tenants.takeRunNumber(sandbox.tenant.id, now)
    if (runNumber === null) return fail(401, SHOP_CODE.UNAUTHORIZED, 'The sandbox token is invalid.')
    const request = { tenantId: sandbox.tenant.id, scenarioId, runNumber, chaos, now, modelMode }
    try {
      const result = await this.runs.launch(request)
      await this.flushResult(sandbox.tenant.id, result)
      return result
    } catch (error) {
      console.error(error)
      throw error
    }
  }

  async postDispute(token: string, body: DisputeBody, now: number, modelMode?: string) {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    if (sandbox.tenant.runCount >= SANDBOX_MAX_RUNS) return fail(429, SHOP_CODE.RATE_LIMITED, 'The sandbox run cap is spent.')
    const result = await this.runs.post({ tenantId: sandbox.tenant.id, body, now, modelMode })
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
    const last = rows.at(-1)
    const nextCursor = last ? `${last.updatedAt}|${last.disputeId}` : null
    return { status: 200, body: { disputes: rows, nextCursor } }
  }

  async getDispute(token: string, disputeId: string, now: number) {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    return this.runs.read(sandbox.tenant.id, disputeId)
  }

  async resumeDispute(token: string, disputeId: string, decision: string, expectedVersion: number, reason: string | undefined, lineIds: string[] | undefined, now: number) {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    const request = { tenantId: sandbox.tenant.id, disputeId, decision, expectedVersion, reason, lineIds }
    const result = await this.runs.resume(request)
    await this.flushResult(sandbox.tenant.id, result)
    return result
  }

  private async flushResult(tenantId: string, result: { status: number; body: unknown }): Promise<void> {
    if (typeof result.body !== 'object' || result.body === null || !('disputeId' in result.body)) return
    const disputeId = result.body.disputeId
    if (typeof disputeId !== 'string') return
    await this.runs.flush(tenantId, disputeId)
  }

  private async readTenant(token: string, now: number): Promise<{ ok: true; tenant: TenantRow } | { ok: false; status: number; body: unknown }> {
    const parsed = parseToken(token, this.signingKey)
    if (!parsed) return { ok: false, ...fail(401, SHOP_CODE.UNAUTHORIZED, 'The sandbox token is invalid.') }
    if (parsed.expiresAt <= now) return { ok: false, ...fail(401, SHOP_CODE.UNAUTHORIZED, 'The sandbox token is expired.') }
    const tenant = await this.tenants.read(parsed.id)
    if (!tenant) return { ok: false, ...fail(401, SHOP_CODE.UNAUTHORIZED, 'The sandbox token is invalid.') }
    return { ok: true, tenant }
  }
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
