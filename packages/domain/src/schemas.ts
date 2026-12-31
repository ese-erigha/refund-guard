import { z } from 'zod'
import {
  BRIEF_MAX_SENTENCES,
  BRIEF_SENTENCE_MAX_CHARS,
  CUSTOMER_MESSAGE_MAX_CHARS,
  DISPUTE_ID_PATTERN,
  HANDOFF_REASON_MAX_CHARS,
  MAX_CLAIM_ITEMS,
} from './constants.ts'
import {
  CLAIM_READ,
  COMMENT_CHECK,
  CLAIM_TYPE,
  MODEL_ANSWER,
  READ_TOOL,
  RECOMMENDATION,
  REMEDY,
  RISK_TIER,
  SHIPMENT_EVENT,
  SHIPMENT_STATUS,
} from './sets.ts'

const claimTypes = [CLAIM_TYPE.LOST, CLAIM_TYPE.DAMAGED, CLAIM_TYPE.OTHER] as const
const remedies = [REMEDY.REFUND, REMEDY.REPLACEMENT] as const
const recommendations = [RECOMMENDATION.APPROVE, RECOMMENDATION.REJECT, RECOMMENDATION.UNSURE] as const
const riskTiers = [RISK_TIER.LOW, RISK_TIER.MEDIUM, RISK_TIER.HIGH] as const
const shipmentStatuses = [
  SHIPMENT_STATUS.IN_TRANSIT,
  SHIPMENT_STATUS.DELIVERED,
  SHIPMENT_STATUS.LOST,
  SHIPMENT_STATUS.RETURNED,
] as const
const shipmentEvents = [
  SHIPMENT_EVENT.SCAN,
  SHIPMENT_EVENT.DELAY,
  SHIPMENT_EVENT.EXCEPTION,
  SHIPMENT_EVENT.DAMAGE,
  SHIPMENT_EVENT.DELIVERED,
] as const

const claimItem = z
  .object({
    lineId: z.string().min(1).max(64),
    claimType: z.enum(claimTypes),
  })
  .strict()

function uniqueLineIds(items: { lineId: string }[], context: z.RefinementCtx): void {
  const seen = new Set<string>()
  for (const item of items) {
    if (seen.has(item.lineId)) {
      context.addIssue({ code: 'custom', message: 'A line appears twice.' })
      return
    }
    seen.add(item.lineId)
  }
}

export const DisputeInput = z
  .object({
    disputeId: z.string().regex(DISPUTE_ID_PATTERN),
    orderId: z.string().min(1).max(64),
    userId: z.string().min(1).max(64),
    customerMessage: z.string().max(CUSTOMER_MESSAGE_MAX_CHARS),
    claim: z
      .object({
        remedy: z.enum(remedies).optional(),
        items: z.array(claimItem).min(1).max(MAX_CLAIM_ITEMS).optional(),
        handoffReason: z.string().max(HANDOFF_REASON_MAX_CHARS).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

const CallGetOrder = z
  .object({
    type: z.literal(MODEL_ANSWER.CALL_TOOL),
    tool: z.literal(READ_TOOL.GET_ORDER),
    args: z.object({ orderId: z.string() }).strict(),
  })
  .strict()

const CallGetShipment = z
  .object({
    type: z.literal(MODEL_ANSWER.CALL_TOOL),
    tool: z.literal(READ_TOOL.GET_SHIPMENT_TRACKING),
    args: z.object({ trackingId: z.string() }).strict(),
  })
  .strict()

const CallGetRisk = z
  .object({
    type: z.literal(MODEL_ANSWER.CALL_TOOL),
    tool: z.literal(READ_TOOL.GET_USER_RISK_PROFILE),
    args: z.object({ userId: z.string() }).strict(),
  })
  .strict()

export const ProposeResolution = z
  .object({
    type: z.literal(MODEL_ANSWER.PROPOSE_RESOLUTION),
    remedy: z.enum(remedies),
    items: z.array(claimItem).min(1).max(MAX_CLAIM_ITEMS),
    rationale: z.string().max(500),
  })
  .strict()
  .superRefine((value, context) => {
    uniqueLineIds(value.items, context)
  })

const RequestHuman = z
  .object({
    type: z.literal(MODEL_ANSWER.REQUEST_HUMAN),
    reason: z.string().min(1).max(HANDOFF_REASON_MAX_CHARS),
    candidateLineIds: z.array(z.string()).min(1).max(MAX_CLAIM_ITEMS),
  })
  .strict()

export const ModelOutput = z.union([CallGetOrder, CallGetShipment, CallGetRisk, ProposeResolution, RequestHuman])

const ClaimFound = z
  .object({
    type: z.literal(CLAIM_READ.CLAIM),
    remedy: z.enum(remedies),
    items: z.array(claimItem).min(1).max(MAX_CLAIM_ITEMS),
  })
  .strict()
  .superRefine((value, context) => {
    uniqueLineIds(value.items, context)
  })

const NoClaim = z
  .object({
    type: z.literal(CLAIM_READ.NO_CLAIM),
    reason: z.string().min(1).max(HANDOFF_REASON_MAX_CHARS),
  })
  .strict()

export const ClaimRead = z.union([ClaimFound, NoClaim])

const CommentMatch = z
  .object({
    type: z.literal(COMMENT_CHECK.MATCH),
  })
  .strict()

const CommentConflict = z
  .object({
    type: z.literal(COMMENT_CHECK.CONFLICT),
    reason: z.string().min(1).max(HANDOFF_REASON_MAX_CHARS),
  })
  .strict()

export const CommentCheck = z.union([CommentMatch, CommentConflict])

const BriefSentence = z
  .object({
    text: z.string().min(1).max(BRIEF_SENTENCE_MAX_CHARS),
    sourceSeqs: z.array(z.number().int()).min(1),
  })
  .strict()

export const Brief = z
  .object({
    sentences: z.array(BriefSentence).min(1).max(BRIEF_MAX_SENTENCES),
    recommendation: z.enum(recommendations),
    recommendationReason: BriefSentence,
  })
  .strict()

export const OrderResult = z
  .object({
    orderId: z.string(),
    userId: z.string(),
    currency: z.string(),
    placedAt: z.number().int(),
    totalMinor: z.number().int(),
    refundedMinor: z.number().int(),
    lines: z.array(
      z
        .object({
          lineId: z.string(),
          sku: z.string(),
          description: z.string(),
          quantity: z.number().int(),
          unitPriceMinor: z.number().int(),
          trackingId: z.string(),
        })
        .strict(),
    ),
  })
  .strict()

export const ShipmentResult = z
  .object({
    trackingId: z.string(),
    orderId: z.string(),
    carrier: z.string(),
    status: z.enum(shipmentStatuses),
    deliveredAt: z.number().int().nullable(),
    damageReported: z.boolean(),
    events: z.array(
      z
        .object({
          kind: z.enum(shipmentEvents),
          occurredAt: z.number().int(),
        })
        .strict(),
    ),
  })
  .strict()

export const RiskResult = z
  .object({
    userId: z.string(),
    accountCreatedAt: z.number().int(),
    returnsLast30Days: z.number().int(),
    riskTier: z.enum(riskTiers),
  })
  .strict()

export const RefundReceipt = z
  .object({
    refundId: z.string(),
    amountMinor: z.number().int(),
    currency: z.string(),
    idempotencyKey: z.string(),
    createdAt: z.number().int(),
  })
  .strict()

export const ReplacementReceipt = z
  .object({
    replacementId: z.string(),
    lineIds: z.array(z.string()),
    idempotencyKey: z.string(),
    createdAt: z.number().int(),
  })
  .strict()
