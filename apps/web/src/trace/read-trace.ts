import {
  ACTION_TYPE,
  OrderResult,
  READ_TOOL,
  STEP_KIND,
  STEP_STATUS,
  type ClaimType,
  type ShipmentStatus,
} from 'refund-guard-domain'

import type { DisputeStep } from '../services/api/dispute-types.ts'
import { readPolicyItems } from './policy-step.ts'

export type OrderLineView = {
  lineId: string
  description: string
  amountMinor: number
}

export type MatchedItem = {
  lineId: string
  description: string
  claimType: ClaimType
  amountMinor: number
  boxStatus: ShipmentStatus
  damageReported: boolean
}

export function readCaseHeading(steps: DisputeStep[], disputeId: string): { title: string; complaint: string | null } {
  const lines = readOrderLines(steps)
  const title = lines.length > 0 ? lines.map((line) => line.description).join(', ') : disputeId
  const complaint = readComplaint(steps)
  return { title, complaint }
}

function readComplaint(steps: DisputeStep[]): string | null {
  const step = steps.find((entry) => entry.kind === STEP_KIND.MODEL)
  if (!step || !isRecord(step.input)) return null
  const message = step.input.customerMessage
  if (typeof message !== 'string' || message.length === 0) return null
  return message
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function readOrderLines(steps: DisputeStep[]): OrderLineView[] {
  const step = steps.find(
    (entry) => entry.kind === STEP_KIND.TOOL && entry.name === READ_TOOL.GET_ORDER && entry.status === STEP_STATUS.SUCCEEDED,
  )
  if (!step) return []
  const parsed = OrderResult.safeParse(step.output)
  if (!parsed.success) return []
  return parsed.data.lines.map((line) => {
    const view: OrderLineView = {
      lineId: line.lineId,
      description: line.description,
      amountMinor: line.quantity * line.unitPriceMinor,
    }
    return view
  })
}

export function readMatchedItems(steps: DisputeStep[]): MatchedItem[] {
  const policy = steps.find((entry) => entry.kind === STEP_KIND.POLICY)
  if (!policy) return []
  const lines = readOrderLines(steps)
  const items: MatchedItem[] = []
  for (const item of readPolicyItems(policy.output)) {
    const line = lines.find((entry) => entry.lineId === item.lineId)
    const matched: MatchedItem = {
      lineId: item.lineId,
      description: line?.description ?? item.lineId,
      claimType: item.claimType,
      amountMinor: item.amountMinor,
      boxStatus: item.shipment.status,
      damageReported: item.shipment.damageReported,
    }
    items.push(matched)
  }
  return items
}

export function paymentKeys(steps: DisputeStep[]): string[] {
  const keys: string[] = []
  for (const step of steps) {
    if (step.name !== ACTION_TYPE.REFUND) continue
    if (step.status !== STEP_STATUS.SUCCEEDED) continue
    if (step.idempotencyKey === null) continue
    keys.push(step.idempotencyKey)
  }
  return keys
}
