import { createHash } from 'node:crypto'
import { ACTION_TYPE, TOOL_ERROR_CODE } from 'refund-guard-domain'

export type RefundRequest = {
  tenantId: string
  orderId: string
  disputeId: string
  amountMinor: number
  currency: string
  idempotencyKey: string
  now: number
}

export type RefundReceipt = {
  refundId: string
  amountMinor: number
  currency: string
  idempotencyKey: string
  createdAt: number
}

export type RefundOutcome =
  | { ok: true; data: RefundReceipt; replayed: boolean }
  | { ok: false; error: { code: string; retryable: boolean; message: string } }

export type LedgerRow = RefundReceipt & { tenantId: string; orderId: string; disputeId: string }
export type KeyRow = { tenantId: string; key: string; requestHash: string; response: RefundReceipt }

export const INSERT_RESULT = {
  OK: 'ok',
  DISPUTE: 'dispute',
  KEY: 'key',
} as const

export type InsertResult = (typeof INSERT_RESULT)[keyof typeof INSERT_RESULT]

export type RefundStore = {
  readKey(tenantId: string, key: string): KeyRow | null
  readDispute(tenantId: string, disputeId: string): LedgerRow | null
  refundableMinor(tenantId: string, orderId: string): number
  insert(ledger: LedgerRow, key: KeyRow): InsertResult
}

export function requestHash(input: RefundRequest): string {
  const body = {
    actionType: ACTION_TYPE.REFUND,
    amountMinor: input.amountMinor,
    currency: input.currency,
    disputeId: input.disputeId,
    orderId: input.orderId,
    tenantId: input.tenantId,
  }
  return createHash('sha256').update(JSON.stringify(body)).digest('hex')
}

export function executeRefund(store: RefundStore, input: RefundRequest): RefundOutcome {
  const hash = requestHash(input)
  const existing = readExisting(store, input, hash)
  if (existing !== null) return existing
  if (store.refundableMinor(input.tenantId, input.orderId) < input.amountMinor) {
    return fail(TOOL_ERROR_CODE.NOT_REFUNDABLE, false, 'The refund is over the refundable balance.')
  }
  const receipt: RefundReceipt = {
    refundId: `refund-${input.disputeId}`,
    amountMinor: input.amountMinor,
    currency: input.currency,
    idempotencyKey: input.idempotencyKey,
    createdAt: input.now,
  }
  const ledger: LedgerRow = { ...receipt, tenantId: input.tenantId, orderId: input.orderId, disputeId: input.disputeId }
  const key: KeyRow = { tenantId: input.tenantId, key: input.idempotencyKey, requestHash: hash, response: receipt }
  const inserted = store.insert(ledger, key)
  if (inserted === INSERT_RESULT.OK) return { ok: true, data: receipt, replayed: false }
  return readExisting(store, input, hash) ?? fail(TOOL_ERROR_CODE.IDEMPOTENCY_KEY_REUSED, false, 'The key was reused.')
}

function readExisting(store: RefundStore, input: RefundRequest, hash: string): RefundOutcome | null {
  const row = store.readKey(input.tenantId, input.idempotencyKey)
  if (row === null) {
    const byDispute = store.readDispute(input.tenantId, input.disputeId)
    if (byDispute === null) return null
    return { ok: true, data: toReceipt(byDispute), replayed: true }
  }
  if (row.requestHash !== hash) {
    return fail(TOOL_ERROR_CODE.IDEMPOTENCY_KEY_REUSED, false, 'The key was reused for a different refund.')
  }
  return { ok: true, data: row.response, replayed: true }
}

function toReceipt(row: LedgerRow): RefundReceipt {
  return {
    refundId: row.refundId,
    amountMinor: row.amountMinor,
    currency: row.currency,
    idempotencyKey: row.idempotencyKey,
    createdAt: row.createdAt,
  }
}

function fail(code: string, retryable: boolean, message: string): RefundOutcome {
  return { ok: false, error: { code, retryable, message } }
}
