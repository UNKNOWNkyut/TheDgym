import { useState } from 'react'
import { Download, FileText } from 'lucide-react'
import { api } from '@/services/api'
import { toDateQueryParams, type DateFilterValue } from '@/components/manage/dateFilterUtils'
import type { ReportFormat, ReportType } from '@/types/auth'

interface ReportExportButtonProps {
  reportType: ReportType
  dateFilter: DateFilterValue
  disabled?: boolean
  className?: string
}

export function ReportExportButton({
  reportType,
  dateFilter,
  disabled = false,
  className = '',
}: ReportExportButtonProps) {
  const [exportingFormat, setExportingFormat] = useState<ReportFormat | null>(null)
  const [error, setError] = useState<string | null>(null)

  const invalidCustomRange =
    dateFilter.mode === 'custom' &&
    (!dateFilter.startDate || !dateFilter.endDate || dateFilter.startDate > dateFilter.endDate)

  const handleExport = async (format: ReportFormat) => {
    if (disabled || exportingFormat !== null || invalidCustomRange) return
    setExportingFormat(format)
    setError(null)
    try {
      const params =
        dateFilter.mode === 'all'
          ? { all_time: true }
          : toDateQueryParams(dateFilter)
      await api.downloadReport({
        report_type: reportType,
        format,
        ...params,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download report.')
    } finally {
      setExportingFormat(null)
    }
  }

  return (
    <div className={`flex flex-col items-start lg:items-end gap-1 ${className}`}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handleExport('csv')}
          disabled={disabled || exportingFormat !== null || invalidCustomRange}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-background hover:bg-white/10 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red"
          title={`Export ${dateFilter.label} report as CSV`}
        >
          <Download className={`w-3.5 h-3.5 ${exportingFormat === 'csv' ? 'animate-pulse text-red-400' : 'text-neutral-300'}`} />
          <span>{exportingFormat === 'csv' ? 'Exporting...' : 'CSV'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleExport('pdf')}
          disabled={disabled || exportingFormat !== null || invalidCustomRange}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red/40 bg-red/15 hover:bg-red hover:border-red text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red"
          title={`Export ${dateFilter.label} report as PDF`}
        >
          <FileText className={`w-3.5 h-3.5 ${exportingFormat === 'pdf' ? 'animate-pulse' : ''}`} />
          <span>{exportingFormat === 'pdf' ? 'Generating...' : 'PDF'}</span>
        </button>
      </div>
      {error && (
        <span role="alert" className="text-[11px] font-medium text-red-400">
          {error}
        </span>
      )}
    </div>
  )
}
