import { ACTION_TYPE, READ_TOOL, STEP_KIND, STEP_STATUS } from 'refund-guard-domain'

import type { DisputeStep } from '../services/api/dispute-types.ts'
import { MODEL_ANSWER } from './model-answer.ts'

export function stepCaption(step: DisputeStep): string {
  if (step.kind === STEP_KIND.ERROR) return 'The run stopped after the refund.'
  if (step.status === STEP_STATUS.FAILED && step.name === READ_TOOL.GET_ORDER) return 'The order lookup failed.'
  if (step.kind === STEP_KIND.TOOL && step.name === READ_TOOL.GET_ORDER) return 'Read the order.'
  if (step.kind === STEP_KIND.TOOL && step.name === READ_TOOL.GET_SHIPMENT_TRACKING) return 'Read the box.'
  if (step.kind === STEP_KIND.TOOL && step.name === READ_TOOL.GET_USER_RISK_PROFILE) return 'Read the customer.'
  if (step.kind === STEP_KIND.TOOL && step.name === ACTION_TYPE.REFUND) return 'Sent the refund.'
  if (isReplayed(step)) return 'Found the same refund. No second payment.'
  if (step.kind === STEP_KIND.POLICY) return 'Checked the policy.'
  if (step.kind === STEP_KIND.DECISION) return 'Recorded the decision.'
  if (step.kind === STEP_KIND.MODEL) return modelCaption(step)
  if (step.status === STEP_STATUS.FAILED) return step.errorMessage ?? 'The step failed.'
  return 'Recorded a step.'
}

export function stepMeta(step: DisputeStep): string {
  const parts = [`Attempt ${step.attempt}`]
  if (step.latencyMs !== null) parts.push(`${step.latencyMs} ms`)
  if (step.inputTokens !== null && step.outputTokens !== null) {
    parts.push(`${step.inputTokens} in, ${step.outputTokens} out`)
  }
  if (step.idempotencyKey !== null) parts.push(step.idempotencyKey)
  return parts.join(', ')
}

function modelCaption(step: DisputeStep): string {
  if (!isRecord(step.output)) return 'Named the item.'
  if (step.output.type === MODEL_ANSWER.REQUEST_HUMAN) return 'Asked for a person.'
  if (typeof step.output.rationale === 'string' && step.output.rationale.length > 0) return step.output.rationale
  return 'Named the item.'
}

function isReplayed(step: DisputeStep): boolean {
  return isRecord(step.output) && step.output.replayed === true
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
