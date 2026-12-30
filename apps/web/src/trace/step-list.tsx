import type { DisputeStep } from '../services/api/dispute-types.ts'
import { ListSkeleton } from '../ui/skeleton.tsx'
import { traceRows } from './step-caption.ts'

export function StepList({ steps, loading }: { steps: DisputeStep[]; loading: boolean }) {
  const rows = traceRows(steps)
  if (loading && rows.length === 0) return <ListSkeleton />
  if (rows.length === 0) return null
  return (
    <ol className="surface-card mt-3 divide-y divide-line overflow-hidden">
      {rows.map((row) => (
        <li key={row.seq} id={`step-${row.seq}`} className="step-rise px-5 py-4">
          {row.lines.map((line) => (
            <p key={line} className="text-sm text-ink">
              {line}
            </p>
          ))}
        </li>
      ))}
    </ol>
  )
}
