"""
Finance Router

Handles:
- Expense categories
- Expenses
- Financial summary
- Membership revenue
- Profit / loss

Admin only.
"""

from bisect import bisect_right
from calendar import monthrange
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import List, Optional, Tuple, Union

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import String, and_, case, cast, extract, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.deps import require_roles
from app.core.security import ensure_utc as _as_utc
from app.database import get_db
from app.models.expense import Expense
from app.models.expense_category import ExpenseCategory
from app.models.member import Member
from app.models.member_membership import MemberMembership, MembershipStatus
from app.models.membership_plan import MembershipPlan
from app.models.pt_payment import PTPayment
from app.models.user import User, UserRole
from app.services.overview_kpis import (
    MANILA_TZ,
    build_date_buckets,
    get_manila_now,
    period_bounds,
    pt_payment_period_clause,
    resolve_date_range,
    revenue_period_clause,
)
from app.services.pagination import PaginatedPage, slice_limit_plus_one
from app.schemas.finance import (
    ExpenseCategoryCreate,
    ExpenseCategoryResponse,
    ExpenseCategoryTotal,
    ExpenseCategoryUpdate,
    ExpenseCreate,
    ExpenseResponse,
    ExpenseUpdate,
    FinanceSummaryResponse,
    FinanceTrendPoint,
    MonthlyFinancePoint,
    PaymentRecordResponse,
)

router = APIRouter(prefix="/api/finance", tags=["Finance"])

ANNUAL_MONTH_NAMES = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
]


# HELPER FUNCTIONS

def _expense_to_response(expense: Expense) -> ExpenseResponse:
    resolved_name = (
        (expense.name or "").strip()
        or (expense.category.name if expense.category else "")
        or expense.description
    )
    return ExpenseResponse(
        id=expense.id,
        name=resolved_name,
        category_id=expense.category_id,
        category_name=expense.category.name if expense.category else (resolved_name or None),
        amount=expense.amount,
        expense_date=expense.expense_date,
        description=expense.description,
        receipt_path=expense.receipt_path,
        recorded_by_user_id=expense.recorded_by_user_id,
        recorded_by_name=expense.recorded_by.full_name if expense.recorded_by else None,
        is_archived=expense.is_archived,
        created_at=expense.created_at,
        updated_at=expense.updated_at,
    )


async def _get_category_or_404(db: AsyncSession, category_id: int) -> ExpenseCategory:
    stmt = select(ExpenseCategory).where(ExpenseCategory.id == category_id)
    category = (await db.execute(stmt)).scalar_one_or_none()
    if not category:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense category not found.",
        )
    return category


async def _load_expense_or_404(db: AsyncSession, expense_id: int) -> Expense:
    stmt = (
        select(Expense)
        .where(Expense.id == expense_id)
        .options(selectinload(Expense.category), selectinload(Expense.recorded_by))
    )
    expense = (await db.execute(stmt)).scalar_one_or_none()
    if not expense:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Expense not found.",
        )
    return expense


# EXPENSE CATEGORIES

@router.get("/categories", response_model=List[ExpenseCategoryResponse])
async def list_expense_categories(
    include_inactive: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    stmt = select(ExpenseCategory)
    if not include_inactive:
        stmt = stmt.where(ExpenseCategory.is_active.is_(True))
    stmt = stmt.order_by(ExpenseCategory.name.asc())
    return (await db.execute(stmt)).scalars().all()


@router.post(
    "/categories",
    response_model=ExpenseCategoryResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_expense_category(
    data: ExpenseCategoryCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    clean_name = data.name.strip()
    existing = await db.execute(
        select(ExpenseCategory).where(func.lower(ExpenseCategory.name) == clean_name.lower())
    )
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An expense category with this name already exists.",
        )

    category = ExpenseCategory(
        name=clean_name,
        description=data.description.strip() if data.description else None,
        created_by_user_id=current_user.id,
        is_active=True,
    )
    db.add(category)
    await db.commit()
    await db.refresh(category)
    return category


@router.patch("/categories/{category_id}", response_model=ExpenseCategoryResponse)
async def update_expense_category(
    category_id: int,
    data: ExpenseCategoryUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    category = await _get_category_or_404(db, category_id)
    update_data = data.model_dump(exclude_unset=True)

    if "name" in update_data and update_data["name"] is not None:
        clean_name = update_data["name"].strip()
        duplicate = await db.execute(
            select(ExpenseCategory).where(
                func.lower(ExpenseCategory.name) == clean_name.lower(),
                ExpenseCategory.id != category_id,
            )
        )
        if duplicate.scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="An expense category with this name already exists.",
            )
        update_data["name"] = clean_name

    if "description" in update_data and update_data["description"] is not None:
        update_data["description"] = update_data["description"].strip()

    for field, value in update_data.items():
        setattr(category, field, value)

    await db.commit()
    await db.refresh(category)
    return category


@router.delete("/categories/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def deactivate_expense_category(
    category_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    category = await _get_category_or_404(db, category_id)
    category.is_active = False
    await db.commit()


# EXPENSES

def _resolve_finance_bounds_or_400(
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    year: Optional[int] = None,
    month: Optional[int] = None,
    *,
    default_current_month: bool = False,
) -> Optional[Tuple[date, date, datetime, datetime, str]]:
    try:
        return resolve_date_range(
            start_date=start_date,
            end_date=end_date,
            year=year,
            month=month,
            default_current_month=default_current_month,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/expenses", response_model=Union[PaginatedPage[ExpenseResponse], List[ExpenseResponse]])
async def list_expenses(
    search: Optional[str] = Query(None),
    category_id: Optional[int] = Query(None, ge=1),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    include_archived: bool = Query(False),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    paginated: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    resolved = _resolve_finance_bounds_or_400(start_date, end_date, year, month)

    stmt = (
        select(Expense)
        .outerjoin(ExpenseCategory, Expense.category_id == ExpenseCategory.id)
        .options(selectinload(Expense.category), selectinload(Expense.recorded_by))
    )

    if not include_archived:
        stmt = stmt.where(Expense.is_archived.is_(False))
    if category_id is not None:
        stmt = stmt.where(Expense.category_id == category_id)
    if resolved is not None:
        s_date, e_date, _, _, _ = resolved
        stmt = stmt.where(Expense.expense_date >= s_date, Expense.expense_date <= e_date)
    if search:
        search_term = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Expense.name.ilike(search_term),
                Expense.description.ilike(search_term),
                ExpenseCategory.name.ilike(search_term),
            )
        )

    stmt = stmt.order_by(Expense.expense_date.desc(), Expense.id.desc()).offset(skip)
    if paginated:
        rows = (await db.execute(stmt.limit(limit + 1))).scalars().all()
        page = slice_limit_plus_one(
            [_expense_to_response(expense) for expense in rows],
            skip=skip,
            limit=limit,
        )
        return PaginatedPage[ExpenseResponse](
            items=page.items,
            skip=skip,
            limit=limit,
            has_next=page.has_next,
            next_skip=page.next_skip,
        )

    expenses = (await db.execute(stmt.limit(limit))).scalars().all()
    return [_expense_to_response(expense) for expense in expenses]


@router.get("/expenses/{expense_id}", response_model=ExpenseResponse)
async def get_expense(
    expense_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    expense = await _load_expense_or_404(db, expense_id)
    return _expense_to_response(expense)


@router.post(
    "/expenses",
    response_model=ExpenseResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_expense(
    data: ExpenseCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    category: Optional[ExpenseCategory] = None
    if data.category_id is not None:
        category = await _get_category_or_404(db, data.category_id)
        if not category.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This expense category is inactive.",
            )

    resolved_name = (data.name or "").strip() or (category.name if category else "")
    if not resolved_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter an expense name.",
        )

    expense = Expense(
        name=resolved_name,
        category_id=data.category_id,
        amount=data.amount,
        expense_date=data.expense_date,
        description=(data.description or "").strip(),
        receipt_path=data.receipt_path.strip() if data.receipt_path else None,
        recorded_by_user_id=current_user.id,
        is_archived=False,
    )
    db.add(expense)
    await db.commit()
    return _expense_to_response(await _load_expense_or_404(db, expense.id))


@router.patch("/expenses/{expense_id}", response_model=ExpenseResponse)
async def update_expense(
    expense_id: int,
    data: ExpenseUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    expense = await _load_expense_or_404(db, expense_id)
    if expense.is_archived:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Archived expenses cannot be edited.",
        )

    update_data = data.model_dump(exclude_unset=True)
    if "name" in update_data:
        clean_name = (update_data["name"] or "").strip()
        if not clean_name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Expense name cannot be empty.",
            )
        update_data["name"] = clean_name

    if "category_id" in update_data and update_data["category_id"] is not None:
        category = await _get_category_or_404(db, update_data["category_id"])
        if not category.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This expense category is inactive.",
            )

    if "description" in update_data and update_data["description"] is not None:
        update_data["description"] = update_data["description"].strip()
    if "receipt_path" in update_data and update_data["receipt_path"] is not None:
        update_data["receipt_path"] = update_data["receipt_path"].strip() or None

    for field, value in update_data.items():
        setattr(expense, field, value)

    await db.commit()
    return _expense_to_response(await _load_expense_or_404(db, expense_id))


@router.delete("/expenses/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_expense(
    expense_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    expense = await _load_expense_or_404(db, expense_id)
    await db.delete(expense)
    await db.commit()


# FINANCIAL SUMMARY

@router.get("/summary", response_model=FinanceSummaryResponse)
async def get_finance_summary(
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    manila_now = get_manila_now()
    resolved = _resolve_finance_bounds_or_400(
        start_date, end_date, year, month, default_current_month=True
    )
    assert resolved is not None
    resolved_start, resolved_end, start_dt, end_dt, period_label = resolved

    # Future single-month guard preserved when querying by (year, month) without custom range
    if (
        start_date is None
        and end_date is None
        and year is not None
        and month is not None
        and (year > manila_now.year or (year == manila_now.year and month > manila_now.month))
    ):
        return FinanceSummaryResponse(
            year=year,
            month=month,
            start_date=resolved_start,
            end_date=resolved_end,
            period_label=period_label,
            membership_revenue=Decimal("0.00"),
            pt_revenue=Decimal("0.00"),
            total_revenue=Decimal("0.00"),
            total_expenses=Decimal("0.00"),
            profit=Decimal("0.00"),
            expense_count=0,
            payment_count=0,
            expenses_by_category=[],
        )

    # For full-year view of current year, sum up through the current Manila month
    if start_date is None and end_date is None and year is not None and month is None and year == manila_now.year:
        resolved_start = date(year, 1, 1)
        resolved_end = date(year, manila_now.month, monthrange(year, manila_now.month)[1])
        _, _, start_dt, _ = period_bounds(year, 1)
        _, _, _, end_dt = period_bounds(year, manila_now.month)

    # MEMBERSHIP + PT REVENUE & VERIFIED PAYMENT COUNT
    rev_row = (
        await db.execute(
            select(
                func.coalesce(func.sum(MemberMembership.paid_amount), 0),
                func.coalesce(
                    func.sum(case((MemberMembership.paid_amount > 0, 1), else_=0)), 0
                ),
            ).where(
                MemberMembership.status != MembershipStatus.CANCELLED,
                MemberMembership.paid_amount.is_not(None),
                revenue_period_clause(start_dt, end_dt),
            )
        )
    ).one()
    pt_rev_row = (
        await db.execute(
            select(
                func.coalesce(func.sum(PTPayment.paid_amount), 0),
                func.count(PTPayment.id),
            ).where(
                PTPayment.paid_amount > 0,
                pt_payment_period_clause(start_dt, end_dt),
            )
        )
    ).one()
    membership_revenue = Decimal(rev_row[0] or 0)
    pt_revenue = Decimal(pt_rev_row[0] or 0)
    total_revenue = membership_revenue + pt_revenue
    payment_count = int(rev_row[1] or 0) + int(pt_rev_row[1] or 0)

    # TOTAL EXPENSES & EXPENSE RECORD COUNT
    exp_row = (
        await db.execute(
            select(
                func.coalesce(func.sum(Expense.amount), 0),
                func.count(Expense.id),
            ).where(
                Expense.is_archived.is_(False),
                Expense.expense_date >= resolved_start,
                Expense.expense_date <= resolved_end,
            )
        )
    ).one()
    total_expenses = Decimal(exp_row[0] or 0)
    expense_count = int(exp_row[1] or 0)

    # EXPENSE BREAKDOWN BY CATEGORY / EXPENSE NAME
    label_expr = func.coalesce(func.nullif(Expense.name, ""), ExpenseCategory.name, "General")
    breakdown_result = await db.execute(
        select(
            Expense.category_id,
            label_expr,
            func.coalesce(func.sum(Expense.amount), 0),
        )
        .select_from(Expense)
        .outerjoin(ExpenseCategory, Expense.category_id == ExpenseCategory.id)
        .where(
            Expense.is_archived.is_(False),
            Expense.expense_date >= resolved_start,
            Expense.expense_date <= resolved_end,
        )
        .group_by(Expense.category_id, label_expr)
        .order_by(func.sum(Expense.amount).desc())
    )
    breakdown = [
        ExpenseCategoryTotal(
            category_id=category_id,
            category_name=category_name,
            total=Decimal(total or 0),
        )
        for category_id, category_name, total in breakdown_result.all()
    ]

    # PROFIT / LOSS
    return FinanceSummaryResponse(
        year=year if (start_date is None and end_date is None and year is not None) else resolved_start.year,
        month=month if (start_date is None and end_date is None) else None,
        start_date=resolved_start,
        end_date=resolved_end,
        period_label=period_label,
        membership_revenue=membership_revenue,
        pt_revenue=pt_revenue,
        total_revenue=total_revenue,
        total_expenses=total_expenses,
        profit=total_revenue - total_expenses,
        expense_count=expense_count,
        payment_count=payment_count,
        expenses_by_category=breakdown,
    )


@router.get(
    "/payments",
    response_model=Union[PaginatedPage[PaymentRecordResponse], List[PaymentRecordResponse]],
    summary="List membership payment records with date-range filtering and pagination",
)
async def list_finance_payments(
    search: Optional[str] = Query(None, max_length=120),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    skip: int = Query(0, ge=0),
    limit: int = Query(25, ge=1, le=200),
    paginated: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    resolved = _resolve_finance_bounds_or_400(start_date, end_date, year, month)
    stmt = (
        select(MemberMembership)
        .outerjoin(Member, MemberMembership.member_id == Member.id)
        .outerjoin(MembershipPlan, MemberMembership.plan_id == MembershipPlan.id)
        .options(selectinload(MemberMembership.member), selectinload(MemberMembership.plan))
        .where(
            MemberMembership.status != MembershipStatus.CANCELLED,
            MemberMembership.paid_amount.is_not(None),
            MemberMembership.paid_amount > 0,
        )
    )

    pt_stmt = (
        select(PTPayment)
        .outerjoin(Member, PTPayment.member_id == Member.id)
        .options(selectinload(PTPayment.member))
        .where(PTPayment.paid_amount > 0)
    )

    if resolved is not None:
        _, _, start_dt, end_dt, _ = resolved
        stmt = stmt.where(revenue_period_clause(start_dt, end_dt))
        pt_stmt = pt_stmt.where(pt_payment_period_clause(start_dt, end_dt))

    if search and search.strip():
        term = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Member.first_name.ilike(term),
                Member.last_name.ilike(term),
                Member.member_code.ilike(term),
                MembershipPlan.name.ilike(term),
                MemberMembership.payment_reference.ilike(term),
                cast(MemberMembership.payment_method, String).ilike(term),
            )
        )
        pt_stmt = pt_stmt.where(
            or_(
                Member.first_name.ilike(term),
                Member.last_name.ilike(term),
                Member.member_code.ilike(term),
                PTPayment.payer_name_snapshot.ilike(term),
                PTPayment.package_name_snapshot.ilike(term),
                PTPayment.payment_reference.ilike(term),
                PTPayment.payment_method.ilike(term),
            )
        )

    fetch_cap = skip + limit + 1 if paginated else skip + limit
    stmt = stmt.order_by(MemberMembership.created_at.desc(), MemberMembership.id.desc()).limit(fetch_cap)
    pt_stmt = pt_stmt.order_by(PTPayment.paid_at.desc(), PTPayment.id.desc()).limit(fetch_cap)

    rows = (await db.execute(stmt)).scalars().all()
    pt_rows = (await db.execute(pt_stmt)).scalars().all()

    combined: List[PaymentRecordResponse] = [
        PaymentRecordResponse(
            id=ms.id,
            member_id=ms.member_id,
            member_name=ms.member.full_name if ms.member else (ms.payer_name_snapshot or "Former Member"),
            member_code=ms.member.member_code if ms.member else None,
            plan_name=ms.plan.name if ms.plan else (ms.plan_name_snapshot or "Membership Plan"),
            paid_amount=Decimal(ms.paid_amount or 0),
            payment_method=(
                ms.payment_method.value
                if hasattr(ms.payment_method, "value")
                else str(ms.payment_method or "cash")
            ),
            payment_reference=ms.payment_reference,
            status=ms.status.value if hasattr(ms.status, "value") else str(ms.status),
            paid_at=ms.created_at or ms.start_date,
        )
        for ms in rows
    ] + [
        PaymentRecordResponse(
            id=1_000_000_000 + pt.id,
            member_id=pt.member_id,
            member_name=pt.member.full_name if pt.member else pt.payer_name_snapshot,
            member_code=pt.member.member_code if pt.member else pt.member_code_snapshot,
            plan_name=f"PT • {pt.package_name_snapshot}",
            paid_amount=Decimal(pt.paid_amount or 0),
            payment_method=pt.payment_method,
            payment_reference=pt.payment_reference,
            status="paid",
            paid_at=pt.paid_at,
        )
        for pt in pt_rows
    ]

    combined.sort(key=lambda item: (_as_utc(item.paid_at), item.id), reverse=True)
    window = combined[skip : skip + limit + 1] if paginated else combined[skip : skip + limit]

    if paginated:
        page = slice_limit_plus_one(window, skip=skip, limit=limit)
        return PaginatedPage[PaymentRecordResponse](
            items=page.items,
            skip=skip,
            limit=limit,
            has_next=page.has_next,
            next_skip=page.next_skip,
        )
    return window


@router.get(
    "/trend",
    response_model=List[FinanceTrendPoint],
    summary="Get revenue vs expenses trend bucketed dynamically across any date range",
)
async def get_finance_trend(
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    all_time: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    has_explicit_bounds = any(v is not None for v in (start_date, end_date, year, month))
    if all_time and not has_explicit_bounds:
        manila_today = get_manila_now().date()
        ms_bounds = (
            await db.execute(
                select(
                    func.min(MemberMembership.created_at),
                    func.max(MemberMembership.created_at),
                    func.min(MemberMembership.start_date),
                    func.max(MemberMembership.start_date),
                ).where(
                    MemberMembership.status != MembershipStatus.CANCELLED,
                    MemberMembership.paid_amount.is_not(None),
                    MemberMembership.paid_amount > 0,
                )
            )
        ).one()
        pt_bounds = (
            await db.execute(
                select(func.min(PTPayment.paid_at), func.max(PTPayment.paid_at)).where(
                    PTPayment.paid_amount > 0
                )
            )
        ).one()
        exp_bounds = (
            await db.execute(
                select(func.min(Expense.expense_date), func.max(Expense.expense_date)).where(
                    Expense.is_archived.is_(False)
                )
            )
        ).one()
        found_dates: list[date] = []
        for dt_val in [*ms_bounds, *pt_bounds]:
            if dt_val is not None:
                found_dates.append(_as_utc(dt_val).astimezone(MANILA_TZ).date())
        for d_val in exp_bounds:
            if d_val is not None:
                found_dates.append(d_val)
        if found_dates:
            s_date = min(found_dates)
            e_date = max(max(found_dates), manila_today)
        else:
            s_date = date(manila_today.year, manila_today.month, 1)
            e_date = manila_today
        resolved = _resolve_finance_bounds_or_400(start_date=s_date, end_date=e_date)
    else:
        resolved = _resolve_finance_bounds_or_400(
            start_date, end_date, year, month, default_current_month=True
        )
    assert resolved is not None
    s_date, e_date, start_dt, end_dt, _ = resolved

    buckets = build_date_buckets(s_date, e_date)
    bucket_starts = [b[0] for b in buckets]
    rev_totals = [Decimal("0.00") for _ in buckets]
    exp_totals = [Decimal("0.00") for _ in buckets]

    rev_rows = (
        await db.execute(
            select(
                MemberMembership.created_at,
                MemberMembership.start_date,
                MemberMembership.paid_amount,
            ).where(
                MemberMembership.status != MembershipStatus.CANCELLED,
                MemberMembership.paid_amount.is_not(None),
                revenue_period_clause(start_dt, end_dt),
            )
        )
    ).all()

    for created_at, ms_start, paid_amount in rev_rows:
        c_utc = _as_utc(created_at) if created_at is not None else None
        s_utc = _as_utc(ms_start) if ms_start is not None else None
        eff_dt = c_utc if (c_utc is not None and start_dt <= c_utc < end_dt) else s_utc
        if eff_dt is None:
            continue
        local_date = max(s_date, min(e_date, eff_dt.astimezone(MANILA_TZ).date()))
        idx = max(0, bisect_right(bucket_starts, local_date) - 1)
        rev_totals[idx] += Decimal(paid_amount or 0)

    pt_trend_rows = (
        await db.execute(
            select(PTPayment.paid_at, PTPayment.paid_amount).where(
                PTPayment.paid_amount > 0,
                pt_payment_period_clause(start_dt, end_dt),
            )
        )
    ).all()

    for paid_at, pt_amount in pt_trend_rows:
        p_utc = _as_utc(paid_at) if paid_at is not None else None
        if p_utc is None:
            continue
        local_date = max(s_date, min(e_date, p_utc.astimezone(MANILA_TZ).date()))
        idx = max(0, bisect_right(bucket_starts, local_date) - 1)
        rev_totals[idx] += Decimal(pt_amount or 0)

    exp_rows = (
        await db.execute(
            select(Expense.expense_date, Expense.amount).where(
                Expense.is_archived.is_(False),
                Expense.expense_date >= s_date,
                Expense.expense_date <= e_date,
            )
        )
    ).all()

    for exp_date, amount in exp_rows:
        clamped = max(s_date, min(e_date, exp_date))
        idx = max(0, bisect_right(bucket_starts, clamped) - 1)
        exp_totals[idx] += Decimal(amount or 0)

    return [
        FinanceTrendPoint(
            label=lbl,
            start_date=b_start,
            end_date=b_end,
            revenue=rev_totals[i],
            expenses=exp_totals[i],
            net_income=rev_totals[i] - exp_totals[i],
        )
        for i, (b_start, b_end, lbl) in enumerate(buckets)
    ]


@router.get(
    "/annual",
    response_model=List[MonthlyFinancePoint],
    summary="Get 12-month annual finance breakdown of revenue, expenses, and net income",
)
async def get_annual_finance_breakdown(
    year: int = Query(..., ge=2000, le=2100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    manila_now = get_manila_now()

    # Future years return 0.00
    if year > manila_now.year:
        return [
            MonthlyFinancePoint(
                month=m,
                month_name=ANNUAL_MONTH_NAMES[m - 1],
                revenue=Decimal("0.00"),
                expenses=Decimal("0.00"),
                net_income=Decimal("0.00"),
            )
            for m in range(1, 13)
        ]

    max_month = manila_now.month if year == manila_now.year else 12
    range_start_date = date(year, 1, 1)
    range_end_date = date(year, max_month, monthrange(year, max_month)[1])
    _, _, range_start_dt, _ = period_bounds(year, 1)
    _, _, _, range_end_dt = period_bounds(year, max_month)

    # Revenue (single pass across completed months instead of 12 sequential queries)
    rev_cols = [
        func.coalesce(
            func.sum(
                case(
                    (revenue_period_clause(*period_bounds(year, m)[2:]), MemberMembership.paid_amount),
                    else_=0,
                )
            ),
            0,
        )
        for m in range(1, max_month + 1)
    ]
    rev_row = (
        await db.execute(
            select(*rev_cols).where(
                MemberMembership.status != MembershipStatus.CANCELLED,
                MemberMembership.paid_amount.is_not(None),
                revenue_period_clause(range_start_dt, range_end_dt),
            )
        )
    ).one()
    pt_rev_cols = [
        func.coalesce(
            func.sum(
                case(
                    (pt_payment_period_clause(*period_bounds(year, m)[2:]), PTPayment.paid_amount),
                    else_=0,
                )
            ),
            0,
        )
        for m in range(1, max_month + 1)
    ]
    pt_annual_row = (
        await db.execute(
            select(*pt_rev_cols).where(
                PTPayment.paid_amount > 0,
                pt_payment_period_clause(range_start_dt, range_end_dt),
            )
        )
    ).one()
    rev_by_month = {
        m: Decimal(rev_row[m - 1] or 0) + Decimal(pt_annual_row[m - 1] or 0)
        for m in range(1, max_month + 1)
    }

    # Expenses (single GROUP BY month query instead of 12 sequential queries)
    month_expr = extract("month", Expense.expense_date)
    exp_rows = (
        await db.execute(
            select(month_expr, func.coalesce(func.sum(Expense.amount), 0))
            .where(
                Expense.is_archived.is_(False),
                Expense.expense_date >= range_start_date,
                Expense.expense_date <= range_end_date,
            )
            .group_by(month_expr)
        )
    ).all()
    exp_by_month = {int(m): Decimal(total or 0) for m, total in exp_rows}

    points: List[MonthlyFinancePoint] = []
    for m in range(1, 13):
        if m > max_month:
            points.append(
                MonthlyFinancePoint(
                    month=m,
                    month_name=ANNUAL_MONTH_NAMES[m - 1],
                    revenue=Decimal("0.00"),
                    expenses=Decimal("0.00"),
                    net_income=Decimal("0.00"),
                )
            )
            continue

        rev = rev_by_month.get(m, Decimal(0))
        exp = exp_by_month.get(m, Decimal(0))
        points.append(
            MonthlyFinancePoint(
                month=m,
                month_name=ANNUAL_MONTH_NAMES[m - 1],
                revenue=rev,
                expenses=exp,
                net_income=rev - exp,
            )
        )
    return points
