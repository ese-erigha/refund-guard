import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { lineStatusLabel, orderStatusLabel } from './labels.ts'
import { ORDER_ID, orderById } from './orders.ts'

describe('order status', () => {
  it('when a lost order is listed, then the status is Lost', () => {
    const order = orderById(ORDER_ID.MUG)
    assert.equal(order === null ? '' : orderStatusLabel(order), 'Lost')
  })

  it('when a delivered order is listed, then the status names Delivered and the date', () => {
    const order = orderById(ORDER_ID.CUPS)
    assert.equal(order === null ? '' : orderStatusLabel(order), 'Delivered Nov 15, 2023')
  })

  it('when an order has a delivered box and a lost box, then the status names both', () => {
    const order = orderById(ORDER_ID.TWO_BOX)
    assert.equal(order === null ? '' : orderStatusLabel(order), 'Delivered, Lost')
  })

  it('when a lost line is opened, then the line status is Lost', () => {
    const order = orderById(ORDER_ID.MUG)
    const line = order?.lines[0]
    assert.equal(line === undefined ? '' : lineStatusLabel(line), 'Lost')
  })
})
