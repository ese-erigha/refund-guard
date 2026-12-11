import type { KeyRow, LedgerRow, RefundStore } from './refund.ts'

type StoredKey = KeyRow
type StoredLedger = LedgerRow

export function createMemoryStore(refundableMinor: number): RefundStore & { ledger: StoredLedger[] } {
  const keys: StoredKey[] = []
  const ledger: StoredLedger[] = []
  return {
    ledger,
    readKey(tenantId, key) {
      return keys.find((row) => row.tenantId === tenantId && row.key === key) ?? null
    },
    readDispute(tenantId, disputeId) {
      return ledger.find((row) => row.tenantId === tenantId && row.disputeId === disputeId) ?? null
    },
    refundableMinor(tenantId, orderId) {
      void tenantId
      void orderId
      return refundableMinor
    },
    insert(nextLedger, nextKey) {
      if (ledger.some((row) => row.tenantId === nextLedger.tenantId && row.disputeId === nextLedger.disputeId)) {
        return 'dispute'
      }
      if (keys.some((row) => row.tenantId === nextKey.tenantId && row.key === nextKey.key)) return 'key'
      ledger.push(nextLedger)
      keys.push(nextKey)
      return 'ok'
    },
  }
}
