import type { ClaimType, PolicyReason } from 'refund-guard-domain'

import { API_ORIGIN } from '../config/public-config.ts'
import { policyLinks } from './policy-sentence.ts'

export function PolicyLinks({ reasons, claimTypes }: { reasons: PolicyReason[]; claimTypes: ClaimType[] }) {
  const links = policyLinks(reasons, claimTypes)
  if (links.length === 0) return null
  return (
    <section className="mt-8">
      <h2 className="text-sm font-medium text-mute">Why</h2>
      <div className="mt-2 space-y-2">
      {links.map((item) => (
        <a
          key={item.text}
          className="block text-sm text-accent underline-offset-2 hover:underline"
          href={policyHref(item.page)}
          target="_blank"
          rel="noreferrer"
        >
          {item.text}
        </a>
      ))}
      </div>
    </section>
  )
}

function policyHref(page: number): string {
  return `${API_ORIGIN}/api/v1/policy/document#page=${page}`
}
