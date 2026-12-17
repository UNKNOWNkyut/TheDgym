from bisect import bisect_right
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select, desc, func, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.constants.pt_packages import get_pt_package
from app.core.deps import get_current_user, require_roles
from app.core.security import as_utc as _as_utc
from app.database import get_db
from app.models.user import User, UserRole
from app.models.member import Member, MemberStatus
from app.models.member_membership import MemberMembership, MembershipStatus
from app.models.notification import Notification
from app.models.pt_payment import PTPayment
from app.models.pt_session import PTSession, PTSessionStatus
from app.services.access_service import live_feed_manager
from app.services.audit import record_audit_log
from app.services.membership_activation import expire_elapsed_memberships
from app.services.overview_kpis import (
    MANILA_TZ,
    build_date_buckets,
    get_manila_now,
    resolve_date_range,
)
from app.services.visit_sweeper import to_ph_time
from app.schemas.training_and_visits import (
    PTSessionCreate,
    PTSessionBookCreate,
    PTSessionApprove,
    PTSessionReject,
    PTSessionUpdate,
    PTSessionResponse,
    TrainerIncomeResponse,
    TrainerIncomeTrendPoint,
    TrainerPTPaymentItem,
    TrainerPackageIncomeItem,
    TrainerPublicResponse,
)

router = APIRouter(prefix="/api/pt-sessions", tags=["PT Sessions"])


def _pt_audit_subject(session: PTSession) -> str:
    member_text = (
        f" for {session.member.full_name} ({session.member.member_code})"
        if session.member is not None
        else ""
    )
    return f"personal training session #{session.id}{member_text}"


# Helper Functions

def _format_pt_session(s: PTSession) -> dict:
    trainer_name = None
    if s.trainer:
        trainer_name = s.trainer.full_name

    member_name = None
    member_code = None
    if s.member:
        member_name = s.member.full_name
        member_code = s.member.member_code

    return {
        "id": s.id,
        "trainer_id": s.trainer_id,
        "trainer_name": trainer_name,
        "member_id": s.member_id,
        "member_code": member_code,
        "member_name": member_name,
        "package_id": s.package_id,
        "package_name": s.package_name,
        "price_php": s.price_php,
        "payment_status": s.payment_status or "unpaid",
        "payment_reference": s.payment_reference,
        "xendit_invoice_id": s.xendit_invoice_id,
        "xendit_invoice_url": s.xendit_invoice_url,
        "scheduled_at": s.scheduled_at,
        "duration_minutes": s.duration_minutes,
        "status": s.status,
        "notes": s.notes,
        "coach_notes": s.coach_notes,
        "rejection_reason": s.rejection_reason,
        "created_at": s.created_at,
        "updated_at": s.updated_at,
    }


async def _load_pt_session(session_id: int, db: AsyncSession) -> Optional[PTSession]:
    stmt = (
        select(PTSession)
        .where(PTSession.id == session_id)
        .options(
            selectinload(PTSession.trainer),
            selectinload(PTSession.member),
        )
    )
    result = await db.execute(stmt)
    return result.scalar_one_or_none()


async def _require_active_member_for_pt(user: User, db: AsyncSession) -> Member:
    """Require an active 'member' account with a valid non-expired membership to book PT."""
    if await expire_elapsed_memberships(db):
        await db.commit()
        await db.refresh(user)

    if user.role != UserRole.MEMBER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="An active gym membership is required to book a personal trainer.",
        )

    normalized_email = (user.email or "").lower().strip()
    stmt = (
        select(Member)
        .where(func.lower(Member.email) == normalized_email)
        .options(selectinload(Member.memberships))
    )
    member = (await db.execute(stmt)).scalar_one_or_none()
    if not member or not member.is_active or member.status == MemberStatus.SUSPENDED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your member account is currently suspended or deactivated. Please contact the gym desk.",
        )

    now = datetime.now(timezone.utc)
    has_active_plan = any(
        ms.status == MembershipStatus.ACTIVE
        and ms.end_date is not None
        and (ms.end_date.replace(tzinfo=timezone.utc) if ms.end_date.tzinfo is None else ms.end_date.astimezone(timezone.utc)) > now
        for ms in (member.memberships or [])
    )
    if not has_active_plan:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="An active gym membership is required to book a personal trainer.",
        )
    return member


# Public / Member Accessible Endpoints

@router.get("/trainers", response_model=List[TrainerPublicResponse])
async def list_available_trainers(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Returns the list of available fitness instructors and coaches
    with their bios and specialties for member booking.
    """
    stmt = (
        select(User)
        .where(User.role == UserRole.TRAINER)
        .where(User.is_active == True)
        .order_by(User.full_name)
    )
    result = await db.execute(stmt)
    trainers = result.scalars().all()

    if not trainers:
        fallback_stmt = (
            select(User)
            .where(User.role == UserRole.ADMIN, User.is_active == True)
            .order_by(User.full_name)
        )
        trainers = (await db.execute(fallback_stmt)).scalars().all()

    # Verified profiles for official The DGym Rosario, Batangas coaches (TDGGYM-QUESTIONNAIRES-1)
    trainer_profiles = {
        "Coach Ivan": {
            "specialties": ["Muscle Gain", "Hypertrophy Programming", "Strength Progression"],
            "bio": "Certified Personal Trainer at The DGym Rosario, Batangas specializing in structured muscle gain, progressive overload, and strength mechanics.",
        },
        "Coach Marta": {
            "specialties": ["Muscle Gain", "TABATA (6:00 PM)", "Body Recomposition"],
            "bio": "Certified Personal Trainer for 1-on-1 muscle gain programs and lead instructor for the free 6:00 PM TABATA group sessions.",
        },
        "Coach Kresler": {
            "specialties": ["Boxing (1.5 HR)", "Cardio Boxing", "HIIT (6:00 PM)"],
            "bio": "Certified Boxing & Conditioning Coach leading 1.5-hour Boxing and Cardio Boxing PT packages plus the free 6:00 PM HIIT group classes.",
        },
    }

    out = []
    for t in trainers:
        profile = trainer_profiles.get(t.full_name, {
            "specialties": ["General Fitness", "Strength Training", "Body Recomposition"],
            "bio": "Certified fitness instructor at The DGym Rosario Batangas.",
        })
        out.append({
            "id": t.id,
            "full_name": t.full_name,
            "email": t.email,
            "phone": t.phone,
            "specialties": profile["specialties"],
            "bio": profile["bio"],
        })
    return out


@router.post("/book", response_model=PTSessionResponse, status_code=status.HTTP_201_CREATED)
async def book_pt_session(
    payload: PTSessionBookCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Member books a session with a fitness instructor.
    Status starts at 'pending' until approved by coach or admin.
    """
    # Verify instructor exists and is active
    trainer = await db.get(User, payload.trainer_id)
    if not trainer or not trainer.is_active or trainer.role not in [UserRole.TRAINER, UserRole.ADMIN]:
        raise HTTPException(status_code=404, detail="Fitness instructor not found or unavailable.")

    sched_utc = (
        payload.scheduled_at.astimezone(timezone.utc)
        if payload.scheduled_at.tzinfo is not None
        else payload.scheduled_at.replace(tzinfo=timezone.utc)
    )
    if sched_utc < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot book a personal training session in the past.",
        )

    # Require an active paid membership before allowing coach booking
    member = await _require_active_member_for_pt(current_user, db)

    pkg = None
    if payload.package_id:
        pkg = get_pt_package(payload.package_id)
        if not pkg:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected personal training package does not exist.",
            )

    pt = PTSession(
        trainer_id=payload.trainer_id,
        member_id=member.id,
        package_id=pkg.id if pkg else None,
        package_name=pkg.name if pkg else None,
        price_php=pkg.price_php if pkg else None,
        payment_status="unpaid",
        scheduled_at=payload.scheduled_at,
        duration_minutes=pkg.duration_minutes if (pkg and "duration_minutes" not in payload.model_fields_set) else payload.duration_minutes,
        status=PTSessionStatus.PENDING,
        notes=payload.notes,
    )
    db.add(pt)
    await db.flush()

    ph_dt = to_ph_time(sched_utc)
    when_label = f"{ph_dt.strftime('%b')} {ph_dt.day}, {ph_dt.strftime('%I:%M %p').lstrip('0')}"
    db.add(
        Notification(
            user_id=payload.trainer_id,
            member_id=member.id,
            title="New PT Session Request",
            message=f"{member.full_name} requested a PT session on {when_label}.",
            type="pt_booking",
            action_text="Review Request",
            action_url="/manage/pt-sessions",
            is_read=False,
        )
    )
    await record_audit_log(
        db,
        action="booking.pt.created",
        outcome="SUCCESS",
        actor=current_user,
        target_type="pt_session",
        target_id=pt.id,
        request=request,
        details=f"{member.full_name} ({member.member_code}) requested a personal training session with Coach {trainer.full_name}.",
    )
    await db.commit()
    await db.refresh(pt)

    await live_feed_manager.broadcast_event(
        "pt_booking_notification",
        {"user_id": payload.trainer_id, "pt_session_id": pt.id},
    )

    loaded = await _load_pt_session(pt.id, db)
    return _format_pt_session(loaded)


@router.get("/my-bookings", response_model=List[PTSessionResponse])
async def list_my_bookings(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Returns the list of PT bookings submitted by the current member."""
    # Find member for current user
    stmt = select(Member).where(func.lower(Member.email) == current_user.email.lower().strip())
    result = await db.execute(stmt)
    member = result.scalar_one_or_none()
    if not member:
        return []

    sessions_stmt = (
        select(PTSession)
        .where(PTSession.member_id == member.id)
        .options(
            selectinload(PTSession.trainer),
            selectinload(PTSession.member),
        )
        .order_by(desc(PTSession.scheduled_at))
    )
    sessions_result = await db.execute(sessions_stmt)
    sessions = sessions_result.scalars().all()
    return [_format_pt_session(s) for s in sessions]


@router.patch("/{session_id}/cancel", response_model=PTSessionResponse)
async def cancel_my_booking(
    session_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Allows a member (or staff/trainer) to cancel a session."""
    session = await _load_pt_session(session_id, db)
    if not session:
        raise HTTPException(status_code=404, detail="PT session not found.")

    # Verify ownership or staff privilege
    if current_user.role == UserRole.MEMBER:
        stmt = select(Member).where(func.lower(Member.email) == current_user.email.lower().strip())
        res = await db.execute(stmt)
        member = res.scalar_one_or_none()
        if not member or session.member_id != member.id:
            raise HTTPException(status_code=403, detail="You can only cancel your own bookings.")

    if session.status in [PTSessionStatus.COMPLETED, PTSessionStatus.CANCELLED]:
        raise HTTPException(status_code=400, detail=f"Cannot cancel a {session.status.value} session.")

    session.status = PTSessionStatus.CANCELLED
    await record_audit_log(
        db,
        action="booking.pt.cancelled",
        outcome="SUCCESS",
        actor=current_user,
        target_type="pt_session",
        target_id=session.id,
        request=request,
        details=f"Cancelled {_pt_audit_subject(session)}.",
    )
    await db.commit()
    loaded = await _load_pt_session(session_id, db)
    return _format_pt_session(loaded)


# Coach & Staff Approval / Management Endpoints

@router.patch("/{session_id}/approve", response_model=PTSessionResponse)
async def approve_pt_booking(
    session_id: int,
    payload: PTSessionApprove,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF, UserRole.TRAINER])),
):
    """
    Coach or Admin approves a pending PT booking request.
    Status moves from 'pending' to 'confirmed'.
    """
    session = await _load_pt_session(session_id, db)
    if not session:
        raise HTTPException(status_code=404, detail="PT booking request not found.")

    if current_user.role == UserRole.TRAINER and session.trainer_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only approve bookings assigned to you.")

    if session.status != PTSessionStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Only pending PT bookings can be approved (current status: {session.status.value}).",
        )
    session.status = PTSessionStatus.CONFIRMED
    if payload.coach_notes:
        session.coach_notes = payload.coach_notes
    session.rejection_reason = None
    await record_audit_log(
        db,
        action="booking.pt.approved",
        outcome="SUCCESS",
        actor=current_user,
        target_type="pt_session",
        target_id=session.id,
        request=request,
        details=f"Approved {_pt_audit_subject(session)}.",
    )

    await db.commit()
    loaded = await _load_pt_session(session_id, db)

    return _format_pt_session(loaded)


@router.patch("/{session_id}/reject", response_model=PTSessionResponse)
async def reject_pt_booking(
    session_id: int,
    payload: PTSessionReject,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF, UserRole.TRAINER])),
):
    """
    Coach or Admin rejects a PT booking request with an optional reason.
    """
    session = await _load_pt_session(session_id, db)
    if not session:
        raise HTTPException(status_code=404, detail="PT booking request not found.")

    if current_user.role == UserRole.TRAINER and session.trainer_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only reject bookings assigned to you.")

    if session.status != PTSessionStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Only pending PT bookings can be rejected (current status: {session.status.value}).",
        )
    session.status = PTSessionStatus.REJECTED
    session.rejection_reason = payload.reason or "Trainer is unavailable at the requested time slot."
    await record_audit_log(
        db,
        action="booking.pt.rejected",
        outcome="SUCCESS",
        actor=current_user,
        target_type="pt_session",
        target_id=session.id,
        request=request,
        details=f"Declined {_pt_audit_subject(session)}.",
    )

    await db.commit()
    loaded = await _load_pt_session(session_id, db)

    return _format_pt_session(loaded)


# General Staff PT Session Management

@router.post("", response_model=PTSessionResponse, status_code=status.HTTP_201_CREATED)
async def create_pt_session(
    payload: PTSessionCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF, UserRole.TRAINER])),
):
    """Directly schedule a new personal training session (staff bypass)."""
    member = await db.get(Member, payload.member_id)
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")

    create_data = payload.model_dump()
    raw_pkg_id = create_data.pop("package_id", None)
    if raw_pkg_id:
        pkg = get_pt_package(raw_pkg_id)
        if not pkg:
            raise HTTPException(status_code=404, detail="Selected personal training package does not exist.")
        create_data["package_id"] = pkg.id
        create_data["package_name"] = pkg.name
        create_data["price_php"] = pkg.price_php

    pt = PTSession(**create_data)
    db.add(pt)
    await db.flush()
    await record_audit_log(
        db,
        action="booking.pt.created",
        outcome="SUCCESS",
        actor=current_user,
        target_type="pt_session",
        target_id=pt.id,
        request=request,
        details=f"Scheduled personal training session #{pt.id} for {member.full_name} ({member.member_code}).",
    )
    await db.commit()
    await db.refresh(pt)

    loaded = await _load_pt_session(pt.id, db)
    return _format_pt_session(loaded)


@router.get("", response_model=List[PTSessionResponse])
async def list_pt_sessions(
    trainer_id: Optional[int] = Query(None),
    member_id: Optional[int] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List PT sessions with optional filters (scoped to own bookings for MEMBER role)."""
    stmt = (
        select(PTSession)
        .options(
            selectinload(PTSession.trainer),
            selectinload(PTSession.member),
        )
        .order_by(desc(PTSession.scheduled_at))
        .offset(skip)
        .limit(limit)
    )

    # Check 06 / Check 33: Prevent horizontal privilege escalation by scoping MEMBER queries
    if current_user.role == UserRole.MEMBER:
        mem_res = await db.execute(
            select(Member).where(Member.email == current_user.email.lower().strip())
        )
        own_member = mem_res.scalar_one_or_none()
        if not own_member:
            return []
        stmt = stmt.where(PTSession.member_id == own_member.id)
    elif member_id is not None:
        stmt = stmt.where(PTSession.member_id == member_id)

    if trainer_id is not None:
        stmt = stmt.where(PTSession.trainer_id == trainer_id)
    if status_filter:
        stmt = stmt.where(PTSession.status == status_filter)

    result = await db.execute(stmt)
    sessions = result.scalars().all()
    return [_format_pt_session(s) for s in sessions]


@router.get("/trainer-income", response_model=TrainerIncomeResponse)
async def get_trainer_pt_income(
    trainer_id: Optional[int] = Query(None, ge=1),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    all_time: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF, UserRole.TRAINER])),
):
    """
    Calculate confirmed/paid Personal Training (PT) earnings for a trainer (or all trainers
    when queried by Admin/Staff), synchronized with the active date/month filter.
    """
    if current_user.role == UserRole.TRAINER:
        if trainer_id is not None and trainer_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only view your own PT income.",
            )
        effective_trainer_id: Optional[int] = current_user.id
    else:
        effective_trainer_id = trainer_id

    has_explicit_bounds = any(v is not None for v in (start_date, end_date, year, month))
    if all_time and not has_explicit_bounds:
        s_date: Optional[date] = None
        e_date: Optional[date] = None
        start_dt: Optional[datetime] = None
        end_dt: Optional[datetime] = None
        period_label = "All Time"
    else:
        try:
            resolved = resolve_date_range(
                start_date=start_date,
                end_date=end_date,
                year=year,
                month=month,
                default_current_month=True,
            )
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
        assert resolved is not None
        s_date, e_date, start_dt, end_dt, period_label = resolved

    all_time_stmt = select(func.coalesce(func.sum(PTPayment.paid_amount), 0))
    if effective_trainer_id is not None:
        all_time_stmt = all_time_stmt.where(PTPayment.trainer_id == effective_trainer_id)
    all_time_income = Decimal(await db.scalar(all_time_stmt) or 0).quantize(Decimal("0.01"))

    pay_stmt = (
        select(PTPayment)
        .options(selectinload(PTPayment.member), selectinload(PTPayment.trainer))
        .order_by(PTPayment.paid_at.desc(), PTPayment.id.desc())
    )
    if effective_trainer_id is not None:
        pay_stmt = pay_stmt.where(PTPayment.trainer_id == effective_trainer_id)
    if start_dt is not None and end_dt is not None:
        pay_stmt = pay_stmt.where(PTPayment.paid_at >= start_dt, PTPayment.paid_at < end_dt)

    pay_rows = (await db.execute(pay_stmt)).scalars().all()
    total_income = sum((Decimal(r.paid_amount or 0) for r in pay_rows), Decimal("0.00")).quantize(
        Decimal("0.01")
    )

    pending_stmt = select(func.count(PTSession.id)).where(
        PTSession.status.not_in([PTSessionStatus.CANCELLED, PTSessionStatus.REJECTED]),
        PTSession.payment_status != "paid",
    )
    if effective_trainer_id is not None:
        pending_stmt = pending_stmt.where(PTSession.trainer_id == effective_trainer_id)
    pending_unpaid_count = int((await db.scalar(pending_stmt)) or 0)

    pkg_map: dict[str, dict] = {}
    for row in pay_rows:
        entry = pkg_map.setdefault(
            row.package_id,
            {
                "package_id": row.package_id,
                "package_name": row.package_name_snapshot,
                "bookings_count": 0,
                "revenue": Decimal("0.00"),
            },
        )
        entry["bookings_count"] += 1
        entry["revenue"] += Decimal(row.paid_amount or 0)

    package_breakdown = [
        TrainerPackageIncomeItem(
            package_id=v["package_id"],
            package_name=v["package_name"],
            bookings_count=v["bookings_count"],
            revenue=v["revenue"].quantize(Decimal("0.01")),
        )
        for v in sorted(pkg_map.values(), key=lambda item: item["revenue"], reverse=True)
    ]

    manila_today = get_manila_now().date()
    if s_date is not None and e_date is not None:
        trend_start, trend_end = s_date, e_date
    elif pay_rows:
        paid_dates = [
            (_as_utc(r.paid_at) or datetime.now(timezone.utc)).astimezone(MANILA_TZ).date()
            for r in pay_rows
        ]
        earliest = min(paid_dates)
        month_start = date(manila_today.year, manila_today.month, 1)
        trend_start = min(earliest, month_start)
        trend_end = max(max(paid_dates), manila_today)
    else:
        trend_start = date(manila_today.year, manila_today.month, 1)
        trend_end = manila_today

    buckets = build_date_buckets(trend_start, trend_end)
    bucket_starts = [b[0] for b in buckets]
    bucket_income = [Decimal("0.00") for _ in buckets]
    bucket_counts = [0 for _ in buckets]

    for row in pay_rows:
        p_utc = _as_utc(row.paid_at)
        if p_utc is None:
            continue
        local_date = max(trend_start, min(trend_end, p_utc.astimezone(MANILA_TZ).date()))
        idx = max(0, bisect_right(bucket_starts, local_date) - 1)
        bucket_income[idx] += Decimal(row.paid_amount or 0)
        bucket_counts[idx] += 1

    trend = [
        TrainerIncomeTrendPoint(
            label=lbl,
            start_date=b_s,
            end_date=b_e,
            income=bucket_income[i].quantize(Decimal("0.01")),
            count=bucket_counts[i],
        )
        for i, (b_s, b_e, lbl) in enumerate(buckets)
    ]

    recent_payments = [
        TrainerPTPaymentItem(
            id=r.id,
            pt_session_id=r.pt_session_id,
            member_name=r.member.full_name if r.member else r.payer_name_snapshot,
            member_code=r.member.member_code if r.member else r.member_code_snapshot,
            package_name=r.package_name_snapshot,
            paid_amount=Decimal(r.paid_amount or 0).quantize(Decimal("0.01")),
            payment_method=r.payment_method,
            payment_reference=r.payment_reference,
            paid_at=r.paid_at,
        )
        for r in pay_rows[:15]
    ]

    return TrainerIncomeResponse(
        trainer_id=effective_trainer_id,
        period_label=period_label,
        start_date=s_date,
        end_date=e_date,
        total_income=total_income,
        all_time_income=all_time_income,
        paid_bookings_count=len(pay_rows),
        pending_unpaid_count=pending_unpaid_count,
        package_breakdown=package_breakdown,
        trend=trend,
        recent_payments=recent_payments,
    )


@router.get("/{session_id}", response_model=PTSessionResponse)
async def get_pt_session(
    session_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get a single PT session (verified for ownership when called by MEMBER)."""
    session = await _load_pt_session(session_id, db)
    if not session:
        raise HTTPException(status_code=404, detail="PT session not found.")

    if current_user.role == UserRole.MEMBER:
        if (
            not session.member
            or not session.member.email
            or session.member.email.lower().strip() != current_user.email.lower().strip()
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only view your own PT sessions.",
            )

    return _format_pt_session(session)


@router.patch("/{session_id}", response_model=PTSessionResponse)
async def update_pt_session(
    session_id: int,
    payload: PTSessionUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF, UserRole.TRAINER])),
):
    """Update a PT session (reschedule, complete, cancel, add notes)."""
    session = await _load_pt_session(session_id, db)
    if not session:
        raise HTTPException(status_code=404, detail="PT session not found.")

    if current_user.role == UserRole.TRAINER and session.trainer_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only update your own PT sessions.")

    update_data = payload.model_dump(exclude_unset=True)
    for key, val in update_data.items():
        setattr(session, key, val)

    pt_field_labels = {
        "scheduled_at": "schedule",
        "duration_minutes": "duration",
        "status": "status",
        "notes": "member notes",
        "coach_notes": "coach notes",
        "rejection_reason": "rejection reason",
        "trainer_id": "assigned coach",
        "member_id": "assigned member",
        "package_id": "package",
    }
    changed_fields = [
        pt_field_labels.get(k, k.replace("_", " "))
        for k in sorted(update_data.keys())
    ]
    changes_suffix = f" ({', '.join(changed_fields)})" if changed_fields else ""
    await record_audit_log(
        db,
        action="booking.pt.updated",
        outcome="SUCCESS",
        actor=current_user,
        target_type="pt_session",
        target_id=session.id,
        request=request,
        details=f"Updated {_pt_audit_subject(session)}{changes_suffix}.",
    )
    await db.commit()
    loaded = await _load_pt_session(session_id, db)
    return _format_pt_session(loaded)


@router.delete("/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_pt_session(
    session_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF])),
):
    """Delete a PT session — admin/staff only."""
    session = await db.get(PTSession, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="PT session not found.")
    await db.execute(update(PTPayment).where(PTPayment.pt_session_id == session_id).values(pt_session_id=None))
    await db.delete(session)
    await record_audit_log(
        db,
        action="booking.pt.deleted",
        outcome="SUCCESS",
        actor=current_user,
        target_type="pt_session",
        target_id=session_id,
        request=request,
        details=f"Deleted personal training session #{session_id}.",
    )
    await db.commit()
