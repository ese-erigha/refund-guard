import { parseRoute } from './routing/route.ts'
import { usePathname } from './routing/use-pathname.ts'
import { CaseScreen } from './screens/case-screen.tsx'
import { CompareScreen } from './screens/compare-screen.tsx'
import { EvalScreen } from './screens/eval-screen.tsx'
import { OrderScreen } from './screens/order-screen.tsx'
import { OrdersScreen } from './screens/orders-screen.tsx'
import { QueueScreen } from './screens/queue-screen.tsx'
import { TraceScreen } from './screens/trace-screen.tsx'
import { AppShell } from './shell/app-shell.tsx'
import { BackLink } from './ui/back-link.tsx'
import { EmptyState } from './ui/empty-state.tsx'

export function App() {
  const pathname = usePathname()
  const route = parseRoute(pathname)
  return (
    <AppShell>
      {route.name === 'orders' ? <OrdersScreen /> : null}
      {route.name === 'order' ? <OrderScreen orderId={route.orderId} /> : null}
      {route.name === 'case' ? <CaseScreen disputeId={route.disputeId} /> : null}
      {route.name === 'trace' ? <TraceScreen traceId={route.traceId} /> : null}
      {route.name === 'compare' ? <CompareScreen /> : null}
      {route.name === 'evals' ? <EvalScreen /> : null}
      {route.name === 'queue' ? <QueueScreen /> : null}
      {route.name === 'missing' ? <MissingScreen /> : null}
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
