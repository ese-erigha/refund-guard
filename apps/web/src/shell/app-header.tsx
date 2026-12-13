import { AppLink } from '../routing/app-link.tsx'
import { ResetButton } from './reset-button.tsx'

export function AppHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-canvas/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-5 sm:px-8">
        <AppLink href="/" className="text-[17px] font-semibold tracking-[-0.02em] text-ink">
          RefundGuard
        </AppLink>
        <div className="flex items-center gap-5">
          <AppLink href="/queue" className="text-sm font-medium text-ink">
            Needs review
          </AppLink>
          <ResetButton />
        </div>
      </div>
    </header>
  )
}
