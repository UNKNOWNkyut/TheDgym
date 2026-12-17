import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { Trash2 } from 'lucide-react'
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
import { Button } from '@/components/ui/Button'
import { PaginationControls } from '@/components/ui/PaginationControls'
import { AddExpenseModal } from '@/components/manage/AddExpenseModal'
import { DateRangeFilterBar } from '@/components/manage/DateRangeFilterBar'
import { ReportExportButton } from '@/components/manage/ReportExportButton'
import {
  getCurrentMonthFilter,
  toDateQueryParams,
  type DateFilterValue,
} from '@/components/manage/dateFilterUtils'
import { api } from '@/services/api'
import { formatCurrency } from '@/utils/formatters'
import type { Expense } from '@/types/auth'

const EXPENSES_PAGE_SIZE = 25

const shortDateFormatter = new Intl.DateTimeFormat('en-PH', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
})

function formatDate(value: string) {
  return shortDateFormatter.format(new Date(`${value}T00:00:00`))
}

function getExpenseDisplayName(expense: Expense) {
  return expense.name || expense.category_name || expense.description || 'this expense'
}

export function ManageExpensesPage() {
  const [dateFilter, setDateFilter] = useState<DateFilterValue>(() => getCurrentMonthFilter())
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [skip, setSkip] = useState(0)
  const [hasNext, setHasNext] = useState(false)
  const [periodTotal, setPeriodTotal] = useState<number>(0)
  const [periodCount, setPeriodCount] = useState<number>(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [showExpenseModal, setShowExpenseModal] = useState(false)
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null)
  const [deleting, setDeleting] = useState(false)

  const loadExpenses = useCallback(async () => {
    if (
      dateFilter.mode === 'custom' &&
      (!dateFilter.startDate || !dateFilter.endDate || dateFilter.startDate > dateFilter.endDate)
    ) {
      return
    }
    setLoading(true)
    setError('')
    try {
      const dateParams = toDateQueryParams(dateFilter)
      const summaryParams =
        dateFilter.mode === 'all'
          ? { start_date: '2000-01-01', end_date: '2099-12-31' }
          : dateParams

      const [page, summary] = await Promise.all([
        api.getExpensesPage({
          search: search.trim() || undefined,
          ...dateParams,
          skip,
          limit: EXPENSES_PAGE_SIZE,
        }),
        api.getFinanceSummary(summaryParams),
      ])

      setExpenses(page.items)
      setHasNext(page.has_next)
      if (search.trim()) {
        setPeriodTotal(page.items.reduce((sum, e) => sum + Number(e.amount), 0))
        setPeriodCount(page.items.length)
      } else {
        setPeriodTotal(Number(summary.total_expenses || 0))
        setPeriodCount(summary.expense_count ?? page.items.length)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load expenses.')
    } finally {
      setLoading(false)
    }
  }, [search, dateFilter, skip])

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void loadExpenses()
    }, 220)
    return () => {
      window.clearTimeout(timeout)
    }
  }, [loadExpenses])

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    setError('')
    try {
      await api.deleteExpense(deleteTarget.id)
      setDeleteTarget(null)
      await loadExpenses()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete expense.')
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <SEO title="Expenses" description="Manage The DGym expenses." />

      <AddExpenseModal
        open={showExpenseModal}
        expense={editingExpense}
        onClose={() => {
          setShowExpenseModal(false)
          setEditingExpense(null)
        }}
        onSaved={async () => {
          await loadExpenses()
        }}
      />

      {deleteTarget && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-expense-title"
        >
          <button
            type="button"
            aria-label="Close delete confirmation"
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            onClick={() => !deleting && setDeleteTarget(null)}
          />

          <div className="relative z-10 w-full max-w-md rounded-2xl border border-white/12 bg-surface p-6 shadow-2xl">
            <p
              id="delete-expense-title"
              className="text-sm text-neutral-200 leading-relaxed"
            >
              Are you sure you want to delete{' '}
              <span className="font-semibold text-white">
                {getExpenseDisplayName(deleteTarget)}
              </span>
              ?
            </p>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="bg-transparent border-0 px-4 py-2 text-sm font-medium text-neutral-300 transition hover:text-white disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="rounded-lg bg-red hover:bg-red-hover px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Yes'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-7 py-5 md:py-6 font-body space-y-6">
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-white">
              Expenses
            </h1>
            <p className="text-sm text-neutral-300 mt-1">
              Record and filter operating expenses by month or custom date range.
            </p>
          </div>

          <Button
            onClick={() => {
              setEditingExpense(null)
              setShowExpenseModal(true)
            }}
          >
            + Add Expense
          </Button>
        </div>

        <DateRangeFilterBar
          allowAll
          value={dateFilter}
          onChange={(next) => {
            setDateFilter(next)
            setSkip(0)
          }}
          rightSlot={<ReportExportButton reportType="expenses" dateFilter={dateFilter} />}
        />

        {error && (
          <div className="rounded-xl border border-danger/35 bg-danger/15 px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-2xl border border-white/[0.08] bg-transparent p-5 flex flex-col justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Expense History
              </h2>
            </div>

            <input
              type="text"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setSkip(0)
              }}
              placeholder="Search expense name, description, or category..."
              className="w-full rounded-lg border border-white/15 bg-background px-4 py-2.5 text-sm text-white outline-none placeholder:text-neutral-400 focus:border-red focus:ring-2 focus:ring-red/25"
            />
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-transparent p-5 flex flex-col justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-2">
              {search.trim() ? 'Matching Page Total' : `Filtered Total (${dateFilter.label})`}
            </p>
            <p className="font-display text-3xl font-bold text-red-300 tabular-nums">
              {formatCurrency(periodTotal)}
            </p>
            <p className="text-xs text-neutral-400 mt-2 tabular-nums">
              {periodCount} expense record{periodCount === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        <div className="bg-transparent border-0 rounded-none">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Date</TableHead>
                <TableHead>Expense</TableHead>
                <TableHead>Recorded By</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {loading ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={5} className="py-12 text-center text-neutral-400">
                    Loading expenses...
                  </TableCell>
                </TableRow>
              ) : expenses.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={5} className="py-16 text-center align-middle">
                    <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
                      <p className="text-base font-semibold text-neutral-200">No expenses found.</p>
                      <p className="mt-1 text-xs text-neutral-400">
                        Try another date range or record a new operating expense.
                      </p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                <AnimatePresence initial={false}>
                  {expenses.map((expense, idx) => {
                    const displayName = getExpenseDisplayName(expense)
                    const showDescription =
                      expense.description && expense.description !== displayName

                    return (
                      <AnimatedTableRow key={expense.id} index={idx}>
                        <TableCell className="whitespace-nowrap text-neutral-300 tabular-nums">
                          {formatDate(expense.expense_date)}
                        </TableCell>
                        <TableCell>
                          <p className="font-semibold text-white">{displayName}</p>
                          {showDescription && (
                            <p className="mt-0.5 max-w-sm text-xs text-neutral-400">
                              {expense.description}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-neutral-300">
                          {expense.recorded_by_name ?? 'Unknown'}
                        </TableCell>
                        <TableCell className="text-right font-semibold text-white whitespace-nowrap tabular-nums">
                          {formatCurrency(expense.amount)}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingExpense(expense)
                                setShowExpenseModal(true)
                              }}
                              className="rounded-lg border border-white/12 px-3 py-1.5 text-xs font-medium text-neutral-200 transition hover:border-white/25 hover:bg-white/5 hover:text-white cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(expense)}
                              title="Delete expense"
                              aria-label="Delete expense"
                              className="rounded-md p-1.5 text-neutral-400 transition hover:bg-red/15 hover:text-red-300 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </TableCell>
                      </AnimatedTableRow>
                    )
                  })}
                </AnimatePresence>
              )}
            </TableBody>

            {!loading && expenses.length > 0 && (
              <TableFooter>
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={3} className="font-semibold text-white">
                    Period Total ({periodCount} record{periodCount === 1 ? '' : 's'})
                  </TableCell>
                  <TableCell className="text-right font-bold text-white whitespace-nowrap tabular-nums">
                    {formatCurrency(periodTotal)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            )}
          </Table>

          <div className="px-4 py-3 border-t border-white/[0.08]">
            <PaginationControls
              skip={skip}
              limit={EXPENSES_PAGE_SIZE}
              itemCount={expenses.length}
              hasNext={hasNext}
              loading={loading}
              onPrev={() => setSkip((prev) => Math.max(0, prev - EXPENSES_PAGE_SIZE))}
              onNext={() => setSkip((prev) => prev + EXPENSES_PAGE_SIZE)}
              itemLabel="expenses"
            />
          </div>
        </div>
      </div>
    </>
  )
}
