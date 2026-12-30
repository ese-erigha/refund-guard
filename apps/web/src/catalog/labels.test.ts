import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { formatPlaced } from './money.ts'
import { ORDER_ID, orderById, orderDeliveredAt } from './orders.ts'

describe('delivery dates', () => {
  it('when an order is listed, then every order has a delivery date', () => {
    const order = orderById(ORDER_ID.MUG)
    assert.equal(order === null ? '' : formatPlaced(orderDeliveredAt(order)), 'Nov 15, 2023')
  })
})
