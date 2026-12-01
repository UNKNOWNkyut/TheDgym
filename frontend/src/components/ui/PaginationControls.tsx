interface PaginationControlsProps {
  skip: number
  limit: number
  itemCount: number
  hasNext: boolean
  loading?: boolean
  onPrev: () => void
  onNext: () => void
  itemLabel?: string
}

export function PaginationControls({
  skip,
  limit,
  itemCount,
  hasNext,
  loading = false,
  onPrev,
  onNext,
  itemLabel = 'records',
}: PaginationControlsProps) {
  const pageNumber = Math.floor(skip / Math.max(1, limit)) + 1
  const rangeStart = itemCount === 0 ? 0 : skip + 1
  const rangeEnd = skip + itemCount

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-white/10">
      <p className="font-body text-xs text-neutral-300 tabular-nums">
        {itemCount === 0
          ? `Showing 0 ${itemLabel}`
          : `Showing ${rangeStart}–${rangeEnd} ${itemLabel} (Page ${pageNumber})`}
      </p>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={loading || skip === 0}
          onClick={onPrev}
          className="px-3 py-1.5 rounded-lg border border-white/12 bg-surface text-xs font-body font-medium text-neutral-100 hover:bg-surface-2 hover:text-white hover:border-white/25 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          Previous
        </button>
        <span className="px-2.5 py-1 rounded-md bg-surface-2 border border-white/10 text-xs font-body tabular-nums text-neutral-200">
          Page {pageNumber}
        </span>
        <button
          type="button"
          disabled={loading || !hasNext}
          onClick={onNext}
          className="px-3 py-1.5 rounded-lg border border-white/12 bg-surface text-xs font-body font-medium text-neutral-100 hover:bg-surface-2 hover:text-white hover:border-red/50 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          Next
        </button>
      </div>
    </div>
  )
}
