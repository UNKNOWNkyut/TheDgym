// Auth Types

export type UserRole = 'admin' | 'trainer' | 'member' | 'user'

export type SupportedIdType =
  | 'philsys'
  | 'drivers_license'
  | 'school_id'
  | 'umid'
  | 'passport'
  | 'postal_id'
  | 'voters_id'
  | 'other_gov_id'

export interface User {
  id: number
  email: string
  full_name: string
  phone: string | null
  role: UserRole
  is_active: boolean
  created_at: string
  has_active_membership?: boolean
  membership_status?: 'active' | 'pending' | 'inactive' | 'suspended' | 'expired' | 'none'
  plan_name?: string | null
  profile_picture_url?: string | null
  face_enrolled?: boolean
}

export interface LoginCredentials {
  email: string
  password: string
}

export interface RegisterCredentials {
  email: string
  password: string
  full_name: string
  phone?: string
  plan_slug?: string
  face_descriptor?: number[]
  liveness_passed?: boolean
  id_type?: SupportedIdType
  id_number?: string
  id_ocr_name?: string
  id_face_match_score?: number
  id_image_base64?: string
  live_image_base64?: string
}

export interface RegistrationIdentityVerifyPayload {
  email: string
  face_descriptor: number[]
  liveness_passed: boolean
  id_type: SupportedIdType
  id_number?: string
  id_ocr_name?: string
  id_face_match_score: number
  id_image_base64?: string
  live_image_base64?: string
}

export interface RegistrationIdentityVerifyResponse {
  verified: boolean
  message: string
}

export interface TokenResponse {
  token_type: string
  user: User
}

interface LoginUserPreview {
  id: number
  email: string
  full_name: string
  role: UserRole
}

export interface LoginChallengeResponse {
  requires_face_verification: boolean
  enrollment_required: boolean
  challenge_token: string
  user: LoginUserPreview
  authenticated_user?: User | null
}

export interface FaceVerifyPayload {
  challenge_token: string
  face_descriptor: number[]
  liveness_passed: boolean
  live_image_base64?: string
}

export interface FaceEnrollPayload {
  challenge_token: string
  face_descriptor: number[]
  liveness_passed: boolean
  id_type: SupportedIdType
  id_number?: string
  id_ocr_name?: string
  id_face_match_score: number
  id_image_base64?: string
  live_image_base64?: string
}

export interface OcrScanResponse {
  provider: string
  raw_text: string
  used_external_api: boolean
  detail?: string | null
}

export interface BiometricProvidersStatus {
  ocr_provider: string
  face_provider: string
  ocr_api_configured: boolean
  face_api_configured: boolean
  biometric_verification_enabled?: boolean
}

export interface AuthContextType {
  user: User | null
  isAuthenticated: boolean
  isLoading: boolean
  isLoggingOut: boolean
  error: string | null

  login: (
    credentials: LoginCredentials,
  ) => Promise<LoginChallengeResponse>

  verifyFaceLogin: (
    payload: FaceVerifyPayload,
  ) => Promise<User>

  enrollFaceAndLogin: (
    payload: FaceEnrollPayload,
  ) => Promise<User>

  register: (
    credentials: RegisterCredentials,
  ) => Promise<User>

  loginWithGoogle: (credential: string) => Promise<LoginChallengeResponse>
  availPlan: (planSlug: string) => Promise<User>
  logout: () => Promise<void>

  refreshUser:
    () => Promise<User | null>

  clearError: () => void
}


// Gym Management Types

export type MemberStatus =
  | 'active'
  | 'inactive'
  | 'suspended'
  | 'expired'

export type Gender =
  | 'male'
  | 'female'
  | 'other'
  | 'prefer_not_to_say'

type MembershipStatus =
  | 'active'
  | 'expired'
  | 'cancelled'
  | 'pending'

export type PaymentMethod =
  | 'cash'
  | 'gcash'
  | 'bank_transfer'
  | 'qr_payment'
  | 'credit_card'
  | 'debit_card'
  | 'maya'
  | 'other'


export interface MembershipSummary {
  id: number
  plan_id: number
  plan_name: string | null
  start_date: string
  end_date: string
  status: MembershipStatus
  paid_amount: string | null
  payment_method: PaymentMethod | null
  payment_reference: string | null
  notes: string | null
  created_at: string
}


export interface Member {
  id: number
  member_code: string
  first_name: string
  last_name: string
  full_name: string
  email: string | null
  phone: string | null
  date_of_birth: string | null
  gender: Gender | null
  address: string | null
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  status: MemberStatus
  is_active: boolean
  notes: string | null
  joined_at: string
  created_at: string
  updated_at: string
  admin_viewed_at?: string | null
  memberships: MembershipSummary[]
}


export interface MemberCreate {
  first_name: string
  last_name: string
  email?: string
  phone?: string
  date_of_birth?: string
  gender?: Gender
  address?: string
  emergency_contact_name?: string
  emergency_contact_phone?: string
  notes?: string
}


export interface MemberStats {
  total: number
  active: number
  expired: number
  inactive: number
  suspended: number
  period_year?: number
  period_month?: number | null
  period_label?: string
  period_start_date?: string | null
  period_end_date?: string | null
  new_members_this_month?: number
  renewals_this_month?: number
  renewals_all_time?: number
  upcoming_expirations_7d?: number
  payments_this_month?: number | null
  monthly_income?: string | null
  pt_revenue?: string | null
  monthly_expenses?: string | null
  profit_loss?: string | null
}


export interface MembershipPlan {
  id: number
  name: string
  slug: string
  description: string | null
  duration_days: number
  price_php: string
  is_active: boolean
  sort_order: number
  created_at: string
}


export interface MembershipPlanCreate {
  name: string
  slug: string
  description?: string
  duration_days: number
  price_php: number
  is_active?: boolean
  sort_order?: number
}


export interface AssignMembershipCreate {
  member_id: number
  plan_id: number
  start_date: string
  paid_amount?: number
  payment_method?: PaymentMethod
  payment_reference?: string
  notes?: string
}


// Visits, Classes & PT Types (Phase 5)

export type VisitType = 'walk_in' | 'class' | 'pt_session' | 'open_gym'
type ClassType = 'tabata' | 'hiit' | 'barbell_club' | 'conditioning' | 'open_gym' | 'powerlifting' | 'strength' | 'other'
type ClassStatus = 'scheduled' | 'ongoing' | 'completed' | 'cancelled'
export type PTSessionStatus = 'pending' | 'confirmed' | 'scheduled' | 'rejected' | 'completed' | 'cancelled' | 'no_show'
export type PTPaymentStatus = 'unpaid' | 'pending' | 'paid' | 'failed'

export interface Visit {
  id: number
  member_id: number
  member_code: string | null
  member_name: string | null
  visit_type: VisitType
  entry_method?: 'manual' | 'rfid_tap' | 'qr_scan'
  checked_in_at: string
  checked_out_at: string | null
  notes: string | null
  recorded_by_user_id: number | null
  created_at: string
}

export interface VisitCreate {
  member_id: number
  visit_type?: VisitType
  notes?: string
}

export interface DailyVisitCount {
  date: string
  count: number
}

export interface VisitDailySummary {
  start_date: string
  end_date: string
  total_visits: number
  days: DailyVisitCount[]
}

export interface ClassEnrollment {
  id: number
  member_id: number
  member_code: string | null
  member_name: string | null
  enrolled_at: string
}

export interface ClassSession {
  id: number
  name: string
  description: string | null
  coach_id: number | null
  coach_name: string | null
  class_type: ClassType
  scheduled_at: string
  duration_minutes: number
  max_capacity: number
  enrolled_count: number
  status: ClassStatus
  location: string | null
  notes: string | null
  created_at: string
  enrollments: ClassEnrollment[]
}

export interface ClassSessionCreate {
  name: string
  description?: string
  coach_id?: number
  class_type?: ClassType | string
  scheduled_at: string
  duration_minutes?: number
  max_capacity?: number
  location?: string
  notes?: string
}

export interface PTSession {
  id: number
  trainer_id: number | null
  trainer_name: string | null
  member_id: number
  member_code: string | null
  member_name: string | null
  package_id?: string | null
  package_name?: string | null
  price_php?: string | number | null
  payment_status?: PTPaymentStatus
  payment_reference?: string | null
  xendit_invoice_id?: string | null
  xendit_invoice_url?: string | null
  scheduled_at: string
  duration_minutes: number
  status: PTSessionStatus
  notes: string | null
  coach_notes: string | null
  rejection_reason?: string | null
  created_at: string
  updated_at?: string
}

export interface PTSessionCreate {
  member_id: number
  trainer_id?: number
  package_id?: string
  scheduled_at: string
  duration_minutes?: number
  notes?: string
  coach_notes?: string
}

export interface PTSessionBookCreate {
  trainer_id: number
  package_id?: string
  scheduled_at: string
  duration_minutes?: number
  notes?: string
}

export interface TrainerProfile {
  id: number
  full_name: string
  email: string
  phone: string | null
  specialties: string[]
  bio: string | null
}

export interface TrainerPackageIncomeItem {
  package_id: string
  package_name: string
  bookings_count: number
  revenue: string
}

export interface TrainerIncomeTrendPoint {
  label: string
  start_date: string
  end_date: string
  income: string
  count: number
}

export interface TrainerPTPaymentItem {
  id: number
  pt_session_id: number | null
  member_name: string
  member_code: string | null
  package_name: string
  paid_amount: string
  payment_method: string
  payment_reference: string | null
  paid_at: string
}

export interface TrainerIncomeSummary {
  trainer_id: number | null
  period_label: string
  start_date: string | null
  end_date: string | null
  total_income: string
  all_time_income: string
  paid_bookings_count: number
  pending_unpaid_count: number
  package_breakdown: TrainerPackageIncomeItem[]
  trend: TrainerIncomeTrendPoint[]
  recent_payments: TrainerPTPaymentItem[]
}


// Finance Types

export interface ExpenseCategory {
  id: number
  name: string
  description: string | null
  is_active: boolean
  created_by_user_id: number | null
  created_at: string
  updated_at: string
}

export interface ExpenseCategoryCreate {
  name: string
  description?: string
}


export interface Expense {
  id: number
  name: string
  category_id: number | null
  category_name: string | null
  amount: string
  expense_date: string
  description: string
  receipt_path: string | null
  recorded_by_user_id: number | null
  recorded_by_name: string | null
  is_archived: boolean
  created_at: string
  updated_at: string
}

export interface ExpenseCreate {
  name: string
  category_id?: number | null
  amount: number
  expense_date: string
  description?: string
  receipt_path?: string
}

export interface ExpenseUpdate {
  name?: string
  category_id?: number | null
  amount?: number
  expense_date?: string
  description?: string
  receipt_path?: string
}

interface ExpenseCategoryTotal {
  category_id: number | null
  category_name: string
  total: string
}

export interface FinanceSummary {
  year?: number | null
  month: number | null
  start_date?: string | null
  end_date?: string | null
  period_label?: string | null
  membership_revenue: string
  pt_revenue?: string
  total_revenue?: string
  total_expenses: string
  profit: string
  expense_count: number
  payment_count?: number
  expenses_by_category: ExpenseCategoryTotal[]
}

export interface PaymentRecord {
  id: number
  member_id: number | null
  member_name: string
  member_code: string | null
  plan_name: string
  paid_amount: string
  payment_method: string
  payment_reference: string | null
  status: string
  paid_at: string
}

export interface FinanceTrendPoint {
  label: string
  start_date: string
  end_date: string
  revenue: number | string
  expenses: number | string
  net_income: number | string
}


// Analytics & Churn Types (Phase 6)

interface HourlyCheckinStat {
  hour: number
  hour_label: string
  count: number
}

export interface DailyVisitStat {
  date: string
  label: string
  count: number
}

export interface MonthlyMemberJoinStat {
  month: number
  label: string
  joined_count: number
  active_count: number
}

export interface RiskTierTrendPoint {
  date: string
  label: string
  low_risk: number
  medium_risk: number
  high_risk: number
}

interface ClassPopularityStat {
  name: string
  class_type: string
  total_enrollments: number
}

export interface AnalyticsOverview {
  total_visits_this_month: number
  attendance_growth_pct: number
  active_members_count: number
  average_dwell_minutes: number
  peak_hour: string
  period_start_date?: string | null
  period_end_date?: string | null
  period_label?: string | null
  hourly_distribution: HourlyCheckinStat[]
  daily_visits?: DailyVisitStat[]
  monthly_member_joins?: MonthlyMemberJoinStat[]
  risk_tier_trend?: RiskTierTrendPoint[]
  popular_classes: ClassPopularityStat[]
}

export interface ChurnOverview {
  total_members_assessed: number
  high_risk_count: number
  medium_risk_count: number
  low_risk_count: number
  overall_retention_rate_pct: number
}

export interface AtRiskMemberItem {
  member_id: number
  member_code: string
  full_name: string
  email: string | null
  phone: string | null
  active_plan_name: string | null
  days_since_last_checkin: number
  visit_frequency_weekly: number
  churn_probability: number
  risk_tier: 'HIGH' | 'MEDIUM' | 'LOW'
  top_risk_factors: string[]
  predicted_at: string
}

export interface MemberChurnDetail {
  member_id: number
  member_code: string
  full_name: string
  email: string | null
  phone: string | null
  status: string
  churn_probability: number
  risk_tier: 'HIGH' | 'MEDIUM' | 'LOW'
  top_risk_factors: string[]
  features: Record<string, any>
  predicted_at: string
}

export interface RetentionStrategy {
  id: number
  member_id: number
  risk_tier: 'HIGH' | 'MEDIUM' | 'LOW'
  churn_probability: number
  urgency: 'CRITICAL' | 'HIGH' | 'MODERATE'
  strategy_title: string
  diagnosis_summary: string
  tactical_action_steps: string[]
  offer_title: string
  offer_message: string
  offer_action_text: string
  offer_action_url: string
  status: 'generated' | 'dispatched' | 'completed'
  dispatched_at: string | null
  created_at: string
}

export interface AppNotification {
  id: number
  user_id: number | null
  member_id: number | null
  title: string
  message: string
  type:
    | 'retention'
    | 'offer'
    | 'booking'
    | 'announcement'
    | 'churn_alert'
    | 'enrollment'
    | 'registration'
    | 'pt_booking'
    | 'session_alert'
  action_text: string | null
  action_url: string | null
  is_read: boolean
  created_at: string
}


// Smart Keycard Access Control Types

export type KeycardStatus = 'active' | 'inactive' | 'lost' | 'stolen' | 'revoked'

type TapDecision =
  | 'granted_check_in'
  | 'granted_check_out'
  | 'already_checked_in'
  | 'already_checked_out'
  | 'paired_card'
  | 'denied_unregistered_card'
  | 'denied_card_lost_or_stolen'
  | 'denied_card_revoked'
  | 'denied_member_suspended'
  | 'denied_member_inactive'
  | 'denied_no_membership'
  | 'denied_membership_expired'
  | 'denied_payment_pending'
  | 'denied_cooldown_duplicate'

export interface MemberKeycard {
  id: number
  member_id: number
  card_uid_masked: string
  card_label: string
  status: KeycardStatus
  issued_at: string
  revoked_at: string | null
  revoked_reason: string | null
  last_tapped_at: string | null
  created_at: string
}

export interface TapVerificationResult {
  granted: boolean
  decision: TapDecision
  reason_message: string
  privacy_safe_message: string
  card_uid_masked: string
  member_id: number | null
  member_code: string | null
  member_name: string | null
  member_status: string | null
  plan_name: string | null
  membership_end_date: string | null
  days_remaining: number | null
  warning_banner: string | null
  visit_id: number | null
  visit_type: string | null
  checked_in_at: string | null
  checked_out_at: string | null
  latency_ms: number
  tapped_at: string
}

export interface KeycardTapLog {
  id: number
  keycard_id: number | null
  member_id: number | null
  member_code: string | null
  member_name: string | null
  scanner_name: string | null
  visit_id: number | null
  card_uid_masked: string
  decision: TapDecision
  granted: boolean
  reason_message: string
  plan_name: string | null
  days_remaining: number | null
  warning_banner: string | null
  latency_ms: number
  tapped_at: string
}

export interface PairingSessionStatus {
  active: boolean
  member_id: number | null
  member_code: string | null
  member_name: string | null
  card_label: string | null
  expires_at: string | null
}

export interface CreateCheckoutPayload {
  plan_id?: number
  plan_slug?: string
  success_url?: string
  failure_url?: string
}

export interface CreatePTCheckoutPayload {
  pt_session_id?: number
  trainer_id?: number
  package_id?: string
  scheduled_at?: string
  duration_minutes?: number
  notes?: string
  success_url?: string
  failure_url?: string
}

export interface CheckoutSessionResponse {
  status: string
  payment_type?: string
  invoice_id: string
  invoice_url: string
  external_id: string
  amount: number
  plan_name: string
  plan_price: number
  pt_session_id?: number
  package_id?: string
  trainer_id?: number
  trainer_name?: string
}

export interface PaymentVerifyResponse {
  status: string
  payment_type?: 'membership' | 'pt_session'
  invoice_id: string
  invoice_status: string
  is_paid: boolean
  amount: number
  payment_method?: string
  membership_activated: boolean
  membership_id?: number
  pt_payment_confirmed?: boolean
  pt_session_id?: number
  package_name?: string | null
  trainer_name?: string | null
}

export interface PaginatedResponse<T> {
  items: T[]
  skip: number
  limit: number
  has_next: boolean
  next_skip: number | null
}

export interface AuditLogEntry {
  id: number
  actor_user_id: number | null
  actor_email: string | null
  actor_role: string | null
  action: string
  target_type: string | null
  target_id: string | null
  ip_address: string | null
  user_agent: string | null
  outcome: string
  details: string | null
  created_at: string
}

export interface TrainingPlanRecord {
  id: number
  member_id: number
  goal_focus: string | null
  workout_plan_summary: string | null
  workout_split_json: string | null
  meal_plan_summary: string | null
  meal_plan_json: string | null
  updated_at: string
}

export interface TrainingPlanUpsertPayload {
  goal_focus?: string | null
  workout_plan_summary?: string | null
  workout_split_json?: string | null
  meal_plan_summary?: string | null
  meal_plan_json?: string | null
}

export interface ProgressEntry {
  id: number
  member_id: number
  recorded_by_user_id: number | null
  recorded_by_name: string | null
  exercise_name: string | null
  weight_kg: number | null
  sets: number | null
  reps: number | null
  training_volume: number | null
  rpe: number | null
  rir: number | null
  rest_seconds: number | null
  body_weight_kg: number | null
  waist_cm: number | null
  hips_cm: number | null
  chest_cm: number | null
  arms_cm: number | null
  thighs_cm: number | null
  resting_heart_rate: number | null
  notes: string | null
  recorded_at: string
}

export interface ProgressEntryCreatePayload {
  exercise_name?: string
  weight_kg?: number
  sets?: number
  reps?: number
  rpe?: number
  rir?: number
  rest_seconds?: number
  body_weight_kg?: number
  waist_cm?: number
  hips_cm?: number
  chest_cm?: number
  arms_cm?: number
  thighs_cm?: number
  resting_heart_rate?: number
  notes?: string
}

export interface ProgressAttendanceSummary {
  visits_last_30_days: number
  total_visits: number
  completed_pt_sessions: number
  active_week_streak: number
  last_visit_at: string | null
  latest_resting_heart_rate: number | null
}

export interface ClientProgressReport {
  member_id: number
  member_code: string
  member_name: string
  member_status: string
  active_plan_name: string | null
  assigned_plan: TrainingPlanRecord | null
  attendance: ProgressAttendanceSummary
  entries: ProgressEntry[]
  recent_coach_notes: string[]
}

export type ReportType =
  | 'overview'
  | 'financial'
  | 'expenses'
  | 'payments'
  | 'visits'
  | 'members'

export type ReportFormat = 'csv' | 'pdf'

export interface ForgotPasswordResponse {
  message: string
  dev_reset_url?: string | null
}

export interface ResetPasswordPayload {
  token: string
  new_password: string
  confirm_password: string
}

export interface ResetPasswordResponse {
  message: string
}
