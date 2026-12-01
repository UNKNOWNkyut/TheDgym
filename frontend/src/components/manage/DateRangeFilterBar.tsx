import { useState, type ReactNode } from 'react'
import { Calendar } from 'lucide-react'
import {
  MONTH_NAMES,
  buildCustomRangeFilter,
  buildMonthFilter,
  getAllTimeFilter,
  getCurrentMonthFilter,
  toIsoDateLocal,
  type DateFilterMode,
  type DateFilterValue,
} from './dateFilterUtils'

interface DateRangeFilterBarProps {
  value: DateFilterValue
  onChange: (next: DateFilterValue) => void
  allowAll?: boolean
  rightSlot?: ReactNode
  className?: string
}

export function DateRangeFilterBar({
  value,
  onChange,
  allowAll = false,
  rightSlot,
  className = '',
}: DateRangeFilterBarProps) {
  const [currentYear] = useState(() => new Date().getFullYear())
  const yearOptions = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1]
  const invalidCustomRange =
    value.mode === 'custom' &&
    Boolean(value.startDate && value.endDate && value.startDate > value.endDate)

  const handleModeSwitch = (nextMode: DateFilterMode) => {
    if (nextMode === value.mode) return
    if (nextMode === 'all') {
      onChange(getAllTimeFilter())
      return
    }
    if (nextMode === 'month') {
      onChange(buildMonthFilter(value.year, value.month))
      return
    }
    const base = value.mode === 'month' ? value : getCurrentMonthFilter()
    onChange(buildCustomRangeFilter(base.startDate, base.endDate))
  }

  const applyPreset = (preset: 'this_month' | 'last_30' | 'this_year') => {
    const today = new Date()
    if (preset === 'this_month') {
      onChange(buildCustomRangeFilter(toIsoDateLocal(new Date(today.getFullYear(), today.getMonth(), 1)), toIsoDateLocal(today)))
      return
    }
    if (preset === 'last_30') {
      const start = new Date(today)
      start.setDate(today.getDate() - 29)
      onChange(buildCustomRangeFilter(toIsoDateLocal(start), toIsoDateLocal(today)))
      return
    }
    onChange(buildCustomRangeFilter(`${today.getFullYear()}-01-01`, toIsoDateLocal(today)))
  }

  const modes: { id: DateFilterMode; label: string }[] = [
    ...(allowAll ? [{ id: 'all' as const, label: 'All Time' }] : []),
    { id: 'month' as const, label: 'Month' },
    { id: 'custom' as const, label: 'Custom Range' },
  ]

  const inputClass =
    'rounded-lg border border-white/14 bg-background px-3 py-2 font-body text-sm text-white focus:border-red focus:outline-none focus:ring-2 focus:ring-red/25 transition-colors'

  return (
    <div
      className={`rounded-2xl border border-white/[0.08] bg-transparent p-3.5 sm:p-4 space-y-3 ${className}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented Mode Toggle */}
          <div
            role="group"
            aria-label="Date filter mode"
            className="inline-flex items-center p-1 rounded-xl bg-background border border-white/10"
          >
            {modes.map((m) => {
              const active = value.mode === m.id
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleModeSwitch(m.id)}
                  className={`px-3 py-1.5 rounded-lg font-body text-xs font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red ${
                    active
                      ? 'bg-red text-white shadow-sm'
                      : 'text-neutral-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {m.label}
                </button>
              )
            })}
          </div>

          {/* Month Mode Controls */}
          {value.mode === 'month' && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select month"
                value={value.month}
                onChange={(e) => onChange(buildMonthFilter(value.year, Number(e.target.value)))}
                className={`${inputClass} cursor-pointer`}
              >
                {MONTH_NAMES.map((name, idx) => (
                  <option key={name} value={idx + 1} className="bg-surface">
                    {name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select year"
                value={value.year}
                onChange={(e) => onChange(buildMonthFilter(Number(e.target.value), value.month))}
                className={`${inputClass} cursor-pointer`}
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y} className="bg-surface">
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Custom Date Range Controls */}
          {value.mode === 'custom' && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 font-body text-xs text-neutral-300">
                <span>From</span>
                <input
                  type="date"
                  aria-label="Start date"
                  value={value.startDate}
                  onChange={(e) => onChange(buildCustomRangeFilter(e.target.value, value.endDate))}
                  className={inputClass}
                />
              </label>
              <label className="flex items-center gap-2 font-body text-xs text-neutral-300">
                <span>To</span>
                <input
                  type="date"
                  aria-label="End date"
                  value={value.endDate}
                  onChange={(e) => onChange(buildCustomRangeFilter(value.startDate, e.target.value))}
                  className={inputClass}
                />
              </label>

              <div className="hidden sm:flex items-center gap-1.5 pl-1">
                <button
                  type="button"
                  onClick={() => applyPreset('this_month')}
                  className="px-2.5 py-1.5 rounded-lg border border-white/10 bg-background hover:bg-surface-2 font-body text-xs text-neutral-300 hover:text-white transition-colors cursor-pointer"
                >
                  MTD
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('last_30')}
                  className="px-2.5 py-1.5 rounded-lg border border-white/10 bg-background hover:bg-surface-2 font-body text-xs text-neutral-300 hover:text-white transition-colors cursor-pointer"
                >
                  Last 30d
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('this_year')}
                  className="px-2.5 py-1.5 rounded-lg border border-white/10 bg-background hover:bg-surface-2 font-body text-xs text-neutral-300 hover:text-white transition-colors cursor-pointer"
                >
                  YTD
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Active Scope Pill + Optional Right Actions */}
        <div className="flex flex-wrap items-center gap-2.5 justify-between lg:justify-end">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-background border border-white/10 font-body text-xs text-neutral-200">
            <Calendar className="w-3.5 h-3.5 text-red shrink-0" aria-hidden="true" />
            <span>{invalidCustomRange ? 'Invalid range' : value.label}</span>
          </span>
          {rightSlot}
        </div>
      </div>

      {invalidCustomRange && (
        <p className="font-body text-xs text-danger" role="alert">
          Start date must be on or before end date.
        </p>
      )}
    </div>
  )
}
