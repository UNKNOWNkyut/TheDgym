import { useMemo, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ChevronDown,
  Clock,
  Globe,
  Search,
  SlidersHorizontal,
  Terminal,
  User as UserIcon,
  X,
} from 'lucide-react'
import { CollapsibleTablePreview } from '@/components/ui/CollapsibleTablePreview'
import { Input } from '@/components/ui/Input'
import type { AuditLogEntry } from '@/types/auth'

const OUTCOME_OPTIONS = ['SUCCESS', 'DENIED', 'FAILURE'] as const
const ROLE_OPTIONS = ['admin', 'trainer', 'member', 'user', 'system'] as const
const CATEGORY_OPTIONS = [
  'Auth',
  'Booking',
  'Payment',
  'Member',
  'User',
  'Access',
  'Other',
] as const

type ActionCategory = (typeof CATEGORY_OPTIONS)[number]

function classifyActionCategory(action: string): ActionCategory {
  const upper = action.toUpperCase()
  if (
    upper.includes('AUTH') ||
    upper.includes('LOGIN') ||
    upper.includes('FACE') ||
    upper.includes('BIOMETRIC') ||
    upper.includes('PASSWORD')
  ) {
    return 'Auth'
  }
  if (upper.includes('PAYMENT') || upper.includes('CHECKOUT') || upper.includes('XENDIT') || upper.includes('EXPENSE')) {
    return 'Payment'
  }
  if (upper.includes('PT_') || upper.includes('.PT.') || upper.includes('BOOKING') || upper.includes('CLASS')) {
    return 'Booking'
  }
  if (upper.includes('KEYCARD') || upper.includes('TAP') || upper.includes('VISIT') || upper.includes('ACCESS')) {
    return 'Access'
  }
  if (
    upper.includes('MEMBER') ||
    upper.includes('MEMBERSHIP') ||
    upper.includes('PLAN.') ||
    upper.includes('PROGRESS') ||
    upper.includes('RETENTION') ||
    upper.includes('CHURN')
  ) {
    return 'Member'
  }
  if (upper.includes('USER') || upper.includes('ACCOUNT')) {
    return 'User'
  }
  return 'Other'
}

function getOutcomeTextClass(outcome: string): string {
  switch (outcome.toUpperCase()) {
    case 'SUCCESS':
      return 'text-emerald-400'
    case 'DENIED':
    case 'WARNING':
      return 'text-amber-400'
    case 'FAILURE':
    case 'FAILED':
    case 'ERROR':
      return 'text-red-400'
    default:
      return 'text-neutral-400'
  }
}

function formatRoleLabel(role: string | null): string {
  const normalized = (role || 'user').trim().toLowerCase()
  return normalized ? `${normalized[0].toUpperCase()}${normalized.slice(1)}` : 'User'
}

function formatAuditTimestamp(iso: string): string {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return '—'
  return parsed.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function formatDetailsText(details: string | null): string {
  if (!details) return 'No additional payload recorded.'
  const trimmed = details.trim()
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2)
    } catch {
      return details
    }
  }
  return details
}

interface InteractiveAuditLogsTableProps {
  logs: AuditLogEntry[]
  loading: boolean
  searchQuery: string
  onSearchChange: (value: string) => void
  selectedOutcomes: string[]
  onToggleOutcome: (outcome: string) => void
  selectedRoles: string[]
  onToggleRole: (role: string) => void
  selectedCategories: string[]
  onToggleCategory: (category: string) => void
  onClearFilters: () => void
  footerSlot?: ReactNode
}

export function InteractiveAuditLogsTable({
  logs,
  loading,
  searchQuery,
  onSearchChange,
  selectedOutcomes,
  onToggleOutcome,
  selectedRoles,
  onToggleRole,
  selectedCategories,
  onToggleCategory,
  onClearFilters,
  footerSlot,
}: InteractiveAuditLogsTableProps) {
  const reduceMotion = useReducedMotion()
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(false)

  const filteredLogs = useMemo(() => {
    return logs.filter((entry) => {
      if (
        selectedOutcomes.length > 0 &&
        !selectedOutcomes.includes(entry.outcome.toUpperCase())
      ) {
        return false
      }
      if (
        selectedRoles.length > 0 &&
        !selectedRoles.includes((entry.actor_role || 'user').toLowerCase())
      ) {
        return false
      }
      if (selectedCategories.length > 0) {
        const category = classifyActionCategory(entry.action)
        if (!selectedCategories.includes(category)) return false
      }
      return true
    })
  }, [logs, selectedOutcomes, selectedRoles, selectedCategories])

  const activeFilterCount =
    selectedOutcomes.length + selectedRoles.length + selectedCategories.length

  const chipClass = (active: boolean) =>
    `px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
      active
        ? 'bg-red/20 border-red/50 text-white'
        : 'bg-transparent border-white/10 text-neutral-300 hover:text-white hover:border-white/25'
    }`

  return (
    <div className="bg-transparent border-0 rounded-none">
      {/* Top Interactive Bar */}
      <div className="py-4 px-0 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="flex-1 min-w-[200px]">
            <Input
              type="text"
              aria-label="Search audit logs"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search actor email, action, IP address, or target..."
              leftIcon={<Search className="w-4 h-4" />}
              className="!py-2 bg-background"
            />
          </div>

          <button
            type="button"
            aria-expanded={isFilterOpen}
            onClick={() => setIsFilterOpen((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              isFilterOpen || activeFilterCount > 0
                ? 'border-red/50 bg-red/15 text-white'
                : 'border-white/12 bg-background text-neutral-300 hover:text-white hover:border-white/25'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-red text-white text-[10px] font-bold leading-none tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3 text-xs text-neutral-400 shrink-0 tabular-nums">
          <span>
            {filteredLogs.length} of {logs.length} {logs.length === 1 ? 'log' : 'logs'}
          </span>
          {(activeFilterCount > 0 || searchQuery.trim() !== '') && (
            <button
              type="button"
              onClick={onClearFilters}
              className="inline-flex items-center gap-1 text-red hover:underline cursor-pointer"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Sidebar + Expandable Logs Stack */}
      <div className="flex flex-col md:flex-row">
        <AnimatePresence initial={false}>
          {isFilterOpen && (
            <motion.aside
              initial={reduceMotion ? false : { opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -12 }}
              transition={{ duration: reduceMotion ? 0 : 0.2 }}
              aria-label="Audit log filters"
              className="w-full md:w-[260px] shrink-0 border-b md:border-b-0 md:border-r border-white/[0.08] bg-transparent p-4 space-y-5"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
                  Filters
                </p>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={onClearFilters}
                    className="text-[11px] text-red hover:underline cursor-pointer"
                  >
                    Clear all
                  </button>
                )}
              </div>

              {/* Outcome Filter */}
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-neutral-400">
                  Outcome
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {OUTCOME_OPTIONS.map((outcome) => (
                    <button
                      key={outcome}
                      type="button"
                      aria-pressed={selectedOutcomes.includes(outcome)}
                      onClick={() => onToggleOutcome(outcome)}
                      className={chipClass(selectedOutcomes.includes(outcome))}
                    >
                      {outcome}
                    </button>
                  ))}
                </div>
              </div>

              {/* Actor Role Filter */}
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-neutral-400">
                  Actor Role
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ROLE_OPTIONS.map((role) => (
                    <button
                      key={role}
                      type="button"
                      aria-pressed={selectedRoles.includes(role)}
                      onClick={() => onToggleRole(role)}
                      className={chipClass(selectedRoles.includes(role))}
                    >
                      {role.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              {/* Action Category Filter */}
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-neutral-400">
                  Action Category
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {CATEGORY_OPTIONS.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={selectedCategories.includes(cat)}
                      onClick={() => onToggleCategory(cat)}
                      className={chipClass(selectedCategories.includes(cat))}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
            </motion.aside>
          )}
        </AnimatePresence>

        {/* Expandable Log List */}
        <div className="flex-1 min-w-0">
          {loading && logs.length === 0 ? (
            <div className="p-4 space-y-2.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="h-14 rounded-lg border border-white/8 bg-background/50 animate-pulse"
                />
              ))}
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="py-14 px-4 text-center text-neutral-400 text-xs">
              No matching audit records found.
            </div>
          ) : (
            <CollapsibleTablePreview
              rowCount={filteredLogs.length}
              itemLabel="audit logs"
              collapsedMaxHeight={360}
              expanded={isPreviewExpanded}
              onExpandedChange={setIsPreviewExpanded}
            >
              <div className="divide-y divide-white/[0.08]">
                <AnimatePresence initial={false}>
                  {filteredLogs.map((entry, idx) => {
                    const isExpanded = expandedId === entry.id
                    const category = classifyActionCategory(entry.action)
                    const delay = reduceMotion ? 0 : Math.min(idx * 0.03, 0.25)

                    return (
                      <motion.div
                        key={entry.id}
                        layout={!reduceMotion}
                        initial={reduceMotion ? false : { opacity: 0, x: -16 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -40 }}
                        transition={{ duration: reduceMotion ? 0 : 0.2, delay }}
                        className="bg-transparent hover:bg-white/[0.03] transition-colors"
                      >
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => {
                            const nextExpanded = !isExpanded
                            setExpandedId(nextExpanded ? entry.id : null)
                            if (nextExpanded && !isPreviewExpanded) {
                              setIsPreviewExpanded(true)
                            }
                          }}
                          className="grid grid-cols-[minmax(96px,140px)_minmax(0,1fr)_auto] sm:grid-cols-[160px_minmax(0,1fr)_110px] items-center gap-3 sm:gap-4 w-full px-4 py-3.5 text-left cursor-pointer focus-visible:outline-none focus-visible:bg-white/[0.04]"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ChevronDown
                              className={`w-4 h-4 shrink-0 text-neutral-400 transition-transform duration-200 ${
                                isExpanded ? 'rotate-180 text-white' : ''
                              }`}
                              aria-hidden="true"
                            />
                            <span className="bg-transparent border-0 text-xs font-medium text-neutral-300 truncate">
                              {formatRoleLabel(entry.actor_role)}
                            </span>
                          </div>

                          <div className="min-w-0">
                            <span className="block font-mono text-xs font-semibold text-white truncate">
                              {entry.action}
                            </span>
                          </div>

                          <div className="text-right">
                            <span
                              className={`inline-block bg-transparent border-0 text-xs font-semibold uppercase tracking-wider whitespace-nowrap ${getOutcomeTextClass(entry.outcome)}`}
                            >
                              {entry.outcome}
                            </span>
                          </div>
                        </button>

                        <AnimatePresence initial={false}>
                          {isExpanded && (
                            <motion.div
                              initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                              transition={{ duration: reduceMotion ? 0 : 0.22 }}
                              className="overflow-hidden border-t border-white/[0.08] bg-transparent"
                            >
                              <div className="p-4 pl-10 space-y-3 text-xs">
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                  <div className="p-2.5 rounded-lg border border-white/[0.08] bg-transparent space-y-1">
                                    <span className="text-[10px] uppercase tracking-widest text-neutral-400 flex items-center gap-1">
                                      <UserIcon className="w-3 h-3" aria-hidden="true" />
                                      Actor
                                    </span>
                                    <p className="text-white font-medium break-all">
                                      {entry.actor_email || 'anonymous'}
                                    </p>
                                    <p className="text-[11px] text-neutral-400">
                                      Role: {formatRoleLabel(entry.actor_role)}
                                    </p>
                                  </div>

                                  <div className="p-2.5 rounded-lg border border-white/[0.08] bg-transparent space-y-1">
                                    <span className="text-[10px] uppercase tracking-widest text-neutral-400 flex items-center gap-1">
                                      <Clock className="w-3 h-3" aria-hidden="true" />
                                      Timestamp
                                    </span>
                                    <p className="text-white font-medium tabular-nums">
                                      {formatAuditTimestamp(entry.created_at)}
                                    </p>
                                    <p className="text-[11px] text-neutral-400 font-mono break-all">
                                      {entry.created_at}
                                    </p>
                                  </div>

                                  <div className="p-2.5 rounded-lg border border-white/[0.08] bg-transparent space-y-1">
                                    <span className="text-[10px] uppercase tracking-widest text-neutral-400 flex items-center gap-1">
                                      <Terminal className="w-3 h-3" aria-hidden="true" />
                                      Target &amp; Category
                                    </span>
                                    <p className="text-white font-mono">
                                      {entry.target_type || 'system'}
                                      {entry.target_id ? ` #${entry.target_id}` : ''}
                                    </p>
                                    <p className="text-[11px] text-neutral-400">
                                      Category: {category} • Log #{entry.id}
                                    </p>
                                  </div>

                                  <div className="p-2.5 rounded-lg border border-white/[0.08] bg-transparent space-y-1">
                                    <span className="text-[10px] uppercase tracking-widest text-neutral-400 flex items-center gap-1">
                                      <Globe className="w-3 h-3" aria-hidden="true" />
                                      Source &amp; Client
                                    </span>
                                    <p className="text-white font-mono">
                                      {entry.ip_address || 'unknown'}
                                    </p>
                                    <p className="text-[11px] text-neutral-400 break-words leading-relaxed line-clamp-3">
                                      {entry.user_agent || 'Not captured'}
                                    </p>
                                  </div>
                                </div>

                                <div className="p-3 rounded-lg border border-white/[0.08] bg-transparent">
                                  <p className="text-[10px] uppercase tracking-widest text-neutral-400 mb-1.5">
                                    Audit Details
                                  </p>
                                  <pre className="font-mono text-xs text-neutral-200 whitespace-pre-wrap break-words leading-relaxed">
                                    {formatDetailsText(entry.details)}
                                  </pre>
                                </div>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    )
                  })}
                </AnimatePresence>
              </div>
            </CollapsibleTablePreview>
          )}
        </div>
      </div>

      {footerSlot && <div className="px-4 py-3 border-t border-white/[0.08]">{footerSlot}</div>}
    </div>
  )
}
