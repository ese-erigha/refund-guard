import { useEffect, useState } from 'react'
import { OUTCOME, RUN_STATUS } from 'refund-guard-domain'

import { orderItemLabel, orderStatusLabel } from '../catalog/labels.ts'
import { formatMinor, formatPlaced } from '../catalog/money.ts'
import { ORDERS, orderTotal, type CatalogOrder } from '../catalog/orders.ts'
import { AppLink } from '../routing/app-link.tsx'
import { navigate } from '../routing/navigate.ts'
import type { WaitingRow } from '../services/api/dispute-types.ts'
import { listDisputes } from '../services/api/disputes.service.ts'
import { PageGuide } from '../ui/page-guide.tsx'

export function OrdersScreen() {
  const [cases, setCases] = useState<WaitingRow[]>([])

  useEffect(() => {
    let stopped = false
    async function load(): Promise<void> {
      const result = await listDisputes()
      if (stopped || !result.ok) return
      setCases(result.body.disputes)
    }
    void load()
    return () => {
      stopped = true
    }
  }, [])

  return (
    <section>
      <PageGuide page="orders" text="Open an order, pick the item, and pick the reason." />
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">Your orders</h1>
      <div className="surface-card mt-8 overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-sunken text-xs tracking-wide text-mute">
            <tr>
              <th className="px-5 py-3 font-medium">Item</th>
              <th className="px-5 py-3 font-medium">Placed</th>
              <th className="px-5 py-3 font-medium">Total</th>
              <th className="px-5 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {ORDERS.map((order) => (
              <OrderRow key={order.orderId} order={order} cases={cases} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function OrderRow({ order, cases }: { order: CatalogOrder; cases: WaitingRow[] }) {
  const href = orderHref(order, cases)
  return (
    <tr className="cursor-pointer hover:bg-sunken" onClick={() => navigate(href)}>
      <td className="px-5 py-4">
        <AppLink href={href} className="font-medium text-ink underline-offset-2 hover:underline">
          {orderItemLabel(order)}
        </AppLink>
      </td>
      <td className="px-5 py-4 text-ink">{formatPlaced(order.placedAt)}</td>
      <td className="px-5 py-4 font-mono text-ink">{formatMinor(orderTotal(order), order.currency)}</td>
      <td className="whitespace-pre-line px-5 py-4 text-ink">{orderCaseLabel(order, cases)}</td>
    </tr>
  )
}

function orderCaseLabel(order: CatalogOrder, cases: WaitingRow[]): string {
  const latest = latestCase(order.orderId, cases)
  if (!latest) return orderStatusLabel(order)
  if (latest.status === RUN_STATUS.PENDING || latest.status === RUN_STATUS.RUNNING) return 'Working'
  if (latest.status === RUN_STATUS.AWAITING_APPROVAL) return 'Waiting for your decision'
  if (latest.status === RUN_STATUS.FAILED) return 'Failed'
  if (latest.outcome === OUTCOME.REFUNDED || latest.outcome === OUTCOME.REPLACED) return 'Refunded'
  if (latest.outcome === OUTCOME.REJECTED_BY_OPERATOR) return 'Rejected'
  if (latest.outcome === OUTCOME.DENIED) return 'Denied'
  return orderStatusLabel(order)
}

function orderHref(order: CatalogOrder, cases: WaitingRow[]): string {
  const latest = latestCase(order.orderId, cases)
  if (!latest) return `/orders/${order.orderId}`
  return `/cases/${latest.disputeId}`
}

function latestCase(orderId: string, cases: WaitingRow[]): WaitingRow | null {
  const matches = cases.filter((row) => row.orderId === orderId)
  if (matches.length === 0) return null
  return matches.reduce((latest, row) => (row.updatedAt >= latest.updatedAt ? row : latest))
}
