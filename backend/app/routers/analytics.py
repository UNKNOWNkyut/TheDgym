import asyncio
import logging
from bisect import bisect_right
from calendar import monthrange
from datetime import date, datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, Query, HTTPException, Request, status
from sqlalchemy import select, func, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.deps import require_roles
from app.core.rate_limit import rate_limit_ai
from app.core.security import ensure_utc as _as_utc
from app.database import get_db
from app.models.user import User, UserRole
from app.models.member import Member, MemberStatus
from app.models.visit import Visit
from app.models.class_session import ClassSession, ClassEnrollment
from app.models.member_membership import MemberMembership, MembershipStatus
from app.models.processed_customer import ProcessedCustomer
from app.models.prediction import Prediction
from app.schemas.analytics import (
    AnalyticsOverviewResponse,
    DailyVisitStat,
    HourlyCheckinStat,
    MonthlyMemberJoinStat,
    RiskTierTrendPoint,
    ClassPopularityStat,
    ChurnOverviewResponse,
    AtRiskMemberItem,
    MemberChurnDetailResponse,
)
from app.services.access_service import live_feed_manager
from app.services.audit import record_audit_log
from app.services.churn_ml import train_baseline_model
from app.services.churn_pipeline import (
    refresh_all_predictions,
    refresh_member_churn_prediction,
)
from app.services.membership_activation import real_member_filter_clause
from app.services.overview_kpis import (
    SHORT_MONTH_NAMES,
    build_date_buckets,
    period_bounds,
    resolve_date_range,
)

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Analytics & Churn"])

_MANILA_TZ = timezone(timedelta(hours=8))


def _to_manila_date(dt: datetime) -> date:
    return _as_utc(dt).astimezone(_MANILA_TZ).date()


def _compute_monthly_member_joins(
    members_rows: List[tuple],
    target_year: int,
) -> List[MonthlyMemberJoinStat]:
    """Compute Jan-Dec sign-ups and cumulative active counts for real members."""
    normalized = [
        (_to_manila_date(joined_at), status_val)
        for _, joined_at, status_val in members_rows
        if joined_at is not None
    ]
    results: List[MonthlyMemberJoinStat] = []
    for month_idx in range(1, 13):
        month_end = date(target_year, month_idx, monthrange(target_year, month_idx)[1])
        joined_count = sum(
            1
            for j_date, _ in normalized
            if j_date.year == target_year and j_date.month == month_idx
        )
        active_count = sum(
            1
            for j_date, status_val in normalized
            if j_date <= month_end and status_val == MemberStatus.ACTIVE
        )
        results.append(
            MonthlyMemberJoinStat(
                month=month_idx,
                label=SHORT_MONTH_NAMES[month_idx - 1],
                joined_count=joined_count,
                active_count=active_count,
            )
        )
    return results


def _compute_risk_tier_trend(
    buckets: List[tuple],
    members_rows: List[tuple],
    visits_by_member: dict[int, List[date]],
    live_prediction_counts: dict[str, int],
    manila_today: date,
) -> List[RiskTierTrendPoint]:
    """Build historical Low/Medium/High churn tier counts anchored to live XGBoost predictions."""
    normalized_members = [
        (member_id, _to_manila_date(joined_at))
        for member_id, joined_at, _ in members_rows
        if joined_at is not None
    ]
    has_live_predictions = sum(live_prediction_counts.values()) > 0
    results: List[RiskTierTrendPoint] = []

    for b_start, b_end, lbl in buckets:
        if b_start > manila_today:
            continue
        eval_date = min(b_end, manila_today)

        # Anchor the bucket containing today to live XGBoost Prediction counts
        if b_start <= manila_today <= b_end and has_live_predictions:
            results.append(
                RiskTierTrendPoint(
                    date=b_start.isoformat(),
                    label=lbl,
                    low_risk=live_prediction_counts.get("LOW", 0),
                    medium_risk=live_prediction_counts.get("MEDIUM", 0),
                    high_risk=live_prediction_counts.get("HIGH", 0),
                )
            )
            continue

        low = 0
        medium = 0
        high = 0
        cutoff_30d = eval_date - timedelta(days=30)

        for member_id, joined_date in normalized_members:
            if joined_date > eval_date:
                continue
            visit_dates = visits_by_member.get(member_id, [])
            idx = bisect_right(visit_dates, eval_date)
            days_since = (
                (eval_date - visit_dates[idx - 1]).days
                if idx > 0
                else (eval_date - joined_date).days
            )
            visits_30 = idx - bisect_right(visit_dates, cutoff_30d)
            tenure = (eval_date - joined_date).days

            if days_since >= 14 or (tenure >= 14 and visits_30 <= 1):
                high += 1
            elif days_since >= 7 or visits_30 <= 3:
                medium += 1
            else:
                low += 1

        results.append(
            RiskTierTrendPoint(
                date=b_start.isoformat(),
                label=lbl,
                low_risk=low,
                medium_risk=medium,
                high_risk=high,
            )
        )

    return results


def _resolve_active_plan_name(memberships: Optional[List[MemberMembership]]) -> Optional[str]:
    """Return the active membership's plan name, falling back to any loaded plan."""
    if not memberships:
        return None
    active = next(
        (m for m in memberships if m.status == MembershipStatus.ACTIVE and m.plan),
        None,
    )
    chosen = active or next((m for m in memberships if m.plan), None)
    return chosen.plan.name if chosen else None


# 1. GYM ATTENDANCE & OPERATIONS ANALYTICS

@router.get(
    "/api/analytics/overview",
    response_model=AnalyticsOverviewResponse,
    summary="Get high-level gym attendance trends and operational metrics",
)
async def get_analytics_overview(
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    all_time: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF, UserRole.TRAINER])),
):
    has_explicit_bounds = any(v is not None for v in (start_date, end_date, year, month))
    manila_today = datetime.now(_MANILA_TZ).date()
    if all_time and not has_explicit_bounds:
        visit_bounds = (
            await db.execute(select(func.min(Visit.checked_in_at), func.max(Visit.checked_in_at)))
        ).one()
        earliest_v, latest_v = visit_bounds
        s_date = (
            _as_utc(earliest_v).astimezone(_MANILA_TZ).date()
            if earliest_v is not None
            else date(manila_today.year, manila_today.month, 1)
        )
        latest_date = (
            _as_utc(latest_v).astimezone(_MANILA_TZ).date() if latest_v is not None else manila_today
        )
        e_date = max(manila_today, latest_date)
        resolved = resolve_date_range(start_date=s_date, end_date=e_date)
        assert resolved is not None
        s_date, e_date, period_start_utc, period_end_utc, _ = resolved
        period_label = "All Time"
        is_all_time_mode = True
    else:
        is_all_time_mode = False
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
        s_date, e_date, period_start_utc, period_end_utc, period_label = resolved

    is_full_single_month = (
        not is_all_time_mode
        and s_date.year == e_date.year
        and s_date.month == e_date.month
        and s_date.day == 1
        and e_date.day == monthrange(s_date.year, s_date.month)[1]
    )
    if is_full_single_month:
        prev_year = s_date.year - 1 if s_date.month == 1 else s_date.year
        prev_month = 12 if s_date.month == 1 else s_date.month - 1
        _, _, prev_start_utc, prev_end_utc = period_bounds(prev_year, prev_month)
    else:
        prev_end_utc = period_start_utc
        prev_start_utc = period_start_utc - (period_end_utc - period_start_utc)

    # 1. Total visits in selected period
    stmt_this_period = select(func.count(Visit.id)).where(
        Visit.checked_in_at >= period_start_utc,
        Visit.checked_in_at < period_end_utc,
    )
    visits_in_period = (await db.execute(stmt_this_period)).scalar() or 0

    # 2. Total visits in preceding comparison window
    if is_all_time_mode:
        attendance_growth = 0.0
    else:
        stmt_prev_period = select(func.count(Visit.id)).where(
            Visit.checked_in_at >= prev_start_utc,
            Visit.checked_in_at < prev_end_utc,
        )
        visits_prev_period = (await db.execute(stmt_prev_period)).scalar() or 0

        if visits_prev_period > 0:
            attendance_growth = round(
                ((visits_in_period - visits_prev_period) / visits_prev_period) * 100, 1
            )
        else:
            attendance_growth = 0.0

    # 3. Active members count
    stmt_active = select(func.count(Member.id)).where(Member.status == MemberStatus.ACTIVE)
    active_members_count = (await db.execute(stmt_active)).scalar() or 0

    # 4. Average dwell minutes from checked-out visits in the period
    stmt_dwell = (
        select(Visit)
        .where(
            Visit.checked_out_at.isnot(None),
            Visit.checked_in_at >= period_start_utc,
            Visit.checked_in_at < period_end_utc,
        )
        .order_by(Visit.checked_in_at.desc())
        .limit(500)
    )
    checked_out_visits = (await db.execute(stmt_dwell)).scalars().all()
    if checked_out_visits:
        dwell_durations = []
        for v in checked_out_visits:
            checked_in_utc = _as_utc(v.checked_in_at)
            checked_out_utc = _as_utc(v.checked_out_at)
            seconds = (checked_out_utc - checked_in_utc).total_seconds()
            if seconds >= 180:
                dwell_durations.append(seconds / 60.0)
        avg_dwell = int(sum(dwell_durations) / len(dwell_durations)) if dwell_durations else 0
    else:
        avg_dwell = 0

    # 5. Hourly check-in distribution (6 AM to 9 PM) + period attendance trend buckets
    period_checkins = (
        await db.execute(
            select(Visit.checked_in_at)
            .where(
                Visit.checked_in_at >= period_start_utc,
                Visit.checked_in_at < period_end_utc,
            )
            .order_by(Visit.checked_in_at.asc())
        )
    ).scalars().all()

    hour_counts = {h: 0 for h in range(6, 22)}
    buckets = build_date_buckets(s_date, e_date)
    bucket_starts = [b[0] for b in buckets]
    bucket_counts = [0 for _ in buckets]

    for v_time in period_checkins:
        local_dt = _as_utc(v_time).astimezone(_MANILA_TZ)
        if 6 <= local_dt.hour <= 21:
            hour_counts[local_dt.hour] += 1
        local_d = max(s_date, min(e_date, local_dt.date()))
        idx = max(0, bisect_right(bucket_starts, local_d) - 1)
        bucket_counts[idx] += 1

    # Format hourly list and compute dynamic peak hour
    hourly_distribution: List[HourlyCheckinStat] = []
    peak_count = 0
    peak_h: Optional[int] = None
    for h in range(6, 22):
        label = f"{h if h <= 12 else h - 12} {'AM' if h < 12 else 'PM'}"
        count = hour_counts[h]
        if count > peak_count:
            peak_count = count
            peak_h = h
        hourly_distribution.append(
            HourlyCheckinStat(hour=h, hour_label=label, count=count)
        )

    peak_hour_str = (
        f"{peak_h if peak_h <= 12 else peak_h - 12}:00 {'AM' if peak_h < 12 else 'PM'}"
        if peak_h is not None
        else "N/A"
    )

    daily_visits = [
        DailyVisitStat(date=b_start.isoformat(), label=lbl, count=bucket_counts[i])
        for i, (b_start, _, lbl) in enumerate(buckets)
    ]

    # 6. Popular classes
    stmt_classes = (
        select(
            ClassSession.name,
            ClassSession.class_type,
            func.count(ClassEnrollment.id).label("enrollments_count"),
        )
        .outerjoin(ClassEnrollment, ClassSession.id == ClassEnrollment.class_session_id)
        .group_by(ClassSession.id)
        .order_by(func.count(ClassEnrollment.id).desc())
        .limit(5)
    )
    class_rows = (await db.execute(stmt_classes)).all()
    popular_classes = [
        ClassPopularityStat(
            name=row[0],
            class_type=(row[1].value if hasattr(row[1], "value") else str(row[1] or "other")).replace("_", " ").title(),
            total_enrollments=row[2],
        )
        for row in class_rows
    ]

    # 7. 12-month real member join stats & 3-line churn risk tier trend
    member_rows = (
        await db.execute(
            select(Member.id, Member.joined_at, Member.status).where(real_member_filter_clause())
        )
    ).all()
    visits_by_member: dict[int, List[date]] = {}
    if member_rows:
        visit_rows = (
            await db.execute(
                select(Visit.member_id, Visit.checked_in_at)
                .where(
                    Visit.member_id.in_(select(Member.id).where(real_member_filter_clause())),
                    Visit.checked_in_at < period_end_utc,
                )
                .order_by(Visit.checked_in_at.asc())
            )
        ).all()
        for m_id, v_time in visit_rows:
            if v_time is not None:
                visits_by_member.setdefault(m_id, []).append(_to_manila_date(v_time))

    live_prediction_counts = dict(
        (
            await db.execute(
                select(Prediction.risk_tier, func.count(Prediction.id)).group_by(Prediction.risk_tier)
            )
        ).all()
    )
    target_year = year if year is not None else e_date.year
    monthly_member_joins = _compute_monthly_member_joins(member_rows, target_year)
    risk_tier_trend = _compute_risk_tier_trend(
        buckets,
        member_rows,
        visits_by_member,
        live_prediction_counts,
        manila_today,
    )

    return AnalyticsOverviewResponse(
        total_visits_this_month=visits_in_period,
        attendance_growth_pct=attendance_growth,
        active_members_count=active_members_count,
        average_dwell_minutes=avg_dwell,
        peak_hour=peak_hour_str,
        period_start_date=s_date.isoformat(),
        period_end_date=e_date.isoformat(),
        period_label=period_label,
        hourly_distribution=hourly_distribution,
        daily_visits=daily_visits,
        monthly_member_joins=monthly_member_joins,
        risk_tier_trend=risk_tier_trend,
        popular_classes=popular_classes,
    )


# 2. CHURN PREDICTION & RETENTION OVERVIEW

@router.get(
    "/api/churn/overview",
    response_model=ChurnOverviewResponse,
    summary="Get aggregated churn risk distributions and overall retention rate",
)
async def get_churn_overview(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF, UserRole.TRAINER])),
):
    # Total evaluated predictions
    stmt = select(Prediction.risk_tier, func.count(Prediction.id)).group_by(Prediction.risk_tier)
    counts = dict((await db.execute(stmt)).all())

    high_risk = counts.get("HIGH", 0)
    med_risk = counts.get("MEDIUM", 0)
    low_risk = counts.get("LOW", 0)
    total = high_risk + med_risk + low_risk

    if total > 0:
        retention_rate = round(((low_risk + med_risk * 0.5) / total) * 100, 1)
    else:
        retention_rate = 0.0

    return ChurnOverviewResponse(
        total_members_assessed=total,
        high_risk_count=high_risk,
        medium_risk_count=med_risk,
        low_risk_count=low_risk,
        overall_retention_rate_pct=retention_rate,
    )


# 3. AT-RISK MEMBERS ROSTER TABLE

@router.get(
    "/api/churn/members",
    response_model=List[AtRiskMemberItem],
    summary="Query members with churn probabilities and contributing factors",
)
async def list_churn_members(
    risk_tier: Optional[str] = Query(None, description="Filter: HIGH, MEDIUM, LOW"),
    search: Optional[str] = Query(None, description="Search name, email, or code"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF, UserRole.TRAINER])),
):
    is_trainer = current_user.role == UserRole.TRAINER
    query = (
        select(Prediction, Member, ProcessedCustomer)
        .join(Member, Prediction.customer_id == Member.id)
        .outerjoin(ProcessedCustomer, Prediction.customer_id == ProcessedCustomer.customer_id)
        .options(selectinload(Member.memberships).selectinload(MemberMembership.plan))
    )

    if risk_tier and risk_tier.upper() in ["HIGH", "MEDIUM", "LOW"]:
        query = query.where(Prediction.risk_tier == risk_tier.upper())

    if search:
        s = f"%{search}%"
        search_filters = [
            Member.first_name.ilike(s),
            Member.last_name.ilike(s),
            Member.member_code.ilike(s),
        ]
        if not is_trainer:
            search_filters.append(Member.email.ilike(s))
        query = query.where(or_(*search_filters))

    # Sort primarily by churn probability descending (most at-risk first)
    query = query.order_by(Prediction.churn_probability.desc()).offset(skip).limit(limit)
    rows = (await db.execute(query)).all()

    results: List[AtRiskMemberItem] = []
    for pred, mem, proc in rows:
        factors = []
        if pred.top_risk_factor_1:
            factors.append(pred.top_risk_factor_1)
        if pred.top_risk_factor_2:
            factors.append(pred.top_risk_factor_2)
        if pred.top_risk_factor_3:
            factors.append(pred.top_risk_factor_3)

        # Resolve active plan name
        active_plan = _resolve_active_plan_name(mem.memberships)

        days_rec = (proc.days_since_last_checkin or 0) if proc else 0
        freq = float(proc.visit_frequency_weekly or 0.0) if proc else 0.0

        results.append(
            AtRiskMemberItem(
                member_id=mem.id,
                member_code=mem.member_code,
                full_name=mem.full_name,
                email=None if is_trainer else mem.email,
                phone=None if is_trainer else mem.phone,
                active_plan_name=active_plan,
                days_since_last_checkin=days_rec,
                visit_frequency_weekly=freq,
                churn_probability=pred.churn_probability,
                risk_tier=pred.risk_tier,
                top_risk_factors=factors,
                predicted_at=pred.predicted_at,
            )
        )

    return results


# 4. SINGLE MEMBER CHURN DIAGNOSIS

@router.get(
    "/api/churn/member/{member_id}",
    response_model=MemberChurnDetailResponse,
    summary="Get individual member churn breakdown and feature metrics",
)
async def get_member_churn_detail(
    member_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF, UserRole.TRAINER])),
):
    is_trainer = current_user.role == UserRole.TRAINER
    stmt = (
        select(Prediction, Member, ProcessedCustomer)
        .join(Member, Prediction.customer_id == Member.id)
        .outerjoin(ProcessedCustomer, Prediction.customer_id == ProcessedCustomer.customer_id)
        .where(Member.id == member_id)
    )
    row = (await db.execute(stmt)).first()
    if not row:
        # If not evaluated, calculate on the fly
        pred = await refresh_member_churn_prediction(db, member_id)
        if not pred:
            raise HTTPException(status_code=404, detail="Member not found")
        row = (await db.execute(stmt)).first()
        if not row:
            raise HTTPException(status_code=404, detail="Member not found")

    pred, mem, proc = row
    factors = [f for f in [pred.top_risk_factor_1, pred.top_risk_factor_2, pred.top_risk_factor_3] if f]

    features_dict = {
        "visit_frequency_weekly": float(proc.visit_frequency_weekly or 0.0) if proc else 0.0,
        "days_since_last_checkin": (proc.days_since_last_checkin or 0) if proc else 0,
        "total_visits_30d": (proc.total_visits_30d or 0) if proc else 0,
        "total_class_bookings": (proc.total_class_bookings or 0) if proc else 0,
        "total_pt_sessions": (proc.total_pt_sessions or 0) if proc else 0,
        "membership_tenure_days": (proc.membership_tenure_days or 0) if proc else 0,
        "total_revenue_lifetime": None if is_trainer else (float(proc.total_revenue_lifetime or 0.0) if proc else 0.0),
        "recent_activity_score": float(proc.recent_activity_score or 0.0) if proc else 0.0,
    }

    return MemberChurnDetailResponse(
        member_id=mem.id,
        member_code=mem.member_code,
        full_name=mem.full_name,
        email=None if is_trainer else mem.email,
        phone=None if is_trainer else mem.phone,
        status=mem.status.value if hasattr(mem.status, "value") else str(mem.status),
        churn_probability=pred.churn_probability,
        risk_tier=pred.risk_tier,
        top_risk_factors=factors,
        features=features_dict,
        predicted_at=pred.predicted_at,
    )


# 5. RETRAIN & REFRESH PIPELINE

@router.post(
    "/api/churn/retrain",
    summary="Retrain XGBoost churn model and recalculate all member risk scores",
    dependencies=[Depends(rate_limit_ai)],
)
async def retrain_churn_pipeline(
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN])),
):
    train_stats = await asyncio.to_thread(train_baseline_model, save=True)
    count = await refresh_all_predictions(db)
    member_noun = "member" if count == 1 else "members"
    await record_audit_log(
        db,
        action="CHURN_MODEL_RETRAINED",
        outcome="SUCCESS",
        actor=current_user,
        target_type="ml_model",
        request=request,
        details=f"Retrained the member retention prediction model and refreshed churn risk scores for {count} {member_noun}.",
    )
    await db.commit()
    try:
        await live_feed_manager.broadcast_event(
            "churn_updated",
            {"updated_count": count, "model_accuracy": train_stats.get("accuracy")},
        )
    except Exception as exc:
        logger.warning("Non-fatal WS broadcast error after churn retrain: %s", exc)
    return {
        "status": "success",
        "message": f"XGBoost model retrained successfully and {count} member predictions updated.",
        "model_accuracy": train_stats.get("accuracy"),
        "total_members_updated": count,
    }
