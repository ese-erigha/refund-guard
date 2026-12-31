const ORDER_PATH = /^\/orders\/([^/]+)$/
const CASE_PATH = /^\/cases\/([^/]+)$/
const TRACE_PATH = /^\/traces\/([^/]+)$/

export const ROUTE_NAME = {
  ORDERS: 'orders',
  ORDER: 'order',
  CASE: 'case',
  TRACE: 'trace',
  COMPARE: 'compare',
  EVALS: 'evals',
  MISSING: 'missing',
} as const

export type Route =
  | { name: typeof ROUTE_NAME.ORDERS }
  | { name: typeof ROUTE_NAME.ORDER; orderId: string }
  | { name: typeof ROUTE_NAME.CASE; disputeId: string }
  | { name: typeof ROUTE_NAME.TRACE; traceId: string }
  | { name: typeof ROUTE_NAME.COMPARE }
  | { name: typeof ROUTE_NAME.EVALS }
  | { name: typeof ROUTE_NAME.MISSING }

export function parseRoute(pathname: string): Route {
  if (pathname === '/') return { name: ROUTE_NAME.ORDERS }
  if (pathname === '/compare') return { name: ROUTE_NAME.COMPARE }
  if (pathname === '/evals') return { name: ROUTE_NAME.EVALS }
  const trace = TRACE_PATH.exec(pathname)
  const traceId = trace?.[1]
  if (traceId) return { name: ROUTE_NAME.TRACE, traceId: decodeURIComponent(traceId) }
  const order = ORDER_PATH.exec(pathname)
  const orderId = order?.[1]
  if (orderId) return { name: ROUTE_NAME.ORDER, orderId: decodeURIComponent(orderId) }
  const dispute = CASE_PATH.exec(pathname)
  const disputeId = dispute?.[1]
  if (disputeId) return { name: ROUTE_NAME.CASE, disputeId: decodeURIComponent(disputeId) }
  return { name: ROUTE_NAME.MISSING }
}
