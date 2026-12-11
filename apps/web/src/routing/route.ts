const ORDER_PATH = /^\/orders\/([^/]+)$/
const CASE_PATH = /^\/cases\/([^/]+)$/

export type Route =
  | { name: 'orders' }
  | { name: 'order'; orderId: string }
  | { name: 'case'; disputeId: string }
  | { name: 'queue' }
  | { name: 'missing' }

export function parseRoute(pathname: string): Route {
  if (pathname === '/') return { name: 'orders' }
  if (pathname === '/queue') return { name: 'queue' }
  const order = ORDER_PATH.exec(pathname)
  const orderId = order?.[1]
  if (orderId) return { name: 'order', orderId: decodeURIComponent(orderId) }
  const dispute = CASE_PATH.exec(pathname)
  const disputeId = dispute?.[1]
  if (disputeId) return { name: 'case', disputeId: decodeURIComponent(disputeId) }
  return { name: 'missing' }
}
