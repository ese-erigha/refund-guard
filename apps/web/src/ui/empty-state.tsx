export function EmptyState({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="surface-card px-6 py-10 text-center">
      <p className="text-ink">{title}</p>
      {detail ? <p className="mt-2 text-sm text-mute">{detail}</p> : null}
    </div>
  )
}
