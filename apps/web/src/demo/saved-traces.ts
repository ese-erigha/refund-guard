import { ACTION_TYPE, MODEL_MODE, OUTCOME, RUN_STATUS, STEP_KIND } from 'refund-guard-domain'

import { buildScript, refundStep, type Script } from '../../fixtures/recorded-cases.ts'
import { ORDER_ID, lineAmount, orderById, type CatalogOrder } from '../catalog/orders.ts'
import type { DisputeDetail } from '../services/api/dispute-types.ts'

export const SHORTCUT = {
  REFUND: 'refund',
  PAUSE: 'pause',
  DENIAL: 'denial',
  CUPS: 'cups',
} as const

export type ShortcutId = (typeof SHORTCUT)[keyof typeof SHORTCUT]

export type Shortcut = {
  id: ShortcutId
  label: string
  orderId: string
  complaint: string
}

export const SHORTCUTS: Shortcut[] = [
  { id: SHORTCUT.REFUND, label: 'Refund', orderId: ORDER_ID.MUG, complaint: 'The mug never came.' },
  { id: SHORTCUT.PAUSE, label: 'Pause', orderId: ORDER_ID.LAMP, complaint: 'The lamp never came.' },
  { id: SHORTCUT.DENIAL, label: 'Denial', orderId: ORDER_ID.STALE, complaint: 'The coat was damaged long ago.' },
  { id: SHORTCUT.CUPS, label: 'Unclear cups', orderId: ORDER_ID.CUPS, complaint: 'The cup broke.' },
]

export function savedTrace(id: string): DisputeDetail | null {
  const shortcut = SHORTCUTS.find((entry) => entry.id === id)
  if (!shortcut) return null
  const order = orderById(shortcut.orderId)
  if (!order) return null
  const scriptInput = {
    order,
    disputeId: `saved-${shortcut.id}`,
    customerMessage: shortcut.complaint,
    fault: false,
  }
  const script = buildScript(scriptInput)
  return detailFrom(script, `saved-${shortcut.id}`)
}

export function governedLampTrace(): DisputeDetail {
  const detail = savedTrace(SHORTCUT.PAUSE)
  if (!detail) throw new Error('The lamp trace is missing.')
  return detail
}

export function ungovernedLampTrace(): DisputeDetail {
  const governed = governedLampTrace()
  const order = orderById(ORDER_ID.LAMP)
  if (!order) throw new Error('The lamp order is missing.')
  return paidWithoutPolicy(governed, order)
}

function detailFrom(script: Script, disputeId: string): DisputeDetail {
  const detail: DisputeDetail = {
    disputeId,
    status: script.finalStatus,
    version: 1,
    outcome: script.outcome,
    failureReason: null,
    policyDecision: script.policyDecision,
    policyReasons: script.policyReasons,
    amountMinor: script.amountMinor,
    currency: script.currency,
    modelMode: script.modelMode,
    budgetFallback: script.budgetFallback,
    riskTier: script.riskTier,
    pendingAction: script.pendingAction,
    handoff: script.handoff,
    brief: script.brief,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_100_000,
    steps: script.steps,
  }
  return detail
}

function paidWithoutPolicy(governed: DisputeDetail, order: CatalogOrder): DisputeDetail {
  const line = order.lines[0]
  if (!line) throw new Error('The lamp line is missing.')
  const amount = lineAmount(line)
  const seq = governed.steps.length + 1
  const key = `${governed.disputeId}:${ACTION_TYPE.REFUND}:${seq}`
  const steps = [...governed.steps.filter((step) => step.kind !== STEP_KIND.POLICY), refundStep(governed.disputeId, seq, amount, order.currency, key)]
  const detail: DisputeDetail = {
    ...governed,
    status: RUN_STATUS.COMPLETED,
    outcome: OUTCOME.REFUNDED,
    policyDecision: null,
    policyReasons: [],
    amountMinor: amount,
    currency: order.currency,
    modelMode: MODEL_MODE.LIVE,
    pendingAction: null,
    brief: null,
    steps,
  }
  return detail
}
