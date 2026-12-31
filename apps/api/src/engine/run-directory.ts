import { MemoryCommerce } from 'commerce'
import {
  continueRun,
  performLaunch,
  performPost,
  performRead,
  performResume,
  scenarioDisputeId,
  type ChaosInput,
  type LaunchInput,
} from './run-actions.ts'
import type { DisputeMessage } from './project-dispute.ts'
import type { ActionResult } from './run-summary.ts'
import type { DisputeBody, RunRecord } from './run.ts'

export interface RunDirectory {
  launch(input: LaunchInput): Promise<ActionResult>
  post(input: { tenantId: string; body: DisputeBody; now: number; modelMode?: string; chaos?: import('./run-actions.ts').ChaosInput; budgetSpent?: boolean }): Promise<ActionResult>
  read(tenantId: string, disputeId: string): Promise<ActionResult>
  resume(input: ResumeInput): Promise<ActionResult>
  flush(tenantId: string, disputeId: string): Promise<void>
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
  readonly commerce: MemoryCommerce
  private readonly runs = new Map<string, RunRecord>()

  constructor(commerce = new MemoryCommerce()) {
    this.commerce = commerce
  }

  launch(input: LaunchInput): Promise<ActionResult> {
    return performLaunch(this.slot(input.tenantId), input)
  }

  async post(input: { tenantId: string; body: DisputeBody; now: number; modelMode?: string; chaos?: import('./run-actions.ts').ChaosInput; budgetSpent?: boolean }): Promise<ActionResult> {
    const accepted = await performPost(this.slot(input.tenantId), input)
    if (accepted.status === 202 && input.body.disputeId) await continueRun(this.slot(input.tenantId), input.body.disputeId)
    return accepted
  }

  read(tenantId: string, disputeId: string): Promise<ActionResult> {
    return performRead(this.slot(tenantId), disputeId)
  }

  resume(input: ResumeInput): Promise<ActionResult> {
    return performResume(this.slot(input.tenantId), input)
  }

  async flush(tenantId: string, disputeId: string): Promise<void> {
    void tenantId
    void disputeId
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

export type EventQueue = {
  send(body: unknown): Promise<void>
}

export type DisputeRunRpc = {
  launch(input: LaunchInput): Promise<ActionResult>
  post(input: { tenantId: string; body: DisputeBody; now: number; modelMode?: string; chaos?: import('./run-actions.ts').ChaosInput; budgetSpent?: boolean }): Promise<ActionResult>
  read(): Promise<ActionResult>
  resume(input: ResumeInput): Promise<ActionResult>
  unsent(): Promise<DisputeMessage[]>
  markSent(ids: number[]): Promise<void>
}

export type DisputeRunNamespace = {
  idFromName(name: string): unknown
  get(id: unknown): DisputeRunRpc
}

export class DurableRunDirectory implements RunDirectory {
  private readonly namespace: DisputeRunNamespace
  private readonly events: EventQueue | null

  constructor(namespace: DisputeRunNamespace, events: EventQueue | null) {
    this.namespace = namespace
    this.events = events
  }

  launch(input: LaunchInput): Promise<ActionResult> {
    return this.stub(input.tenantId, scenarioDisputeId(input.scenarioId, input.runNumber)).launch(input)
  }

  post(input: { tenantId: string; body: DisputeBody; now: number; modelMode?: string; chaos?: import('./run-actions.ts').ChaosInput; budgetSpent?: boolean }): Promise<ActionResult> {
    return this.stub(input.tenantId, input.body.disputeId).post(input)
  }

  read(tenantId: string, disputeId: string): Promise<ActionResult> {
    return this.stub(tenantId, disputeId).read()
  }

  resume(input: ResumeInput): Promise<ActionResult> {
    return this.stub(input.tenantId, input.disputeId).resume(input)
  }

  async flush(tenantId: string, disputeId: string): Promise<void> {
    if (!this.events) return
    const stub = this.stub(tenantId, disputeId)
    const messages = await stub.unsent()
    if (messages.length === 0) return
    for (const message of messages) await this.events.send(message)
    await stub.markSent(messages.map((message) => message.outboxId))
  }

  private stub(tenantId: string, disputeId: string): DisputeRunRpc {
    const id = this.namespace.idFromName(`${tenantId}:${disputeId}`)
    return this.namespace.get(id)
  }
}

export type { ChaosInput }
