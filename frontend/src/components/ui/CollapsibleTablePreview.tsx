import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { cn } from '@/lib/utils'

interface CollapsibleTablePreviewProps {
  rowCount: number
  minRowsToCollapse?: number
  collapsedMaxHeight?: number
  itemLabel?: string
  expanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
  children: ReactNode
  className?: string
}

export function CollapsibleTablePreview({
  rowCount,
  minRowsToCollapse = 4,
  collapsedMaxHeight = 340,
  itemLabel,
  expanded,
  onExpandedChange,
  children,
  className,
}: CollapsibleTablePreviewProps) {
  const [internalExpanded, setInternalExpanded] = useState(false)
  const isControlled = expanded !== undefined
  const isExpanded = isControlled ? expanded : internalExpanded

  const setExpanded = (next: boolean) => {
    if (!isControlled) setInternalExpanded(next)
    onExpandedChange?.(next)
  }

  const shouldCollapse = rowCount > minRowsToCollapse
  const isCollapsed = shouldCollapse && !isExpanded

  return (
    <div className={cn('relative', className)}>
      <div
        className="relative"
        style={
          isCollapsed
            ? { maxHeight: `${collapsedMaxHeight}px`, overflowY: 'clip', overflowX: 'visible' }
            : undefined
        }
      >
        {children}
      </div>

      {isCollapsed && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-32 flex items-end justify-center pb-4 z-10"
          aria-hidden={false}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 backdrop-blur-[2px] bg-gradient-to-t from-[#f4f4f6] via-[#f4f4f6]/95 to-transparent dark:from-[#09080a] dark:via-[#09080a]/95 dark:to-transparent"
            style={{
              maskImage: 'linear-gradient(to bottom, transparent 0%, black 42%, black 100%)',
              WebkitMaskImage:
                'linear-gradient(to bottom, transparent 0%, black 42%, black 100%)',
            }}
          />
          <button
            type="button"
            aria-expanded={false}
            aria-label={itemLabel ? `Show more ${itemLabel}` : 'Show More'}
            onClick={() => setExpanded(true)}
            className="pointer-events-auto relative z-10 inline-flex items-center gap-1.5 px-2 py-1 bg-transparent border-0 shadow-none text-zinc-700 hover:text-zinc-950 dark:text-zinc-200 dark:hover:text-white text-xs font-semibold uppercase tracking-wider transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:text-zinc-950 dark:focus-visible:text-white focus-visible:underline"
          >
            <span>Show More</span>
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums">
              ({rowCount})
            </span>
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {shouldCollapse && isExpanded && (
        <div className="border-t border-black/10 dark:border-white/[0.08] py-2.5 flex justify-center">
          <button
            type="button"
            aria-expanded={true}
            aria-label={itemLabel ? `Show fewer ${itemLabel}` : 'Show Less'}
            onClick={() => setExpanded(false)}
            className="inline-flex items-center gap-1.5 px-2 py-1 bg-transparent border-0 shadow-none text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white text-xs font-semibold uppercase tracking-wider transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:text-zinc-950 dark:focus-visible:text-white focus-visible:underline"
          >
            <span>Show Less</span>
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  )
}
