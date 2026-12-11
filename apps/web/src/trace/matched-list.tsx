import { boxLabel, claimLabel } from '../catalog/labels.ts'
import { formatMinor } from '../catalog/money.ts'
import type { DisputeDetail } from '../services/api/dispute-types.ts'
import { readMatchedItems } from './read-trace.ts'

export function MatchedList({ detail }: { detail: DisputeDetail }) {
  const items = readMatchedItems(detail.steps)
  if (items.length === 0) return null
  const currency = detail.currency ?? 'USD'
  return (
    <ul className="surface-card mt-6 divide-y divide-line overflow-hidden">
      {items.map((item) => {
        const box = boxLabel({ boxStatus: item.boxStatus, damageReported: item.damageReported })
        return (
          <li key={item.lineId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
            <span className="text-ink">{item.description}</span>
            <span className="text-mute">{claimLabel(item.claimType)}</span>
            <span className="font-mono text-ink">{formatMinor(item.amountMinor, currency)}</span>
            <span className="text-mute">{box}</span>
          </li>
        )
      })}
    </ul>
  )
}
