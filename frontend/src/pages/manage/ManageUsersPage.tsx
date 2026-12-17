import { useState, useEffect, useRef, useCallback, type FormEvent, type ReactNode } from 'react'
import { Pencil } from 'lucide-react'
import { AnimatePresence } from 'framer-motion'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { SEO } from '@/components/ui/SEO'
import { Button } from '@/components/ui/Button'
import { CollapsibleTablePreview } from '@/components/ui/CollapsibleTablePreview'
import {
  AnimatedTableRow,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/animated-table-rows'
import { Input } from '@/components/ui/Input'
import { PaginationControls } from '@/components/ui/PaginationControls'
import { useAuth } from '@/context/AuthContext'
import { api } from '@/services/api'
import { getInitials } from '@/utils/formatters'
import type { MembershipPlan, User, UserRole } from '@/types/auth'

gsap.registerPlugin()

type StatusFilter = '' | 'active' | 'disabled'

interface CreateUserFormState {
  email: string
  password: string
  full_name: string
  phone: string
  role: UserRole
}

interface CreateUserFieldErrors {
  full_name?: string
  email?: string
  password?: string
  phone?: string
}

interface EditUserFormState {
  full_name: string
  phone: string
  role: UserRole
  is_active: boolean
}

interface EditUserFieldErrors {
  full_name?: string
  phone?: string
}

const INITIAL_CREATE_FORM: CreateUserFormState = {
  email: '',
  password: '',
  full_name: '',
  phone: '',
  role: 'trainer',
}

function formatUserDate(createdAt: string): string {
  const parsed = new Date(createdAt)
  if (Number.isNaN(parsed.getTime())) return '—'
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function filterUsers(
  users: User[],
  search: string,
  roleFilter: string,
  statusFilter: StatusFilter,
): User[] {
  const query = search.trim().toLowerCase()
  return users.filter((u) => {
    const matchesSearch =
      !query ||
      u.full_name.toLowerCase().includes(query) ||
      u.email.toLowerCase().includes(query) ||
      u.role.toLowerCase().includes(query) ||
      Boolean(u.phone && u.phone.toLowerCase().includes(query))

    const matchesRole = !roleFilter || u.role === roleFilter
    const matchesStatus =
      !statusFilter ||
      (statusFilter === 'active' && u.is_active) ||
      (statusFilter === 'disabled' && !u.is_active)

    return matchesSearch && matchesRole && matchesStatus
  })
}

function validateNameAndPhone(fullName: string, phone: string): EditUserFieldErrors {
  const errors: EditUserFieldErrors = {}
  const trimmedName = fullName.trim()

  if (trimmedName.length < 2) {
    errors.full_name = 'Full name must be at least 2 characters.'
  } else if (trimmedName.length > 150) {
    errors.full_name = 'Full name must be 150 characters or fewer.'
  }

  if (phone.trim().length > 32) {
    errors.phone = 'Phone number must be 32 characters or fewer.'
  }

  return errors
}

function validateCreateUserForm(form: CreateUserFormState): {
  valid: boolean
  errors: CreateUserFieldErrors
} {
  const errors: CreateUserFieldErrors = validateNameAndPhone(form.full_name, form.phone)
  const trimmedEmail = form.email.trim()

  if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
    errors.email = 'Please enter a valid email address.'
  }

  if (form.password.length < 8) {
    errors.password = 'Password must be at least 8 characters.'
  } else if (form.password.length > 128) {
    errors.password = 'Password must be 128 characters or fewer.'
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  }
}

function UserModalShell({
  titleId,
  title,
  subtitle,
  closeLabel,
  disabled,
  error,
  onClose,
  children,
}: {
  titleId: string
  title: string
  subtitle?: string
  closeLabel: string
  disabled: boolean
  error: string | null
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-surface p-6 sm:p-8 shadow-2xl relative">
        <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-6">
          <div className="min-w-0 pr-3">
            <h2
              id={titleId}
              className="font-display text-xl font-bold uppercase text-white"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-neutral-400 truncate mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            aria-label={closeLabel}
            disabled={disabled}
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-40"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-lg border border-red/30 bg-red/10 text-red-400 text-xs"
          >
            {error}
          </div>
        )}

        {children}
      </div>
    </div>
  )
}

export function ManageUsersPage() {
  const { user: currentUser, refreshUser } = useAuth()
  const containerRef = useRef<HTMLDivElement>(null)
  const mountedRef = useRef(true)

  const USERS_PAGE_SIZE = 25
  const [users, setUsers] = useState<User[]>([])
  const [skip, setSkip] = useState(0)
  const [hasNext, setHasNext] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('')
  const [showAddModal, setShowAddModal] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<CreateUserFieldErrors>({})
  const [form, setForm] = useState<CreateUserFormState>(INITIAL_CREATE_FORM)
  const [editingUser, setEditingUser] = useState<User | null>(null)
  const [editForm, setEditForm] = useState<EditUserFormState>({
    full_name: '',
    phone: '',
    role: 'member',
    is_active: true,
  })
  const [editSubmitting, setEditSubmitting] = useState(false)
  const [deletingUser, setDeletingUser] = useState(false)
  const [confirmDeleteUser, setConfirmDeleteUser] = useState(false)
  const [editModalError, setEditModalError] = useState<string | null>(null)
  const [editFieldErrors, setEditFieldErrors] = useState<EditUserFieldErrors>({})
  const [membershipPlans, setMembershipPlans] = useState<MembershipPlan[]>([])
  const [plansLoading, setPlansLoading] = useState(false)
  const [selectedPlanId, setSelectedPlanId] = useState('')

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
        clearProps: 'transform,opacity',
      })
    },
    { scope: containerRef },
  )

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const page = await api.getUsersPage({
        search: search.trim() || undefined,
        role: roleFilter || undefined,
        is_active: statusFilter === 'active' ? true : statusFilter === 'disabled' ? false : undefined,
        skip,
        limit: USERS_PAGE_SIZE,
      })
      if (mountedRef.current) {
        setUsers(page.items)
        setHasNext(page.has_next)
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to load users.')
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false)
      }
    }
  }, [search, roleFilter, statusFilter, skip])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchUsers()
    }, 200)
    return () => {
      window.clearTimeout(timer)
    }
  }, [fetchUsers])

  const closeAddModal = useCallback(() => {
    if (submitting) return
    setShowAddModal(false)
    setModalError(null)
    setFieldErrors({})
    setForm(INITIAL_CREATE_FORM)
  }, [submitting])

  const openAddModal = () => {
    setModalError(null)
    setFieldErrors({})
    setForm(INITIAL_CREATE_FORM)
    setShowAddModal(true)
  }

  const loadAssignablePlans = useCallback(async () => {
    if (membershipPlans.length > 0 || plansLoading) return
    setPlansLoading(true)
    try {
      const allPlans = await api.getPlans()
      if (!mountedRef.current) return
      const realPlans = allPlans.filter(
        (plan) =>
          plan.is_active &&
          plan.slug.toLowerCase() !== 'day-pass' &&
          plan.duration_days > 1,
      )
      setMembershipPlans(realPlans)
    } catch (err) {
      if (mountedRef.current) {
        setEditModalError(
          err instanceof Error ? err.message : 'Unable to load membership plans.',
        )
      }
    } finally {
      if (mountedRef.current) {
        setPlansLoading(false)
      }
    }
  }, [membershipPlans.length, plansLoading])

  const openEditModal = (target: User) => {
    setEditModalError(null)
    setEditFieldErrors({})
    setSelectedPlanId('')
    setConfirmDeleteUser(false)
    setEditForm({
      full_name: target.full_name,
      phone: target.phone ?? '',
      role: target.role,
      is_active: target.is_active,
    })
    setEditingUser(target)
    void loadAssignablePlans()
  }

  const closeEditModal = useCallback(() => {
    if (editSubmitting || deletingUser) return
    setEditingUser(null)
    setEditModalError(null)
    setEditFieldErrors({})
    setSelectedPlanId('')
    setConfirmDeleteUser(false)
  }, [editSubmitting, deletingUser])

  useEffect(() => {
    if (!showAddModal && !editingUser) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (editingUser) closeEditModal()
      else if (showAddModal) closeAddModal()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [showAddModal, closeAddModal, editingUser, closeEditModal])

  const filteredUsers = filterUsers(users, search, roleFilter, statusFilter)
  const activeCount = users.filter((u) => u.is_active).length
  const disabledCount = users.length - activeCount
  const teamCount = users.filter((u) => u.role !== 'member' && u.role !== 'user').length
  const hasActiveFilters = Boolean(search.trim() || roleFilter || statusFilter)

  const handleFieldChange = <K extends keyof CreateUserFormState>(
    field: K,
    value: CreateUserFormState[K],
  ) => {
    setForm((prev) => ({ ...prev, [field]: value }))
    setModalError(null)
    const key: keyof CreateUserFormState = field
    if (key !== 'role') {
      setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev))
    }
  }

  const handleCreateUser = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const validation = validateCreateUserForm(form)
    if (!validation.valid) {
      setFieldErrors(validation.errors)
      setModalError('Please review the highlighted fields before continuing.')
      return
    }

    setSubmitting(true)
    setModalError(null)
    setFieldErrors({})
    setSuccessMsg(null)

    try {
      const created = await api.createUser({
        email: form.email.trim(),
        password: form.password,
        full_name: form.full_name.trim(),
        phone: form.phone.trim() || undefined,
        role: form.role,
      })

      if (!mountedRef.current) return
      setShowAddModal(false)
      setForm(INITIAL_CREATE_FORM)
      setSuccessMsg(`Account created for ${created.full_name} (${created.role}).`)
      await fetchUsers()
    } catch (err) {
      if (mountedRef.current) {
        setModalError(err instanceof Error ? err.message : 'Unable to create user account.')
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }

  const isEditingSelf = Boolean(editingUser && currentUser?.id === editingUser.id)
  const isPromotingToMember = Boolean(editingUser?.role === 'user' && editForm.role === 'member')
  const isEditBusy = editSubmitting || deletingUser

  const handleEditFieldChange = <K extends keyof EditUserFormState>(
    field: K,
    value: EditUserFormState[K],
  ) => {
    setEditForm((prev) => ({ ...prev, [field]: value }))
    setEditModalError(null)
    if (field === 'role' && value !== 'member') {
      setSelectedPlanId('')
    }
    if (field === 'full_name' || field === 'phone') {
      const errorKey: keyof EditUserFieldErrors = field
      setEditFieldErrors((prev) => (prev[errorKey] ? { ...prev, [errorKey]: undefined } : prev))
    }
  }

  const handleUpdateUser = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!editingUser) return

    const errors = validateNameAndPhone(editForm.full_name, editForm.phone)
    if (Object.keys(errors).length > 0) {
      setEditFieldErrors(errors)
      setEditModalError('Please review the highlighted fields before saving.')
      return
    }
    if (isPromotingToMember && !selectedPlanId) {
      setEditModalError('Please select a membership plan to promote this user to Member.')
      return
    }

    setEditSubmitting(true)
    setEditModalError(null)
    setEditFieldErrors({})
    setSuccessMsg(null)

    try {
      const updated = await api.updateUser(editingUser.id, {
        full_name: editForm.full_name.trim(),
        phone: editForm.phone.trim(),
        ...(isEditingSelf ? {} : { role: editForm.role, is_active: editForm.is_active }),
        ...(isPromotingToMember ? { plan_id: Number(selectedPlanId) } : {}),
      })

      if (!mountedRef.current) return
      setEditingUser(null)
      setSelectedPlanId('')
      setConfirmDeleteUser(false)
      setSuccessMsg(`Account updated for ${updated.full_name}.`)
      await fetchUsers()
      if (currentUser?.id === updated.id) {
        await refreshUser()
      }
    } catch (err) {
      if (mountedRef.current) {
        setEditModalError(err instanceof Error ? err.message : 'Unable to update user account.')
      }
    } finally {
      if (mountedRef.current) {
        setEditSubmitting(false)
      }
    }
  }

  const handleDeleteUser = async () => {
    if (!editingUser || isEditingSelf || deletingUser) return
    setDeletingUser(true)
    setEditModalError(null)
    setSuccessMsg(null)

    try {
      const deletedName = editingUser.full_name
      await api.deleteUser(editingUser.id)
      if (!mountedRef.current) return
      setEditingUser(null)
      setConfirmDeleteUser(false)
      setSelectedPlanId('')
      setSuccessMsg(`Deleted account for ${deletedName}. Paid financial records were preserved.`)
      await fetchUsers()
    } catch (err) {
      if (mountedRef.current) {
        setEditModalError(err instanceof Error ? err.message : 'Unable to delete user account.')
      }
    } finally {
      if (mountedRef.current) {
        setDeletingUser(false)
      }
    }
  }

  return (
    <>
      <SEO title="User Management" description="Manage user accounts and assigned roles." />

      <div ref={containerRef} className="w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-7 py-5 md:py-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="font-display text-3xl md:text-4xl font-black uppercase tracking-tight text-white">
              Users &amp; Roles
            </h1>
            <p className="text-sm text-white/55 mt-1">
              Registered administrators, fitness coaches, and member logins.
            </p>
          </div>
          {currentUser?.role === 'admin' && (
            <Button variant="primary" size="md" type="button" onClick={openAddModal}>
              + Add User
            </Button>
          )}
        </div>

        {/* Account Summary */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          <div className="rounded-xl border border-white/[0.08] bg-transparent p-4">
            <p className="text-[11px] uppercase tracking-widest text-neutral-400">
              Total Accounts
            </p>
            <p className="text-2xl font-bold text-white mt-1">{users.length}</p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-transparent p-4">
            <p className="text-[11px] uppercase tracking-widest text-neutral-400">
              Active
            </p>
            <p className="text-2xl font-bold text-green-400 mt-1">{activeCount}</p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-transparent p-4">
            <p className="text-[11px] uppercase tracking-widest text-neutral-400">
              Disabled
            </p>
            <p className="text-2xl font-bold text-white/75 mt-1">{disabledCount}</p>
          </div>
          <div className="rounded-xl border border-white/[0.08] bg-transparent p-4">
            <p className="text-[11px] uppercase tracking-widest text-neutral-400">
              Admins &amp; Coaches
            </p>
            <p className="text-2xl font-bold text-white mt-1">{teamCount}</p>
          </div>
        </div>

        {/* Filter bar */}
        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <div className="relative flex-1">
            <svg
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              type="text"
              aria-label="Search users by name, email, phone, or role"
              placeholder="Search users by name, email, or phone..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setSkip(0)
              }}
              className="w-full pl-10 pr-4 py-2.5 bg-surface border border-white/10 rounded-lg text-sm text-white placeholder:text-neutral-400 focus:outline-none focus:border-red/40 transition-colors"
            />
          </div>

          <select
            aria-label="Filter users by role"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value)
              setSkip(0)
            }}
            className="px-4 py-2.5 bg-surface border border-white/10 rounded-lg text-sm text-white focus:outline-none focus:border-red/40 transition-colors"
          >
            <option value="" className="bg-surface-2">
              All Roles
            </option>
            <option value="admin" className="bg-surface-2">
              Admin
            </option>
            <option value="trainer" className="bg-surface-2">
              Trainer
            </option>
            <option value="member" className="bg-surface-2">
              Member
            </option>
            <option value="user" className="bg-surface-2">
              User (Registered)
            </option>
          </select>

          <select
            aria-label="Filter users by account status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as StatusFilter)
              setSkip(0)
            }}
            className="px-4 py-2.5 bg-surface border border-white/10 rounded-lg text-sm text-white focus:outline-none focus:border-red/40 transition-colors"
          >
            <option value="" className="bg-surface-2">
              All Statuses
            </option>
            <option value="active" className="bg-surface-2">
              Active Only
            </option>
            <option value="disabled" className="bg-surface-2">
              Disabled Only
            </option>
          </select>
        </div>

        <div className="flex items-center justify-between text-xs text-neutral-400 mb-4">
          <span>
            Showing {filteredUsers.length} of {users.length} account{users.length === 1 ? '' : 's'}
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('')
                setRoleFilter('')
                setStatusFilter('')
              }}
              className="text-red hover:underline cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>

        {successMsg && (
          <div
            role="status"
            className="mb-6 p-4 rounded-xl border border-green-400/25 bg-green-400/10 text-green-400 text-sm flex items-center justify-between gap-3"
          >
            <span>{successMsg}</span>
            <button
              type="button"
              onClick={() => setSuccessMsg(null)}
              aria-label="Dismiss notification"
              className="text-green-300 hover:text-white text-xs cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-6 p-4 rounded-xl border border-red/30 bg-red/10 text-red-400 text-sm flex items-center justify-between gap-3"
          >
            <span>{error}</span>
            <Button variant="secondary" size="sm" type="button" onClick={() => void fetchUsers()}>
              Retry
            </Button>
          </div>
        )}

        {/* Users Table */}
        <div className="bg-transparent border-0 rounded-none">
          <CollapsibleTablePreview
            rowCount={loading ? 0 : filteredUsers.length}
            itemLabel="users"
            collapsedMaxHeight={340}
          >
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>User</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Account Status</TableHead>
                  <TableHead>Date Registered</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  Array.from({ length: 4 }).map((_, i) => (
                    <TableRow key={i} className="animate-pulse hover:bg-transparent">
                      <TableCell>
                        <div className="h-4 bg-white/5 rounded w-36" />
                      </TableCell>
                      <TableCell>
                        <div className="h-4 bg-white/5 rounded w-16" />
                      </TableCell>
                      <TableCell>
                        <div className="h-4 bg-white/5 rounded w-28" />
                      </TableCell>
                      <TableCell>
                        <div className="h-4 bg-white/5 rounded w-16" />
                      </TableCell>
                      <TableCell>
                        <div className="h-4 bg-white/5 rounded w-24" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : filteredUsers.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={5} className="py-12 text-center text-neutral-400 text-sm">
                      {users.length === 0
                        ? 'No user accounts have been registered yet.'
                        : 'No user accounts match your current search or filters.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  <AnimatePresence initial={false}>
                    {filteredUsers.map((u, idx) => {
                      const isSelf = currentUser?.id === u.id
                      return (
                        <AnimatedTableRow
                          key={u.id}
                          index={idx}
                          className="group"
                        >
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-full bg-red/10 border border-red/20 flex items-center justify-center text-red text-xs font-bold shrink-0">
                                {getInitials(u.full_name) || '?'}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <p className="font-semibold text-white truncate">{u.full_name}</p>
                                  {isSelf && (
                                    <span className="text-[10px] uppercase tracking-wider text-white/60 bg-transparent border-0">
                                      You
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-neutral-400 truncate">{u.email}</p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <span className="text-xs font-medium text-zinc-900 dark:text-white bg-transparent border-0">
                              {u.role}
                            </span>
                          </TableCell>
                          <TableCell className="text-white/65 text-xs">
                            {u.phone || '—'}
                          </TableCell>
                          <TableCell>
                            {u.is_active ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                                <span
                                  className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"
                                  aria-hidden="true"
                                />
                                Active
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
                                <span
                                  className="w-1.5 h-1.5 rounded-full bg-red-600 dark:bg-red-400"
                                  aria-hidden="true"
                                />
                                Disabled
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-neutral-400 text-xs">
                            <div className="flex items-center justify-between gap-3">
                              <span>{formatUserDate(u.created_at)}</span>
                              {currentUser?.role === 'admin' && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(u)}
                                  title="Edit user"
                                  aria-label="Edit user"
                                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-150 text-zinc-400 hover:text-white hover:bg-zinc-800 p-1.5 rounded-md cursor-pointer"
                                >
                                  <Pencil className="w-4 h-4" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </TableCell>
                        </AnimatedTableRow>
                      )
                    })}
                  </AnimatePresence>
                )}
              </TableBody>
            </Table>
          </CollapsibleTablePreview>
          <div className="px-4 py-3 border-t border-white/[0.08]">
            <PaginationControls
              skip={skip}
              limit={USERS_PAGE_SIZE}
              itemCount={filteredUsers.length}
              hasNext={hasNext}
              loading={loading}
              onPrev={() => setSkip((prev) => Math.max(0, prev - USERS_PAGE_SIZE))}
              onNext={() => setSkip((prev) => prev + USERS_PAGE_SIZE)}
              itemLabel="users"
            />
          </div>
        </div>
      </div>

      {/* Add User Modal */}
      {showAddModal && (
        <UserModalShell
          titleId="create-user-modal-title"
          title="Create User"
          closeLabel="Close create user dialog"
          disabled={submitting}
          error={modalError}
          onClose={closeAddModal}
        >
          <form onSubmit={handleCreateUser} noValidate className="space-y-4">
              <Input
                id="create-user-full-name"
                label="Full Name *"
                name="full_name"
                type="text"
                maxLength={150}
                autoComplete="off"
                placeholder="e.g. Carlos Mendoza"
                error={fieldErrors.full_name}
                value={form.full_name}
                onChange={(e) => handleFieldChange('full_name', e.target.value)}
              />

              <Input
                id="create-user-email"
                label="Email Address *"
                name="email"
                type="email"
                autoComplete="off"
                placeholder="trainer@thedgym.com"
                error={fieldErrors.email}
                value={form.email}
                onChange={(e) => handleFieldChange('email', e.target.value)}
              />

              <Input
                id="create-user-password"
                label="Password *"
                name="password"
                type="password"
                maxLength={128}
                autoComplete="new-password"
                placeholder="Minimum 8 characters"
                error={fieldErrors.password}
                value={form.password}
                onChange={(e) => handleFieldChange('password', e.target.value)}
              />

              <Input
                id="create-user-phone"
                label="Phone Number"
                name="phone"
                type="tel"
                maxLength={32}
                autoComplete="off"
                placeholder="09XX XXX XXXX"
                error={fieldErrors.phone}
                value={form.phone}
                onChange={(e) => handleFieldChange('phone', e.target.value)}
              />

              <div>
                <label
                  htmlFor="create-user-role"
                  className="block text-xs uppercase tracking-widest text-white/55 mb-1.5 font-semibold"
                >
                  Role Permission *
                </label>
                <select
                  id="create-user-role"
                  value={form.role}
                  onChange={(e) => handleFieldChange('role', e.target.value as UserRole)}
                  className="w-full px-3 py-2.5 bg-surface-2 border border-white/10 rounded-lg text-sm text-white focus:outline-none focus:border-red/40 transition-colors"
                >
                  <option value="trainer" className="bg-surface-2">
                    Trainer (Coaching)
                  </option>
                  <option value="admin" className="bg-surface-2">
                    Admin (Full Control)
                  </option>
                  <option value="member" className="bg-surface-2">
                    Member (Client)
                  </option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-white/10">
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  disabled={submitting}
                  onClick={closeAddModal}
                >
                  Cancel
                </Button>
                <Button variant="primary" size="sm" type="submit" loading={submitting}>
                  Create User
                </Button>
              </div>
          </form>
        </UserModalShell>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <UserModalShell
          titleId="edit-user-modal-title"
          title="Edit User"
          subtitle={editingUser.email}
          closeLabel="Close edit user dialog"
          disabled={isEditBusy}
          error={editModalError}
          onClose={closeEditModal}
        >
          <form onSubmit={handleUpdateUser} noValidate className="space-y-4">
              <Input
                id="edit-user-full-name"
                name="full_name"
                type="text"
                maxLength={150}
                autoComplete="off"
                placeholder="e.g. Carlos Mendoza"
                error={editFieldErrors.full_name}
                value={editForm.full_name}
                onChange={(e) => handleEditFieldChange('full_name', e.target.value)}
              />

              <Input
                id="edit-user-phone"
                label="Contact / Phone"
                name="phone"
                type="tel"
                maxLength={32}
                autoComplete="off"
                placeholder="09XX XXX XXXX"
                error={editFieldErrors.phone}
                value={editForm.phone}
                onChange={(e) => handleEditFieldChange('phone', e.target.value)}
              />

              <div>
                <label
                  htmlFor="edit-user-role"
                  className="block text-xs uppercase tracking-widest text-white/55 mb-1.5 font-semibold"
                >
                  Role Permission *
                </label>
                <select
                  id="edit-user-role"
                  disabled={isEditingSelf || isEditBusy}
                  value={editForm.role}
                  onChange={(e) => handleEditFieldChange('role', e.target.value as UserRole)}
                  className="w-full px-3 py-2.5 bg-surface-2 border border-white/10 rounded-lg text-sm text-white focus:outline-none focus:border-red/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value="admin" className="bg-surface-2">
                    Admin (Full Control)
                  </option>
                  <option value="trainer" className="bg-surface-2">
                    Trainer (Coaching)
                  </option>
                  <option value="member" className="bg-surface-2">
                    Member (Client)
                  </option>
                  <option value="user" className="bg-surface-2">
                    User (Registered)
                  </option>
                </select>
              </div>

              {isPromotingToMember && (
                <div>
                  <label
                    htmlFor="edit-user-membership-plan"
                    className="block text-xs uppercase tracking-widest text-white/55 mb-1.5 font-semibold"
                  >
                    Membership Plan *
                  </label>
                  <select
                    id="edit-user-membership-plan"
                    disabled={isEditBusy || plansLoading}
                    value={selectedPlanId}
                    onChange={(e) => {
                      setSelectedPlanId(e.target.value)
                      setEditModalError(null)
                    }}
                    className="w-full px-3 py-2.5 bg-surface-2 border border-white/10 rounded-lg text-sm text-white focus:outline-none focus:border-red/40 transition-colors disabled:opacity-50"
                  >
                    <option value="" className="bg-surface-2">
                      {plansLoading
                        ? 'Loading membership plans...'
                        : 'Select membership plan...'}
                    </option>
                    {membershipPlans.map((plan) => (
                      <option key={plan.id} value={String(plan.id)} className="bg-surface-2">
                        {plan.name} — ₱{Number(plan.price_php).toLocaleString()} ({plan.duration_days}d)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="edit-user-status"
                  className="block text-xs uppercase tracking-widest text-white/55 mb-1.5 font-semibold"
                >
                  Account Status *
                </label>
                <select
                  id="edit-user-status"
                  disabled={isEditingSelf || isEditBusy}
                  value={editForm.is_active ? 'active' : 'disabled'}
                  onChange={(e) =>
                    handleEditFieldChange('is_active', e.target.value === 'active')
                  }
                  className="w-full px-3 py-2.5 bg-surface-2 border border-white/10 rounded-lg text-sm text-white focus:outline-none focus:border-red/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value="active" className="bg-surface-2">
                    Active
                  </option>
                  <option value="disabled" className="bg-surface-2">
                    Disabled
                  </option>
                </select>
              </div>

              {isEditingSelf && (
                <p className="text-xs text-white/50">
                  Your own admin role and active status cannot be changed here to prevent
                  self-lockout.
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10">
                <div>
                  {!isEditingSelf &&
                    (!confirmDeleteUser ? (
                      <button
                        type="button"
                        disabled={isEditBusy}
                        onClick={() => {
                          setConfirmDeleteUser(true)
                          setEditModalError(null)
                        }}
                        className="text-xs font-medium text-red-400 hover:text-red-300 border border-red/30 hover:border-red/50 hover:bg-red/10 px-3 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                      >
                        Delete User
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          type="button"
                          loading={deletingUser}
                          disabled={editSubmitting}
                          onClick={() => void handleDeleteUser()}
                        >
                          Confirm Delete
                        </Button>
                        <button
                          type="button"
                          disabled={isEditBusy}
                          onClick={() => setConfirmDeleteUser(false)}
                          className="text-xs text-white/55 hover:text-white px-2 py-1 cursor-pointer disabled:opacity-40"
                        >
                          Cancel
                        </button>
                      </div>
                    ))}
                </div>

                <div className="flex items-center gap-3 ml-auto">
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    disabled={isEditBusy}
                    onClick={closeEditModal}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    type="submit"
                    loading={editSubmitting}
                    disabled={deletingUser}
                  >
                    Save Changes
                  </Button>
                </div>
              </div>
            </form>
        </UserModalShell>
      )}
    </>
  )
}
