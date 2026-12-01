import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import { Search } from 'lucide-react'
import {
  AnimatedTableRow,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/animated-table-rows'
import { SEO } from '@/components/ui/SEO'
import { Card } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { PaginationControls } from '@/components/ui/PaginationControls'
import { DateRangeFilterBar } from '@/components/manage/DateRangeFilterBar'
import { ReportExportButton } from '@/components/manage/ReportExportButton'
import {
  buildMonthFilter,
  getCurrentMonthFilter,
  toDateQueryParams,
  type DateFilterValue,
} from '@/components/manage/dateFilterUtils'
import { api } from '@/services/api'
import { formatPhTime } from '@/utils/dateTime'
import type { FinanceSummary, PaymentRecord } from '@/types/auth'

interface AnnualMonthPoint {
  month: number
  month_name: string
  revenue: number
  expenses: number
  net_income: number
}

const PAYMENTS_PAGE_SIZE = 15

function formatCurrency(value: string | number) {
  const amount = Number(value)
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0)
}

export function ManageFinancePage() {
  const [dateFilter, setDateFilter] = useState<DateFilterValue>(() => getCurrentMonthFilter())
  const [summary, setSummary] = useState<FinanceSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [annualData, setAnnualData] = useState<AnnualMonthPoint[]>([])
  const [annualLoading, setAnnualLoading] = useState(false)
  const [annualError, setAnnualError] = useState('')

  const [payments, setPayments] = useState<PaymentRecord[]>([])
  const [paymentsLoading, setPaymentsLoading] = useState(true)
  const [paymentSearch, setPaymentSearch] = useState('')
  const [paymentSkip, setPaymentSkip] = useState(0)
  const [paymentsHasNext, setPaymentsHasNext] = useState(false)

  const [reloadTick, setReloadTick] = useState(0)

  const activeYear = dateFilter.year

  // 12-Month Annual Chart (synced to active year)
  useEffect(() => {
    let cancelled = false

    const loadAnnual = async () => {
      setAnnualLoading(true)
      setAnnualError('')
      try {
        const data = await api.getAnnualFinanceSummary(activeYear)
        if (cancelled) return

        if (Array.isArray(data) && data.length > 0) {
          setAnnualData(
            data.map((d) => ({
              month: d.month,
              month_name: d.month_name,
              revenue: Number(d.revenue || 0),
              expenses: Number(d.expenses || 0),
              net_income: Number(d.net_income || 0),
            })),
          )
        } else {
          setAnnualData([])
          setAnnualError('Annual financial summary returned no monthly data.')
        }
      } catch (err) {
        if (cancelled) return
        setAnnualData([])
        setAnnualError(
          err instanceof Error
            ? err.message
            : 'Unable to load annual finance summary.',
        )
      } finally {
        if (!cancelled) {
          setAnnualLoading(false)
        }
      }
    }

    void loadAnnual()
    return () => {
      cancelled = true
    }
  }, [activeYear, reloadTick])

  // Period Summary KPIs + Category Breakdown (synchronized to Month or Custom Range)
  useEffect(() => {
    if (
      dateFilter.mode === 'custom' &&
      (!dateFilter.startDate || !dateFilter.endDate || dateFilter.startDate > dateFilter.endDate)
    ) {
      return
    }
    let cancelled = false

    const loadFinance = async () => {
      setLoading(true)
      setError('')
      try {
        const params =
          dateFilter.mode === 'month'
            ? { year: dateFilter.year, month: dateFilter.month }
            : toDateQueryParams(dateFilter)
        const financeSummary = await api.getFinanceSummary(params)
        if (!cancelled) {
          setSummary(financeSummary)
        }
      } catch (err) {
        if (!cancelled) {
          setSummary(null)
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load financial information.',
          )
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void loadFinance()
    return () => {
      cancelled = true
    }
  }, [dateFilter, reloadTick])

  // Paginated Verified Payments Ledger (synchronized to exact [start_date, end_date])
  useEffect(() => {
    if (
      dateFilter.mode === 'custom' &&
      (!dateFilter.startDate || !dateFilter.endDate || dateFilter.startDate > dateFilter.endDate)
    ) {
      return
    }
    let cancelled = false

    const loadPayments = async () => {
      setPaymentsLoading(true)
      try {
        const { start_date, end_date } = toDateQueryParams(dateFilter)
        const page = await api.getFinancePaymentsPage({
          search: paymentSearch.trim() || undefined,
          start_date,
          end_date,
          skip: paymentSkip,
          limit: PAYMENTS_PAGE_SIZE,
        })
        if (!cancelled) {
          setPayments(page.items)
          setPaymentsHasNext(page.has_next)
        }
      } catch {
        if (!cancelled) {
          setPayments([])
          setPaymentsHasNext(false)
        }
      } finally {
        if (!cancelled) {
          setPaymentsLoading(false)
        }
      }
    }

    const timer = window.setTimeout(() => {
      void loadPayments()
    }, 200)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [dateFilter, paymentSearch, paymentSkip, reloadTick])

  const maxAnnualValue = useMemo(
    () =>
      Math.max(
        1,
        ...annualData.map((d) => Math.max(d.revenue, d.expenses, Math.max(0, d.net_income))),
      ),
    [annualData],
  )

  const hasAnnualActivity = useMemo(
    () => annualData.some((d) => d.revenue !== 0 || d.expenses !== 0 || d.net_income !== 0),
    [annualData],
  )

  const membershipRevenue = summary ? Number(summary.membership_revenue || 0) : 0
  const ptRevenue = summary ? Number(summary.pt_revenue || 0) : 0
  const revenue = summary ? Number(summary.total_revenue ?? membershipRevenue + ptRevenue) : 0
  const expenses = summary ? Number(summary.total_expenses || 0) : 0
  const profit = summary ? Number(summary.profit ?? revenue - expenses) : 0
  const expenseRecords = summary?.expense_count ?? 0
  const paymentRecords = summary?.payment_count ?? 0
  const categories = summary?.expenses_by_category ?? []

  return (
    <>
      <SEO
        title="Finance"
        description="The DGym financial overview."
      />

      <div className="p-6 md:p-8 max-w-6xl mx-auto font-body space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-white">
              Financial Overview
            </h1>
            <p className="text-sm text-neutral-300 mt-1">
              Monitor gym revenue, operating expenses, net profit, and verified member payments.
            </p>
          </div>

          <Link
            to="/manage/expenses"
            className="inline-flex items-center justify-center rounded-lg bg-red px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-hover"
          >
            Manage Expenses
          </Link>
        </div>

        {/* Unified Date/Month Filter Bar */}
        <DateRangeFilterBar
          value={dateFilter}
          onChange={(next) => {
            setDateFilter(next)
            setPaymentSkip(0)
          }}
          rightSlot={<ReportExportButton reportType="financial" dateFilter={dateFilter} />}
        />

        {error && (
          <div className="flex items-center justify-between gap-4 rounded-xl border border-danger/35 bg-danger/15 px-4 py-3 text-sm text-red-300">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setReloadTick((prev) => prev + 1)}
              className="rounded-lg border border-red/40 px-3 py-1 text-xs font-semibold text-white transition hover:bg-red/25 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Top 4 KPI Cards - Synchronized with Active Date Filter */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card transparent className="p-5 min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              Total Revenue
            </p>
            <p className="font-body text-2xl font-extrabold tracking-tight text-emerald-300 tabular-nums truncate">
              {loading ? '...' : error ? '—' : formatCurrency(revenue)}
            </p>
            <p className="text-xs text-neutral-400 mt-2 tabular-nums">
              {paymentRecords} verified payment{paymentRecords === 1 ? '' : 's'}
              {ptRevenue > 0 ? ` • PT: ${formatCurrency(ptRevenue)}` : ''}
            </p>
          </Card>

          <Card transparent className="p-5 min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              Total Expenses
            </p>
            <p className="font-body text-2xl font-extrabold tracking-tight text-red-300 tabular-nums truncate">
              {loading ? '...' : error ? '—' : formatCurrency(expenses)}
            </p>
            <p className="text-xs text-neutral-400 mt-2 tabular-nums">
              {expenseRecords} expense record{expenseRecords === 1 ? '' : 's'}
            </p>
          </Card>

          <Card transparent className="p-5 min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              Profit / Loss
            </p>
            <p
              className={`font-body text-2xl font-extrabold tracking-tight tabular-nums truncate ${
                error ? 'text-neutral-400' : profit >= 0 ? 'text-emerald-300' : 'text-red-300'
              }`}
            >
              {loading ? '...' : error ? '—' : formatCurrency(profit)}
            </p>
            <p className="text-xs text-neutral-400 mt-2">
              {summary?.period_label || dateFilter.label}
            </p>
          </Card>

          <Card transparent className="p-5 min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              Expense Breakdown
            </p>
            <p className="font-body text-2xl font-extrabold tracking-tight text-white tabular-nums">
              {loading ? '...' : error ? '—' : categories.length}
            </p>
            <p className="text-xs text-neutral-400 mt-2">
              Active cost categories in range
            </p>
          </Card>
        </div>

        {/* Verified Payments Ledger + Category Cost Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Dynamic Filtered Payments Table */}
          <div className="lg:col-span-2 rounded-2xl border border-white/[0.08] bg-transparent p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  Membership Payments
                </h2>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={paymentSearch}
                  onChange={(e) => {
                    setPaymentSearch(e.target.value)
                    setPaymentSkip(0)
                  }}
                  placeholder="Search member, plan, method..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-white/14 bg-background text-xs text-white placeholder:text-neutral-400 focus:outline-none focus:border-red"
                />
              </div>
            </div>

            <div className="bg-transparent border-0 rounded-none">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Date</TableHead>
                    <TableHead>Member</TableHead>
                    <TableHead>Plan</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paymentsLoading ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={5} className="py-10 text-center text-neutral-400">
                        Loading payments...
                      </TableCell>
                    </TableRow>
                  ) : payments.length === 0 ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={5} className="py-10 text-center text-neutral-400">
                        No verified payments recorded in {dateFilter.label}.
                      </TableCell>
                    </TableRow>
                  ) : (
                    <AnimatePresence initial={false}>
                      {payments.map((p, idx) => (
                        <AnimatedTableRow key={p.id} index={idx}>
                          <TableCell className="text-neutral-300 whitespace-nowrap tabular-nums">
                            {formatPhTime(p.paid_at)}
                          </TableCell>
                          <TableCell>
                            <p className="font-semibold text-white">{p.member_name}</p>
                            {p.member_code && (
                              <p className="text-[11px] font-mono text-neutral-400">{p.member_code}</p>
                            )}
                          </TableCell>
                          <TableCell className="text-neutral-200">{p.plan_name}</TableCell>
                          <TableCell>
                            <Badge variant="default">{p.payment_method.replace(/_/g, ' ')}</Badge>
                          </TableCell>
                          <TableCell className="text-right font-semibold text-emerald-300 whitespace-nowrap tabular-nums">
                            {formatCurrency(p.paid_amount)}
                          </TableCell>
                        </AnimatedTableRow>
                      ))}
                    </AnimatePresence>
                  )}
                </TableBody>
              </Table>
            </div>

            <PaginationControls
              skip={paymentSkip}
              limit={PAYMENTS_PAGE_SIZE}
              itemCount={payments.length}
              hasNext={paymentsHasNext}
              loading={paymentsLoading}
              onPrev={() => setPaymentSkip((prev) => Math.max(0, prev - PAYMENTS_PAGE_SIZE))}
              onNext={() => setPaymentSkip((prev) => prev + PAYMENTS_PAGE_SIZE)}
              itemLabel="payments"
            />
          </div>

          {/* Expense Breakdown by Cost Center */}
          <div className="rounded-2xl border border-white/[0.08] bg-transparent p-5 space-y-4">
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                Top Expense Items
              </h2>
            </div>

            {loading ? (
              <p className="text-xs text-neutral-400 py-6 text-center">Loading breakdown...</p>
            ) : categories.length === 0 ? (
              <div className="rounded-xl bg-background border border-white/8 p-6 text-center text-xs text-neutral-400">
                No operating expenses recorded for {dateFilter.label}.
              </div>
            ) : (
              <div className="space-y-3">
                {categories.map((cat) => {
                  const totalNum = Number(cat.total || 0)
                  const share = expenses > 0 ? Math.min(100, Math.round((totalNum / expenses) * 100)) : 0
                  return (
                    <div key={`${cat.category_id ?? 'uncat'}-${cat.category_name}`} className="rounded-xl bg-background border border-white/8 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-white truncate">{cat.category_name}</span>
                        <span className="font-semibold text-red-300 tabular-nums shrink-0">
                          {formatCurrency(totalNum)}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-surface-2 overflow-hidden">
                        <div className="h-full rounded-full bg-red" style={{ width: `${share}%` }} />
                      </div>
                      <p className="text-[11px] text-neutral-400 tabular-nums">{share}% of period expenses</p>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* 12-Month Financial Performance Graph & Table */}
        <div className="rounded-2xl border border-white/[0.08] bg-transparent p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/10">
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                Revenue, Expenses &amp; Net Income (Monthly)
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-3.5 rounded-sm bg-blue-500" />
                <span className="text-neutral-200 font-medium">Revenue</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3.5 h-3.5 rounded-sm bg-red" />
                <span className="text-neutral-200 font-medium">Expenses</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-4 h-1 bg-emerald-400 rounded-full relative flex items-center justify-center">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 absolute" />
                </span>
                <span className="text-emerald-300 font-semibold">Net Income</span>
              </div>
            </div>
          </div>

          <div className="mt-8 mb-6">
            {annualLoading ? (
              <div className="h-64 flex items-center justify-center text-neutral-400 text-sm">
                Loading 12-month annual finance data...
              </div>
            ) : annualError ? (
              <div className="h-64 flex flex-col items-center justify-center gap-3 rounded-lg border border-danger/30 bg-danger/10 px-4 text-center text-sm text-red-300">
                <p>{annualError}</p>
                <button
                  type="button"
                  onClick={() => setReloadTick((prev) => prev + 1)}
                  className="rounded-lg border border-red/40 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red/20 cursor-pointer"
                >
                  Retry Annual Report
                </button>
              </div>
            ) : annualData.length === 0 ? (
              <div className="h-64 flex items-center justify-center rounded-lg border border-white/10 bg-background px-4 text-center text-sm text-neutral-400">
                No annual financial records available for {activeYear}.
              </div>
            ) : (
              <div className="relative">
                {!hasAnnualActivity && (
                  <p className="mb-3 text-xs text-neutral-400">
                    No recorded membership revenue or expenses yet for {activeYear}. Showing verified ₱0.00 monthly totals.
                  </p>
                )}
                <div className="h-64 sm:h-72 w-full relative flex items-end justify-between px-2 sm:px-6 pt-6 pb-2 border-b border-white/10 bg-background rounded-t-xl">
                  <div className="absolute inset-0 flex flex-col justify-between pointer-events-none opacity-10 px-4 py-4">
                    <div className="w-full border-b border-white" />
                    <div className="w-full border-b border-white" />
                    <div className="w-full border-b border-white" />
                    <div className="w-full border-b border-white" />
                  </div>

                  <svg
                    viewBox="0 0 1200 240"
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full pointer-events-none z-10"
                  >
                    {annualData.length > 0 && (() => {
                      const step = 1200 / annualData.length
                      const points = annualData
                        .map((d, idx) => {
                          const x = idx * step + step / 2
                          const clampedNet = Math.max(0, d.net_income)
                          const y = Math.max(15, Math.min(225, 220 - (clampedNet / maxAnnualValue) * 190))
                          return `${x},${y}`
                        })
                        .join(' ')

                      return (
                        <>
                          <polyline
                            fill="none"
                            stroke="#10b981"
                            strokeWidth="3.5"
                            points={points}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          {annualData.map((d, idx) => {
                            const x = idx * step + step / 2
                            const clampedNet = Math.max(0, d.net_income)
                            const y = Math.max(15, Math.min(225, 220 - (clampedNet / maxAnnualValue) * 190))
                            return (
                              <circle
                                key={d.month}
                                cx={x}
                                cy={y}
                                r="4.5"
                                fill="#10b981"
                                stroke="var(--portal-chart-dot-stroke)"
                                strokeWidth="2"
                              />
                            )
                          })}
                        </>
                      )
                    })()}
                  </svg>

                  {annualData.map((monthPoint) => {
                    const revHeight =
                      monthPoint.revenue > 0
                        ? Math.min(100, Math.max(4, (monthPoint.revenue / maxAnnualValue) * 100))
                        : 0
                    const expHeight =
                      monthPoint.expenses > 0
                        ? Math.min(100, Math.max(4, (monthPoint.expenses / maxAnnualValue) * 100))
                        : 0
                    const isSelected =
                      dateFilter.mode === 'month' && monthPoint.month === dateFilter.month

                    return (
                      <div
                        key={monthPoint.month}
                        onClick={() => {
                          setDateFilter(buildMonthFilter(activeYear, monthPoint.month))
                          setPaymentSkip(0)
                        }}
                        className={`flex flex-col items-center flex-1 h-full justify-end group relative z-20 cursor-pointer rounded-t transition-all ${
                          isSelected ? 'bg-white/[0.06]' : ''
                        }`}
                      >
                        <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-20 z-30 pointer-events-none bg-surface border border-white/20 p-2.5 rounded-lg shadow-2xl text-[11px] tabular-nums whitespace-nowrap min-w-[140px]">
                          <p className="text-white font-bold text-center border-b border-white/10 pb-1 mb-1">
                            {monthPoint.month_name} {activeYear}
                          </p>
                          <div className="flex justify-between text-blue-300 gap-2">
                            <span>Rev:</span>
                            <span className="font-semibold">{formatCurrency(monthPoint.revenue)}</span>
                          </div>
                          <div className="flex justify-between text-red-300 gap-2">
                            <span>Exp:</span>
                            <span className="font-semibold">{formatCurrency(monthPoint.expenses)}</span>
                          </div>
                          <div className="flex justify-between text-emerald-300 gap-2 border-t border-white/10 pt-1 mt-1">
                            <span>Net:</span>
                            <span className="font-bold">{formatCurrency(monthPoint.net_income)}</span>
                          </div>
                        </div>

                        <div className="flex items-end gap-1 sm:gap-1.5 h-full w-full justify-center px-0.5">
                          <div
                            style={{ height: `${revHeight}%` }}
                            className={`w-2.5 sm:w-4 rounded-t-sm transition-all ${
                              isSelected ? 'bg-blue-400 ring-1 ring-blue-300' : 'bg-blue-500 hover:bg-blue-400'
                            }`}
                            title={`Revenue: ${formatCurrency(monthPoint.revenue)}`}
                          />
                          <div
                            style={{ height: `${expHeight}%` }}
                            className={`w-2.5 sm:w-4 rounded-t-sm transition-all ${
                              isSelected ? 'bg-red-hover ring-1 ring-red' : 'bg-red hover:bg-red-hover'
                            }`}
                            title={`Expenses: ${formatCurrency(monthPoint.expenses)}`}
                          />
                        </div>

                        <span
                          className={`text-[11px] sm:text-xs font-medium mt-2 transition-colors ${
                            isSelected ? 'text-white font-bold' : 'text-neutral-400 group-hover:text-white'
                          }`}
                        >
                          {monthPoint.month_name}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {!annualLoading && !annualError && annualData.length > 0 && (
            <div className="bg-transparent border-0 rounded-none mt-6">
              <Table className="text-xs tabular-nums">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Month</TableHead>
                    <TableHead className="text-right">
                      <span className="text-blue-300">● Revenue</span>
                    </TableHead>
                    <TableHead className="text-right">
                      <span className="text-red-300">● Expenses</span>
                    </TableHead>
                    <TableHead className="text-right">
                      <span className="text-emerald-300">● Net Income</span>
                    </TableHead>
                    <TableHead className="text-right">Margin</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <AnimatePresence initial={false}>
                    {annualData.map((d, idx) => {
                      const marginPct = d.revenue > 0 ? ((d.net_income / d.revenue) * 100).toFixed(1) : '0.0'
                      const isSelected = dateFilter.mode === 'month' && d.month === dateFilter.month

                      return (
                        <AnimatedTableRow
                          key={d.month}
                          index={idx}
                          data-state={isSelected ? 'selected' : undefined}
                          onClick={() => {
                            setDateFilter(buildMonthFilter(activeYear, d.month))
                            setPaymentSkip(0)
                          }}
                          className="cursor-pointer"
                        >
                          <TableCell className="!py-3 font-semibold text-white">
                            <span className="inline-flex items-center gap-2">
                              {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-red" />}
                              {d.month_name} {activeYear}
                            </span>
                          </TableCell>
                          <TableCell className="!py-3 text-right font-medium text-blue-300 whitespace-nowrap">
                            {formatCurrency(d.revenue)}
                          </TableCell>
                          <TableCell className="!py-3 text-right font-medium text-red-300 whitespace-nowrap">
                            {formatCurrency(d.expenses)}
                          </TableCell>
                          <TableCell className="!py-3 text-right font-bold whitespace-nowrap">
                            <span className={d.net_income >= 0 ? 'text-emerald-300' : 'text-red-300'}>
                              {d.net_income >= 0 ? '+' : ''}
                              {formatCurrency(d.net_income)}
                            </span>
                          </TableCell>
                          <TableCell className="!py-3 text-right whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                d.net_income >= 0
                                  ? 'bg-success-surface text-emerald-300 border-emerald-500/35'
                                  : 'bg-danger/15 text-red-300 border-danger/35'
                              }`}
                            >
                              {marginPct}%
                            </span>
                          </TableCell>
                        </AnimatedTableRow>
                      )
                    })}
                  </AnimatePresence>
                </TableBody>
                <TableFooter>
                  <TableRow className="hover:bg-transparent font-bold">
                    <TableCell className="text-white uppercase tracking-wider">Annual Total</TableCell>
                    <TableCell className="text-right text-blue-300 font-extrabold whitespace-nowrap">
                      {formatCurrency(annualData.reduce((acc, curr) => acc + curr.revenue, 0))}
                    </TableCell>
                    <TableCell className="text-right text-red-300 font-extrabold whitespace-nowrap">
                      {formatCurrency(annualData.reduce((acc, curr) => acc + curr.expenses, 0))}
                    </TableCell>
                    <TableCell className="text-right text-emerald-300 font-extrabold whitespace-nowrap">
                      {formatCurrency(
                        annualData.reduce((acc, curr) => acc + curr.revenue, 0) -
                          annualData.reduce((acc, curr) => acc + curr.expenses, 0),
                      )}
                    </TableCell>
                    <TableCell className="text-right text-neutral-300 whitespace-nowrap">
                      {annualData.length} Months
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
