"""
Overview Business KPIs & Shared Manila Period Service.

Computes the 9 core business KPIs for The DGym Rosario, Batangas using Asia/Manila
(UTC+8) calendar boundaries and shares exact period/revenue predicates with the
Finance router so `/api/members/stats` and `/api/finance/summary` remain 100%
mathematically aligned.
"""

from calendar import monthrange
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.expense import Expense
from app.models.member import Member, MemberStatus
from app.models.member_membership import MemberMembership, MembershipStatus
from app.models.pt_payment import PTPayment
from app.services.membership_activation import real_member_filter_clause

MANILA_TZ = timezone(timedelta(hours=8))

MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]

SHORT_MONTH_NAMES = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
]


def build_date_buckets(start_date: date, end_date: date) -> List[Tuple[date, date, str]]:
    """
    Partition inclusive `[start_date, end_date]` into daily (<= 31d), weekly (<= 92d),
    or monthly (> 92d) calendar buckets `(bucket_start, bucket_end, label)`.
    """
    span_days = (end_date - start_date).days + 1
    buckets: List[Tuple[date, date, str]] = []

    if span_days <= 31:
        cur = start_date
        while cur <= end_date:
            buckets.append((cur, cur, f"{SHORT_MONTH_NAMES[cur.month - 1]} {cur.day}"))
            cur += timedelta(days=1)
        return buckets

    if span_days <= 92:
        cur = start_date
        while cur <= end_date:
            b_end = min(end_date, cur + timedelta(days=6))
            lbl = (
                f"{SHORT_MONTH_NAMES[cur.month - 1]} {cur.day}"
                if cur == b_end
                else f"{SHORT_MONTH_NAMES[cur.month - 1]} {cur.day}–{SHORT_MONTH_NAMES[b_end.month - 1]} {b_end.day}"
            )
            buckets.append((cur, b_end, lbl))
            cur = b_end + timedelta(days=1)
        return buckets

    multi_year = start_date.year != end_date.year
    yr, mo = start_date.year, start_date.month
    while (yr, mo) <= (end_date.year, end_date.month):
        b_start = max(start_date, date(yr, mo, 1))
        b_end = min(end_date, date(yr, mo, monthrange(yr, mo)[1]))
        lbl = f"{SHORT_MONTH_NAMES[mo - 1]} '{str(yr)[-2:]}" if multi_year else SHORT_MONTH_NAMES[mo - 1]
        buckets.append((b_start, b_end, lbl))
        if mo == 12:
            yr += 1
            mo = 1
        else:
            mo += 1
    return buckets


def get_manila_now(reference_now: Optional[datetime] = None) -> datetime:
    """Return current or provided timestamp normalized to Asia/Manila (UTC+8)."""
    if reference_now is None:
        return datetime.now(MANILA_TZ)
    if reference_now.tzinfo is None:
        return reference_now.replace(tzinfo=timezone.utc).astimezone(MANILA_TZ)
    return reference_now.astimezone(MANILA_TZ)


def period_bounds(year: int, month: Optional[int]) -> Tuple[date, date, datetime, datetime]:
    """
    Return `(start_date, end_date, start_dt_utc, end_dt_utc)` for a given year
    (and optional month) anchored to Asia/Manila (UTC+8) midnight boundaries.

    Note: Every calendar `date(Y, M, D)` serialized as `YYYY-MM-DD 00:00:00` UTC
    equals `08:00:00` Asia/Manila, so both naive/date-only values and timezone-aware
    timestamps map cleanly and without end-of-month gaps into `[start_dt_utc, end_dt_utc)`.
    """
    if month is not None:
        start_date = date(year, month, 1)
        end_date = date(year, month, monthrange(year, month)[1])
        start_manila = datetime(year, month, 1, 0, 0, 0, tzinfo=MANILA_TZ)
        if month == 12:
            end_manila = datetime(year + 1, 1, 1, 0, 0, 0, tzinfo=MANILA_TZ)
        else:
            end_manila = datetime(year, month + 1, 1, 0, 0, 0, tzinfo=MANILA_TZ)
    else:
        start_date = date(year, 1, 1)
        end_date = date(year, 12, 31)
        start_manila = datetime(year, 1, 1, 0, 0, 0, tzinfo=MANILA_TZ)
        end_manila = datetime(year + 1, 1, 1, 0, 0, 0, tzinfo=MANILA_TZ)

    return (
        start_date,
        end_date,
        start_manila.astimezone(timezone.utc),
        end_manila.astimezone(timezone.utc),
    )


def resolve_date_range(
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    year: Optional[int] = None,
    month: Optional[int] = None,
    *,
    default_current_month: bool = False,
    reference_now: Optional[datetime] = None,
) -> Optional[Tuple[date, date, datetime, datetime, str]]:
    """
    Resolve `(start_date, end_date, start_dt_utc, end_dt_utc, period_label)` anchored
    to Asia/Manila (UTC+8) midnight boundaries using half-open `[start_dt, end_dt)`.
    """
    if start_date is not None or end_date is not None:
        resolved_start = start_date or end_date
        resolved_end = end_date or start_date
        assert resolved_start is not None and resolved_end is not None
        if resolved_start > resolved_end:
            raise ValueError("start_date cannot be after end_date.")
        start_manila = datetime(
            resolved_start.year, resolved_start.month, resolved_start.day, 0, 0, 0, tzinfo=MANILA_TZ
        )
        end_manila = (
            datetime(resolved_end.year, resolved_end.month, resolved_end.day, 0, 0, 0, tzinfo=MANILA_TZ)
            + timedelta(days=1)
        )
        is_full_month = (
            resolved_start.year == resolved_end.year
            and resolved_start.month == resolved_end.month
            and resolved_start.day == 1
            and resolved_end.day == monthrange(resolved_start.year, resolved_start.month)[1]
        )
        label = (
            f"{MONTH_NAMES[resolved_start.month - 1]} {resolved_start.year}"
            if is_full_month
            else f"{resolved_start.strftime('%b %d, %Y')} – {resolved_end.strftime('%b %d, %Y')}"
        )
        return (
            resolved_start,
            resolved_end,
            start_manila.astimezone(timezone.utc),
            end_manila.astimezone(timezone.utc),
            label,
        )

    if month is not None and year is None:
        raise ValueError("A year is required when filtering by month.")

    if year is not None:
        s, e, start_dt, end_dt = period_bounds(year, month)
        label = f"{MONTH_NAMES[month - 1]} {year}" if month is not None else str(year)
        return (s, e, start_dt, end_dt, label)

    if default_current_month:
        manila_now = get_manila_now(reference_now)
        s, e, start_dt, end_dt = period_bounds(manila_now.year, manila_now.month)
        return (s, e, start_dt, end_dt, f"{MONTH_NAMES[manila_now.month - 1]} {manila_now.year}")

    return None


def revenue_period_clause(start_dt: datetime, end_dt: datetime):
    """Match memberships created or starting within `[start_dt, end_dt)`."""
    return or_(
        and_(MemberMembership.created_at >= start_dt, MemberMembership.created_at < end_dt),
        and_(MemberMembership.start_date >= start_dt, MemberMembership.start_date < end_dt),
    )


def pt_payment_period_clause(start_dt: datetime, end_dt: datetime):
    """Match confirmed PT payments recorded within `[start_dt, end_dt)`."""
    return and_(PTPayment.paid_at >= start_dt, PTPayment.paid_at < end_dt)


async def compute_overview_kpis(
    db: AsyncSession,
    *,
    include_financials: bool,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    year: Optional[int] = None,
    month: Optional[int] = None,
    all_time: bool = False,
    reference_now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Compute all 9 core business KPIs (plus legacy MemberStats fields).
    Financial KPIs (#6-#9) are computed only when `include_financials=True` (Admin).
    """
    manila_now = get_manila_now(reference_now)
    now_utc = manila_now.astimezone(timezone.utc)
    seven_days_utc = now_utc + timedelta(days=7)

    has_explicit_bounds = any(v is not None for v in (start_date, end_date, year, month))
    if all_time and not has_explicit_bounds:
        resolved_start: Optional[date] = None
        resolved_end: Optional[date] = None
        start_dt: Optional[datetime] = None
        end_dt: Optional[datetime] = None
        period_label = "All Time"
        period_year = manila_now.year
        period_month: Optional[int] = None
        in_month_clause = None
    else:
        resolved = resolve_date_range(
            start_date=start_date,
            end_date=end_date,
            year=year,
            month=month,
            default_current_month=True,
            reference_now=reference_now,
        )
        assert resolved is not None
        resolved_start, resolved_end, start_dt, end_dt, period_label = resolved
        is_single_full_month = (
            resolved_start.year == resolved_end.year
            and resolved_start.month == resolved_end.month
            and resolved_start.day == 1
            and resolved_end.day == monthrange(resolved_start.year, resolved_start.month)[1]
        )
        period_year = resolved_start.year if is_single_full_month else (year or resolved_start.year)
        period_month = resolved_start.month if is_single_full_month else month
        in_month_clause = revenue_period_clause(start_dt, end_dt)

    # 1. Single-pass Member counts: KPI #1 (active), KPI #2 (expired), KPI #3 (new_members_this_month)
    joined_expr = (
        func.coalesce(
            func.sum(
                case(
                    (and_(Member.joined_at >= start_dt, Member.joined_at < end_dt), 1),
                    else_=0,
                )
            ),
            0,
        )
        if (start_dt is not None and end_dt is not None)
        else func.count(Member.id)
    )
    member_row = (
        await db.execute(
            select(
                func.count(Member.id),
                func.coalesce(func.sum(case((Member.status == MemberStatus.ACTIVE, 1), else_=0)), 0),
                func.coalesce(func.sum(case((Member.status == MemberStatus.EXPIRED, 1), else_=0)), 0),
                func.coalesce(func.sum(case((Member.status == MemberStatus.INACTIVE, 1), else_=0)), 0),
                func.coalesce(func.sum(case((Member.status == MemberStatus.SUSPENDED, 1), else_=0)), 0),
                joined_expr,
            ).where(real_member_filter_clause())
        )
    ).one()

    total_members = int(member_row[0] or 0)
    active_members = int(member_row[1] or 0)
    expired_members = int(member_row[2] or 0)
    inactive_members = int(member_row[3] or 0)
    suspended_members = int(member_row[4] or 0)
    new_members_this_month = int(member_row[5] or 0)

    # 2. KPI #4: Membership Renewals (2nd+ paid subscription per member — this month & all-time)
    ranked_paid = (
        select(
            MemberMembership.created_at.label("created_at"),
            MemberMembership.start_date.label("start_date"),
            func.row_number()
            .over(
                partition_by=MemberMembership.member_id,
                order_by=(MemberMembership.start_date.asc(), MemberMembership.id.asc()),
            )
            .label("rn"),
        )
        .where(
            MemberMembership.member_id.is_not(None),
            MemberMembership.status.in_([MembershipStatus.ACTIVE, MembershipStatus.EXPIRED]),
            MemberMembership.paid_amount.is_not(None),
            MemberMembership.paid_amount > 0,
        )
        .subquery()
    )

    if start_dt is not None and end_dt is not None:
        renewal_in_month = or_(
            and_(ranked_paid.c.created_at >= start_dt, ranked_paid.c.created_at < end_dt),
            and_(ranked_paid.c.start_date >= start_dt, ranked_paid.c.start_date < end_dt),
        )
        renewals_row = (
            await db.execute(
                select(
                    func.count(),
                    func.coalesce(func.sum(case((renewal_in_month, 1), else_=0)), 0),
                )
                .select_from(ranked_paid)
                .where(ranked_paid.c.rn >= 2)
            )
        ).one()
        renewals_all_time = int(renewals_row[0] or 0)
        renewals_this_month = int(renewals_row[1] or 0)
    else:
        renewals_all_time = int(
            (await db.scalar(select(func.count()).select_from(ranked_paid).where(ranked_paid.c.rn >= 2)))
            or 0
        )
        renewals_this_month = renewals_all_time

    # 3. KPI #5 (Upcoming Expirations in next 7 days) + optional KPIs #6 (Payments) & #7 (Monthly Income)
    expiring_cond = and_(
        MemberMembership.member_id.is_not(None),
        MemberMembership.status == MembershipStatus.ACTIVE,
        MemberMembership.end_date >= now_utc,
        MemberMembership.end_date <= seven_days_utc,
    )

    if not include_financials:
        upcoming_expirations_7d = int(
            (await db.scalar(select(func.count(MemberMembership.id)).where(expiring_cond))) or 0
        )
        return {
            "total": total_members,
            "active": active_members,
            "expired": expired_members,
            "inactive": inactive_members,
            "suspended": suspended_members,
            "period_year": period_year,
            "period_month": period_month,
            "period_label": period_label,
            "period_start_date": resolved_start.isoformat() if resolved_start else None,
            "period_end_date": resolved_end.isoformat() if resolved_end else None,
            "new_members_this_month": new_members_this_month,
            "renewals_this_month": renewals_this_month,
            "renewals_all_time": renewals_all_time,
            "upcoming_expirations_7d": upcoming_expirations_7d,
            "payments_this_month": None,
            "monthly_income": None,
            "pt_revenue": None,
            "monthly_expenses": None,
            "profit_loss": None,
        }

    if in_month_clause is not None:
        paid_tx_cond = and_(
            MemberMembership.status != MembershipStatus.CANCELLED,
            MemberMembership.paid_amount.is_not(None),
            MemberMembership.paid_amount > 0,
            in_month_clause,
        )
        revenue_cond = and_(
            MemberMembership.status != MembershipStatus.CANCELLED,
            MemberMembership.paid_amount.is_not(None),
            in_month_clause,
        )
    else:
        paid_tx_cond = and_(
            MemberMembership.status != MembershipStatus.CANCELLED,
            MemberMembership.paid_amount.is_not(None),
            MemberMembership.paid_amount > 0,
        )
        revenue_cond = and_(
            MemberMembership.status != MembershipStatus.CANCELLED,
            MemberMembership.paid_amount.is_not(None),
        )

    ms_fin_row = (
        await db.execute(
            select(
                func.coalesce(func.sum(case((expiring_cond, 1), else_=0)), 0),
                func.coalesce(func.sum(case((paid_tx_cond, 1), else_=0)), 0),
                func.coalesce(
                    func.sum(case((revenue_cond, MemberMembership.paid_amount), else_=0)),
                    0,
                ),
            )
        )
    ).one()

    pt_stmt = select(
        func.count(PTPayment.id),
        func.coalesce(func.sum(PTPayment.paid_amount), 0),
    ).where(PTPayment.paid_amount > 0)
    if start_dt is not None and end_dt is not None:
        pt_stmt = pt_stmt.where(pt_payment_period_clause(start_dt, end_dt))
    pt_fin_row = (await db.execute(pt_stmt)).one()

    upcoming_expirations_7d = int(ms_fin_row[0] or 0)
    payments_this_month = int(ms_fin_row[1] or 0) + int(pt_fin_row[0] or 0)
    membership_income = Decimal(ms_fin_row[2] or 0).quantize(Decimal("0.01"))
    pt_income = Decimal(pt_fin_row[1] or 0).quantize(Decimal("0.01"))
    monthly_income = (membership_income + pt_income).quantize(Decimal("0.01"))

    # 4. KPI #8 (Monthly Expenses) & KPI #9 (Profit / Loss)
    exp_stmt = select(func.coalesce(func.sum(Expense.amount), 0)).where(
        Expense.is_archived.is_(False),
    )
    if resolved_start is not None and resolved_end is not None:
        exp_stmt = exp_stmt.where(
            Expense.expense_date >= resolved_start,
            Expense.expense_date <= resolved_end,
        )
    expenses_scalar = await db.scalar(exp_stmt)
    monthly_expenses = Decimal(expenses_scalar or 0).quantize(Decimal("0.01"))
    profit_loss = (monthly_income - monthly_expenses).quantize(Decimal("0.01"))

    return {
        "total": total_members,
        "active": active_members,
        "expired": expired_members,
        "inactive": inactive_members,
        "suspended": suspended_members,
        "period_year": period_year,
        "period_month": period_month,
        "period_label": period_label,
        "period_start_date": resolved_start.isoformat() if resolved_start else None,
        "period_end_date": resolved_end.isoformat() if resolved_end else None,
        "new_members_this_month": new_members_this_month,
        "renewals_this_month": renewals_this_month,
        "renewals_all_time": renewals_all_time,
        "upcoming_expirations_7d": upcoming_expirations_7d,
        "payments_this_month": payments_this_month,
        "monthly_income": str(monthly_income),
        "pt_revenue": str(pt_income),
        "monthly_expenses": str(monthly_expenses),
        "profit_loss": str(profit_loss),
    }
