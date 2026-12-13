import type { ReactNode } from 'react'

import { AppLink } from '../routing/app-link.tsx'

const BACK_CLASS =
  'inline-flex h-10 items-center justify-center rounded-xl border border-line bg-surface px-4 text-sm font-medium text-ink shadow-card hover:bg-sunken'

export function BackLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const classes = [BACK_CLASS, className ?? ''].join(' ')
  return (
    <AppLink href={href} className={classes}>
      {children}
    </AppLink>
  )
}
