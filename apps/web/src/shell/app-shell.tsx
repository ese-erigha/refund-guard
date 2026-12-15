import type { ReactNode } from 'react'

import { AppHeader } from './app-header.tsx'
import { SandboxHost } from './sandbox-host.tsx'

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate flex min-h-dvh flex-col">
      <div aria-hidden className="shell-backdrop pointer-events-none absolute inset-x-0 top-0 -z-10 h-[36rem]" />
      <AppHeader />
      <SandboxHost />
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 sm:px-8">{children}</main>
    </div>
  )
}
