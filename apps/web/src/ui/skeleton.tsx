export function ListSkeleton() {
  return (
    <div className="surface-card overflow-hidden" aria-busy="true" aria-label="Loading">
      <div className="skeleton h-14 border-b border-line" />
      <div className="skeleton h-14 border-b border-line" />
      <div className="skeleton h-14" />
    </div>
  )
}
