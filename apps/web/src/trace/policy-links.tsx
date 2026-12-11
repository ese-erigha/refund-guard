import type { ClaimType, PolicyReason } from 'refund-guard-domain'

import { API_ORIGIN } from '../config/public-config.ts'
import { policyLinks } from './policy-sentence.ts'

export function PolicyLinks({ reasons, claimTypes }: { reasons: PolicyReason[]; claimTypes: ClaimType[] }) {
  const links = policyLinks(reasons, claimTypes)
  if (links.length === 0) return null
  return (
    <div className="mt-6 space-y-2">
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
  )
}

function policyHref(page: number): string {
  return `${API_ORIGIN}/api/v1/policy/document#page=${page}`
}
