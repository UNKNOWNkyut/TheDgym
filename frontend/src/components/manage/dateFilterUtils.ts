export type DateFilterMode = 'month' | 'custom' | 'all'

export interface DateFilterValue {
  mode: DateFilterMode
  year: number
  month: number
  startDate: string
  endDate: string
  label: string
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

const SHORT_DATE_FMT = new Intl.DateTimeFormat('en-PH', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

export function toIsoDateLocal(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatReadableRange(startIso: string, endIso: string): string {
  if (!startIso || !endIso) return 'Custom Range'
  const s = new Date(`${startIso}T00:00:00`)
  const e = new Date(`${endIso}T00:00:00`)
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 'Custom Range'
  if (startIso === endIso) return SHORT_DATE_FMT.format(s)
  return `${SHORT_DATE_FMT.format(s)} – ${SHORT_DATE_FMT.format(e)}`
}

export function buildMonthFilter(year: number, month: number): DateFilterValue {
  const firstDay = new Date(year, month - 1, 1)
  const lastDay = new Date(year, month, 0)
  return {
    mode: 'month',
    year,
    month,
    startDate: toIsoDateLocal(firstDay),
    endDate: toIsoDateLocal(lastDay),
    label: `${MONTH_NAMES[month - 1]} ${year}`,
  }
}

export function getCurrentMonthFilter(): DateFilterValue {
  const now = new Date()
  return buildMonthFilter(now.getFullYear(), now.getMonth() + 1)
}

export function getAllTimeFilter(): DateFilterValue {
  const now = new Date()
  const current = getCurrentMonthFilter()
  return {
    mode: 'all',
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    startDate: current.startDate,
    endDate: current.endDate,
    label: 'All Time',
  }
}

export function buildCustomRangeFilter(startDate: string, endDate: string): DateFilterValue {
  const ref = startDate ? new Date(`${startDate}T00:00:00`) : new Date()
  return {
    mode: 'custom',
    year: ref.getFullYear(),
    month: ref.getMonth() + 1,
    startDate,
    endDate,
    label: formatReadableRange(startDate, endDate),
  }
}

export function toDateQueryParams(value: DateFilterValue): {
  start_date?: string
  end_date?: string
  year?: number
  month?: number
} {
  if (value.mode === 'all') return {}
  if (value.mode === 'month') {
    return {
      year: value.year,
      month: value.month,
      start_date: value.startDate,
      end_date: value.endDate,
    }
  }
  if (!value.startDate || !value.endDate || value.startDate > value.endDate) return {}
  return {
    start_date: value.startDate,
    end_date: value.endDate,
  }
}
