import { parseRoute, ROUTE_NAME } from './routing/route.ts'
import { usePathname } from './routing/use-pathname.ts'
import { CaseScreen } from './screens/case-screen.tsx'
import { CompareScreen } from './screens/compare-screen.tsx'
import { EvalScreen } from './screens/eval-screen.tsx'
import { OrderScreen } from './screens/order-screen.tsx'
import { OrdersScreen } from './screens/orders-screen.tsx'
import { TraceScreen } from './screens/trace-screen.tsx'
import { AppShell } from './shell/app-shell.tsx'
import { BackLink } from './ui/back-link.tsx'
import { EmptyState } from './ui/empty-state.tsx'

export function App() {
  const pathname = usePathname()
  const route = parseRoute(pathname)
  return (
    <AppShell>
      {route.name === ROUTE_NAME.ORDERS ? <OrdersScreen /> : null}
      {route.name === ROUTE_NAME.ORDER ? <OrderScreen orderId={route.orderId} /> : null}
      {route.name === ROUTE_NAME.CASE ? <CaseScreen disputeId={route.disputeId} /> : null}
      {route.name === ROUTE_NAME.TRACE ? <TraceScreen traceId={route.traceId} /> : null}
      {route.name === ROUTE_NAME.COMPARE ? <CompareScreen /> : null}
      {route.name === ROUTE_NAME.EVALS ? <EvalScreen /> : null}
      {route.name === ROUTE_NAME.MISSING ? <MissingScreen /> : null}
    </AppShell>
  )
}

function MissingScreen() {
  return (
    <section>
      <BackLink href="/" className="mb-6">
        Back to orders
      </BackLink>
      <EmptyState title="This page was not found." />
    </section>
  )
}
