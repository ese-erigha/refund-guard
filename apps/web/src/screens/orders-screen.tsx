import { orderDeliveryLabel, orderItemLabel } from '../catalog/labels.ts'
import { formatMinor, formatPlaced } from '../catalog/money.ts'
import { ORDERS, orderTotal } from '../catalog/orders.ts'
import { SHORTCUTS } from '../demo/saved-traces.ts'
import { AppLink } from '../routing/app-link.tsx'
import { PageGuide } from '../ui/page-guide.tsx'

export function OrdersScreen() {
  return (
    <section>
      <PageGuide
        page="orders"
        text="These are shop orders. Open one and write what went wrong. Delivery means the package arrived or is still on the way. It does not say the item is damaged."
      />
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">Orders</h1>
      <p className="mt-2 text-mute">Choose an order, then describe what went wrong.</p>
      <ShortVisit />
      <div className="surface-card mt-8 overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-sunken text-xs tracking-wide text-mute">
            <tr>
              <th className="px-5 py-3 font-medium">Order</th>
              <th className="px-5 py-3 font-medium">Placed</th>
              <th className="px-5 py-3 font-medium">Total</th>
              <th className="px-5 py-3 font-medium">Delivery</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {ORDERS.map((order) => (
              <tr key={order.orderId} className="hover:bg-sunken">
                <td className="px-5 py-4">
                  <AppLink href={`/orders/${order.orderId}`} className="text-ink">
                    {orderItemLabel(order)}
                  </AppLink>
                  <p className="mt-1 font-mono text-xs text-mute">{order.orderId}</p>
                </td>
                <td className="px-5 py-4 text-ink">{formatPlaced(order.placedAt)}</td>
                <td className="px-5 py-4 font-mono text-ink">{formatMinor(orderTotal(order), order.currency)}</td>
                <td className="px-5 py-4 text-ink">{orderDeliveryLabel(order)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function ShortVisit() {
  return (
    <div className="mt-6 flex flex-wrap gap-3">
      {SHORTCUTS.map((shortcut) => (
        <AppLink key={shortcut.id} href={`/traces/${shortcut.id}`} className="rounded-full border border-line bg-surface px-4 py-2 text-sm text-ink">
          {shortcut.label}
        </AppLink>
      ))}
      <AppLink href="/compare" className="rounded-full border border-line bg-surface px-4 py-2 text-sm text-ink">
        Compare
      </AppLink>
      <AppLink href="/evals" className="rounded-full border border-line bg-surface px-4 py-2 text-sm text-ink">
        Scores
      </AppLink>
    </div>
  )
}
