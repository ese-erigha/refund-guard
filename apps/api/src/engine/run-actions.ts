import { MemoryCommerce, STALE_REFERENCE_NOW } from 'commerce'
import { CUSTOMER_MESSAGE_MAX_CHARS, MODEL_MODE, RUN_STATUS } from 'refund-guard-domain'
import { notFound, runSummary, type ActionResult } from './run-summary.ts'
import { createRun, drive, requestHash, resume, type BriefClient, type DisputeBody, type Plan, type RunRecord } from './run.ts'

export type ChaosInput = {
  crashAfterCommit?: boolean
  tool?: string
  mode?: string
  count?: number
}

export type RunSlot = {
  commerce: MemoryCommerce
  load(disputeId: string): Promise<RunRecord | null>
  save(run: RunRecord): Promise<void>
}

export function scenarioDisputeId(scenarioId: string, runNumber: number): string {
  return `${scenarioId}-${runNumber}`
}

export function ensureSeed(commerce: MemoryCommerce, tenantId: string): void {
  if (commerce.listScenarios(tenantId).length > 0) return
  commerce.seedSandbox(tenantId)
}

export async function performLaunch(
  slot: RunSlot,
  input: LaunchInput,
  plan?: (run: RunRecord) => Plan | Promise<Plan>,
  client?: BriefClient,
): Promise<ActionResult> {
  ensureSeed(slot.commerce, input.tenantId)
  const disputeId = scenarioDisputeId(input.scenarioId, input.runNumber)
  const existing = await slot.load(disputeId)
  if (existing) return { status: 202, body: { disputeId } }
  const scenario = slot.commerce.scenario(input.tenantId, input.scenarioId)
  if (!scenario) return notFound('The scenario was not found.')
  applyChaos(slot.commerce, input.tenantId, input.chaos)
  const body: DisputeBody = {
    disputeId,
    orderId: scenario.orderId,
    userId: scenario.userId,
    customerMessage: scenario.title,
    claim: scenario.claim,
  }
  const run = createRun({
    tenantId: input.tenantId,
    body,
    now: STALE_REFERENCE_NOW,
    modelMode: input.modelMode === MODEL_MODE.LIVE ? MODEL_MODE.LIVE : MODEL_MODE.SCRIPTED,
    budgetSpent: input.budgetSpent === true,
    crashAfterCommit: input.chaos?.crashAfterCommit ?? false,
  })
  await drive(run, slot.commerce, plan, client)
  if (run.hold && run.status === RUN_STATUS.RUNNING) await drive(run, slot.commerce, plan, client)
  await slot.save(run)
  return { status: 202, body: { disputeId } }
}

export type LaunchInput = {
  tenantId: string
  scenarioId: string
  runNumber: number
  chaos?: ChaosInput
  now: number
  modelMode?: string
  budgetSpent?: boolean
}

export async function performPost(
  slot: RunSlot,
  input: { tenantId: string; body: DisputeBody; now: number; modelMode?: string; chaos?: ChaosInput; budgetSpent?: boolean },
): Promise<ActionResult> {
  ensureSeed(slot.commerce, input.tenantId)
  if (!input.body.disputeId) {
    return { status: 400, body: { error: { code: 'bad_request', message: 'The dispute id is required.' } } }
  }
  if (input.body.customerMessage.length > CUSTOMER_MESSAGE_MAX_CHARS) {
    return { status: 400, body: { error: { code: 'bad_request', message: 'The message is too long.' } } }
  }
  applyChaos(slot.commerce, input.tenantId, input.chaos)
  const existing = await slot.load(input.body.disputeId)
  if (existing && existing.requestHash === requestHash(input.body)) return { status: 200, body: runSummary(existing) }
  if (existing) return { status: 409, body: { error: { code: 'DISPUTE_ID_CONFLICT', message: 'The dispute id was reused.' } } }
  const run = createRun({
    tenantId: input.tenantId,
    body: input.body,
    now: input.now,
    modelMode: input.modelMode === MODEL_MODE.LIVE ? MODEL_MODE.LIVE : MODEL_MODE.SCRIPTED,
    budgetSpent: input.budgetSpent === true,
    crashAfterCommit: input.chaos?.crashAfterCommit ?? false,
    chaos: input.chaos ?? null,
  })
  await slot.save(run)
  return { status: 202, body: { disputeId: input.body.disputeId, status: RUN_STATUS.PENDING, version: 1 } }
}

export async function continueRun(
  slot: RunSlot,
  disputeId: string,
  plan?: (run: RunRecord) => Plan | Promise<Plan>,
  client?: BriefClient,
): Promise<void> {
  const run = await slot.load(disputeId)
  if (!run) return
  if (run.status !== RUN_STATUS.PENDING && run.status !== RUN_STATUS.RUNNING) return
  ensureSeed(slot.commerce, run.tenantId)
  applyChaos(slot.commerce, run.tenantId, run.chaos ?? undefined)
  const save = (next: RunRecord) => slot.save(next)
  await drive(run, slot.commerce, plan, client, save)
  if (run.hold && run.status === RUN_STATUS.RUNNING) await drive(run, slot.commerce, plan, client, save)
  await slot.save(run)
}

export async function performRead(slot: RunSlot, disputeId: string): Promise<ActionResult> {
  const run = await slot.load(disputeId)
  if (!run) return notFound('The dispute was not found.')
  return { status: 200, body: runSummary(run) }
}

export async function performResume(
  slot: RunSlot,
  input: { disputeId: string; decision: string; expectedVersion: number; reason?: string; lineIds?: string[] },
): Promise<ActionResult> {
  const run = await slot.load(input.disputeId)
  if (!run) return notFound('The dispute was not found.')
  ensureSeed(slot.commerce, run.tenantId)
  const result = await resume(run, slot.commerce, input.decision, input.expectedVersion, input.reason, input.lineIds)
  if (result.status !== 200) {
    return {
      status: result.status,
      body: { error: { code: result.code ?? 'conflict', message: 'The dispute could not be resumed.' }, summary: runSummary(run) },
    }
  }
  await slot.save(run)
  return { status: 200, body: runSummary(run) }
}

function applyChaos(commerce: MemoryCommerce, tenantId: string, chaos: ChaosInput | undefined): void {
  if (!chaos?.tool || !chaos.mode || !chaos.count) return
  commerce.setChaosRule(tenantId, chaos.tool, chaos.mode, chaos.count)
}
