import {
  ACTION_TYPE,
  OrderResult,
  READ_TOOL,
  SHIPMENT_STATUS,
  STEP_KIND,
  STEP_STATUS,
  ShipmentResult,
  type ClaimType,
  type ShipmentStatus,
} from 'refund-guard-domain'

import { lineListName } from '../catalog/labels.ts'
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

export function readCaseHeading(steps: DisputeStep[], customerMessage?: string | null): { title: string; complaint: string | null } {
  const lines = readOrderLines(steps)
  const title = lines.length > 0 ? lines.map((line) => lineListName(lines, line)).join(', ') : 'Complaint'
  const complaint = customerMessage && customerMessage.length > 0 ? customerMessage : readComplaint(steps)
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

export function readLineRecords(steps: DisputeStep[]): { lineId: string; description: string; amountMinor: number; status: ShipmentStatus; deliveredAt: number | null; damageReported: boolean; shipmentRead: boolean }[] {
  const lines = readOrderLines(steps)
  return lines.map((line) => {
    const shipment = shipmentFor(steps, line.lineId)
    return {
      lineId: line.lineId,
      description: line.description,
      amountMinor: line.amountMinor,
      status: shipment?.status ?? SHIPMENT_STATUS.DELIVERED,
      deliveredAt: shipment?.deliveredAt ?? null,
      damageReported: shipment?.damageReported ?? false,
      shipmentRead: shipment !== null,
    }
  })
}

function shipmentFor(steps: DisputeStep[], lineId: string): { status: ShipmentStatus; deliveredAt: number | null; damageReported: boolean } | null {
  const order = steps.find(
    (entry) => entry.kind === STEP_KIND.TOOL && entry.name === READ_TOOL.GET_ORDER && entry.status === STEP_STATUS.SUCCEEDED,
  )
  if (!order) return null
  const parsed = OrderResult.safeParse(order.output)
  if (!parsed.success) return null
  const line = parsed.data.lines.find((entry) => entry.lineId === lineId)
  if (!line) return null
  const box = steps.find((entry) => {
    if (entry.kind !== STEP_KIND.TOOL || entry.name !== READ_TOOL.GET_SHIPMENT_TRACKING || entry.status !== STEP_STATUS.SUCCEEDED) return false
    const shipment = ShipmentResult.safeParse(entry.output)
    return shipment.success && shipment.data.trackingId === line.trackingId
  })
  if (!box) return null
  const shipment = ShipmentResult.safeParse(box.output)
  if (!shipment.success) return null
  return { status: shipment.data.status, deliveredAt: shipment.data.deliveredAt, damageReported: shipment.data.damageReported }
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
