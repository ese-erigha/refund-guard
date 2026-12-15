import { MemoryCommerce } from 'commerce'
import {
  performLaunch,
  performPost,
  performRead,
  performResume,
  scenarioDisputeId,
  type ChaosInput,
  type LaunchInput,
} from './run-actions.ts'
import type { ActionResult } from './run-summary.ts'
import type { DisputeBody, RunRecord } from './run.ts'

export interface RunDirectory {
  launch(input: LaunchInput): Promise<ActionResult>
  post(input: { tenantId: string; body: DisputeBody; now: number }): Promise<ActionResult>
  read(tenantId: string, disputeId: string): Promise<ActionResult>
  resume(input: ResumeInput): Promise<ActionResult>
}

export type ResumeInput = {
  tenantId: string
  disputeId: string
  decision: string
  expectedVersion: number
  reason?: string
  lineIds?: string[]
}

export class MemoryRunDirectory implements RunDirectory {
  private readonly commerce = new MemoryCommerce()
  private readonly runs = new Map<string, RunRecord>()

  launch(input: LaunchInput): Promise<ActionResult> {
    return performLaunch(this.slot(input.tenantId), input)
  }

  post(input: { tenantId: string; body: DisputeBody; now: number }): Promise<ActionResult> {
    return performPost(this.slot(input.tenantId), input)
  }

  read(tenantId: string, disputeId: string): Promise<ActionResult> {
    return performRead(this.slot(tenantId), disputeId)
  }

  resume(input: ResumeInput): Promise<ActionResult> {
    return performResume(this.slot(input.tenantId), input)
  }

  private slot(tenantId: string) {
    const keyFor = (disputeId: string) => `${tenantId}:${disputeId}`
    return {
      commerce: this.commerce,
      load: async (disputeId: string) => this.runs.get(keyFor(disputeId)) ?? null,
      save: async (run: RunRecord) => {
        this.runs.set(keyFor(run.disputeId), run)
      },
    }
  }
}

export type DisputeRunRpc = {
  launch(input: LaunchInput): Promise<ActionResult>
  post(input: { tenantId: string; body: DisputeBody; now: number }): Promise<ActionResult>
  read(): Promise<ActionResult>
  resume(input: ResumeInput): Promise<ActionResult>
}

export type DisputeRunNamespace = {
  idFromName(name: string): unknown
  get(id: unknown): DisputeRunRpc
}

export class DurableRunDirectory implements RunDirectory {
  private readonly namespace: DisputeRunNamespace

  constructor(namespace: DisputeRunNamespace) {
    this.namespace = namespace
  }

  launch(input: LaunchInput): Promise<ActionResult> {
    return this.stub(input.tenantId, scenarioDisputeId(input.scenarioId, input.runNumber)).launch(input)
  }

  post(input: { tenantId: string; body: DisputeBody; now: number }): Promise<ActionResult> {
    return this.stub(input.tenantId, input.body.disputeId).post(input)
  }

  read(tenantId: string, disputeId: string): Promise<ActionResult> {
    return this.stub(tenantId, disputeId).read()
  }

  resume(input: ResumeInput): Promise<ActionResult> {
    return this.stub(input.tenantId, input.disputeId).resume(input)
  }

  private stub(tenantId: string, disputeId: string): DisputeRunRpc {
    const id = this.namespace.idFromName(`${tenantId}:${disputeId}`)
    return this.namespace.get(id)
  }
}

export type { ChaosInput }
