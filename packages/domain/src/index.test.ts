import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ERROR_CODE, PACKAGE_NAME } from './index.ts'

describe('the domain package', () => {
  it('when the domain package loads, then it exports the package name and the not-found code', () => {
    assert.equal(PACKAGE_NAME, 'refund-guard-domain')
    assert.equal(ERROR_CODE.NOT_FOUND, 'not_found')
  })
})
