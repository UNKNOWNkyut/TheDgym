"""
Idempotent Capstone Defense Dataset Seeder for PULSEFIT / The DGym.

Seeds:
- 30 realistic Filipino accounts (25 subscribed Members incl. 10 At-Risk + 15 Retained,
  plus 5 unsubscribed User accounts) each with a unique PH mobile number.
- Clean Sep 2026 - Dec 1, 2026 visits, memberships, paid PT packages, expenses,
  raw_transactions, class enrollments, calibrated XGBoost churn scores, and an
  un-dispatched RetentionStrategy for Harry Collantes (09766094592).

Usage (from backend/):
    .\\venv\\Scripts\\python.exe scripts\\seed_defense_data.py
"""

from __future__ import annotations

import asyncio
import json
import random
import sys
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict, List, Optional, Tuple

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import delete, func, select, update  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncSession  # noqa: E402

import app.models  # noqa: F401, E402
from app.constants.pt_packages import OFFICIAL_PT_PACKAGES  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.database import AsyncSessionLocal, Base, engine  # noqa: E402
from app.init_plans import seed_plans  # noqa: E402
from app.models import (  # noqa: E402
    AccessScanner,
    ClassEnrollment,
    ClassSession,
    ClassStatus,
    ClassType,
    ClientProgressEntry,
    Expense,
    ExpenseCategory,
    Gender,
    KeycardStatus,
    KeycardTapLog,
    Member,
    MemberKeycard,
    MemberMembership,
    MemberStatus,
    MemberTrainingPlan,
    MembershipPlan,
    MembershipStatus,
    Notification,
    PTPayment,
    PTPaymentStatus,
    PTSession,
    PTSessionStatus,
    PairingSession,
    PasswordResetToken,
    PaymentMethod,
    Prediction,
    ProcessedCustomer,
    RawTransaction,
    RetentionStrategy,
    User,
    UserBiometric,
    UserProfile,
    UserRole,
    Visit,
    VisitType,
    EntryMethod,
)
from app.services.churn_pipeline import refresh_all_predictions  # noqa: E402
from app.services.retention_ai import generate_heuristic_strategy  # noqa: E402
from app.services.sms_service import normalize_ph_e164  # noqa: E402

MANILA_TZ = timezone(timedelta(hours=8))
DEFAULT_PASSWORD = "member12345"
PT_PACKAGE_MAP = {pkg.id: pkg for pkg in OFFICIAL_PT_PACKAGES}

PRESERVED_USER_EMAILS = {
    "admin@thedgym.com",
    "staff@thedgym.com",
    "trainer@thedgym.com",
    "marta@thedgym.com",
    "kresler@thedgym.com",
    "member@thedgym.com",
    "user@thedgym.com",
    "nicole.reyes@thedgym.com",
    "christian.bautista@thedgym.com",
    "jasmine.villanueva@thedgym.com",
}
PRESERVED_MEMBER_EMAILS = {
    "member@thedgym.com",
    "nicole.reyes@thedgym.com",
    "christian.bautista@thedgym.com",
    "jasmine.villanueva@thedgym.com",
}

# (code, first, last, email, phone, gender, tier, current_plan_slug)
DEFENSE_MEMBERS: List[Tuple[str, str, str, str, str, Gender, str, str]] = [
    # --- 10 At-Risk / High-Churn Members ---
    ("DGM-2001", "Harry", "Collantes", "harry.collantes@gmail.com", "09766094592", Gender.MALE, "HIGH", "monthly"),
    ("DGM-2002", "Marco", "Dimaculangan", "marco.dimaculangan@gmail.com", "09178124002", Gender.MALE, "HIGH", "monthly"),
    ("DGM-2003", "Katrina Mae", "Soriano", "katrina.soriano@gmail.com", "09188234003", Gender.FEMALE, "HIGH", "student-monthly"),
    ("DGM-2004", "Paolo Enrico", "Manalo", "paolo.manalo@gmail.com", "09198344004", Gender.MALE, "HIGH", "monthly"),
    ("DGM-2005", "Camille Joyce", "Panganiban", "camille.panganiban@gmail.com", "09278454005", Gender.FEMALE, "HIGH", "monthly"),
    ("DGM-2006", "Jerome Patrick", "Evangelista", "jerome.evangelista@gmail.com", "09288564006", Gender.MALE, "HIGH", "student-monthly"),
    ("DGM-2007", "Clarisse Anne", "Macaraig", "clarisse.macaraig@gmail.com", "09398674007", Gender.FEMALE, "HIGH", "monthly"),
    ("DGM-2008", "Rafael Miguel", "Alcantara", "rafael.alcantara@gmail.com", "09458784008", Gender.MALE, "HIGH", "quarterly"),
    ("DGM-2009", "Bianca Marie", "Tolentino", "bianca.tolentino@gmail.com", "09568894009", Gender.FEMALE, "HIGH", "monthly"),
    ("DGM-2010", "Miguel Angelo", "De Guzman", "miguel.deguzman@gmail.com", "09668904010", Gender.MALE, "HIGH", "monthly"),
    # --- 10 Retained Low-Risk Members ---
    ("DGM-2011", "Gabriel Paolo", "Mendoza", "gabriel.mendoza@gmail.com", "09179014011", Gender.MALE, "LOW", "annual"),
    ("DGM-2012", "Patricia Mae", "Ilagan", "patricia.ilagan@gmail.com", "09189024012", Gender.FEMALE, "LOW", "quarterly"),
    ("DGM-2013", "Kenneth John", "Villavicencio", "kenneth.villavicencio@gmail.com", "09199034013", Gender.MALE, "LOW", "six-month"),
    ("DGM-2014", "Angelica Rose", "Mercado", "angelica.mercado@gmail.com", "09209044014", Gender.FEMALE, "LOW", "monthly"),
    ("DGM-2015", "Dominic Carl", "Hernandez", "dominic.hernandez@gmail.com", "09219054015", Gender.MALE, "LOW", "annual"),
    ("DGM-2016", "Sofia Isabel", "Castillo", "sofia.castillo@gmail.com", "09279064016", Gender.FEMALE, "LOW", "quarterly"),
    ("DGM-2017", "Joshua Vince", "Marasigan", "joshua.marasigan@gmail.com", "09289074017", Gender.MALE, "LOW", "six-month"),
    ("DGM-2018", "Erika Joy", "Atienza", "erika.atienza@gmail.com", "09399084018", Gender.FEMALE, "LOW", "student-monthly"),
    ("DGM-2019", "Christian Lloyd", "Ramirez", "christian.ramirez@gmail.com", "09459094019", Gender.MALE, "LOW", "quarterly"),
    ("DGM-2020", "Denise Nicole", "Ocampo", "denise.ocampo@gmail.com", "09569104020", Gender.FEMALE, "LOW", "monthly"),
    # --- 5 Retained Medium-Risk Members ---
    ("DGM-2021", "Bryan Carlo", "Magtibay", "bryan.magtibay@gmail.com", "09669114021", Gender.MALE, "MEDIUM", "monthly"),
    ("DGM-2022", "Alyssa Marie", "Balita", "alyssa.balita@gmail.com", "09779124022", Gender.FEMALE, "MEDIUM", "student-monthly"),
    ("DGM-2023", "Mark Anthony", "Perez", "mark.perez@gmail.com", "09179134023", Gender.MALE, "MEDIUM", "quarterly"),
    ("DGM-2024", "Hannah Grace", "Salazar", "hannah.salazar@gmail.com", "09189144024", Gender.FEMALE, "MEDIUM", "monthly"),
    ("DGM-2025", "Vince Adrian", "Morales", "vince.morales@gmail.com", "09199154025", Gender.MALE, "MEDIUM", "six-month"),
]

# 5 Unsubscribed Registered Users (UserRole.USER, no Member row)
DEFENSE_USERS: List[Tuple[str, str, str]] = [
    ("Gian Carlo Robles", "gian.robles@gmail.com", "09209164026"),
    ("Trisha Mae Bautista", "trisha.bautista@gmail.com", "09219174027"),
    ("Kevin Andrei Aquino", "kevin.aquino@gmail.com", "09279184028"),
    ("Shaira Lyn Concepcion", "shaira.concepcion@gmail.com", "09289194029"),
    ("Ryan Joseph Navarette", "ryan.navarette@gmail.com", "09399204030"),
]

# Medium-Risk last-30d day-ago schedules tuned to XGBoost calibrated boundary (v30=6-7, rec=5-8, mom=0.50)
MEDIUM_30D_OFFSETS: List[List[int]] = [
    [6, 11, 16, 19, 23, 27],   # M1: v30=6, rec=6, mom=0.50
    [8, 12, 17, 20, 24, 27],   # M2: v30=6, rec=8, mom=0.50
    [5, 11, 16, 19, 23, 26],   # M3: v30=6, rec=5, mom=0.50
    [6, 12, 16, 19, 23, 27],   # M4: v30=6, rec=6, mom=0.50
    [7, 11, 16, 20, 23, 26],   # M5: v30=6, rec=7, mom=0.50
]

DEFAULT_EXPENSE_CATEGORIES = [
    "Rent & Facility Lease",
    "Power & Utilities",
    "Equipment Maintenance",
    "Sanitation & Gym Supplies",
    "Software & High-Speed Internet",
    "Staff & Coaching Payroll",
]

# (name, category_name, amount, expense_date, description)
SEEDED_EXPENSES: List[Tuple[str, str, Decimal, date, str]] = [
    # September 2026 (Total: 34,250)
    ("Gym Space Monthly Lease", "Rent & Facility Lease", Decimal("15000.00"), date(2026, 9, 5), "September 2026 facility rent — Brgy. Baybayin, Rosario, Batangas"),
    ("Electricity / Meralco Bill", "Power & Utilities", Decimal("9200.00"), date(2026, 9, 12), "September commercial power and air conditioning billing"),
    ("Water Utility", "Power & Utilities", Decimal("1550.00"), date(2026, 9, 14), "September water consumption and shower utility bill"),
    ("High-Speed Fiber Internet", "Software & High-Speed Internet", Decimal("2500.00"), date(2026, 9, 18), "Converge commercial fiber for front desk & NFC check-in"),
    ("Equipment Maintenance & Barbell Upkeep", "Equipment Maintenance", Decimal("3800.00"), date(2026, 9, 22), "Cable pulley replacement, barbell bearing lube, bench padding"),
    ("Sanitation & Gym Cleaning Supplies", "Sanitation & Gym Supplies", Decimal("2200.00"), date(2026, 9, 26), "Disinfectant spray, microfiber towels, locker consumables"),
    # October 2026 (Total: 35,350)
    ("Gym Space Monthly Lease", "Rent & Facility Lease", Decimal("15000.00"), date(2026, 10, 5), "October 2026 facility rent — Brgy. Baybayin, Rosario, Batangas"),
    ("Electricity / Meralco Bill", "Power & Utilities", Decimal("9600.00"), date(2026, 10, 12), "October commercial power and floor ventilation"),
    ("Water Utility", "Power & Utilities", Decimal("1650.00"), date(2026, 10, 15), "October water bill"),
    ("High-Speed Fiber Internet", "Software & High-Speed Internet", Decimal("2500.00"), date(2026, 10, 18), "Converge fiber broadband subscription"),
    ("Equipment Maintenance & Barbell Upkeep", "Equipment Maintenance", Decimal("4200.00"), date(2026, 10, 22), "Treadmill deck servicing and turf seam reinforcement"),
    ("Sanitation & Gym Cleaning Supplies", "Sanitation & Gym Supplies", Decimal("2400.00"), date(2026, 10, 27), "Monthly bulk sanitizer and gym floor cleaner"),
    # November 2026 (Total: 33,700)
    ("Gym Space Monthly Lease", "Rent & Facility Lease", Decimal("15000.00"), date(2026, 11, 5), "November 2026 facility rent — Brgy. Baybayin, Rosario, Batangas"),
    ("Electricity / Meralco Bill", "Power & Utilities", Decimal("8900.00"), date(2026, 11, 12), "November commercial power billing"),
    ("Water Utility", "Power & Utilities", Decimal("1500.00"), date(2026, 11, 14), "November water utility"),
    ("High-Speed Fiber Internet", "Software & High-Speed Internet", Decimal("2500.00"), date(2026, 11, 18), "Converge fiber broadband subscription"),
    ("Equipment Maintenance & Barbell Upkeep", "Equipment Maintenance", Decimal("3600.00"), date(2026, 11, 21), "Olympic sleeve inspection and dumbbell rack bolts"),
    ("Sanitation & Gym Cleaning Supplies", "Sanitation & Gym Supplies", Decimal("2200.00"), date(2026, 11, 26), "Antibacterial wipes, chalk cleanup, restroom supplies"),
    # December 1, 2026 (Total: 21,000 — lower than Dec 1 revenue for positive Dec Net Profit)
    ("Gym Space Monthly Lease", "Rent & Facility Lease", Decimal("15000.00"), date(2026, 12, 1), "December 2026 monthly lease payment"),
    ("High-Speed Fiber Internet", "Software & High-Speed Internet", Decimal("2500.00"), date(2026, 12, 1), "December commercial fiber subscription"),
    ("Water Utility", "Power & Utilities", Decimal("1400.00"), date(2026, 12, 1), "December base water utility deposit"),
    ("Sanitation & Gym Cleaning Supplies", "Sanitation & Gym Supplies", Decimal("2100.00"), date(2026, 12, 1), "December first-week floor sanitation restock"),
]


def _manila_dt(yr: int, mo: int, dy: int, hr: int, mn: int = 0) -> datetime:
    return datetime(yr, mo, dy, hr, mn, tzinfo=MANILA_TZ).astimezone(timezone.utc)


def _visit_ts_days_ago(now_utc: datetime, days_ago: int, rng: random.Random) -> Tuple[datetime, datetime]:
    """Generate a check-in / check-out pair strictly within operating hours and < now_utc."""
    target_manila = (now_utc - timedelta(days=days_ago)).astimezone(MANILA_TZ)
    d = target_manila.date()
    is_sunday = d.weekday() == 6
    if is_sunday:
        hr = rng.choice([14, 15, 16, 17, 18, 19])
    else:
        hr = rng.choice([6, 7, 8, 10, 16, 17, 18, 19, 20])
    ci_utc = _manila_dt(d.year, d.month, d.day, hr, rng.randint(0, 45))
    max_ci = now_utc - timedelta(minutes=75)
    if ci_utc > max_ci:
        ci_utc = max_ci - timedelta(minutes=rng.randint(0, 45))
    dwell = rng.randint(60, 110)
    co_utc = min(ci_utc + timedelta(minutes=dwell), now_utc - timedelta(minutes=5))
    return ci_utc, co_utc


async def _cleanup_junk_and_reset(db: AsyncSession, keep_member_emails: set[str]) -> None:
    keep_all_user_emails = PRESERVED_USER_EMAILS | {m[3].lower() for m in DEFENSE_MEMBERS} | {u[1].lower() for u in DEFENSE_USERS}
    keep_all_member_emails = keep_member_emails | {m[3].lower() for m in DEFENSE_MEMBERS}

    # 1. Remove junk Member profiles first (incl. Dennis Verano 09766094592 & MEM-JORDAN)
    all_members = (await db.execute(select(Member))).scalars().all()
    junk_member_ids = [
        m.id for m in all_members if (m.email or "").strip().lower() not in keep_all_member_emails
    ]
    if junk_member_ids:
        await db.execute(
            update(KeycardTapLog)
            .where(KeycardTapLog.member_id.in_(junk_member_ids))
            .values(member_id=None, keycard_id=None, visit_id=None)
        )
        for model, col in (
            (MemberKeycard, MemberKeycard.member_id),
            (PairingSession, PairingSession.member_id),
            (MemberTrainingPlan, MemberTrainingPlan.member_id),
            (ClientProgressEntry, ClientProgressEntry.member_id),
            (Notification, Notification.member_id),
            (RetentionStrategy, RetentionStrategy.member_id),
            (Prediction, Prediction.customer_id),
            (ProcessedCustomer, ProcessedCustomer.customer_id),
            (RawTransaction, RawTransaction.customer_id),
            (PTPayment, PTPayment.member_id),
            (PTSession, PTSession.member_id),
            (ClassEnrollment, ClassEnrollment.member_id),
            (Visit, Visit.member_id),
            (MemberMembership, MemberMembership.member_id),
            (Member, Member.id),
        ):
            await db.execute(delete(model).where(col.in_(junk_member_ids)))

    # 2. Remove junk non-privileged User accounts (never remove ADMIN, STAFF, or TRAINER accounts)
    all_users = (await db.execute(select(User))).scalars().all()
    junk_user_ids = [
        u.id
        for u in all_users
        if u.role not in (UserRole.ADMIN, UserRole.STAFF, UserRole.TRAINER)
        and u.email.strip().lower() not in keep_all_user_emails
    ]
    if junk_user_ids:
        for model, col in (
            (ClassSession, ClassSession.coach_id),
            (ClientProgressEntry, ClientProgressEntry.recorded_by_user_id),
            (ExpenseCategory, ExpenseCategory.created_by_user_id),
            (Expense, Expense.recorded_by_user_id),
            (MemberKeycard, MemberKeycard.issued_by_user_id),
            (MemberMembership, MemberMembership.created_by_user_id),
            (MemberTrainingPlan, MemberTrainingPlan.updated_by_user_id),
            (PairingSession, PairingSession.created_by),
            (PTSession, PTSession.trainer_id),
            (PTPayment, PTPayment.trainer_id),
            (Visit, Visit.recorded_by_user_id),
        ):
            await db.execute(update(model).where(col.in_(junk_user_ids)).values({col.key: None}))
        for model, col in (
            (UserBiometric, UserBiometric.user_id),
            (UserProfile, UserProfile.user_id),
            (PasswordResetToken, PasswordResetToken.user_id),
            (Notification, Notification.user_id),
            (User, User.id),
        ):
            await db.execute(delete(model).where(col.in_(junk_user_ids)))

    # 3. Reset repeatable transactional/analytic tables so re-runs stay 100% idempotent
    await db.execute(update(KeycardTapLog).values(visit_id=None))
    for model in (
        PTPayment,
        PTSession,
        RawTransaction,
        RetentionStrategy,
        Prediction,
        ProcessedCustomer,
        ClassEnrollment,
        Visit,
        MemberMembership,
        Expense,
    ):
        await db.execute(delete(model))
    await db.flush()


async def seed_defense_dataset() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    rng = random.Random(20261201)
    now_utc = datetime.now(timezone.utc)
    hashed_pw = hash_password(DEFAULT_PASSWORD)

    async with AsyncSessionLocal() as db:
        await seed_plans(db)
        plans = (await db.execute(select(MembershipPlan))).scalars().all()
        plan_by_slug: Dict[str, MembershipPlan] = {p.slug: p for p in plans}

        # Ensure expense categories exist
        existing_cats = {
            c.name: c for c in (await db.execute(select(ExpenseCategory))).scalars().all()
        }
        for cname in DEFAULT_EXPENSE_CATEGORIES:
            if cname not in existing_cats:
                cat = ExpenseCategory(name=cname, description=cname)
                db.add(cat)
                await db.flush()
                existing_cats[cname] = cat

        # Lookup core staff & coaches
        core_users = {
            u.email.lower(): u
            for u in (
                await db.execute(select(User).where(func.lower(User.email).in_(PRESERVED_USER_EMAILS)))
            )
            .scalars()
            .all()
        }
        admin_user = core_users.get("admin@thedgym.com")
        staff_user = core_users.get("staff@thedgym.com") or admin_user
        coach_ivan = core_users.get("trainer@thedgym.com")
        coach_marta = core_users.get("marta@thedgym.com") or coach_ivan
        coach_kresler = core_users.get("kresler@thedgym.com") or coach_ivan
        scanner = (await db.execute(select(AccessScanner).where(AccessScanner.is_active.is_(True)))).scalars().first()

        # Clean junk rows and reset repeatable tables
        await _cleanup_junk_and_reset(db, PRESERVED_MEMBER_EMAILS)

        # 1. Upsert 5 Unsubscribed Registered Users
        for full_name, email, phone in DEFENSE_USERS:
            user = (await db.execute(select(User).where(func.lower(User.email) == email.lower()))).scalar_one_or_none()
            joined_ts = _manila_dt(2026, rng.choice([10, 11]), rng.randint(5, 25), rng.randint(9, 18))
            if user is None:
                user = User(
                    email=email,
                    hashed_password=hashed_pw,
                    full_name=full_name,
                    phone=phone,
                    role=UserRole.USER,
                    is_active=True,
                    created_at=joined_ts,
                )
                db.add(user)
            else:
                user.full_name = full_name
                user.phone = phone
                user.role = UserRole.USER
                user.is_active = True
                user.hashed_password = hashed_pw

        # 2. Upsert 25 Defense Members (+ Linked User accounts)
        member_records: Dict[str, Member] = {}
        tier_map: Dict[str, str] = {}
        plan_slug_map: Dict[str, str] = {}

        for idx, (code, first, last, email, phone, gender, tier, plan_slug) in enumerate(DEFENSE_MEMBERS):
            full_name = f"{first} {last}"
            join_day = 1 + (idx % 12)
            joined_at = _manila_dt(2026, 9, join_day, rng.randint(8, 17))

            user = (await db.execute(select(User).where(func.lower(User.email) == email.lower()))).scalar_one_or_none()
            if user is None:
                user = User(
                    email=email,
                    hashed_password=hashed_pw,
                    full_name=full_name,
                    phone=phone,
                    role=UserRole.MEMBER,
                    is_active=True,
                    created_at=joined_at,
                )
                db.add(user)
            else:
                user.full_name = full_name
                user.phone = phone
                user.role = UserRole.MEMBER
                user.is_active = True
                user.hashed_password = hashed_pw

            member = (
                await db.execute(select(Member).where(func.lower(Member.email) == email.lower()))
            ).scalar_one_or_none()
            if member is None:
                member = Member(
                    member_code=code,
                    first_name=first,
                    last_name=last,
                    email=email,
                    phone=phone,
                    gender=gender,
                    address="Rosario, Batangas",
                    status=MemberStatus.ACTIVE,
                    is_active=True,
                    joined_at=joined_at,
                    created_at=joined_at,
                )
                db.add(member)
            else:
                member.member_code = code
                member.first_name = first
                member.last_name = last
                member.phone = phone
                member.gender = gender
                member.status = MemberStatus.ACTIVE
                member.is_active = True
                member.joined_at = joined_at
            await db.flush()
            member_records[email] = member
            tier_map[email] = tier
            plan_slug_map[email] = plan_slug

        # Refresh preserved demo members cleanly (keep existing password/keycard/code)
        demo_members = (
            await db.execute(select(Member).where(func.lower(Member.email).in_(PRESERVED_MEMBER_EMAILS)))
        ).scalars().all()
        for dm in demo_members:
            dm.status = MemberStatus.ACTIVE
            dm.is_active = True
            dm.joined_at = _manila_dt(2026, 9, 2, 9, 0)
            email_l = (dm.email or "").lower()
            member_records[email_l] = dm
            tier_map[email_l] = "LOW"
            plan_slug_map[email_l] = "quarterly" if email_l == "member@thedgym.com" else "monthly"
            linked_u = core_users.get(email_l)
            if linked_u:
                linked_u.role = UserRole.MEMBER
                linked_u.is_active = True
                if not linked_u.phone and dm.phone:
                    linked_u.phone = dm.phone

        await db.flush()

        # 3. Seed Memberships & Revenue across Sep, Oct, Nov, and Dec 1, 2026
        methods = [
            PaymentMethod.GCASH,
            PaymentMethod.MAYA,
            PaymentMethod.QR_PAYMENT,
            PaymentMethod.CREDIT_CARD,
            PaymentMethod.CASH,
            PaymentMethod.BANK_TRANSFER,
        ]
        ref_seq = 100

        def add_membership(
            m: Member,
            plan_slug: str,
            start_dt: datetime,
            status_val: MembershipStatus,
            pay_method: PaymentMethod,
        ) -> None:
            nonlocal ref_seq
            ref_seq += 1
            plan = plan_by_slug[plan_slug]
            end_dt = start_dt + timedelta(days=plan.duration_days)
            ms = MemberMembership(
                member_id=m.id,
                plan_id=plan.id,
                start_date=start_dt,
                end_date=end_dt,
                status=status_val,
                paid_amount=plan.price_php,
                payment_method=pay_method,
                payment_reference=f"DEF-MS-{start_dt.strftime('%Y%m%d')}-{ref_seq}",
                created_by_user_id=staff_user.id if staff_user else None,
                payer_name_snapshot=m.full_name,
                plan_name_snapshot=plan.name,
                notes=f"Seeded {plan.name} transaction",
                created_at=start_dt,
            )
            db.add(ms)
            db.add(
                RawTransaction(
                    customer_id=m.id,
                    transaction_type="payment",
                    transaction_date=start_dt,
                    amount=plan.price_php,
                    reference_code=ms.payment_reference,
                    metadata_json=json.dumps({"plan": plan.slug, "method": pay_method.value}),
                    created_at=start_dt,
                )
            )

        dec1_renewal_emails = {
            "gabriel.mendoza@gmail.com",    # Annual (13,000)
            "kenneth.villavicencio@gmail.com",  # 6-Month (8,000)
            "patricia.ilagan@gmail.com",    # Quarterly (5,400)
            "sofia.castillo@gmail.com",     # Quarterly (5,400)
            "angelica.mercado@gmail.com",   # Monthly (1,999)
            "erika.atienza@gmail.com",      # Student Monthly (1,500)
            "member@thedgym.com",           # Alex Cruz Quarterly (5,400) -> Total Dec 1 MS = 40,699!
        }

        high_idx = 0
        med_idx = 0
        low_idx = 0

        for email, member in member_records.items():
            tier = tier_map[email]
            p_slug = plan_slug_map[email]

            if tier == "HIGH":
                # Sep initial Monthly/Quarterly (expired) + Nov 4-8 Monthly/Student renewal expiring Dec 3-8 (next 7 days!)
                if high_idx < 6:
                    sep_start = _manila_dt(2026, 9, 3 + high_idx, 10, 15)
                    add_membership(member, "monthly", sep_start, MembershipStatus.EXPIRED, methods[high_idx % len(methods)])
                    oct_start = _manila_dt(2026, 10, 3 + high_idx, 11, 0)
                    add_membership(member, "monthly", oct_start, MembershipStatus.EXPIRED, methods[(high_idx + 1) % len(methods)])
                else:
                    # Late Sep Monthly -> Oct 28 -> Nov 4-8
                    sep_start = _manila_dt(2026, 9, 10 + high_idx, 14, 0)
                    add_membership(member, "monthly", sep_start, MembershipStatus.EXPIRED, methods[high_idx % len(methods)])

                if p_slug == "quarterly":
                    # Started Sep 6 -> expires Dec 5 (within 4 days!)
                    q_start = _manila_dt(2026, 9, 6, 15, 20)
                    add_membership(member, "quarterly", q_start, MembershipStatus.ACTIVE, PaymentMethod.GCASH)
                else:
                    nov_day = 4 + (high_idx % 5)  # Nov 4..8 -> +30d = Dec 4..8
                    nov_start = _manila_dt(2026, 11, nov_day, 16, 10)
                    add_membership(member, p_slug, nov_start, MembershipStatus.ACTIVE, methods[(high_idx + 2) % len(methods)])
                high_idx += 1

            elif tier == "MEDIUM":
                # Historical Sep/Oct + Nov active plan expiring mid-to-late Dec or early 2027
                add_membership(member, "monthly", _manila_dt(2026, 9, 14 + med_idx, 17, 0), MembershipStatus.EXPIRED, methods[med_idx % len(methods)])
                if p_slug in ("quarterly", "six-month"):
                    add_membership(member, "monthly", _manila_dt(2026, 10, 14 + med_idx, 17, 15), MembershipStatus.EXPIRED, PaymentMethod.MAYA)
                    add_membership(member, p_slug, _manila_dt(2026, 11, 14 + med_idx, 18, 0), MembershipStatus.ACTIVE, methods[(med_idx + 3) % len(methods)])
                else:
                    add_membership(member, "monthly", _manila_dt(2026, 10, 15 + med_idx, 18, 10), MembershipStatus.EXPIRED, PaymentMethod.GCASH)
                    add_membership(member, p_slug, _manila_dt(2026, 11, 16 + med_idx, 18, 30), MembershipStatus.ACTIVE, PaymentMethod.QR_PAYMENT)
                med_idx += 1

            else:
                # LOW risk (10 defense + 4 preserved demo)
                if email in dec1_renewal_emails:
                    # Prior Sep + Nov expired monthly history, then Dec 1 renewal/upgrade!
                    add_membership(member, "monthly", _manila_dt(2026, 9, 2 + (low_idx % 8), 9, 30), MembershipStatus.EXPIRED, methods[low_idx % len(methods)])
                    add_membership(member, "monthly", _manila_dt(2026, 10, 5 + (low_idx % 8), 10, 15), MembershipStatus.EXPIRED, methods[(low_idx + 1) % len(methods)])
                    add_membership(member, "monthly", _manila_dt(2026, 11, 1 + (low_idx % 5), 11, 0), MembershipStatus.EXPIRED, methods[(low_idx + 2) % len(methods)])
                    dec_hr = 8 + (low_idx % 9)
                    add_membership(member, p_slug, _manila_dt(2026, 12, 1, dec_hr, 15), MembershipStatus.ACTIVE, methods[low_idx % len(methods)])
                else:
                    add_membership(member, "monthly", _manila_dt(2026, 9, 8 + (low_idx % 10), 17, 30), MembershipStatus.EXPIRED, PaymentMethod.CASH)
                    if low_idx % 2 == 0:
                        add_membership(member, "quarterly", _manila_dt(2026, 10, 10 + (low_idx % 10), 16, 45), MembershipStatus.EXPIRED, PaymentMethod.GCASH)
                    add_membership(member, p_slug, _manila_dt(2026, 11, 18 + (low_idx % 9), 18, 0), MembershipStatus.ACTIVE, methods[(low_idx + 3) % len(methods)])
                low_idx += 1

        # 4. Seed Visits (Sep - Dec 1, 2026) with closed checkouts strictly < now_utc
        keycard_by_mid: Dict[int, MemberKeycard] = {
            kc.member_id: kc
            for kc in (
                await db.execute(select(MemberKeycard).where(MemberKeycard.status == KeycardStatus.ACTIVE))
            )
            .scalars()
            .all()
        }

        def record_visit(m: Member, ci: datetime, co: datetime, vtype: VisitType = VisitType.OPEN_GYM) -> None:
            kc = keycard_by_mid.get(m.id)
            use_rfid = kc is not None and scanner is not None
            db.add(
                Visit(
                    member_id=m.id,
                    recorded_by_user_id=staff_user.id if staff_user else None,
                    keycard_id=kc.id if use_rfid else None,
                    scanner_id=scanner.id if use_rfid else None,
                    checked_in_at=ci,
                    checked_out_at=co,
                    visit_type=vtype,
                    entry_method=EntryMethod.RFID_TAP if use_rfid else EntryMethod.MANUAL,
                    created_at=ci,
                )
            )
            db.add(
                RawTransaction(
                    customer_id=m.id,
                    transaction_type="checkin",
                    transaction_date=ci,
                    amount=None,
                    metadata_json=json.dumps({"visit_type": vtype.value}),
                    created_at=ci,
                )
            )

        high_idx = 0
        med_idx = 0
        low_idx = 0

        for email, member in member_records.items():
            tier = tier_map[email]
            if tier == "HIGH":
                # Active in Sep (6-9 visits) and Oct (3-5 visits), then inactive 17-31 days (Harry = 22 days)
                sep_days = sorted(rng.sample(range(5, 29), 7))
                for d in sep_days:
                    ci = _manila_dt(2026, 9, d, rng.choice([7, 17, 18, 19]), rng.randint(5, 45))
                    record_visit(member, ci, ci + timedelta(minutes=rng.randint(60, 95)))
                oct_days = sorted(rng.sample(range(2, 26), 4))
                for d in oct_days:
                    ci = _manila_dt(2026, 10, d, rng.choice([17, 18, 19]), rng.randint(5, 45))
                    record_visit(member, ci, ci + timedelta(minutes=rng.randint(55, 85)))
                last_gap = 22 if email == "harry.collantes@gmail.com" else (17 + ((high_idx * 2) % 14))
                if last_gap <= 29:
                    # 1-2 early-Nov trailing visits at least `last_gap` days ago (zero visits in last 14d!)
                    ci_last, co_last = _visit_ts_days_ago(now_utc, last_gap, rng)
                    record_visit(member, ci_last, co_last)
                    if last_gap <= 24:
                        ci_prev, co_prev = _visit_ts_days_ago(now_utc, last_gap + 4, rng)
                        record_visit(member, ci_prev, co_prev)
                high_idx += 1

            elif tier == "MEDIUM":
                # Healthy Sep + Oct history, tapering to 6 visits across last 30d (2 in 14d, 4 in prev 14d)
                for d in sorted(rng.sample(range(15, 29), 5)):
                    ci = _manila_dt(2026, 9, d, rng.choice([7, 18, 19]), rng.randint(5, 40))
                    record_visit(member, ci, ci + timedelta(minutes=rng.randint(65, 95)))
                for d in sorted(rng.sample(range(2, 29), 9)):
                    ci = _manila_dt(2026, 10, d, rng.choice([7, 17, 18, 19]), rng.randint(5, 40))
                    record_visit(member, ci, ci + timedelta(minutes=rng.randint(65, 95)))
                for offset in MEDIUM_30D_OFFSETS[med_idx % len(MEDIUM_30D_OFFSETS)]:
                    ci, co = _visit_ts_days_ago(now_utc, offset, rng)
                    record_visit(member, ci, co)
                med_idx += 1

            else:
                # LOW risk: consistent 3-4x/wk across Sep, Oct, Nov, and Nov 29 - Dec 1!
                for d in sorted(rng.sample(range(4, 29), 11)):
                    ci = _manila_dt(2026, 9, d, rng.choice([6, 7, 17, 18, 19]), rng.randint(5, 40))
                    record_visit(member, ci, ci + timedelta(minutes=rng.randint(70, 110)))
                for d in sorted(rng.sample(range(1, 30), 13)):
                    ci = _manila_dt(2026, 10, d, rng.choice([6, 7, 17, 18, 19]), rng.randint(5, 40))
                    record_visit(member, ci, ci + timedelta(minutes=rng.randint(70, 110)))
                # Last 30d: 8 visits in last 14d + 7 visits in prev 14d + check-in on Nov 29/30/Dec 1
                recent_offsets = [0 if low_idx % 2 == 0 else 1, 2 if low_idx % 2 == 0 else 3, 4, 6, 8, 10, 11, 13, 15, 17, 19, 21, 23, 25, 27]
                for offset in recent_offsets:
                    ci, co = _visit_ts_days_ago(now_utc, offset, rng)
                    record_visit(member, ci, co)
                low_idx += 1

        # 5. Seed Paid PT Sessions & PTPayments (Sep, Oct, Nov, Dec 1) + Upcoming Dec 2-4 sessions
        pt_schedule = [
            # (email, coach, pkg_id, scheduled_dt, session_status, payment_ref, pay_method)
            ("gabriel.mendoza@gmail.com", coach_ivan, "muscle-gain-12", _manila_dt(2026, 9, 10, 17, 0), PTSessionStatus.COMPLETED, "DEF-PT-202609-01", "gcash"),
            ("patricia.ilagan@gmail.com", coach_marta, "muscle-gain-12", _manila_dt(2026, 9, 18, 18, 0), PTSessionStatus.COMPLETED, "DEF-PT-202609-02", "maya"),
            ("kenneth.villavicencio@gmail.com", coach_kresler, "cardio-boxing-12", _manila_dt(2026, 9, 25, 19, 0), PTSessionStatus.COMPLETED, "DEF-PT-202609-03", "cash"),
            ("dominic.hernandez@gmail.com", coach_ivan, "muscle-gain-12", _manila_dt(2026, 10, 8, 17, 0), PTSessionStatus.COMPLETED, "DEF-PT-202610-01", "gcash"),
            ("sofia.castillo@gmail.com", coach_marta, "muscle-gain-12", _manila_dt(2026, 10, 15, 18, 0), PTSessionStatus.COMPLETED, "DEF-PT-202610-02", "qr_payment"),
            ("joshua.marasigan@gmail.com", coach_kresler, "boxing-12-90m", _manila_dt(2026, 10, 24, 19, 0), PTSessionStatus.COMPLETED, "DEF-PT-202610-03", "card"),
            ("christian.ramirez@gmail.com", coach_ivan, "muscle-gain-12", _manila_dt(2026, 11, 7, 17, 30), PTSessionStatus.COMPLETED, "DEF-PT-202611-01", "gcash"),
            ("denise.ocampo@gmail.com", coach_marta, "muscle-gain-12", _manila_dt(2026, 11, 16, 18, 0), PTSessionStatus.COMPLETED, "DEF-PT-202611-02", "maya"),
            ("member@thedgym.com", coach_kresler, "cardio-boxing-12", _manila_dt(2026, 11, 25, 19, 0), PTSessionStatus.COMPLETED, "DEF-PT-202611-03", "gcash"),
            # Dec 1 paid PT bookings (also visible on Trainer Dashboard & Admin Finance!)
            ("angelica.mercado@gmail.com", coach_ivan, "muscle-gain-12", _manila_dt(2026, 12, 2, 18, 0), PTSessionStatus.CONFIRMED, "DEF-PT-202612-01", "gcash"),
            ("nicole.reyes@thedgym.com", coach_kresler, "cardio-boxing-12", _manila_dt(2026, 12, 3, 18, 30), PTSessionStatus.CONFIRMED, "DEF-PT-202612-02", "maya"),
        ]
        for idx, (m_email, coach, pkg_id, sched_dt, s_status, pay_ref, p_method) in enumerate(pt_schedule):
            m = member_records.get(m_email) or member_records["erika.atienza@gmail.com"]
            pkg = PT_PACKAGE_MAP[pkg_id]
            paid_ts = _manila_dt(2026, 12, 1, 10 + idx % 6, 15) if sched_dt > now_utc else (sched_dt - timedelta(hours=2))
            pts = PTSession(
                trainer_id=coach.id if coach else None,
                member_id=m.id,
                scheduled_at=sched_dt,
                duration_minutes=pkg.duration_minutes,
                status=s_status,
                notes=f"Seeded PT package: {pkg.name}",
                package_id=pkg.id,
                package_name=pkg.name,
                price_php=pkg.price_php,
                payment_status=PTPaymentStatus.PAID,
                payment_reference=pay_ref,
                created_at=paid_ts,
            )
            db.add(pts)
            await db.flush()
            db.add(
                PTPayment(
                    pt_session_id=pts.id,
                    member_id=m.id,
                    trainer_id=coach.id if coach else None,
                    payer_name_snapshot=m.full_name,
                    member_code_snapshot=m.member_code,
                    trainer_name_snapshot=coach.full_name if coach else "DGym Coach",
                    package_id=pkg.id,
                    package_name_snapshot=pkg.name,
                    paid_amount=pkg.price_php,
                    payment_method=p_method,
                    payment_reference=pay_ref,
                    notes="Paid PT package for defense schedule",
                    paid_at=paid_ts,
                    created_at=paid_ts,
                )
            )
            db.add(
                RawTransaction(
                    customer_id=m.id,
                    transaction_type="pt_booking",
                    transaction_date=paid_ts,
                    amount=pkg.price_php,
                    reference_code=pay_ref,
                    metadata_json=json.dumps({"package_id": pkg.id, "coach": coach.full_name if coach else None}),
                    created_at=paid_ts,
                )
            )

        # 6. Seed Operating Expenses (Sep - Dec 1, 2026)
        for exp_name, cat_name, amt, exp_date, desc in SEEDED_EXPENSES:
            cat = existing_cats[cat_name]
            exp_ts = _manila_dt(exp_date.year, exp_date.month, exp_date.day, 15, 0)
            db.add(
                Expense(
                    name=exp_name,
                    category_id=cat.id,
                    amount=amt,
                    expense_date=exp_date,
                    description=desc,
                    recorded_by_user_id=admin_user.id if admin_user else None,
                    is_archived=False,
                    created_at=exp_ts,
                )
            )

        # 7. Upsert Upcoming Dec 2 & Dec 3 Group Classes & Enroll Retained Members (Low + Medium)
        upcoming_classes = [
            ("TABATA — 6:00 PM Evening Session", ClassType.TABATA, coach_marta, _manila_dt(2026, 12, 2, 18, 0), "Main Functional Turf"),
            ("HIIT — 6:00 PM Evening Session", ClassType.HIIT, coach_kresler, _manila_dt(2026, 12, 3, 18, 0), "Conditioning Zone"),
            ("Barbell Club — Evening Session", ClassType.BARBELL_CLUB, coach_ivan, _manila_dt(2026, 12, 3, 19, 30), "Powerlifting Platforms"),
        ]
        enrolled_emails_pool = [
            "gabriel.mendoza@gmail.com", "patricia.ilagan@gmail.com", "angelica.mercado@gmail.com",
            "sofia.castillo@gmail.com", "erika.atienza@gmail.com", "denise.ocampo@gmail.com",
            "bryan.magtibay@gmail.com", "alyssa.balita@gmail.com", "mark.perez@gmail.com",
            "hannah.salazar@gmail.com", "vince.morales@gmail.com", "member@thedgym.com",
        ]
        for idx, (c_name, c_type, coach, sched_at, loc) in enumerate(upcoming_classes):
            cs = (await db.execute(select(ClassSession).where(ClassSession.name == c_name))).scalar_one_or_none()
            if cs is None:
                cs = ClassSession(
                    name=c_name,
                    description=f"Coach-led {c_type.value} session at The DGym",
                    coach_id=coach.id if coach else None,
                    class_type=c_type,
                    scheduled_at=sched_at,
                    duration_minutes=60,
                    max_capacity=20,
                    status=ClassStatus.SCHEDULED,
                    location=loc,
                )
                db.add(cs)
                await db.flush()
            else:
                cs.coach_id = coach.id if coach else None
                cs.scheduled_at = sched_at
                cs.status = ClassStatus.SCHEDULED
                cs.location = loc

            for e_email in enrolled_emails_pool[idx * 4 : (idx + 1) * 4]:
                m = member_records.get(e_email)
                if m:
                    db.add(ClassEnrollment(member_id=m.id, class_session_id=cs.id, notes="Seeded enrollment"))

        await db.commit()

        # 8. Run Live Analytics & XGBoost Churn Pipeline
        await refresh_all_predictions(db)
        preds = {
            p.customer_id: p
            for p in (await db.execute(select(Prediction))).scalars().all()
        }

        # 9. Generate Ready-to-Send RetentionStrategy for Harry Collantes (09766094592)
        harry = member_records["harry.collantes@gmail.com"]
        harry_pred = preds[harry.id]
        harry_proc = (
            await db.execute(select(ProcessedCustomer).where(ProcessedCustomer.customer_id == harry.id))
        ).scalar_one()
        strategy_payload = generate_heuristic_strategy(harry, harry_pred, harry_proc, active_plan_name="Monthly")
        harry_strategy = RetentionStrategy(
            member_id=harry.id,
            risk_tier=harry_pred.risk_tier,
            churn_probability=harry_pred.churn_probability,
            urgency=strategy_payload["urgency"],
            strategy_title=strategy_payload["strategy_title"],
            diagnosis_summary=strategy_payload["diagnosis_summary"],
            tactical_action_steps=json.dumps(strategy_payload["tactical_action_steps"]),
            offer_title=strategy_payload["offer_title"],
            offer_message=strategy_payload["offer_message"],
            offer_action_text=strategy_payload["offer_action_text"],
            offer_action_url=strategy_payload["offer_action_url"],
            status="generated",
            dispatched_at=None,
        )
        db.add(harry_strategy)
        await db.commit()

        # 10. Print Exact Verification Summary
        def_emails = {m[3].lower() for m in DEFENSE_MEMBERS}
        unsub_emails = {u[1].lower() for u in DEFENSE_USERS}
        seeded_m_users = (await db.execute(select(User).where(func.lower(User.email).in_(def_emails)))).scalars().all()
        seeded_u_users = (await db.execute(select(User).where(func.lower(User.email).in_(unsub_emails)))).scalars().all()
        unique_phones = {u.phone for u in seeded_m_users + seeded_u_users if u.phone}

        print("=== DEFENSE DATASET SEED VERIFICATION ===")
        print(f"Defense Member Users (role=member): {len(seeded_m_users)}")
        print(f"Defense Unsubscribed Users (role=user): {len(seeded_u_users)}")
        print(f"Unique PH Mobile Numbers Across 30 Accounts: {len(unique_phones)}")
        print(
            f"Harry Collantes -> name={harry.full_name} phone={harry.phone} "
            f"textbee_e164={normalize_ph_e164(harry.phone)} member_status={harry.status.value} "
            f"risk_tier={harry_pred.risk_tier} churn_prob={harry_pred.churn_probability:.4f} "
            f"strategy_id={harry_strategy.id} strategy_status={harry_strategy.status}"
        )

        # Tier counts (defense 25 vs total 29)
        tier_counts_all = {"HIGH": 0, "MEDIUM": 0, "LOW": 0}
        tier_counts_def = {"HIGH": 0, "MEDIUM": 0, "LOW": 0}
        for email, m in member_records.items():
            rt = preds[m.id].risk_tier
            tier_counts_all[rt] = tier_counts_all.get(rt, 0) + 1
            if email in def_emails:
                tier_counts_def[rt] = tier_counts_def.get(rt, 0) + 1
        print(f"Defense 25 Risk Breakdown: {tier_counts_def}")
        print(f"All 29 Active Members Risk Breakdown: {tier_counts_all}")

        for label, m in member_records.items():
            if tier_map[label] == "MEDIUM" or label == "harry.collantes@gmail.com":
                pr = preds[m.id]
                print(f"  [{tier_map[label]}] {m.member_code} {m.full_name}: {pr.risk_tier} ({pr.churn_probability:.4f})")

        # Monthly Revenue, PT Income, Expenses, Net Profit & Visits (Sep, Oct, Nov, Dec 2026)
        from app.services.overview_kpis import compute_overview_kpis

        print("\nMonthly Summary (Manila Calendar Bounds via compute_overview_kpis):")
        for mo_num, mo_name in [(9, "2026-09"), (10, "2026-10"), (11, "2026-11"), (12, "2026-12")]:
            kpis = await compute_overview_kpis(db, include_financials=True, year=2026, month=mo_num)
            m_start = _manila_dt(2026, mo_num, 1, 0, 0)
            m_end = _manila_dt(2026 if mo_num < 12 else 2027, mo_num + 1 if mo_num < 12 else 1, 1, 0, 0)
            v_cnt = (
                await db.scalar(
                    select(func.count(Visit.id)).where(Visit.checked_in_at >= m_start, Visit.checked_in_at < m_end)
                )
            ) or 0
            print(
                f"  {mo_name}: TotalRev=PHP {kpis['monthly_income']} "
                f"(PT=PHP {kpis['pt_revenue']}) | Expenses=PHP {kpis['monthly_expenses']} | "
                f"NetProfit=PHP {kpis['profit_loss']} | Payments={kpis['payments_this_month']} | Visits={v_cnt}"
            )


if __name__ == "__main__":
    asyncio.run(seed_defense_dataset())
