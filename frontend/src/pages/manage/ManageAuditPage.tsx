import { useCallback, useEffect, useRef, useState } from 'react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { RefreshCw } from 'lucide-react'
import { api } from '@/services/api'
import { InteractiveAuditLogsTable } from '@/components/ui/interactive-logs-table-shadcnui'
import { PaginationControls } from '@/components/ui/PaginationControls'
import { SEO } from '@/components/ui/SEO'
import { DateRangeFilterBar } from '@/components/manage/DateRangeFilterBar'
import {
  getAllTimeFilter,
  toDateQueryParams,
  type DateFilterValue,
} from '@/components/manage/dateFilterUtils'
import type { AuditLogEntry } from '@/types/auth'

const AUDIT_PAGE_SIZE = 25

function toggleItem(prev: string[], item: string): string[] {
  return prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
}

export function ManageAuditPage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const mountedRef = useRef(true)

  const [logs, setLogs] = useState<AuditLogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [selectedOutcomes, setSelectedOutcomes] = useState<string[]>([])
  const [selectedRoles, setSelectedRoles] = useState<string[]>([])
  const [selectedCategories, setSelectedCategories] = useState<string[]>([])
  const [dateFilter, setDateFilter] = useState<DateFilterValue>(() => getAllTimeFilter())
  const [skip, setSkip] = useState(0)
  const [hasNext, setHasNext] = useState(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useGSAP(
    () => {
      if (!containerRef.current) return
      gsap.from(containerRef.current, {
        opacity: 0,
        y: 16,
        duration: 0.4,
        ease: 'power2.out',
      })
    },
    { scope: containerRef },
  )

  const backendOutcome = selectedOutcomes.length === 1 ? selectedOutcomes[0] : undefined
  const backendRole = selectedRoles.length === 1 ? selectedRoles[0] : undefined

  const fetchAuditLogs = useCallback(async () => {
    if (
      dateFilter.mode === 'custom' &&
      (!dateFilter.startDate || !dateFilter.endDate || dateFilter.startDate > dateFilter.endDate)
    ) {
      return
    }
    setLoading(true)
    setError(null)
    try {
      const { start_date, end_date } = toDateQueryParams(dateFilter)
      const page = await api.getAuditLogsPage({
        search: search.trim() || undefined,
        outcome: backendOutcome,
        actor_role: backendRole,
        start_date,
        end_date,
        skip,
        limit: AUDIT_PAGE_SIZE,
      })
      if (mountedRef.current) {
        setLogs(page.items)
        setHasNext(page.has_next)
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to load audit logs.')
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false)
      }
    }
  }, [search, backendOutcome, backendRole, dateFilter, skip])

  useEffect(() => {
    const timer = window.setTimeout(fetchAuditLogs, 220)
    return () => window.clearTimeout(timer)
  }, [fetchAuditLogs])

  const handleSearchChange = (value: string) => {
    setSearch(value)
    setSkip(0)
  }

  const handleToggleOutcome = (outcome: string) => {
    setSelectedOutcomes((prev) => toggleItem(prev, outcome))
    setSkip(0)
  }

  const handleToggleRole = (role: string) => {
    setSelectedRoles((prev) => toggleItem(prev, role))
    setSkip(0)
  }

  const handleToggleCategory = (category: string) => {
    setSelectedCategories((prev) => toggleItem(prev, category))
  }

  const handleClearFilters = () => {
    setSearch('')
    setSelectedOutcomes([])
    setSelectedRoles([])
    setSelectedCategories([])
    setSkip(0)
  }

  return (
    <div ref={containerRef} className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-7 py-5 md:py-6 space-y-6">
      <SEO title="Audit Trail" description="System-wide security and operational audit logs." noIndex />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight uppercase">Audit Logs</h1>
        </div>

        <button
          type="button"
          onClick={fetchAuditLogs}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-white/[0.08] bg-transparent text-xs text-white/75 hover:text-white hover:border-white/25 transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Trail</span>
        </button>
      </div>

      {/* Date Filter Bar */}
      <DateRangeFilterBar
        allowAll
        value={dateFilter}
        onChange={(next) => {
          setDateFilter(next)
          setSkip(0)
        }}
      />

      {error && (
        <div className="p-4 rounded-xl border border-red/30 bg-red/10 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Interactive Expandable Audit Logs Table + Filter Panel */}
      <InteractiveAuditLogsTable
        logs={logs}
        loading={loading}
        searchQuery={search}
        onSearchChange={handleSearchChange}
        selectedOutcomes={selectedOutcomes}
        onToggleOutcome={handleToggleOutcome}
        selectedRoles={selectedRoles}
        onToggleRole={handleToggleRole}
        selectedCategories={selectedCategories}
        onToggleCategory={handleToggleCategory}
        onClearFilters={handleClearFilters}
        footerSlot={
          <PaginationControls
            skip={skip}
            limit={AUDIT_PAGE_SIZE}
            itemCount={logs.length}
            hasNext={hasNext}
            loading={loading}
            onPrev={() => setSkip((prev) => Math.max(0, prev - AUDIT_PAGE_SIZE))}
            onNext={() => setSkip((prev) => prev + AUDIT_PAGE_SIZE)}
            itemLabel="audit logs"
          />
        }
      />
    </div>
  )
}
