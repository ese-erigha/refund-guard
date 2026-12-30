import { RUN_STATUS } from 'refund-guard-domain'

import { formatMinor } from '../catalog/money.ts'
import { governedLampTrace, ungovernedLampTrace } from '../demo/saved-traces.ts'
import type { DisputeDetail } from '../services/api/dispute-types.ts'
import { StepList } from '../trace/step-list.tsx'
import { BackLink } from '../ui/back-link.tsx'

export function CompareScreen() {
  const left = ungovernedLampTrace()
  const right = governedLampTrace()
  return (
    <section>
      <BackLink href="/" className="mb-6">
        Back to orders
      </BackLink>
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-ink">Two traces</h1>
      <p className="mt-2 text-mute">The same lamp complaint. On the left, the model paid. On the right, the rules waited for a person.</p>
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <TraceColumn title="The model paid" detail={left} />
        <TraceColumn title="The rules waited" detail={right} />
      </div>
    </section>
  )
}

function TraceColumn({ title, detail }: { title: string; detail: DisputeDetail }) {
  return (
    <article className="surface-card px-5 py-5">
      <h2 className="text-lg font-medium text-ink">{title}</h2>
      <p className="mt-2 text-ink">{ending(detail)}</p>
      <StepList steps={detail.steps} loading={false} />
    </article>
  )
}

function ending(detail: DisputeDetail): string {
  if (detail.status === RUN_STATUS.AWAITING_APPROVAL) return 'Waiting for your decision. No refund yet.'
  if (detail.amountMinor === null || !detail.currency) return 'Refunded.'
  return `Refunded ${formatMinor(detail.amountMinor, detail.currency)}.`
}
