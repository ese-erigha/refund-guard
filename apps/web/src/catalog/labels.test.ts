import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { lineListName, orderItemLabel, lineStatusLabel, orderStatusLabel } from './labels.ts'
import { ORDER_ID, orderById } from './orders.ts'

describe('order status', () => {
  it('when a lost order is listed, then the status is Lost', () => {
    const order = orderById(ORDER_ID.MUG)
    assert.equal(order === null ? '' : orderStatusLabel(order), 'Lost')
  })

  it('when a delivered order is listed, then the status names Delivered and the date', () => {
    const order = orderById(ORDER_ID.CUPS)
    assert.equal(order === null ? '' : orderStatusLabel(order), 'Delivered | Nov 15, 2023')
  })

  it('when an order has a delivered box and a lost box, then each item keeps its own status', () => {
    const order = orderById(ORDER_ID.TWO_BOX)
    assert.equal(
      order === null ? '' : orderStatusLabel(order),
      'Blue ceramic mug: Delivered | Nov 15, 2023\nBrass lamp: Lost',
    )
  })

  it('when a lost line is opened, then the line status is Lost', () => {
    const order = orderById(ORDER_ID.MUG)
    const line = order?.lines[0]
    assert.equal(line === undefined ? '' : lineStatusLabel(line), 'Lost')
  })

  it('when two cups share a name, then the order label names first and second', () => {
    const order = orderById(ORDER_ID.CUPS)
    assert.equal(order === null ? '' : orderItemLabel(order), 'First White cup, Second White cup')
    const line = order?.lines[0]
    assert.equal(order === null || line === undefined ? '' : lineListName(order.lines, line), 'First White cup')
  })

  it('when a delivered line is opened, then the status separates Delivered and the date', () => {
    const order = orderById(ORDER_ID.CUPS)
    const line = order?.lines[0]
    assert.equal(line === undefined ? '' : lineStatusLabel(line), 'Delivered | Nov 15, 2023')
  })
})
