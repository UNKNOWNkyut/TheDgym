"""
Hermetic TDD Integration Suite for Personal Training (PT) Xendit Checkout,
Idempotent Webhook & Verify Confirmation, Trainer Income Filtering, and
Immutable Finance Preservation on Member Deletion.
"""
import asyncio
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault("ENVIRONMENT", "development")

import app.models  # noqa: F401
from app.core.rate_limit import reset_rate_limit_state
from app.core.security import create_access_token, hash_password
from app.database import Base, get_db
from app.database_migrations import run_startup_column_migrations
from app.main import app
from app.models.member import Member, MemberStatus
from app.models.member_membership import MemberMembership, MembershipStatus, PaymentMethod
from app.models.membership_plan import MembershipPlan
from app.models.notification import Notification
from app.models.pt_session import PTSession
from app.models.user import User, UserRole


def _auth_headers(user: User) -> dict[str, str]:
    tok = create_access_token({"sub": str(user.id), "email": user.email, "role": user.role.value})
    return {
        "Authorization": f"Bearer {tok}",
        "X-Requested-With": "XMLHttpRequest",
    }


async def run_pt_xendit_suite() -> None:
    tmp_dir = tempfile.TemporaryDirectory(prefix="dgym_pt_xendit_")
    db_path = Path(tmp_dir.name) / "pt_xendit.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_path.as_posix()}", future=True)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async def override_get_db():
        async with session_factory() as session:
            yield session

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await run_startup_column_migrations(engine)

    now = datetime.now(timezone.utc)
    future_slot_1 = (now + timedelta(days=2)).replace(minute=0, second=0, microsecond=0)
    future_slot_2 = (now + timedelta(days=3)).replace(minute=0, second=0, microsecond=0)

    async with session_factory() as db:
        await reset_rate_limit_state(db)
        admin = User(
            email="admin-pt@thedgym.com",
            hashed_password=hash_password("AdminPass123!"),
            full_name="PT Admin",
            role=UserRole.ADMIN,
            is_active=True,
        )
        trainer1 = User(
            email="ivan-pt@thedgym.com",
            hashed_password=hash_password("CoachPass123!"),
            full_name="Coach Ivan",
            role=UserRole.TRAINER,
            is_active=True,
        )
        trainer2 = User(
            email="kresler-pt@thedgym.com",
            hashed_password=hash_password("CoachPass123!"),
            full_name="Coach Kresler",
            role=UserRole.TRAINER,
            is_active=True,
        )
        mem_user1 = User(
            email="alex.pt@thedgym.com",
            hashed_password=hash_password("MemberPass123!"),
            full_name="Alex Cruz",
            phone="09171112222",
            role=UserRole.MEMBER,
            is_active=True,
        )
        mem_user2 = User(
            email="bea.pt@thedgym.com",
            hashed_password=hash_password("MemberPass123!"),
            full_name="Bea Reyes",
            phone="09173334444",
            role=UserRole.MEMBER,
            is_active=True,
        )
        plain_user = User(
            email="plain.pt@thedgym.com",
            hashed_password=hash_password("PlainPass123!"),
            full_name="Plain User",
            role=UserRole.USER,
            is_active=True,
        )
        plan = MembershipPlan(
            name="Monthly Pass",
            slug="monthly",
            description="30-day gym pass",
            duration_days=30,
            price_php=Decimal("1999.00"),
            is_active=True,
        )
        db.add_all([admin, trainer1, trainer2, mem_user1, mem_user2, plain_user, plan])
        await db.flush()

        m1 = Member(
            member_code="DGM-PT01",
            first_name="Alex",
            last_name="Cruz",
            email=mem_user1.email,
            phone="09171112222",
            status=MemberStatus.ACTIVE,
            is_active=True,
        )
        m2 = Member(
            member_code="DGM-PT02",
            first_name="Bea",
            last_name="Reyes",
            email=mem_user2.email,
            phone="09173334444",
            status=MemberStatus.ACTIVE,
            is_active=True,
        )
        db.add_all([m1, m2])
        await db.flush()

        db.add_all([
            MemberMembership(
                member_id=m1.id,
                plan_id=plan.id,
                start_date=now - timedelta(days=1),
                end_date=now + timedelta(days=29),
                status=MembershipStatus.ACTIVE,
                paid_amount=Decimal("1999.00"),
                payment_method=PaymentMethod.GCASH,
                payment_reference="XND-MEM-PT01",
                payer_name_snapshot=m1.full_name,
                plan_name_snapshot=plan.name,
            ),
            MemberMembership(
                member_id=m2.id,
                plan_id=plan.id,
                start_date=now - timedelta(days=1),
                end_date=now + timedelta(days=29),
                status=MembershipStatus.ACTIVE,
                paid_amount=Decimal("1999.00"),
                payment_method=PaymentMethod.MAYA,
                payment_reference="XND-MEM-PT02",
                payer_name_snapshot=m2.full_name,
                plan_name_snapshot=plan.name,
            ),
        ])
        await db.commit()
        for obj in (admin, trainer1, trainer2, mem_user1, mem_user2, plain_user, m1, m2):
            await db.refresh(obj)

    app.dependency_overrides[get_db] = override_get_db
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            h_admin = _auth_headers(admin)
            h_t1 = _auth_headers(trainer1)
            h_t2 = _auth_headers(trainer2)
            h_m1 = _auth_headers(mem_user1)
            h_m2 = _auth_headers(mem_user2)
            h_plain = _auth_headers(plain_user)

            # 1. Validation & RBAC on PT checkout creation
            with patch("app.routers.payments.get_xendit_secret_key", return_value="xnd_development_key"):
                # Non-member rejected (403)
                r_non_mem = await ac.post(
                    "/api/payments/create-pt-checkout",
                    headers=h_plain,
                    json={
                        "trainer_id": trainer1.id,
                        "package_id": "muscle-gain-12",
                        "scheduled_at": future_slot_1.isoformat(),
                    },
                )
                assert r_non_mem.status_code == 403, r_non_mem.text

                # Unknown package rejected (404)
                r_bad_pkg = await ac.post(
                    "/api/payments/create-pt-checkout",
                    headers=h_m1,
                    json={
                        "trainer_id": trainer1.id,
                        "package_id": "nonexistent-pkg",
                        "scheduled_at": future_slot_1.isoformat(),
                    },
                )
                assert r_bad_pkg.status_code == 404, r_bad_pkg.text

                captured_calls: list[dict] = []

                async def fake_create_invoice(**kwargs):
                    captured_calls.append(kwargs)
                    idx = len(captured_calls)
                    return {
                        "status": "success",
                        "invoice_id": f"inv_pt_{idx}",
                        "external_id": kwargs["external_id"],
                        "invoice_url": f"https://checkout.xendit.co/web/inv_pt_{idx}",
                        "amount": kwargs["amount"],
                        "currency": "PHP",
                        "invoice_status": "PENDING",
                    }

                with patch("app.routers.payments.create_xendit_invoice", side_effect=fake_create_invoice):
                    r_checkout = await ac.post(
                        "/api/payments/create-pt-checkout",
                        headers=h_m1,
                        json={
                            "trainer_id": trainer1.id,
                            "package_id": "muscle-gain-12",
                            "scheduled_at": future_slot_1.isoformat(),
                            "notes": "Focus on progressive squat & bench",
                        },
                    )
                    assert r_checkout.status_code == 200, r_checkout.text
                    ch_data = r_checkout.json()
                    assert ch_data["status"] == "success"
                    assert ch_data["amount"] == 8000.0
                    assert ch_data["external_id"].startswith("DGMPT-")
                    pt_session_id = ch_data["pt_session_id"]
                    ext_id_1 = ch_data["external_id"]

                    meta = captured_calls[0]["metadata"]
                    assert meta["pt_session_id"] == pt_session_id
                    assert meta["member_id"] == m1.id
                    assert meta["trainer_id"] == trainer1.id
                    assert meta["amount"] == 8000.0
            print("[PASS] 1. PT Xendit checkout creation, RBAC, and metadata verified")

            # 2. Failed webhook -> retry checkout -> underpaid rejection -> idempotent PAID webhook
            with patch("app.routers.payments.get_xendit_webhook_token", return_value="pt-wh-secret"):
                r_failed_wh = await ac.post(
                    "/api/payments/webhook/xendit",
                    headers={"x-callback-token": "pt-wh-secret"},
                    json={"id": "inv_pt_1", "status": "EXPIRED", "external_id": ext_id_1},
                )
                assert r_failed_wh.status_code == 200

            async with session_factory() as db:
                pt_after_exp = await db.get(PTSession, pt_session_id)
                assert pt_after_exp is not None and pt_after_exp.payment_status == "failed"

            # Retry checkout using existing pt_session_id (and verify Member 2 cannot hijack it!)
            with (
                patch("app.routers.payments.get_xendit_secret_key", return_value="xnd_development_key"),
                patch("app.routers.payments.create_xendit_invoice", side_effect=fake_create_invoice),
            ):
                r_hijack = await ac.post(
                    "/api/payments/create-pt-checkout",
                    headers=h_m2,
                    json={"pt_session_id": pt_session_id},
                )
                assert r_hijack.status_code == 403

                r_retry = await ac.post(
                    "/api/payments/create-pt-checkout",
                    headers=h_m1,
                    json={"pt_session_id": pt_session_id},
                )
                assert r_retry.status_code == 200, r_retry.text
                ext_id_1_retry = r_retry.json()["external_id"]

            with patch("app.routers.payments.get_xendit_webhook_token", return_value="pt-wh-secret"):
                # Underpaid rejected (400)
                r_under = await ac.post(
                    "/api/payments/webhook/xendit",
                    headers={"x-callback-token": "pt-wh-secret"},
                    json={
                        "id": "inv_pt_2",
                        "status": "PAID",
                        "external_id": ext_id_1_retry,
                        "amount": 8000,
                        "paid_amount": 1000,
                        "payment_channel": "GCASH",
                    },
                )
                assert r_under.status_code == 400

                # Valid PAID webhook
                paid_payload = {
                    "id": "inv_pt_2",
                    "status": "PAID",
                    "external_id": ext_id_1_retry,
                    "amount": 8000,
                    "paid_amount": 8000,
                    "payment_channel": "GCASH",
                }
                r_paid = await ac.post(
                    "/api/payments/webhook/xendit",
                    headers={"x-callback-token": "pt-wh-secret"},
                    json=paid_payload,
                )
                assert r_paid.status_code == 200 and r_paid.json()["status"] == "success", r_paid.text

                # Duplicate replay is idempotent
                r_dup = await ac.post(
                    "/api/payments/webhook/xendit",
                    headers={"x-callback-token": "pt-wh-secret"},
                    json=paid_payload,
                )
                assert r_dup.status_code == 200 and r_dup.json()["status"] == "already_processed"

            from app.models.pt_payment import PTPayment

            async with session_factory() as db:
                pt_paid = await db.get(PTSession, pt_session_id)
                assert pt_paid is not None and pt_paid.payment_status == "paid"
                pay_count = await db.scalar(select(func.count()).select_from(PTPayment))
                assert pay_count == 1
                trainer_notifs = (
                    await db.execute(
                        select(Notification).where(
                            Notification.user_id == trainer1.id,
                            Notification.title.ilike("%Payment%"),
                        )
                    )
                ).scalars().all()
                assert len(trainer_notifs) == 1
            print("[PASS] 2. Failed/retry state, underpaid rejection, idempotent PAID webhook & trainer notification verified")

            # 3. Second PT booking confirmed via GET /api/payments/verify/{invoice_id} + ownership check
            with (
                patch("app.routers.payments.get_xendit_secret_key", return_value="xnd_development_key"),
                patch("app.routers.payments.create_xendit_invoice", side_effect=fake_create_invoice),
            ):
                r_ch2 = await ac.post(
                    "/api/payments/create-pt-checkout",
                    headers=h_m2,
                    json={
                        "trainer_id": trainer2.id,
                        "package_id": "cardio-boxing-12",
                        "scheduled_at": future_slot_2.isoformat(),
                    },
                )
                assert r_ch2.status_code == 200, r_ch2.text
                ext_id_2 = r_ch2.json()["external_id"]
                inv_id_2 = r_ch2.json()["invoice_id"]

            async def fake_get_inv(inv_id: str):
                return {
                    "status": "success",
                    "invoice_id": inv_id,
                    "external_id": ext_id_2,
                    "invoice_status": "PAID",
                    "amount": 4000,
                    "paid_amount": 4000,
                    "payment_method": "EWALLET",
                    "payment_channel": "MAYA",
                    "raw": {"paid_amount": 4000},
                }

            with patch("app.routers.payments.get_xendit_invoice", side_effect=fake_get_inv):
                # Cross-member probe blocked (403)
                assert (await ac.get(f"/api/payments/verify/{inv_id_2}", headers=h_m1)).status_code == 403
                # Owner verify activates & confirms PT payment
                r_ver = await ac.get(f"/api/payments/verify/{inv_id_2}", headers=h_m2)
                assert r_ver.status_code == 200, r_ver.text
                vdata = r_ver.json()
                assert vdata["pt_payment_confirmed"] is True
                assert vdata["is_paid"] is True
            print("[PASS] 3. Verify endpoint ownership enforcement and synchronous PAID confirmation verified")

            # 4. Trainer PT Income endpoint RBAC + date filtering
            assert (await ac.get("/api/pt-sessions/trainer-income", headers=h_m1)).status_code == 403
            assert (
                await ac.get(f"/api/pt-sessions/trainer-income?trainer_id={trainer2.id}", headers=h_t1)
            ).status_code == 403

            r_inc_t1 = await ac.get("/api/pt-sessions/trainer-income?all_time=true", headers=h_t1)
            assert r_inc_t1.status_code == 200, r_inc_t1.text
            inc1 = r_inc_t1.json()
            assert Decimal(str(inc1["total_income"])) == Decimal("8000.00")
            assert inc1["paid_bookings_count"] == 1
            assert len(inc1["package_breakdown"]) == 1
            assert inc1["package_breakdown"][0]["package_id"] == "muscle-gain-12"

            r_inc_empty = await ac.get(
                "/api/pt-sessions/trainer-income?start_date=2024-01-01&end_date=2024-01-31",
                headers=h_t1,
            )
            assert r_inc_empty.status_code == 200
            assert Decimal(str(r_inc_empty.json()["total_income"])) == Decimal("0.00")
            assert Decimal(str(r_inc_empty.json()["all_time_income"])) == Decimal("8000.00")

            r_inc_t2 = await ac.get("/api/pt-sessions/trainer-income?all_time=true", headers=h_t2)
            assert Decimal(str(r_inc_t2.json()["total_income"])) == Decimal("4000.00")
            print("[PASS] 4. Trainer PT income calculation, date filtering, and RBAC isolation verified")

            # 5. Admin Finance parity & immutable preservation across permanent Member deletion
            r_fin_before = await ac.get("/api/finance/summary", headers=h_admin)
            assert r_fin_before.status_code == 200, r_fin_before.text
            fin_before = r_fin_before.json()
            assert Decimal(str(fin_before["membership_revenue"])) == Decimal("3998.00")
            assert Decimal(str(fin_before["pt_revenue"])) == Decimal("12000.00")
            assert Decimal(str(fin_before["profit"])) == Decimal("15998.00")

            r_stats_before = await ac.get("/api/members/stats", headers=h_admin)
            assert Decimal(str(r_stats_before.json()["monthly_income"])) == Decimal("15998.00")

            # Permanently delete Member 1
            r_del = await ac.delete(f"/api/members/{m1.id}", headers=h_admin)
            assert r_del.status_code in (200, 204), r_del.text

            # Verify Trainer 1 PT income AND Admin Finance revenue remain 100% preserved!
            r_inc_after = await ac.get("/api/pt-sessions/trainer-income?all_time=true", headers=h_t1)
            assert Decimal(str(r_inc_after.json()["total_income"])) == Decimal("8000.00")
            assert r_inc_after.json()["recent_payments"][0]["member_name"] == "Alex Cruz"

            r_fin_after = await ac.get("/api/finance/summary", headers=h_admin)
            assert Decimal(str(r_fin_after.json()["pt_revenue"])) == Decimal("12000.00")
            assert Decimal(str(r_fin_after.json()["profit"])) == Decimal("15998.00")
            print("[PASS] 5. Admin Finance parity & immutable PT payment preservation after Member deletion verified")
            print("\n=== ALL 5 PT XENDIT & TRAINER INCOME SUITES PASSED ===")
    finally:
        app.dependency_overrides.clear()
        await engine.dispose()
        tmp_dir.cleanup()


if __name__ == "__main__":
    asyncio.run(run_pt_xendit_suite())
