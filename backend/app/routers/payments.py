"""
Online Payment Gateway Router powered by Xendit (https://xendit.co).
Supports automated online membership payments via GCash, Maya, QR Ph, & Cards,
with real-time webhook callback processing and instant portal membership activation.
"""
import hmac
import logging
import re
import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Any, Dict, Optional
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.constants.pt_packages import OFFICIAL_PT_PACKAGES, get_pt_package
from app.core.deps import get_current_user, require_roles
from app.core.rate_limit import require_rate_limit
from app.database import get_db
from app.models.member import Member, MemberStatus
from app.models.member_membership import MemberMembership, MembershipStatus, PaymentMethod
from app.models.membership_plan import MembershipPlan
from app.models.notification import Notification
from app.models.pt_payment import PTPayment
from app.models.pt_session import PTSession, PTSessionStatus
from app.models.user import User, UserRole
from app.init_members import generate_member_code
from app.routers.pt_sessions import _require_active_member_for_pt
from app.services.access_service import live_feed_manager
from app.services.audit import format_php, record_audit_log
from app.services.membership_activation import (
    activate_member_and_notify_on_payment,
    broadcast_admin_member_notification,
    has_other_active_membership,
)
from app.services.pagination import read_page_cache
from app.services.visit_sweeper import to_ph_time
from app.services.xendit_service import (
    create_xendit_invoice,
    get_xendit_invoice,
    get_xendit_invoice_by_external_id,
    get_xendit_secret_key,
    get_xendit_webhook_token,
    map_xendit_payment_method,
)

logger = logging.getLogger("dgym.payments")

router = APIRouter(prefix="/api/payments", tags=["Online Payments & Checkout"])
rate_limit_checkout = require_rate_limit("payment_checkout", max_requests=10, window_seconds=60, persistent=True)
rate_limit_webhook = require_rate_limit("payment_webhook", max_requests=60, window_seconds=60, persistent=True)


class CreateCheckoutRequest(BaseModel):
    plan_id: Optional[int] = Field(None, description="Target Membership Plan ID")
    plan_slug: Optional[str] = Field(None, description="Target Membership Plan Slug (e.g. 'monthly')")
    success_url: Optional[str] = Field(None, description="Custom success redirect URL")
    failure_url: Optional[str] = Field(None, description="Custom failure redirect URL")


class CreatePTCheckoutRequest(BaseModel):
    pt_session_id: Optional[int] = Field(None, ge=1, description="Existing unpaid/failed PT session ID to pay")
    trainer_id: Optional[int] = Field(None, ge=1, description="Assigned Trainer user ID")
    package_id: Optional[str] = Field(None, max_length=64, description="Official PT package slug")
    scheduled_at: Optional[datetime] = Field(None, description="Requested session date/time")
    duration_minutes: Optional[int] = Field(None, ge=15, le=240)
    notes: Optional[str] = Field(None, max_length=1000)
    success_url: Optional[str] = Field(None)
    failure_url: Optional[str] = Field(None)


_EXTERNAL_ID_RE = re.compile(r"^DGM-(\d+)-(\d+)-(\d+)$")
_PT_EXTERNAL_ID_RE = re.compile(r"^DGMPT-(\d+)-(\d+)-(\d+)-(\d+)$")
_INVOICE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{4,128}$")


def _allowed_origin_pairs() -> set[tuple[str, str]]:
    pairs: set[tuple[str, str]] = set()
    for raw in settings.CORS_ORIGINS:
        parsed = urlparse(raw)
        if parsed.scheme and parsed.netloc:
            pairs.add((parsed.scheme.lower(), parsed.netloc.lower()))
    return pairs


def _resolve_redirect_url(
    custom_url: Optional[str],
    origin_header: Optional[str],
    default_path: str,
) -> str:
    allowed = _allowed_origin_pairs()
    fallback_origin = settings.CORS_ORIGINS[0].rstrip("/") if settings.CORS_ORIGINS else "http://localhost:5173"

    base_origin = fallback_origin
    if origin_header:
        parsed_origin = urlparse(origin_header)
        if (parsed_origin.scheme.lower(), parsed_origin.netloc.lower()) in allowed:
            base_origin = f"{parsed_origin.scheme.lower()}://{parsed_origin.netloc}"

    if not custom_url:
        return f"{base_origin}{default_path}"

    cleaned = custom_url.strip()
    if cleaned.startswith("/") and not cleaned.startswith("//"):
        return f"{base_origin}{cleaned}"

    parsed_custom = urlparse(cleaned)
    if (
        parsed_custom.scheme.lower() in ("http", "https")
        and (parsed_custom.scheme.lower(), parsed_custom.netloc.lower()) in allowed
    ):
        return cleaned

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Untrusted redirect URL origin.",
    )


def _parse_paid_amount(raw_amount: Any) -> Decimal:
    if raw_amount is None or isinstance(raw_amount, bool) or not str(raw_amount).strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Payment amount is missing from invoice payload.",
        )
    try:
        return Decimal(str(raw_amount))
    except InvalidOperation as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid payment amount format.",
        ) from exc


async def _activate_membership_from_xendit(
    db: AsyncSession,
    *,
    member: Member,
    plan: MembershipPlan,
    paid_amount: Decimal,
    mapped_pm: PaymentMethod,
    payment_ref: str,
    notes: str,
    action_code: str = "payment.webhook.paid",
    actor: Optional[User] = None,
    actor_email: Optional[str] = "xendit_webhook",
    actor_role: Optional[str] = "system",
    request: Optional[Request] = None,
) -> tuple[MemberMembership, bool]:
    """
    Idempotently record and activate a paid Xendit membership within one atomic transaction.
    Returns `(membership, already_processed)`.
    """
    stmt_dup = select(MemberMembership).where(MemberMembership.payment_reference == payment_ref)
    existing_ms = (await db.execute(stmt_dup)).scalar_one_or_none()
    if existing_ms:
        return existing_ms, True

    expected_price = Decimal(str(plan.price_php))
    if paid_amount < expected_price:
        logger.warning(
            "Rejected underpaid Xendit invoice ref=%s: paid=%s expected=%s",
            payment_ref,
            paid_amount,
            expected_price,
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Paid amount ({paid_amount}) is below plan price ({expected_price}).",
        )

    now = datetime.now(timezone.utc)
    new_ms = MemberMembership(
        member_id=member.id,
        plan_id=plan.id,
        start_date=now,
        end_date=now + timedelta(days=plan.duration_days),
        status=MembershipStatus.ACTIVE,
        paid_amount=paid_amount,
        payment_method=mapped_pm,
        payment_reference=payment_ref,
        notes=notes,
    )
    db.add(new_ms)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        existing_ms = (await db.execute(stmt_dup)).scalar_one_or_none()
        if existing_ms:
            return existing_ms, True
        raise

    had_active_before = await has_other_active_membership(
        db,
        member_id=member.id,
        exclude_membership_id=new_ms.id,
    )
    notify_admin = await activate_member_and_notify_on_payment(
        db,
        membership=new_ms,
        member=member,
        plan=plan,
        paid_amount=paid_amount,
        payment_method=mapped_pm,
        is_new_member_activation=(not had_active_before),
    )
    await record_audit_log(
        db,
        action=action_code,
        outcome="SUCCESS",
        actor=actor,
        actor_email=actor_email if actor is None else None,
        actor_role=actor_role if actor is None else None,
        target_type="membership",
        target_id=str(new_ms.id),
        request=request,
        details=(
            f"Activated the {plan.name} plan for {member.full_name} ({member.member_code}) "
            f"after confirming a {format_php(paid_amount)} payment (Reference: {payment_ref})."
        ),
    )
    await db.commit()
    await db.refresh(new_ms)

    if notify_admin:
        try:
            await broadcast_admin_member_notification(member)
        except Exception as exc:
            logger.warning("Non-fatal WS admin broadcast error after payment: %s", exc)

    return new_ms, False


async def _confirm_pt_payment_from_xendit(
    db: AsyncSession,
    *,
    pt_session: Optional[PTSession],
    member: Member,
    fallback_trainer_id: Optional[int],
    paid_amount: Decimal,
    mapped_pm: PaymentMethod,
    payment_ref: str,
    notes: str,
    action_code: str = "pt_payment.webhook.paid",
    actor: Optional[User] = None,
    actor_email: Optional[str] = "xendit_webhook",
    actor_role: Optional[str] = "system",
    request: Optional[Request] = None,
) -> tuple[PTPayment, bool]:
    """
    Idempotently record a paid Xendit PT package transaction, mark the PT session as paid,
    and notify the assigned Trainer within one atomic transaction.
    """
    stmt_dup = select(PTPayment).where(PTPayment.payment_reference == payment_ref)
    existing_pay = (await db.execute(stmt_dup)).scalar_one_or_none()
    if existing_pay:
        if pt_session and pt_session.payment_status != "paid":
            pt_session.payment_status = "paid"
            pt_session.payment_reference = payment_ref
            await db.commit()
        return existing_pay, True

    pkg = get_pt_package(pt_session.package_id if pt_session else None) or OFFICIAL_PT_PACKAGES[0]
    expected_price = (
        Decimal(str(pt_session.price_php))
        if (pt_session and pt_session.price_php is not None)
        else pkg.price_php
    )
    if paid_amount < expected_price:
        logger.warning(
            "Rejected underpaid Xendit PT invoice ref=%s: paid=%s expected=%s",
            payment_ref,
            paid_amount,
            expected_price,
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Paid amount ({paid_amount}) is below PT package price ({expected_price}).",
        )

    resolved_trainer_id = (pt_session.trainer_id if pt_session else None) or fallback_trainer_id
    trainer_user = await db.get(User, resolved_trainer_id) if resolved_trainer_id else None
    trainer_name = trainer_user.full_name if trainer_user else None
    pkg_id = (pt_session.package_id if (pt_session and pt_session.package_id) else pkg.id)
    pkg_name = (pt_session.package_name if (pt_session and pt_session.package_name) else pkg.name)

    new_pay = PTPayment(
        pt_session_id=pt_session.id if pt_session else None,
        member_id=member.id,
        trainer_id=resolved_trainer_id,
        payer_name_snapshot=member.full_name,
        member_code_snapshot=member.member_code,
        trainer_name_snapshot=trainer_name,
        package_id=pkg_id,
        package_name_snapshot=pkg_name,
        paid_amount=paid_amount,
        payment_method=mapped_pm.value,
        payment_reference=payment_ref,
        notes=notes,
    )
    db.add(new_pay)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        existing_pay = (await db.execute(stmt_dup)).scalar_one_or_none()
        if existing_pay:
            return existing_pay, True
        raise

    if pt_session is not None:
        pt_session.payment_status = "paid"
        pt_session.payment_reference = payment_ref
        if pt_session.price_php is None:
            pt_session.price_php = expected_price
        if not pt_session.package_id:
            pt_session.package_id = pkg_id
        if not pt_session.package_name:
            pt_session.package_name = pkg_name

    if resolved_trainer_id:
        db.add(
            Notification(
                user_id=resolved_trainer_id,
                member_id=member.id,
                title="PT Session Payment Confirmed",
                message=(
                    f"{member.full_name} completed online payment "
                    f"(₱{paid_amount:,.2f}) for {pkg_name}."
                ),
                type="pt_booking",
                action_text="View PT Dashboard",
                action_url="/dashboard",
                is_read=False,
            )
        )

    await record_audit_log(
        db,
        action=action_code,
        outcome="SUCCESS",
        actor=actor,
        actor_email=actor_email if actor is None else None,
        actor_role=actor_role if actor is None else None,
        target_type="pt_payment",
        target_id=str(new_pay.id),
        request=request,
        details=(
            f"Confirmed personal training payment of {format_php(paid_amount)} for "
            f"{member.full_name} ({member.member_code}) covering {pkg_name} (Reference: {payment_ref})."
        ),
    )
    await db.commit()
    await db.refresh(new_pay)
    read_page_cache.invalidate_prefix("members:")

    if resolved_trainer_id:
        try:
            await live_feed_manager.broadcast_event(
                "pt_payment_confirmed",
                {
                    "user_id": resolved_trainer_id,
                    "pt_session_id": pt_session.id if pt_session else None,
                    "pt_payment_id": new_pay.id,
                },
            )
        except Exception as exc:
            logger.warning("Non-fatal WS broadcast error after PT payment: %s", exc)

    return new_pay, False


# 1. CREATE CHECKOUT SESSION

@router.post(
    "/create-checkout",
    summary="Create a secure Xendit hosted checkout invoice for a membership plan",
    dependencies=[Depends(rate_limit_checkout)],
)
async def create_checkout_session(
    payload: CreateCheckoutRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Initializes a Xendit checkout invoice for GCash, Maya, QR Ph, or Card payment.
    Returns the hosted invoice_url where the customer can pay.
    """
    if not get_xendit_secret_key():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Xendit payment gateway is not configured on this server.",
        )

    # 1. Find the target plan
    if payload.plan_id:
        stmt_plan = select(MembershipPlan).where(MembershipPlan.id == payload.plan_id)
    elif payload.plan_slug:
        stmt_plan = select(MembershipPlan).where(MembershipPlan.slug == payload.plan_slug.lower().strip())
    else:
        raise HTTPException(status_code=400, detail="Either plan_id or plan_slug must be provided.")

    plan = (await db.execute(stmt_plan)).scalar_one_or_none()
    if not plan or not plan.is_active:
        raise HTTPException(status_code=404, detail="Selected membership plan is inactive or does not exist.")

    # 2. Find or associate the member record
    stmt_mem = select(Member).where(Member.email == current_user.email.lower().strip())
    member = (await db.execute(stmt_mem)).scalar_one_or_none()
    if not member:
        # Create minimal member profile if one doesn't exist yet for this registered user
        names = current_user.full_name.split(" ", 1)
        first_name = names[0] if names else "Member"
        last_name = names[1] if len(names) > 1 else "DGym"
        member_code = await generate_member_code(db)
        member = Member(
            member_code=member_code,
            first_name=first_name,
            last_name=last_name,
            email=current_user.email.lower().strip(),
            phone=current_user.phone or "",
            status=MemberStatus.INACTIVE,
            is_active=True,
            address="Rosario, Batangas",
        )
        db.add(member)
        await db.commit()
        await db.refresh(member)

    # 3. Generate structured external_id: DGM-{member_id}-{plan_id}-{timestamp}
    ts = int(time.time())
    external_id = f"DGM-{member.id}-{plan.id}-{ts}"

    # Determine allowlisted redirect URLs
    origin_header = request.headers.get("origin")
    success_redirect = _resolve_redirect_url(
        payload.success_url,
        origin_header,
        f"/payment?status=success&external_id={external_id}",
    )
    failure_redirect = _resolve_redirect_url(
        payload.failure_url,
        origin_header,
        "/payment?status=failed",
    )

    # 4. Call Xendit API
    inv_res = await create_xendit_invoice(
        external_id=external_id,
        amount=float(plan.price_php),
        description=f"The DGym Rosario — {plan.name} ({plan.duration_days} Days)",
        payer_email=current_user.email,
        customer_name=current_user.full_name,
        customer_phone=member.phone or current_user.phone,
        success_redirect_url=success_redirect,
        failure_redirect_url=failure_redirect,
        metadata={
            "member_id": member.id,
            "plan_id": plan.id,
            "user_id": current_user.id,
            "plan_slug": plan.slug,
        },
    )

    if inv_res.get("status") != "success":
        logger.error("Xendit checkout invoice creation failed: %s", inv_res.get("message"))
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to initialize payment checkout at the moment. Please try again shortly.",
        )

    invoice_suffix = f" (Invoice #{inv_res.get('invoice_id')})" if inv_res.get("invoice_id") else ""
    await record_audit_log(
        db,
        action="ONLINE_CHECKOUT_CREATED",
        outcome="SUCCESS",
        actor=current_user,
        target_type="plan",
        target_id=plan.id,
        request=request,
        details=f"Created an online payment checkout for the {plan.name} plan ({format_php(plan.price_php)}){invoice_suffix}.",
    )
    await db.commit()

    return {
        "status": "success",
        "invoice_id": inv_res.get("invoice_id"),
        "invoice_url": inv_res.get("invoice_url"),
        "external_id": external_id,
        "amount": inv_res.get("amount"),
        "plan_name": plan.name,
        "plan_price": float(plan.price_php),
    }


@router.post(
    "/create-pt-checkout",
    summary="Create a secure Xendit hosted checkout invoice for a Personal Training session/package",
    dependencies=[Depends(rate_limit_checkout)],
)
async def create_pt_checkout_session(
    payload: CreatePTCheckoutRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Books a Personal Training session (or resumes an existing unpaid/failed PT booking)
    and initializes a server-priced Xendit checkout invoice.
    """
    if not get_xendit_secret_key():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Xendit payment gateway is not configured on this server.",
        )

    member = await _require_active_member_for_pt(current_user, db)

    if payload.pt_session_id is not None:
        stmt_pt = (
            select(PTSession)
            .where(PTSession.id == payload.pt_session_id)
            .options(selectinload(PTSession.trainer))
        )
        pt_session = (await db.execute(stmt_pt)).scalar_one_or_none()
        if not pt_session:
            raise HTTPException(status_code=404, detail="PT session booking not found.")
        if pt_session.member_id != member.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to pay for another member's PT booking.",
            )
        if pt_session.payment_status == "paid":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This PT session booking has already been paid.",
            )
        if pt_session.status in (
            PTSessionStatus.CANCELLED,
            PTSessionStatus.REJECTED,
            PTSessionStatus.COMPLETED,
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot pay for a {pt_session.status.value} PT session.",
            )

        target_pkg_id = payload.package_id or pt_session.package_id
        pkg = get_pt_package(target_pkg_id) if target_pkg_id else OFFICIAL_PT_PACKAGES[0]
        if not pkg:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected personal training package does not exist.",
            )
        trainer = pt_session.trainer or (
            await db.get(User, pt_session.trainer_id) if pt_session.trainer_id else None
        )
        if not trainer or not trainer.is_active:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Assigned fitness instructor is unavailable.",
            )
        pt_session.package_id = pkg.id
        pt_session.package_name = pkg.name
        pt_session.price_php = pkg.price_php
    else:
        if not payload.trainer_id or not payload.package_id or not payload.scheduled_at:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="trainer_id, package_id, and scheduled_at are required to book PT checkout.",
            )
        pkg = get_pt_package(payload.package_id)
        if not pkg:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected personal training package does not exist.",
            )
        trainer = await db.get(User, payload.trainer_id)
        if not trainer or not trainer.is_active or trainer.role not in (UserRole.TRAINER, UserRole.ADMIN):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Fitness instructor not found or unavailable.",
            )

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

        pkg_prefix = f"[PT Session — {pkg.name}]"
        raw_notes = (payload.notes or "").strip()
        combined_notes = (
            raw_notes
            if raw_notes.startswith("[PT Session")
            else f"{pkg_prefix} {raw_notes}".strip()
        )[:1000]

        pt_session = PTSession(
            trainer_id=trainer.id,
            member_id=member.id,
            package_id=pkg.id,
            package_name=pkg.name,
            price_php=pkg.price_php,
            payment_status="pending",
            scheduled_at=payload.scheduled_at,
            duration_minutes=payload.duration_minutes or pkg.duration_minutes,
            status=PTSessionStatus.PENDING,
            notes=combined_notes,
        )
        db.add(pt_session)
        await db.flush()

        ph_dt = to_ph_time(sched_utc)
        when_label = f"{ph_dt.strftime('%b')} {ph_dt.day}, {ph_dt.strftime('%I:%M %p').lstrip('0')}"
        db.add(
            Notification(
                user_id=trainer.id,
                member_id=member.id,
                title="New PT Session Request",
                message=f"{member.full_name} booked {pkg.name} on {when_label} (Xendit checkout initiated).",
                type="pt_booking",
                action_text="Review Request",
                action_url="/manage/pt-sessions",
                is_read=False,
            )
        )

    ts = int(time.time())
    external_id = f"DGMPT-{pt_session.id}-{member.id}-{trainer.id}-{ts}"

    origin_header = request.headers.get("origin")
    success_redirect = _resolve_redirect_url(
        payload.success_url,
        origin_header,
        f"/payment?type=pt&status=success&external_id={external_id}&pt_session_id={pt_session.id}",
    )
    failure_redirect = _resolve_redirect_url(
        payload.failure_url,
        origin_header,
        f"/payment?type=pt&status=failed&pt_session_id={pt_session.id}",
    )

    inv_res = await create_xendit_invoice(
        external_id=external_id,
        amount=float(pkg.price_php),
        description=f"The DGym Rosario — {pkg.name} with {trainer.full_name}",
        payer_email=current_user.email,
        customer_name=current_user.full_name,
        customer_phone=member.phone or current_user.phone,
        success_redirect_url=success_redirect,
        failure_redirect_url=failure_redirect,
        metadata={
            "type": "pt_session",
            "pt_session_id": pt_session.id,
            "member_id": member.id,
            "trainer_id": trainer.id,
            "package_id": pkg.id,
            "amount": float(pkg.price_php),
            "user_id": current_user.id,
        },
    )

    if inv_res.get("status") != "success":
        logger.error("Xendit PT checkout invoice creation failed: %s", inv_res.get("message"))
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to initialize PT payment checkout at the moment. Please try again shortly.",
        )

    pt_session.payment_status = "pending"
    pt_session.xendit_invoice_id = str(inv_res.get("invoice_id") or "")
    pt_session.xendit_invoice_url = str(inv_res.get("invoice_url") or "")

    pt_invoice_suffix = f" (Invoice #{inv_res.get('invoice_id')})" if inv_res.get("invoice_id") else ""
    await record_audit_log(
        db,
        action="PT_ONLINE_CHECKOUT_CREATED",
        outcome="SUCCESS",
        actor=current_user,
        target_type="pt_session",
        target_id=str(pt_session.id),
        request=request,
        details=(
            f"Created an online payment checkout for the {pkg.name} personal training package "
            f"with Coach {trainer.full_name} ({format_php(pkg.price_php)}){pt_invoice_suffix}."
        ),
    )
    await db.commit()

    return {
        "status": "success",
        "payment_type": "pt_session",
        "pt_session_id": pt_session.id,
        "invoice_id": inv_res.get("invoice_id"),
        "invoice_url": inv_res.get("invoice_url"),
        "external_id": external_id,
        "amount": inv_res.get("amount"),
        "package_id": pkg.id,
        "plan_name": pkg.name,
        "plan_price": float(pkg.price_php),
        "trainer_id": trainer.id,
        "trainer_name": trainer.full_name,
    }


# 2. XENDIT WEBHOOK HANDLER

@router.post(
    "/webhook/xendit",
    summary="Asynchronous webhook receiver for Xendit payment events",
    dependencies=[Depends(rate_limit_webhook)],
)
async def xendit_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
    x_callback_token: Optional[str] = Header(None),
):
    """
    Receives automated invoice notifications from Xendit.
    When an invoice status is 'PAID', activates the membership and sends an in-app admin notification.
    """
    # 1. Fail-closed callback token verification
    configured_token = get_xendit_webhook_token()
    if configured_token:
        if not x_callback_token or not hmac.compare_digest(x_callback_token, configured_token):
            logger.warning("Xendit webhook rejected: invalid callback token.")
            await record_audit_log(
                db,
                action="payment.webhook.rejected",
                outcome="DENIED",
                actor_email="xendit_webhook",
                actor_role="system",
                target_type="payment_webhook",
                request=request,
                details="Rejected an incoming payment notification because the security verification token was invalid.",
                commit=True,
            )
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid callback token.")
    elif settings.ENVIRONMENT != "development":
        logger.error("Xendit webhook rejected: XENDIT_WEBHOOK_VERIFICATION_TOKEN is not configured.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Webhook verification token is not configured.",
        )

    try:
        data = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload.")

    logger.info("Xendit webhook received: status=%s external_id=%s", data.get("status"), data.get("external_id"))

    # Only process PAID invoices (plus failed/expired status sync for PT invoices when signed)
    inv_status = str(data.get("status", "")).upper()
    external_id = str(data.get("external_id", "") or "")
    pt_match = _PT_EXTERNAL_ID_RE.match(external_id)

    if inv_status != "PAID":
        if inv_status in ("EXPIRED", "FAILED") and configured_token and pt_match:
            pt_session_id = int(pt_match.group(1))
            pt_sess = await db.get(PTSession, pt_session_id)
            if pt_sess and pt_sess.payment_status != "paid":
                pt_sess.payment_status = "failed"
                await db.commit()
                return {"status": "updated_failed", "pt_session_id": pt_session_id}
        return {"status": "ignored", "reason": f"Invoice status is {inv_status}"}

    if not configured_token:
        logger.error("Rejected PAID Xendit webhook: XENDIT_WEBHOOK_VERIFICATION_TOKEN is unset.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Webhook verification token must be configured to process PAID invoices.",
        )

    if pt_match:
        pt_session_id = int(pt_match.group(1))
        member_id = int(pt_match.group(2))
        trainer_id = int(pt_match.group(3))

        member = await db.get(Member, member_id)
        pt_session = await db.get(PTSession, pt_session_id)
        if not member:
            logger.error("Member #%s not found in Xendit PT webhook.", member_id)
            return {"status": "error", "reason": "entity_not_found"}

        raw_channel = data.get("payment_channel") or data.get("payment_method") or "ONLINE"
        mapped_pm = map_xendit_payment_method(raw_channel)
        raw_amount = data.get("paid_amount") if data.get("paid_amount") is not None else data.get("amount")
        paid_amount = _parse_paid_amount(raw_amount)
        payment_ref = f"XND-{data.get('id') or external_id}"

        pt_pay, already_processed = await _confirm_pt_payment_from_xendit(
            db,
            pt_session=pt_session,
            member=member,
            fallback_trainer_id=trainer_id,
            paid_amount=paid_amount,
            mapped_pm=mapped_pm,
            payment_ref=payment_ref,
            notes=f"Paid online via Xendit ({raw_channel}). Invoice ID: {data.get('id')}",
            action_code="pt_payment.webhook.paid",
            actor_email="xendit_webhook",
            actor_role="system",
            request=request,
        )
        if already_processed:
            return {
                "status": "already_processed",
                "pt_payment_id": pt_pay.id,
                "pt_session_id": pt_pay.pt_session_id,
            }
        return {
            "status": "success",
            "pt_payment_id": pt_pay.id,
            "pt_session_id": pt_pay.pt_session_id,
            "member_name": member.full_name,
            "package_name": pt_pay.package_name_snapshot,
            "payment_method": mapped_pm.value,
        }

    match = _EXTERNAL_ID_RE.match(external_id)
    if not match:
        logger.warning("Unrecognized external_id format in Xendit webhook: %s", external_id)
        return {"status": "ignored", "reason": "unrecognized_external_id"}

    member_id = int(match.group(1))
    plan_id = int(match.group(2))

    # Check member & plan
    member = await db.get(Member, member_id)
    plan = await db.get(MembershipPlan, plan_id)
    if not member or not plan:
        logger.error("Member #%s or Plan #%s not found in Xendit webhook.", member_id, plan_id)
        return {"status": "error", "reason": "entity_not_found"}

    raw_channel = data.get("payment_channel") or data.get("payment_method") or "ONLINE"
    mapped_pm = map_xendit_payment_method(raw_channel)
    raw_amount = data.get("paid_amount") if data.get("paid_amount") is not None else data.get("amount")
    paid_amount = _parse_paid_amount(raw_amount)
    payment_ref = f"XND-{data.get('id') or external_id}"

    membership, already_processed = await _activate_membership_from_xendit(
        db,
        member=member,
        plan=plan,
        paid_amount=paid_amount,
        mapped_pm=mapped_pm,
        payment_ref=payment_ref,
        notes=f"Paid online via Xendit ({raw_channel}). Invoice ID: {data.get('id')}",
        action_code="payment.webhook.paid",
        actor_email="xendit_webhook",
        actor_role="system",
        request=request,
    )
    if already_processed:
        return {"status": "already_processed", "membership_id": membership.id}

    logger.info("Successfully activated membership #%s for Member #%s via Xendit.", membership.id, member.id)
    return {
        "status": "success",
        "membership_id": membership.id,
        "member_name": member.full_name,
        "plan_name": plan.name,
        "payment_method": mapped_pm.value,
    }


# 3. VERIFY CHECKOUT INVOICE (Frontend Redirect Return)

@router.get(
    "/verify/{invoice_id}",
    summary="Verify Xendit invoice status and confirm membership activation",
)
async def verify_checkout_status(
    invoice_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Called by the frontend checkout return page to verify payment completion
    and ensure the member's account has been activated.
    """
    if not _INVOICE_ID_RE.fullmatch(invoice_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid invoice identifier.",
        )

    if invoice_id.startswith(("DGM-", "DGMPT-")):
        inv_data = await get_xendit_invoice_by_external_id(invoice_id)
    else:
        inv_data = await get_xendit_invoice(invoice_id)

    if inv_data.get("status") != "success":
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to retrieve invoice status from Xendit.",
        )

    resolved_invoice_id = inv_data.get("invoice_id") or invoice_id
    inv_status = str(inv_data.get("invoice_status", "")).upper()
    external_id = str(inv_data.get("external_id") or "")
    payment_ref = f"XND-{resolved_invoice_id}"
    pt_match = _PT_EXTERNAL_ID_RE.match(external_id)
    if pt_match:
        pt_session_id = int(pt_match.group(1))
        target_member_id = int(pt_match.group(2))
        target_trainer_id = int(pt_match.group(3))

        if current_user.role not in (UserRole.ADMIN, UserRole.STAFF):
            stmt_caller_mem = select(Member).where(Member.email == current_user.email.lower().strip())
            caller_mem = (await db.execute(stmt_caller_mem)).scalar_one_or_none()
            is_assigned_trainer = (
                current_user.role == UserRole.TRAINER and current_user.id == target_trainer_id
            )
            if not is_assigned_trainer and (not caller_mem or caller_mem.id != target_member_id):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You do not have permission to verify this payment invoice.",
                )

        stmt_pt_pay = select(PTPayment).where(PTPayment.payment_reference == payment_ref)
        existing_pt_pay = (await db.execute(stmt_pt_pay)).scalar_one_or_none()
        stmt_pt_sess = (
            select(PTSession)
            .where(PTSession.id == pt_session_id)
            .options(selectinload(PTSession.trainer))
        )
        pt_session = (await db.execute(stmt_pt_sess)).scalar_one_or_none()

        if inv_status == "PAID" and not existing_pt_pay:
            member = await db.get(Member, target_member_id)
            if member:
                raw_channel = inv_data.get("payment_channel") or inv_data.get("payment_method") or "ONLINE"
                mapped_pm = map_xendit_payment_method(raw_channel)
                raw_inv = inv_data.get("raw") if isinstance(inv_data.get("raw"), dict) else {}
                raw_amount = inv_data.get("paid_amount")
                if raw_amount is None:
                    raw_amount = raw_inv.get("paid_amount")
                if raw_amount is None:
                    raw_amount = inv_data.get("amount")
                paid_amount = _parse_paid_amount(raw_amount)
                existing_pt_pay, _ = await _confirm_pt_payment_from_xendit(
                    db,
                    pt_session=pt_session,
                    member=member,
                    fallback_trainer_id=target_trainer_id,
                    paid_amount=paid_amount,
                    mapped_pm=mapped_pm,
                    payment_ref=payment_ref,
                    notes=f"Paid online via Xendit verify check ({raw_channel}).",
                    action_code="pt_payment.verify.paid",
                    actor=current_user,
                    request=request,
                )
        elif inv_status in ("EXPIRED", "FAILED") and pt_session and pt_session.payment_status != "paid":
            pt_session.payment_status = "failed"
            await db.commit()

        return {
            "status": "success",
            "payment_type": "pt_session",
            "invoice_id": invoice_id,
            "invoice_status": inv_status,
            "is_paid": (inv_status == "PAID"),
            "amount": inv_data.get("amount"),
            "payment_method": inv_data.get("payment_method"),
            "membership_activated": False,
            "pt_payment_confirmed": existing_pt_pay is not None,
            "pt_session_id": pt_session_id,
            "package_name": (
                existing_pt_pay.package_name_snapshot
                if existing_pt_pay
                else (pt_session.package_name if pt_session else None)
            ),
            "trainer_name": (
                existing_pt_pay.trainer_name_snapshot
                if existing_pt_pay
                else (pt_session.trainer.full_name if (pt_session and pt_session.trainer) else None)
            ),
        }

    match = _EXTERNAL_ID_RE.match(external_id)

    # Enforce invoice ownership so members cannot query or probe other members' invoices
    if current_user.role not in (UserRole.ADMIN, UserRole.STAFF):
        if not match:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to verify this payment invoice.",
            )
        target_member_id = int(match.group(1))
        stmt_caller_mem = select(Member).where(Member.email == current_user.email.lower().strip())
        caller_mem = (await db.execute(stmt_caller_mem)).scalar_one_or_none()
        if not caller_mem or caller_mem.id != target_member_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to verify this payment invoice.",
            )

    # Check if already recorded in our database
    stmt_ms = select(MemberMembership).where(MemberMembership.payment_reference == payment_ref)
    existing_ms = (await db.execute(stmt_ms)).scalar_one_or_none()

    # If paid in Xendit but not yet processed by webhook, process immediately!
    if inv_status == "PAID" and not existing_ms and match:
        member_id = int(match.group(1))
        plan_id = int(match.group(2))
        member = await db.get(Member, member_id)
        plan = await db.get(MembershipPlan, plan_id)

        if member and plan:
            raw_channel = inv_data.get("payment_channel") or inv_data.get("payment_method") or "ONLINE"
            mapped_pm = map_xendit_payment_method(raw_channel)
            raw_inv = inv_data.get("raw") if isinstance(inv_data.get("raw"), dict) else {}
            raw_amount = inv_data.get("paid_amount")
            if raw_amount is None:
                raw_amount = raw_inv.get("paid_amount")
            if raw_amount is None:
                raw_amount = inv_data.get("amount")
            paid_amount = _parse_paid_amount(raw_amount)
            existing_ms, _ = await _activate_membership_from_xendit(
                db,
                member=member,
                plan=plan,
                paid_amount=paid_amount,
                mapped_pm=mapped_pm,
                payment_ref=payment_ref,
                notes=f"Paid online via Xendit verify check ({raw_channel}).",
                action_code="payment.verify.paid",
                actor=current_user,
                request=request,
            )

    return {
        "status": "success",
        "invoice_id": invoice_id,
        "invoice_status": inv_status,
        "is_paid": (inv_status == "PAID"),
        "amount": inv_data.get("amount"),
        "payment_method": inv_data.get("payment_method"),
        "membership_activated": existing_ms is not None,
        "membership_id": existing_ms.id if existing_ms else None,
    }


# 4. HEALTH / CONFIG STATUS

@router.get(
    "/status",
    summary="Get online payment gateway configuration status",
)
async def get_payment_gateway_status(
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF])),
):
    """Administrative status of online payment integrations."""
    key = get_xendit_secret_key()
    return {
        "provider": "xendit",
        "configured": bool(key),
        "is_test_mode": key.startswith("xnd_development_"),
        "supported_channels": [
            "GCash",
            "Maya",
            "QR Ph (BDO, BPI, UnionBank, GCash)",
            "Credit / Debit Card (Visa, Mastercard, JCB)",
            "Direct Debit (BPI, UBP, Chinabank, RCBC)",
            "7-Eleven & Cebuana OTC",
        ],
    }
