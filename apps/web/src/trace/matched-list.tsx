import { type ShipmentStatus } from 'refund-guard-domain'

import { carrierRecordLabel, claimLabel } from '../catalog/labels.ts'
import { formatMinor } from '../catalog/money.ts'
import type { DisputeDetail } from '../services/api/dispute-types.ts'
import { readMatchedItems } from './read-trace.ts'

function recordInput(item: { boxStatus: ShipmentStatus; damageReported: boolean }) {
  const input = { boxStatus: item.boxStatus, damageReported: item.damageReported }
  return input
}

export function MatchedList({ detail }: { detail: DisputeDetail }) {
  const items = readMatchedItems(detail.steps)
  if (items.length === 0) return null
  const currency = detail.currency ?? 'USD'
  return (
    <div className="surface-card mt-6 overflow-hidden">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line bg-sunken text-xs tracking-wide text-mute">
          <tr>
            <th className="px-5 py-3 font-medium">Item</th>
            <th className="px-5 py-3 font-medium">Claim</th>
            <th className="px-5 py-3 font-medium">Amount</th>
            <th className="px-5 py-3 font-medium">Shipping note</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {items.map((item) => (
            <tr key={item.lineId}>
              <td className="px-5 py-4 text-ink">{item.description}</td>
              <td className="px-5 py-4 text-ink">{claimLabel(item.claimType)}</td>
              <td className="px-5 py-4 font-mono text-ink">{formatMinor(item.amountMinor, currency)}</td>
              <td className="px-5 py-4 text-ink">
                {carrierRecordLabel(recordInput(item))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
