import { savedTrace } from '../demo/saved-traces.ts'
import { BackLink } from '../ui/back-link.tsx'
import { EmptyState } from '../ui/empty-state.tsx'
import { CaseBody } from './case-screen.tsx'

export function TraceScreen({ traceId }: { traceId: string }) {
  const detail = savedTrace(traceId)
  return (
    <section>
      <BackLink href="/" className="mb-6">
        Back to orders
      </BackLink>
      {detail ? <CaseBody detail={detail} onDecided={keepDetail} readOnly /> : <EmptyState title="This saved trace was not found." />}
    </section>
  )
}

function keepDetail(): void {}
