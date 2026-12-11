import { formatMinor } from '../catalog/money.ts'
import { orderBoxLabel, orderItemLabel } from '../catalog/labels.ts'
import { ORDERS, orderTotal } from '../catalog/orders.ts'
import { AppLink } from '../routing/app-link.tsx'

export function OrdersScreen() {
  return (
    <section>
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">Orders</h1>
      <p className="mt-2 text-mute">Choose an order, then describe what went wrong.</p>
      <ul className="surface-card mt-8 divide-y divide-line overflow-hidden">
        {ORDERS.map((order) => (
          <li key={order.orderId}>
            <AppLink href={`/orders/${order.orderId}`} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 hover:bg-sunken">
              <span className="font-mono text-sm text-ink">{order.orderId}</span>
              <span className="min-w-40 flex-1 text-sm text-ink">{orderItemLabel(order)}</span>
              <span className="font-mono text-sm text-ink">{formatMinor(orderTotal(order), order.currency)}</span>
              <span className="text-sm text-mute">{orderBoxLabel(order)}</span>
            </AppLink>
          </li>
        ))}
      </ul>
    </section>
  )
}
