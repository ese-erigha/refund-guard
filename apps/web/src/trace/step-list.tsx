import type { DisputeStep } from '../services/api/dispute-types.ts'
import { ListSkeleton } from '../ui/skeleton.tsx'
import { stepCaption, stepMeta } from './step-caption.ts'

export function StepList({ steps, loading }: { steps: DisputeStep[]; loading: boolean }) {
  if (loading && steps.length === 0) return <ListSkeleton />
  if (steps.length === 0) return null
  return (
    <ol className="surface-card mt-3 divide-y divide-line overflow-hidden">
      {steps.map((step) => (
        <li key={step.seq} id={`step-${step.seq}`} className="step-rise px-5 py-4">
          <p className="text-sm text-ink">{stepCaption(step)}</p>
          {stepMeta(step) ? <p className="mt-1 font-mono text-xs text-mute">{stepMeta(step)}</p> : null}
        </li>
      ))}
    </ol>
  )
}
