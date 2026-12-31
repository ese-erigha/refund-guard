import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { parseRoute, ROUTE_NAME } from './route.ts'

describe('route', () => {
  it('when the path is a saved trace, then the route names that trace', () => {
    assert.deepEqual(parseRoute('/traces/refund'), { name: ROUTE_NAME.TRACE, traceId: 'refund' })
  })

  it('when the path is the compare page, then the route is compare', () => {
    assert.deepEqual(parseRoute('/compare'), { name: ROUTE_NAME.COMPARE })
  })

  it('when the path is the scores page, then the route is evals', () => {
    assert.deepEqual(parseRoute('/evals'), { name: ROUTE_NAME.EVALS })
  })

  it('when the path is the old review list, then the route is missing', () => {
    assert.deepEqual(parseRoute('/queue'), { name: ROUTE_NAME.MISSING })
  })
})
