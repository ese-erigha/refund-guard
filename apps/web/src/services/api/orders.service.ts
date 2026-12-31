import type { ApiResult } from './http-client.ts'
import { requestWithSandbox } from './sandboxes.service.ts'
import type { ShopOrder, ShopOrderList } from './order-types.ts'

export async function listOrders(): Promise<ApiResult<ShopOrderList>> {
  const request = { path: '/api/v1/orders' }
  return requestWithSandbox<ShopOrderList>(request)
}

export async function getOrder(orderId: string): Promise<ApiResult<ShopOrder>> {
  const request = { path: `/api/v1/orders/${orderId}` }
  return requestWithSandbox<ShopOrder>(request)
}
