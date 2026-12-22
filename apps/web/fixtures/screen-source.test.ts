import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

const root = join(import.meta.dirname, '../src')

describe('screen source', () => {
  it('when the header source is read, then the wordmark is RefundGuard', () => {
    const source = readFileSync(join(root, 'shell/app-header.tsx'), 'utf8')
    assert.match(source, /RefundGuard/)
    assert.equal(source.includes('Cloudflare app'), false)
  })

  it('when the orders screen source is read, then the short visit links are present', () => {
    const source = readFileSync(join(root, 'screens/orders-screen.tsx'), 'utf8')
    assert.match(source, /SHORTCUTS/)
    assert.match(source, /\/compare/)
    assert.match(source, /\/evals/)
  })

  it('when the order screen source is read, then it has no claim-type control', () => {
    const source = readFileSync(join(root, 'screens/order-screen.tsx'), 'utf8')
    assert.equal(source.includes('<select'), false)
    assert.equal(source.includes('claimType'), false)
    assert.match(source, /navigate\(`\/cases\/\$\{result\.body\.disputeId\}`\)/)
  })
})
