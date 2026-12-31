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
    assert.equal(source.includes('Needs review'), false)
  })

  it('when the orders screen source is read, then a row opens the order or the case and the internal id is hidden', () => {
    const source = readFileSync(join(root, 'screens/orders-screen.tsx'), 'utf8')
    assert.match(source, /navigate\(href\)/)
    assert.match(source, /\/cases\/\$\{latest\.disputeId\}/)
    assert.match(source, /Status/)
    assert.equal(source.includes('SHORTCUTS'), false)
    assert.equal(source.includes('order.orderId}</p>'), false)
  })

  it('when start over finishes, then the page reloads the new visit', () => {
    const source = readFileSync(join(root, 'shell/reset-button.tsx'), 'utf8')
    assert.match(source, /window\.location\.assign\('\/'\)/)
  })

  it('when the order screen source is read, then it asks for an item and a reason', () => {
    const source = readFileSync(join(root, 'screens/order-screen.tsx'), 'utf8')
    assert.equal(source.includes('<select'), true)
    assert.equal(source.includes('CLAIM_TYPE'), true)
    assert.equal(source.includes('Comment (optional)'), true)
    assert.equal(source.includes('listDisputes'), true)
    assert.match(source, /navigate\(`\/cases\/\$\{latest\.disputeId\}`\)/)
    assert.match(source, /navigate\(`\/cases\/\$\{result\.body\.disputeId\}`\)/)
  })

  it('when the case screen source is read, then a waiting case shows the reviewer brief', () => {
    const source = readFileSync(join(root, 'screens/case-screen.tsx'), 'utf8')
    assert.equal(source.includes('BriefNote'), true)
    assert.equal(source.includes('detail.brief'), true)
  })

  it('when the case poll source is read, then a waiting case without a brief keeps polling', () => {
    const source = readFileSync(join(root, 'screens/use-case.ts'), 'utf8')
    assert.equal(source.includes('needsCasePoll'), true)
    assert.equal(source.includes('brief === null'), true)
  })
})
