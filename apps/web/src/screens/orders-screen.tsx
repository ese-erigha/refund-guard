import { orderItemLabel, orderStatusLabel } from '../catalog/labels.ts'
import { formatMinor, formatPlaced } from '../catalog/money.ts'
import { ORDERS, orderTotal, type CatalogOrder } from '../catalog/orders.ts'
import { AppLink } from '../routing/app-link.tsx'
import { navigate } from '../routing/navigate.ts'
import { PageGuide } from '../ui/page-guide.tsx'

export function OrdersScreen() {
  return (
    <section>
      <PageGuide page="orders" text="Open an order and write what went wrong." />
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">Your orders</h1>
      <p className="mt-2 text-mute">Open an order, then write what went wrong.</p>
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
              <OrderRow key={order.orderId} order={order} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function OrderRow({ order }: { order: CatalogOrder }) {
  const href = `/orders/${order.orderId}`
  return (
    <tr className="cursor-pointer hover:bg-sunken" onClick={() => navigate(href)}>
      <td className="px-5 py-4">
        <AppLink href={href} className="font-medium text-ink underline-offset-2 hover:underline">
          {orderItemLabel(order)}
        </AppLink>
      </td>
      <td className="px-5 py-4 text-ink">{formatPlaced(order.placedAt)}</td>
      <td className="px-5 py-4 font-mono text-ink">{formatMinor(orderTotal(order), order.currency)}</td>
      <td className="whitespace-pre-line px-5 py-4 text-ink">{orderStatusLabel(order)}</td>
    </tr>
  )
}
