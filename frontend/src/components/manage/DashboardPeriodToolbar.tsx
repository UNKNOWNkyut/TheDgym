import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Calendar, ChevronDown, Download, FileSpreadsheet, FileText } from 'lucide-react'
import { api } from '@/services/api'
import {
  MONTH_NAMES,
  buildCustomRangeFilter,
  buildMonthFilter,
  getAllTimeFilter,
  getCurrentMonthFilter,
  toDateQueryParams,
  toIsoDateLocal,
  type DateFilterMode,
  type DateFilterValue,
} from '@/components/manage/dateFilterUtils'
import type { ReportFormat, ReportType } from '@/types/auth'

interface DashboardPeriodToolbarProps {
  value: DateFilterValue
  onChange: (next: DateFilterValue) => void
  allowAll?: boolean
  exportReportType?: ReportType
  extraActions?: ReactNode
  className?: string
}

export function DashboardPeriodToolbar({
  value,
  onChange,
  allowAll = false,
  exportReportType,
  extraActions,
  className = '',
}: DashboardPeriodToolbarProps) {
  const [currentYear] = useState(() => new Date().getFullYear())
  const yearOptions = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1]

  const [isPickerOpen, setIsPickerOpen] = useState(false)
  const [isExportOpen, setIsExportOpen] = useState(false)
  const [exportingFormat, setExportingFormat] = useState<ReportFormat | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  const toolbarRef = useRef<HTMLDivElement>(null)
  const pickerPopoverId = useId()
  const exportMenuId = useId()

  const invalidCustomRange =
    value.mode === 'custom' &&
    Boolean(value.startDate && value.endDate && value.startDate > value.endDate)

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(event.target as Node)) {
        setIsPickerOpen(false)
        setIsExportOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPickerOpen(false)
        setIsExportOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  const handleModeChange = (nextMode: DateFilterMode) => {
    if (nextMode === 'all') {
      setIsPickerOpen(false)
      onChange(getAllTimeFilter())
      return
    }
    if (nextMode === 'month') {
      onChange(buildMonthFilter(value.year, value.month))
      return
    }
    const base = value.mode === 'month' ? value : getCurrentMonthFilter()
    onChange(buildCustomRangeFilter(base.startDate, base.endDate))
    setIsPickerOpen(true)
  }

  const handleDateTriggerClick = () => {
    setIsExportOpen(false)
    if (value.mode === 'all') {
      onChange(buildMonthFilter(value.year, value.month))
      setIsPickerOpen(true)
      return
    }
    setIsPickerOpen((prev) => !prev)
  }

  const applyPreset = (preset: 'this_month' | 'last_30' | 'this_year') => {
    const today = new Date()
    if (preset === 'this_month') {
      onChange(
        buildCustomRangeFilter(
          toIsoDateLocal(new Date(today.getFullYear(), today.getMonth(), 1)),
          toIsoDateLocal(today),
        ),
      )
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

  const handleExport = async (format: ReportFormat) => {
    if (!exportReportType || exportingFormat !== null || invalidCustomRange) return
    setExportingFormat(format)
    setExportError(null)
    try {
      const params =
        value.mode === 'all'
          ? { all_time: true }
          : toDateQueryParams(value)
      await api.downloadReport({
        report_type: exportReportType,
        format,
        ...params,
      })
      setIsExportOpen(false)
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export report.')
    } finally {
      setExportingFormat(null)
    }
  }

  const controlInputClass =
    'rounded-lg border border-white/15 bg-background px-2.5 py-1.5 font-body text-xs text-white focus:border-red focus:outline-none focus:ring-2 focus:ring-red/25 transition-colors'

  return (
    <div ref={toolbarRef} className={`relative flex flex-col items-start lg:items-end gap-1.5 ${className}`}>
      <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto justify-start lg:justify-end">
        {/* Unified Capitalio-style Date Range + Period Pill */}
        <div className="inline-flex items-center rounded-xl border border-white/[0.08] bg-transparent divide-x divide-white/[0.08] max-w-full">
          <button
            type="button"
            aria-expanded={isPickerOpen}
            aria-controls={pickerPopoverId}
            onClick={handleDateTriggerClick}
            className="inline-flex items-center gap-2 px-3 py-2 font-body text-xs font-medium text-neutral-200 hover:text-white hover:bg-white/[0.04] rounded-l-xl transition-colors cursor-pointer min-w-0"
            title={value.mode === 'all' ? 'Click to switch to Monthly picker' : 'Adjust period dates'}
          >
            <Calendar className="w-3.5 h-3.5 text-red shrink-0" aria-hidden="true" />
            <span className="truncate max-w-[175px] sm:max-w-[220px]">
              {invalidCustomRange ? 'Invalid range' : value.label}
            </span>
          </button>

          <div className="relative flex items-center">
            <select
              aria-label="Period mode"
              value={value.mode}
              onChange={(e) => handleModeChange(e.target.value as DateFilterMode)}
              className="appearance-none bg-transparent pl-3 pr-7 py-2 font-body text-xs font-medium text-white focus:outline-none cursor-pointer rounded-r-xl hover:bg-white/[0.04] transition-colors"
            >
              {allowAll && (
                <option value="all" className="bg-surface text-white">
                  All Time
                </option>
              )}
              <option value="month" className="bg-surface text-white">
                Monthly
              </option>
              <option value="custom" className="bg-surface text-white">
                Custom Range
              </option>
            </select>
            <ChevronDown
              className="w-3.5 h-3.5 text-neutral-400 pointer-events-none absolute right-2.5"
              aria-hidden="true"
            />
          </div>
        </div>

        {/* Extra Optional Toolbar Actions (e.g., Trainer Refresh / Notes Logger) */}
        {extraActions}

        {/* Primary Export Dropdown Button */}
        {exportReportType && (
          <div className="relative">
            <button
              type="button"
              aria-expanded={isExportOpen}
              aria-controls={exportMenuId}
              disabled={exportingFormat !== null || invalidCustomRange}
              onClick={() => {
                setIsPickerOpen(false)
                setIsExportOpen((prev) => !prev)
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-red hover:bg-red-hover px-4 py-2 font-body text-xs font-semibold text-white shadow-[0_0_20px_rgba(229,9,19,0.22)] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red"
              title={`Export ${value.label} report`}
            >
              <Download className={`w-3.5 h-3.5 ${exportingFormat ? 'animate-pulse' : ''}`} aria-hidden="true" />
              <span>{exportingFormat ? `Exporting ${exportingFormat.toUpperCase()}…` : 'Export'}</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-85" aria-hidden="true" />
            </button>

            {isExportOpen && (
              <div
                id={exportMenuId}
                role="menu"
                className="absolute right-0 mt-2 w-44 rounded-xl border border-white/12 bg-surface-2 p-1.5 shadow-2xl z-40"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport('csv')}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg font-body text-xs font-medium text-neutral-200 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleExport('pdf')}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg font-body text-xs font-medium text-neutral-200 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5 text-red" aria-hidden="true" />
                  <span>Export PDF</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Expandable Month / Custom Date Picker Popover */}
      {isPickerOpen && value.mode !== 'all' && (
        <div
          id={pickerPopoverId}
          className="w-full sm:w-auto lg:absolute lg:top-full lg:right-0 lg:mt-2 rounded-2xl border border-white/12 bg-surface-2 p-3.5 shadow-2xl z-40 space-y-3 max-w-[calc(100vw-2rem)]"
        >
          {value.mode === 'month' ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-body text-[11px] uppercase tracking-wider text-neutral-400 mr-1">
                Select Month
              </span>
              <select
                aria-label="Select month"
                value={value.month}
                onChange={(e) => onChange(buildMonthFilter(value.year, Number(e.target.value)))}
                className={`${controlInputClass} cursor-pointer`}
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
                className={`${controlInputClass} cursor-pointer`}
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y} className="bg-surface">
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setIsPickerOpen(false)}
                className="ml-auto px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 font-body text-xs text-white transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 font-body text-xs text-neutral-300">
                  <span>From</span>
                  <input
                    type="date"
                    aria-label="Start date"
                    value={value.startDate}
                    onChange={(e) => onChange(buildCustomRangeFilter(e.target.value, value.endDate))}
                    className={controlInputClass}
                  />
                </label>
                <label className="flex items-center gap-1.5 font-body text-xs text-neutral-300">
                  <span>To</span>
                  <input
                    type="date"
                    aria-label="End date"
                    value={value.endDate}
                    onChange={(e) => onChange(buildCustomRangeFilter(value.startDate, e.target.value))}
                    className={controlInputClass}
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyPreset('this_month')}
                    className="px-2.5 py-1 rounded-lg border border-white/10 bg-background hover:bg-white/10 font-body text-[11px] text-neutral-300 hover:text-white transition-colors cursor-pointer"
                  >
                    MTD
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('last_30')}
                    className="px-2.5 py-1 rounded-lg border border-white/10 bg-background hover:bg-white/10 font-body text-[11px] text-neutral-300 hover:text-white transition-colors cursor-pointer"
                  >
                    Last 30d
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('this_year')}
                    className="px-2.5 py-1 rounded-lg border border-white/10 bg-background hover:bg-white/10 font-body text-[11px] text-neutral-300 hover:text-white transition-colors cursor-pointer"
                  >
                    YTD
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPickerOpen(false)}
                  className="px-2.5 py-1 rounded-lg bg-white/8 hover:bg-white/14 font-body text-[11px] text-white transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {invalidCustomRange && (
        <span role="alert" className="font-body text-[11px] text-red-400">
          Start date must be on or before end date.
        </span>
      )}
      {exportError && (
        <span role="alert" className="font-body text-[11px] font-medium text-red-400">
          {exportError}
        </span>
      )}
    </div>
  )
}
