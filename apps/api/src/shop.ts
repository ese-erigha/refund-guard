import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { POLICY_PROSE, SANDBOX_MAX_RUNS, SANDBOX_TTL_HOURS, extractPolicy, readPolicyText, renderPolicyPdf } from 'refund-guard-domain'
import { POLICY_ROW_STATUS, MemoryTenantDirectory, type PolicyRow, type TenantDirectory, type TenantRow } from './engine/tenant-directory.ts'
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
}

export class Shop {
  private readonly evalToken: string
  private readonly signingKey: string
  private readonly tenants: TenantDirectory
  private readonly runs: RunDirectory

  constructor(evalToken: string, signingKey: string, stores?: ShopStores) {
    this.evalToken = evalToken
    this.signingKey = signingKey
    this.tenants = stores?.tenants ?? new MemoryTenantDirectory()
    this.runs = stores?.runs ?? new MemoryRunDirectory()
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

  async launch(token: string, scenarioId: string, chaos: { crashAfterCommit?: boolean; tool?: string; mode?: string; count?: number } | undefined, now: number) {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    if (sandbox.tenant.runCount >= SANDBOX_MAX_RUNS) return fail(429, SHOP_CODE.RATE_LIMITED, 'The sandbox run cap is spent.')
    const runNumber = await this.tenants.takeRunNumber(sandbox.tenant.id, now)
    if (runNumber === null) return fail(401, SHOP_CODE.UNAUTHORIZED, 'The sandbox token is invalid.')
    const request = { tenantId: sandbox.tenant.id, scenarioId, runNumber, chaos, now }
    try {
      return await this.runs.launch(request)
    } catch (error) {
      console.error(error)
      throw error
    }
  }

  async postDispute(token: string, body: DisputeBody, now: number) {
    const sandbox = await this.readTenant(token, now)
    if (!sandbox.ok) return sandbox
    if (sandbox.tenant.runCount >= SANDBOX_MAX_RUNS) return fail(429, SHOP_CODE.RATE_LIMITED, 'The sandbox run cap is spent.')
    const result = await this.runs.post({ tenantId: sandbox.tenant.id, body, now })
    if (result.status === 202) await this.tenants.takeRunNumber(sandbox.tenant.id, now)
    return result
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
    return this.runs.resume(request)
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
