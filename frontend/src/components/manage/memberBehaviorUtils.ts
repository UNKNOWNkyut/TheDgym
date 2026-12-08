import { DAY_MS, dayMs, levelOf, toKey } from '@/components/visits/visitsSkylineMath'
import type {
  AtRiskMemberItem,
  DailyVisitCount,
  MemberChurnDetail,
} from '@/types/auth'

export interface MonthOption {
  id: string
  label: string
  year?: number
  month?: number
}

export interface BehaviorHeatmapCell {
  date: string
  dayNum: number
  count: number
  level: number
  inPeriod: boolean
}

export interface BehaviorActivitySummary {
  mode: 'rolling' | 'month'
  periodLabel: string
  totalVisits: number
  activeDays: number
  cells: BehaviorHeatmapCell[]
  weeks: number
  longestStreak: number
  currentStreak: number
  bestDay: { count: number; date: string | null }
  peakWeekday: { label: string; count: number } | null
}

const MONTH_NAME_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

const WEEKDAY_PLURALS = [
  'Sundays',
  'Mondays',
  'Tuesdays',
  'Wednesdays',
  'Thursdays',
  'Fridays',
  'Saturdays',
]

export function buildMonthOptions(endIso: string, monthsBack = 12): MonthOption[] {
  const endDate = new Date(dayMs(endIso))
  const startYear = endDate.getUTCFullYear()
  const startMonth = endDate.getUTCMonth() // 0-based

  const options: MonthOption[] = [{ id: 'last-26-weeks', label: 'Last 26 Weeks' }]
  for (let offset = 0; offset < monthsBack; offset += 1) {
    const dt = new Date(Date.UTC(startYear, startMonth - offset, 1))
    const year = dt.getUTCFullYear()
    const month = dt.getUTCMonth() + 1
    options.push({
      id: `${year}-${String(month).padStart(2, '0')}`,
      label: MONTH_NAME_FMT.format(dt),
      year,
      month,
    })
  }
  return options
}

function resolveMemberCellLevel(count: number, maxCount: number): number {
  if (count <= 0) return 0
  if (maxCount <= 1) return 3
  if (maxCount === 2) return count === 1 ? 2 : 4
  if (maxCount === 3) return count === 1 ? 1 : count === 2 ? 3 : 4
  return levelOf(count, maxCount)
}

export function computeBehaviorActivity(
  days: DailyVisitCount[],
  endIso: string,
  viewId: string,
): BehaviorActivitySummary {
  const countsMap = new Map<string, number>()
  for (const item of days) {
    if (!item || typeof item.date !== 'string') continue
    const c = Number(item.count || 0)
    if (c > 0) {
      const k = toKey(dayMs(item.date))
      countsMap.set(k, (countsMap.get(k) ?? 0) + c)
    }
  }

  const endMs = dayMs(endIso)
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(viewId)

  let mode: 'rolling' | 'month' = 'rolling'
  let periodLabel = 'Last 26 weeks'
  let rawCells: { date: string; dayNum: number; count: number; inPeriod: boolean }[] = []
  let weeks = 26

  if (monthMatch) {
    mode = 'month'
    const yr = parseInt(monthMatch[1], 10)
    const mo = parseInt(monthMatch[2], 10) // 1..12
    const firstDt = new Date(Date.UTC(yr, mo - 1, 1))
    const nextMoDt = new Date(Date.UTC(yr, mo, 1))
    const daysInMonth = Math.round((nextMoDt.getTime() - firstDt.getTime()) / DAY_MS)
    periodLabel = MONTH_NAME_FMT.format(firstDt)

    const leadingPads = firstDt.getUTCDay() // 0 = Sun
    for (let i = 0; i < leadingPads; i += 1) {
      const ms = firstDt.getTime() - (leadingPads - i) * DAY_MS
      const dObj = new Date(ms)
      rawCells.push({
        date: toKey(ms),
        dayNum: dObj.getUTCDate(),
        count: 0,
        inPeriod: false,
      })
    }

    for (let d = 1; d <= daysInMonth; d += 1) {
      const ms = Date.UTC(yr, mo - 1, d)
      const iso = toKey(ms)
      rawCells.push({
        date: iso,
        dayNum: d,
        count: countsMap.get(iso) ?? 0,
        inPeriod: true,
      })
    }

    const remainder = rawCells.length % 7
    if (remainder > 0) {
      const trailingPads = 7 - remainder
      const lastInMonthMs = Date.UTC(yr, mo - 1, daysInMonth)
      for (let i = 1; i <= trailingPads; i += 1) {
        const ms = lastInMonthMs + i * DAY_MS
        const dObj = new Date(ms)
        rawCells.push({
          date: toKey(ms),
          dayNum: dObj.getUTCDate(),
          count: 0,
          inPeriod: false,
        })
      }
    }
    weeks = Math.ceil(rawCells.length / 7)
  } else {
    // 26-week rolling window aligned Sunday -> Saturday
    let start = endMs - 181 * DAY_MS
    start -= new Date(start).getUTCDay() * DAY_MS
    const totalCols = Math.ceil((endMs - start) / DAY_MS + 1)
    weeks = Math.max(1, Math.ceil(totalCols / 7))
    for (let ms = start; ms <= endMs; ms += DAY_MS) {
      const iso = toKey(ms)
      const dObj = new Date(ms)
      rawCells.push({
        date: iso,
        dayNum: dObj.getUTCDate(),
        count: countsMap.get(iso) ?? 0,
        inPeriod: true,
      })
    }
  }

  const periodCells = rawCells.filter((c) => c.inPeriod)
  let totalVisits = 0
  let activeDays = 0
  let maxCount = 0
  let bestDate: string | null = null
  let run = 0
  let longestStreak = 0
  const weekdayTotals = [0, 0, 0, 0, 0, 0, 0]

  for (const c of periodCells) {
    totalVisits += c.count
    if (c.count > 0) {
      activeDays += 1
      run += 1
      if (run > longestStreak) longestStreak = run
      const wd = new Date(dayMs(c.date)).getUTCDay()
      weekdayTotals[wd] += c.count
    } else {
      run = 0
    }
    if (c.count > maxCount) {
      maxCount = c.count
      bestDate = c.date
    }
  }

  // Current streak inside selected period (trailing from most recent day; ignores trailing zero on last day)
  let j = periodCells.length - 1
  if (j >= 0 && periodCells[j].count === 0) j -= 1
  let currentStreak = 0
  while (j >= 0 && periodCells[j].count > 0) {
    currentStreak += 1
    j -= 1
  }

  let peakWdIdx = -1
  let peakWdCount = 0
  weekdayTotals.forEach((cnt, wdIdx) => {
    if (cnt > peakWdCount) {
      peakWdCount = cnt
      peakWdIdx = wdIdx
    }
  })

  const cells: BehaviorHeatmapCell[] = rawCells.map((c) => ({
    ...c,
    level: c.inPeriod ? resolveMemberCellLevel(c.count, maxCount) : 0,
  }))

  return {
    mode,
    periodLabel,
    totalVisits,
    activeDays,
    cells,
    weeks,
    longestStreak,
    currentStreak,
    bestDay: {
      count: maxCount,
      date: maxCount > 0 ? bestDate : null,
    },
    peakWeekday:
      peakWdIdx >= 0 && peakWdCount > 0
        ? { label: WEEKDAY_PLURALS[peakWdIdx], count: peakWdCount }
        : null,
  }
}

export function buildMemberDiagnosis(
  member: AtRiskMemberItem,
  detail: MemberChurnDetail | null,
): { summary: string; action: string } {
  const daysSince =
    Number(detail?.features?.days_since_last_checkin ?? member.days_since_last_checkin ?? 0)
  const velocity = Number(
    detail?.features?.visit_frequency_weekly ?? member.visit_frequency_weekly ?? 0,
  )
  const visits30d =
    detail?.features?.total_visits_30d !== undefined
      ? Number(detail.features.total_visits_30d)
      : null
  const classBookings = Number(detail?.features?.total_class_bookings ?? 0)
  const ptSessions = Number(detail?.features?.total_pt_sessions ?? 0)

  const engagementParts: string[] = []
  if (visits30d !== null) {
    engagementParts.push(`${visits30d} visit${visits30d === 1 ? '' : 's'} in the past 30 days`)
  }
  if (classBookings + ptSessions > 0) {
    engagementParts.push(`${classBookings} class booking(s) and ${ptSessions} PT session(s)`)
  } else {
    engagementParts.push('no group class or 1-on-1 PT engagement')
  }
  const engagementClause = engagementParts.join(', with ')

  if (member.risk_tier === 'HIGH') {
    return {
      summary: `${member.full_name} is in the high-risk tier (${Math.round(member.churn_probability * 100)}% churn probability) after ${daysSince} day(s) without a check-in and ${velocity.toFixed(1)}x/wk visit velocity (${engagementClause}).`,
      action:
        'Send a personalized check-in message, offer a complimentary evening HIIT/Tabata or coach check-in, and verify pass renewal status.',
    }
  }

  if (member.risk_tier === 'MEDIUM') {
    return {
      summary: `${member.full_name} shows moderate churn drift (${Math.round(member.churn_probability * 100)}% risk probability) with ${daysSince} day(s) since last visit at ${velocity.toFixed(1)}x/wk velocity (${engagementClause}).`,
      action:
        'Invite member into a consistent weekly class slot or 1-on-1 goal review before cadence drops further.',
    }
  }

  return {
    summary: `${member.full_name} maintains healthy retention momentum (${Math.round(member.churn_probability * 100)}% risk probability) averaging ${velocity.toFixed(1)}x/wk (${engagementClause}).`,
    action:
      'Keep steady encouragement and introduce long-term plan renewal or milestone recognition when nearing renewal.',
  }
}
