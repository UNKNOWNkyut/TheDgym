"""
Report Export Service (CSV & PDF) for The DGym / PulseFit.

Generates period-synchronized CSV (UTF-8 BOM, Excel/LibreOffice formula-safe)
and branded landscape A4 PDF reports directly from the live database using the
shared Asia/Manila (UTC+8) bounds in `overview_kpis`.
"""

import csv
from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal
import io
import re
from typing import Any, List, Literal, Optional, Sequence, Tuple

from fpdf import FPDF
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.security import ensure_utc
from app.models.expense import Expense
from app.models.expense_category import ExpenseCategory
from app.models.member import Member, MemberStatus
from app.models.member_membership import MemberMembership, MembershipStatus
from app.models.pt_payment import PTPayment
from app.models.visit import Visit
from app.services.membership_activation import real_member_filter_clause
from app.services.overview_kpis import (
    MANILA_TZ,
    compute_overview_kpis,
    pt_payment_period_clause,
    resolve_date_range,
    revenue_period_clause,
)

ReportType = Literal["overview", "financial", "expenses", "payments", "visits", "members"]
ReportFormat = Literal["csv", "pdf"]

MAX_EXPORT_ROWS = 5000
_NUMERIC_RE = re.compile(r"^-?\d+(?:\.\d+)?$")


@dataclass
class ReportTableSection:
    heading: str
    columns: List[str]
    rows: List[List[str]]
    col_weights: List[float]


@dataclass
class ReportPayload:
    report_type: ReportType
    title: str
    subtitle: str
    period_label: str
    start_date: Optional[date]
    end_date: Optional[date]
    generated_at_label: str
    generated_by: str
    summary_metrics: List[Tuple[str, str]]
    sections: List[ReportTableSection]


def _csv_safe(value: Any) -> str:
    if value is None:
        return ""
    text = str(value)
    if not text:
        return ""
    first = text[0]
    if first in ("=", "+", "@", "\t", "\r"):
        return "'" + text
    if first == "-" and not _NUMERIC_RE.match(text):
        return "'" + text
    return text


def _pdf_safe(value: Any) -> str:
    if value is None:
        return ""
    text = (
        str(value)
        .replace("\r\n", " ")
        .replace("\n", " ")
        .replace("₱", "PHP ")
        .replace("–", "-")
        .replace("—", "-")
        .replace("’", "'")
        .replace("‘", "'")
        .replace("“", '"')
        .replace("”", '"')
    )
    return text.encode("latin-1", "replace").decode("latin-1")


def _fmt_php(val: Decimal | float | int | str | None) -> str:
    amount = Decimal(str(val or 0)).quantize(Decimal("0.01"))
    return f"PHP {amount:,.2f}"


def _fmt_manila_dt(dt: Optional[datetime]) -> str:
    if dt is None:
        return "-"
    local = ensure_utc(dt).astimezone(MANILA_TZ)
    return local.strftime("%Y-%m-%d %I:%M %p")


def _enum_str(val: Any, fallback: str = "") -> str:
    if val is None:
        return fallback
    return val.value if hasattr(val, "value") else str(val)


def _format_method(val: Any) -> str:
    raw = _enum_str(val, "cash")
    labels = {
        "cash": "Cash",
        "gcash": "GCash",
        "bank_transfer": "Bank Transfer",
        "qr_payment": "QR Payment",
        "credit_card": "Credit Card",
        "debit_card": "Debit Card",
        "maya": "Maya",
        "other": "Other",
    }
    return labels.get(raw.lower(), raw.replace("_", " ").title())


def _resolve_active_plan_name(memberships: Optional[Sequence[MemberMembership]]) -> str:
    if not memberships:
        return "None"
    active = next(
        (m for m in memberships if m.status == MembershipStatus.ACTIVE and (m.plan or m.plan_name_snapshot)),
        None,
    )
    chosen = active or next((m for m in memberships if (m.plan or m.plan_name_snapshot)), None)
    if not chosen:
        return "None"
    return chosen.plan.name if chosen.plan else (chosen.plan_name_snapshot or "Membership Plan")


async def build_report_payload(
    db: AsyncSession,
    *,
    report_type: ReportType,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    year: Optional[int] = None,
    month: Optional[int] = None,
    all_time: bool = False,
    generated_by: str = "Administrator",
) -> ReportPayload:
    allow_all_time = report_type in ("expenses", "visits", "members")
    has_explicit_bounds = any(v is not None for v in (start_date, end_date, year, month))

    if allow_all_time and all_time and not has_explicit_bounds:
        s_date: Optional[date] = None
        e_date: Optional[date] = None
        start_dt: Optional[datetime] = None
        end_dt: Optional[datetime] = None
        period_label = "All Time"
    else:
        resolved = resolve_date_range(
            start_date=start_date,
            end_date=end_date,
            year=year,
            month=month,
            default_current_month=True,
        )
        assert resolved is not None
        s_date, e_date, start_dt, end_dt, period_label = resolved

    generated_at_label = _fmt_manila_dt(datetime.now(timezone.utc)) + " (PH)"

    if report_type == "overview":
        assert s_date is not None and e_date is not None and start_dt is not None and end_dt is not None
        kpis = await compute_overview_kpis(
            db,
            include_financials=True,
            start_date=s_date,
            end_date=e_date,
        )
        period_visits = (
            await db.execute(
                select(Visit.checked_in_at, Visit.checked_out_at).where(
                    Visit.checked_in_at >= start_dt,
                    Visit.checked_in_at < end_dt,
                )
            )
        ).all()
        dwell_mins = [
            (ensure_utc(co) - ensure_utc(ci)).total_seconds() / 60.0
            for ci, co in period_visits
            if co is not None and (ensure_utc(co) - ensure_utc(ci)).total_seconds() >= 180
        ]
        avg_dwell = int(sum(dwell_mins) / len(dwell_mins)) if dwell_mins else 0

        label_expr = func.coalesce(func.nullif(Expense.name, ""), ExpenseCategory.name, "General")
        exp_cat_rows = (
            await db.execute(
                select(label_expr, func.coalesce(func.sum(Expense.amount), 0))
                .select_from(Expense)
                .outerjoin(ExpenseCategory, Expense.category_id == ExpenseCategory.id)
                .where(
                    Expense.is_archived.is_(False),
                    Expense.expense_date >= s_date,
                    Expense.expense_date <= e_date,
                )
                .group_by(label_expr)
                .order_by(func.sum(Expense.amount).desc())
            )
        ).all()

        income_dec = Decimal(kpis["monthly_income"] or "0.00")
        exp_dec = Decimal(kpis["monthly_expenses"] or "0.00")
        profit_dec = Decimal(kpis["profit_loss"] or "0.00")

        summary_metrics = [
            ("Active Members", str(kpis["active"])),
            ("Expired Members", str(kpis["expired"])),
            ("New Members", str(kpis["new_members_this_month"])),
            ("Renewals", str(kpis["renewals_this_month"])),
            ("Payments Count", str(kpis["payments_this_month"] or 0)),
            ("Revenue", _fmt_php(income_dec)),
            ("Total Expenses", _fmt_php(exp_dec)),
            ("Net Profit / Loss", _fmt_php(profit_dec)),
            ("Period Check-Ins", str(len(period_visits))),
            ("Avg Dwell Time", f"{avg_dwell} mins"),
        ]

        sections = [
            ReportTableSection(
                heading="Executive KPI Breakdown",
                columns=["Metric", "Value"],
                rows=[[k, v] for k, v in summary_metrics],
                col_weights=[1.6, 1.0],
            ),
            ReportTableSection(
                heading="Expense Breakdown by Category",
                columns=["Category / Item", "Amount (PHP)"],
                rows=[[str(cat), _fmt_php(total)] for cat, total in exp_cat_rows]
                or [["No recorded expenses in period", _fmt_php(0)]],
                col_weights=[2.0, 1.0],
            ),
        ]
        return ReportPayload(
            report_type=report_type,
            title="Executive Overview Report",
            subtitle="Member Activity, Revenue, Expenses & Operations",
            period_label=period_label,
            start_date=s_date,
            end_date=e_date,
            generated_at_label=generated_at_label,
            generated_by=generated_by,
            summary_metrics=summary_metrics,
            sections=sections,
        )

    if report_type == "financial":
        assert s_date is not None and e_date is not None and start_dt is not None and end_dt is not None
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

        exp_row = (
            await db.execute(
                select(
                    func.coalesce(func.sum(Expense.amount), 0),
                    func.count(Expense.id),
                ).where(
                    Expense.is_archived.is_(False),
                    Expense.expense_date >= s_date,
                    Expense.expense_date <= e_date,
                )
            )
        ).one()
        total_expenses = Decimal(exp_row[0] or 0)
        expense_count = int(exp_row[1] or 0)
        net_profit = total_revenue - total_expenses

        label_expr = func.coalesce(func.nullif(Expense.name, ""), ExpenseCategory.name, "General")
        exp_cat_rows = (
            await db.execute(
                select(label_expr, func.coalesce(func.sum(Expense.amount), 0))
                .select_from(Expense)
                .outerjoin(ExpenseCategory, Expense.category_id == ExpenseCategory.id)
                .where(
                    Expense.is_archived.is_(False),
                    Expense.expense_date >= s_date,
                    Expense.expense_date <= e_date,
                )
                .group_by(label_expr)
                .order_by(func.sum(Expense.amount).desc())
            )
        ).all()

        pay_rows_raw = (
            await db.execute(
                select(MemberMembership)
                .options(selectinload(MemberMembership.member), selectinload(MemberMembership.plan))
                .where(
                    MemberMembership.status != MembershipStatus.CANCELLED,
                    MemberMembership.paid_amount.is_not(None),
                    MemberMembership.paid_amount > 0,
                    revenue_period_clause(start_dt, end_dt),
                )
                .order_by(MemberMembership.created_at.desc(), MemberMembership.id.desc())
                .limit(MAX_EXPORT_ROWS + 1)
            )
        ).scalars().all()
        pay_truncated = len(pay_rows_raw) > MAX_EXPORT_ROWS
        pay_rows_raw = pay_rows_raw[:MAX_EXPORT_ROWS]
        pay_table_rows = [
            [
                _fmt_manila_dt(ms.created_at or ms.start_date),
                ms.member.full_name if ms.member else (ms.payer_name_snapshot or "Former Member"),
                ms.member.member_code if ms.member else "-",
                ms.plan.name if ms.plan else (ms.plan_name_snapshot or "Membership Plan"),
                _format_method(ms.payment_method),
                _enum_str(ms.status, "active").title(),
                _fmt_php(ms.paid_amount),
            ]
            for ms in pay_rows_raw
        ]
        pt_pay_rows_raw = (
            await db.execute(
                select(PTPayment)
                .options(selectinload(PTPayment.member))
                .where(
                    PTPayment.paid_amount > 0,
                    pt_payment_period_clause(start_dt, end_dt),
                )
                .order_by(PTPayment.paid_at.desc(), PTPayment.id.desc())
                .limit(MAX_EXPORT_ROWS + 1)
            )
        ).scalars().all()
        pay_table_rows.extend(
            [
                [
                    _fmt_manila_dt(pt.paid_at),
                    pt.member.full_name if pt.member else pt.payer_name_snapshot,
                    pt.member.member_code if pt.member else (pt.member_code_snapshot or "-"),
                    f"PT - {pt.package_name_snapshot}",
                    _format_method(pt.payment_method),
                    "Paid",
                    _fmt_php(pt.paid_amount),
                ]
                for pt in pt_pay_rows_raw[:MAX_EXPORT_ROWS]
            ]
        )
        pay_table_rows.sort(key=lambda r: r[0], reverse=True)
        pay_table_rows = pay_table_rows[:MAX_EXPORT_ROWS]
        if pay_truncated or len(pt_pay_rows_raw) > MAX_EXPORT_ROWS:
            pay_table_rows.append([f"Notice: truncated to first {MAX_EXPORT_ROWS} rows.", "", "", "", "", "", ""])

        exp_rows_raw = (
            await db.execute(
                select(Expense)
                .options(selectinload(Expense.category))
                .where(
                    Expense.is_archived.is_(False),
                    Expense.expense_date >= s_date,
                    Expense.expense_date <= e_date,
                )
                .order_by(Expense.expense_date.desc(), Expense.id.desc())
                .limit(MAX_EXPORT_ROWS + 1)
            )
        ).scalars().all()
        exp_truncated = len(exp_rows_raw) > MAX_EXPORT_ROWS
        exp_rows_raw = exp_rows_raw[:MAX_EXPORT_ROWS]
        exp_table_rows = [
            [
                e.expense_date.isoformat(),
                e.category.name if e.category else "General",
                (e.name or "").strip() or (e.category.name if e.category else "Expense"),
                (e.description or "").strip() or "-",
                _fmt_php(e.amount),
            ]
            for e in exp_rows_raw
        ]
        if exp_truncated:
            exp_table_rows.append([f"Notice: truncated to first {MAX_EXPORT_ROWS} rows.", "", "", "", ""])

        summary_metrics = [
            ("Total Revenue", _fmt_php(total_revenue)),
            ("Membership Revenue", _fmt_php(membership_revenue)),
            ("PT Revenue", _fmt_php(pt_revenue)),
            ("Total Expenses", _fmt_php(total_expenses)),
            ("Net Profit / Loss", _fmt_php(net_profit)),
            ("Paid Transactions", str(payment_count)),
            ("Expense Entries", str(expense_count)),
        ]
        sections = [
            ReportTableSection(
                heading="Expenses by Category",
                columns=["Category / Item", "Amount (PHP)"],
                rows=[[str(cat), _fmt_php(total)] for cat, total in exp_cat_rows]
                or [["No recorded expenses in period", _fmt_php(0)]],
                col_weights=[2.0, 1.0],
            ),
            ReportTableSection(
                heading="Membership Payments",
                columns=["Date (PH)", "Member", "Code", "Plan", "Method", "Status", "Amount (PHP)"],
                rows=pay_table_rows or [["No paid memberships in period", "", "", "", "", "", ""]],
                col_weights=[1.4, 1.5, 0.85, 1.3, 1.0, 0.75, 1.1],
            ),
            ReportTableSection(
                heading="Operating Expenses",
                columns=["Date", "Category", "Expense", "Description", "Amount (PHP)"],
                rows=exp_table_rows or [["No expenses recorded in period", "", "", "", ""]],
                col_weights=[0.95, 1.2, 1.4, 2.2, 1.05],
            ),
        ]
        return ReportPayload(
            report_type=report_type,
            title="Financial Statement Report",
            subtitle="Revenue, Expenses & Profit/Loss Ledger",
            period_label=period_label,
            start_date=s_date,
            end_date=e_date,
            generated_at_label=generated_at_label,
            generated_by=generated_by,
            summary_metrics=summary_metrics,
            sections=sections,
        )

    if report_type == "expenses":
        stmt = (
            select(Expense)
            .options(selectinload(Expense.category), selectinload(Expense.recorded_by))
            .where(Expense.is_archived.is_(False))
            .order_by(Expense.expense_date.desc(), Expense.id.desc())
            .limit(MAX_EXPORT_ROWS + 1)
        )
        cat_stmt = (
            select(
                func.coalesce(ExpenseCategory.name, func.nullif(Expense.name, ""), "General"),
                func.coalesce(func.sum(Expense.amount), 0),
                func.count(Expense.id),
            )
            .select_from(Expense)
            .outerjoin(ExpenseCategory, Expense.category_id == ExpenseCategory.id)
            .where(Expense.is_archived.is_(False))
            .group_by(func.coalesce(ExpenseCategory.name, func.nullif(Expense.name, ""), "General"))
            .order_by(func.sum(Expense.amount).desc())
        )
        totals_stmt = select(func.coalesce(func.sum(Expense.amount), 0), func.count(Expense.id)).where(
            Expense.is_archived.is_(False)
        )
        if s_date is not None and e_date is not None:
            stmt = stmt.where(Expense.expense_date >= s_date, Expense.expense_date <= e_date)
            cat_stmt = cat_stmt.where(Expense.expense_date >= s_date, Expense.expense_date <= e_date)
            totals_stmt = totals_stmt.where(Expense.expense_date >= s_date, Expense.expense_date <= e_date)

        tot_row = (await db.execute(totals_stmt)).one()
        total_expenses = Decimal(tot_row[0] or 0)
        expense_count = int(tot_row[1] or 0)
        cat_rows = (await db.execute(cat_stmt)).all()
        rows_raw = (await db.execute(stmt)).scalars().all()
        truncated = len(rows_raw) > MAX_EXPORT_ROWS
        rows_raw = rows_raw[:MAX_EXPORT_ROWS]

        ledger_rows = [
            [
                e.expense_date.isoformat(),
                e.category.name if e.category else "General",
                (e.name or "").strip() or (e.category.name if e.category else "Expense"),
                (e.description or "").strip() or "-",
                e.recorded_by.full_name if e.recorded_by else "-",
                _fmt_php(e.amount),
            ]
            for e in rows_raw
        ]
        if truncated:
            ledger_rows.append([f"Notice: truncated to first {MAX_EXPORT_ROWS} rows.", "", "", "", "", ""])

        summary_metrics = [
            ("Expense Entries", str(expense_count)),
            ("Total Expenses", _fmt_php(total_expenses)),
            ("Categories Count", str(len(cat_rows))),
        ]
        sections = [
            ReportTableSection(
                heading="Category Totals",
                columns=["Category", "Entries", "Amount (PHP)"],
                rows=[[str(cat), str(int(cnt)), _fmt_php(amt)] for cat, amt, cnt in cat_rows]
                or [["No recorded expenses", "0", _fmt_php(0)]],
                col_weights=[2.0, 0.8, 1.2],
            ),
            ReportTableSection(
                heading="Expense Ledger",
                columns=["Date", "Category", "Name", "Description", "Recorded By", "Amount (PHP)"],
                rows=ledger_rows or [["No expenses found in range", "", "", "", "", ""]],
                col_weights=[0.95, 1.15, 1.3, 2.0, 1.15, 1.05],
            ),
        ]
        return ReportPayload(
            report_type=report_type,
            title="Expenses Ledger Report",
            subtitle="Operating Expenses & Category Breakdown",
            period_label=period_label,
            start_date=s_date,
            end_date=e_date,
            generated_at_label=generated_at_label,
            generated_by=generated_by,
            summary_metrics=summary_metrics,
            sections=sections,
        )

    if report_type == "payments":
        assert start_dt is not None and end_dt is not None
        rows_raw = (
            await db.execute(
                select(MemberMembership)
                .options(selectinload(MemberMembership.member), selectinload(MemberMembership.plan))
                .where(
                    MemberMembership.status != MembershipStatus.CANCELLED,
                    MemberMembership.paid_amount.is_not(None),
                    MemberMembership.paid_amount > 0,
                    revenue_period_clause(start_dt, end_dt),
                )
                .order_by(MemberMembership.created_at.desc(), MemberMembership.id.desc())
                .limit(MAX_EXPORT_ROWS + 1)
            )
        ).scalars().all()
        truncated = len(rows_raw) > MAX_EXPORT_ROWS
        rows_raw = rows_raw[:MAX_EXPORT_ROWS]

        tot_row = (
            await db.execute(
                select(
                    func.coalesce(func.sum(MemberMembership.paid_amount), 0),
                    func.count(MemberMembership.id),
                ).where(
                    MemberMembership.status != MembershipStatus.CANCELLED,
                    MemberMembership.paid_amount.is_not(None),
                    MemberMembership.paid_amount > 0,
                    revenue_period_clause(start_dt, end_dt),
                )
            )
        ).one()
        pt_tot_row = (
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
        total_revenue = Decimal(tot_row[0] or 0) + Decimal(pt_tot_row[0] or 0)
        payment_count = int(tot_row[1] or 0) + int(pt_tot_row[1] or 0)

        pt_rows_raw = (
            await db.execute(
                select(PTPayment)
                .options(selectinload(PTPayment.member))
                .where(
                    PTPayment.paid_amount > 0,
                    pt_payment_period_clause(start_dt, end_dt),
                )
                .order_by(PTPayment.paid_at.desc(), PTPayment.id.desc())
                .limit(MAX_EXPORT_ROWS + 1)
            )
        ).scalars().all()

        mem_method_rows = (
            await db.execute(
                select(
                    MemberMembership.payment_method,
                    func.count(MemberMembership.id),
                    func.coalesce(func.sum(MemberMembership.paid_amount), 0),
                )
                .where(
                    MemberMembership.status != MembershipStatus.CANCELLED,
                    MemberMembership.paid_amount.is_not(None),
                    MemberMembership.paid_amount > 0,
                    revenue_period_clause(start_dt, end_dt),
                )
                .group_by(MemberMembership.payment_method)
            )
        ).all()
        pt_method_rows = (
            await db.execute(
                select(
                    PTPayment.payment_method,
                    func.count(PTPayment.id),
                    func.coalesce(func.sum(PTPayment.paid_amount), 0),
                )
                .where(
                    PTPayment.paid_amount > 0,
                    pt_payment_period_clause(start_dt, end_dt),
                )
                .group_by(PTPayment.payment_method)
            )
        ).all()
        merged_methods: dict[str, list[Decimal | int]] = {}
        for pm, cnt, amt in [*mem_method_rows, *pt_method_rows]:
            key = _enum_str(pm, "other")
            entry = merged_methods.setdefault(key, [0, Decimal(0)])
            entry[0] = int(entry[0]) + int(cnt or 0)
            entry[1] = Decimal(entry[1]) + Decimal(amt or 0)
        method_rows = sorted(
            [(pm, cnt_amt[0], cnt_amt[1]) for pm, cnt_amt in merged_methods.items()],
            key=lambda item: Decimal(item[2]),
            reverse=True,
        )

        tx_rows = [
            [
                _fmt_manila_dt(ms.created_at or ms.start_date),
                ms.member.full_name if ms.member else (ms.payer_name_snapshot or "Former Member"),
                ms.member.member_code if ms.member else "-",
                ms.plan.name if ms.plan else (ms.plan_name_snapshot or "Membership Plan"),
                _format_method(ms.payment_method),
                ms.payment_reference or "-",
                _enum_str(ms.status, "active").title(),
                _fmt_php(ms.paid_amount),
            ]
            for ms in rows_raw
        ]
        tx_rows.extend(
            [
                [
                    _fmt_manila_dt(pt.paid_at),
                    pt.member.full_name if pt.member else pt.payer_name_snapshot,
                    pt.member.member_code if pt.member else (pt.member_code_snapshot or "-"),
                    f"PT - {pt.package_name_snapshot}",
                    _format_method(pt.payment_method),
                    pt.payment_reference or "-",
                    "Paid",
                    _fmt_php(pt.paid_amount),
                ]
                for pt in pt_rows_raw[:MAX_EXPORT_ROWS]
            ]
        )
        tx_rows.sort(key=lambda r: r[0], reverse=True)
        tx_rows = tx_rows[:MAX_EXPORT_ROWS]
        if truncated or len(pt_rows_raw) > MAX_EXPORT_ROWS:
            tx_rows.append([f"Notice: truncated to first {MAX_EXPORT_ROWS} rows.", "", "", "", "", "", "", ""])

        summary_metrics = [
            ("Total Payments", str(payment_count)),
            ("Total Revenue", _fmt_php(total_revenue)),
            ("Payment Methods Used", str(len(method_rows))),
        ]
        sections = [
            ReportTableSection(
                heading="Revenue by Payment Method",
                columns=["Payment Method", "Transactions", "Revenue (PHP)"],
                rows=[[_format_method(pm), str(int(cnt)), _fmt_php(amt)] for pm, cnt, amt in method_rows]
                or [["No payments recorded", "0", _fmt_php(0)]],
                col_weights=[1.8, 0.9, 1.3],
            ),
            ReportTableSection(
                heading="Payment Transactions",
                columns=["Date (PH)", "Member", "Code", "Plan", "Method", "Reference", "Status", "Amount (PHP)"],
                rows=tx_rows or [["No paid transactions in range", "", "", "", "", "", "", ""]],
                col_weights=[1.35, 1.35, 0.8, 1.2, 0.95, 1.15, 0.75, 1.0],
            ),
        ]
        return ReportPayload(
            report_type=report_type,
            title="Membership Payments Report",
            subtitle="Paid Subscriptions & Payment Channel Breakdown",
            period_label=period_label,
            start_date=s_date,
            end_date=e_date,
            generated_at_label=generated_at_label,
            generated_by=generated_by,
            summary_metrics=summary_metrics,
            sections=sections,
        )

    if report_type == "visits":
        stmt = (
            select(Visit)
            .options(selectinload(Visit.member))
            .order_by(Visit.checked_in_at.desc(), Visit.id.desc())
            .limit(MAX_EXPORT_ROWS + 1)
        )
        agg_stmt = select(
            func.count(Visit.id),
            func.coalesce(func.sum(case((Visit.checked_out_at.is_not(None), 1), else_=0)), 0),
            func.coalesce(func.sum(case((Visit.checked_out_at.is_(None), 1), else_=0)), 0),
        )
        dwell_stmt = select(Visit.checked_in_at, Visit.checked_out_at).where(Visit.checked_out_at.is_not(None))
        if start_dt is not None and end_dt is not None:
            cond = and_(Visit.checked_in_at >= start_dt, Visit.checked_in_at < end_dt)
            stmt = stmt.where(cond)
            agg_stmt = agg_stmt.where(cond)
            dwell_stmt = dwell_stmt.where(cond)

        agg_row = (await db.execute(agg_stmt)).one()
        total_checkins = int(agg_row[0] or 0)
        completed_sessions = int(agg_row[1] or 0)
        currently_in_gym = int(agg_row[2] or 0)

        dwell_pairs = (await db.execute(dwell_stmt)).all()
        dwell_mins = [
            (ensure_utc(co) - ensure_utc(ci)).total_seconds() / 60.0
            for ci, co in dwell_pairs
            if (ensure_utc(co) - ensure_utc(ci)).total_seconds() >= 180
        ]
        avg_dwell = int(sum(dwell_mins) / len(dwell_mins)) if dwell_mins else 0

        rows_raw = (await db.execute(stmt)).scalars().all()
        truncated = len(rows_raw) > MAX_EXPORT_ROWS
        rows_raw = rows_raw[:MAX_EXPORT_ROWS]

        visit_rows: List[List[str]] = []
        for v in rows_raw:
            dwell_str = "In Gym"
            if v.checked_out_at is not None:
                mins = max(0, int(round((ensure_utc(v.checked_out_at) - ensure_utc(v.checked_in_at)).total_seconds() / 60.0)))
                dwell_str = str(mins)
            visit_rows.append(
                [
                    _fmt_manila_dt(v.checked_in_at),
                    _fmt_manila_dt(v.checked_out_at) if v.checked_out_at else "Active",
                    dwell_str,
                    v.member.member_code if v.member else "-",
                    v.member.full_name if v.member else f"Member #{v.member_id}",
                    _enum_str(v.visit_type, "walk_in").replace("_", " ").title(),
                    _enum_str(v.entry_method, "manual").replace("_", " ").upper(),
                    (v.notes or "").strip() or "-",
                ]
            )
        if truncated:
            visit_rows.append([f"Notice: truncated to first {MAX_EXPORT_ROWS} rows.", "", "", "", "", "", "", ""])

        summary_metrics = [
            ("Total Check-Ins", str(total_checkins)),
            ("Completed Sessions", str(completed_sessions)),
            ("Currently In Gym", str(currently_in_gym)),
            ("Avg Dwell Time (mins)", str(avg_dwell)),
        ]
        sections = [
            ReportTableSection(
                heading="Attendance Log",
                columns=["Check-In (PH)", "Check-Out (PH)", "Dwell (min)", "Code", "Member", "Type", "Method", "Notes"],
                rows=visit_rows or [["No visits recorded in range", "", "", "", "", "", "", ""]],
                col_weights=[1.3, 1.3, 0.7, 0.85, 1.4, 0.85, 0.8, 1.5],
            )
        ]
        return ReportPayload(
            report_type=report_type,
            title="Gym Attendance & Visits Report",
            subtitle="Check-In Activity, Entry Methods & Dwell Duration",
            period_label=period_label,
            start_date=s_date,
            end_date=e_date,
            generated_at_label=generated_at_label,
            generated_by=generated_by,
            summary_metrics=summary_metrics,
            sections=sections,
        )

    # report_type == "members"
    stmt = (
        select(Member)
        .options(selectinload(Member.memberships).selectinload(MemberMembership.plan))
        .where(real_member_filter_clause())
        .order_by(Member.joined_at.desc(), Member.id.desc())
        .limit(MAX_EXPORT_ROWS + 1)
    )
    cnt_stmt = select(
        func.count(Member.id),
        func.coalesce(func.sum(case((Member.status == MemberStatus.ACTIVE, 1), else_=0)), 0),
        func.coalesce(func.sum(case((Member.status == MemberStatus.EXPIRED, 1), else_=0)), 0),
        func.coalesce(
            func.sum(
                case(
                    (Member.status.in_([MemberStatus.INACTIVE, MemberStatus.SUSPENDED]), 1),
                    else_=0,
                )
            ),
            0,
        ),
    ).where(real_member_filter_clause())

    if start_dt is not None and end_dt is not None:
        cond = and_(Member.joined_at >= start_dt, Member.joined_at < end_dt)
        stmt = stmt.where(cond)
        cnt_stmt = cnt_stmt.where(cond)

    cnt_row = (await db.execute(cnt_stmt)).one()
    total_listed = int(cnt_row[0] or 0)
    active_cnt = int(cnt_row[1] or 0)
    expired_cnt = int(cnt_row[2] or 0)
    other_cnt = int(cnt_row[3] or 0)

    rows_raw = (await db.execute(stmt)).scalars().all()
    truncated = len(rows_raw) > MAX_EXPORT_ROWS
    rows_raw = rows_raw[:MAX_EXPORT_ROWS]

    member_rows = [
        [
            m.member_code,
            m.full_name,
            m.email or "-",
            m.phone or "-",
            _enum_str(m.status, "inactive").title(),
            _resolve_active_plan_name(m.memberships),
            _fmt_manila_dt(m.joined_at),
        ]
        for m in rows_raw
    ]
    if truncated:
        member_rows.append([f"Notice: truncated to first {MAX_EXPORT_ROWS} rows.", "", "", "", "", "", ""])

    summary_metrics = [
        ("Total Listed", str(total_listed)),
        ("Active", str(active_cnt)),
        ("Expired", str(expired_cnt)),
        ("Inactive / Suspended", str(other_cnt)),
    ]
    sections = [
        ReportTableSection(
            heading="Member Roster",
            columns=["Code", "Full Name", "Email", "Phone", "Status", "Current Plan", "Joined (PH)"],
            rows=member_rows or [["No members found in range", "", "", "", "", "", ""]],
            col_weights=[0.85, 1.4, 1.7, 1.0, 0.8, 1.25, 1.3],
        )
    ]
    return ReportPayload(
        report_type=report_type,
        title="Member Roster Report",
        subtitle="Registered Gym Members, Plans & Statuses",
        period_label=period_label,
        start_date=s_date,
        end_date=e_date,
        generated_at_label=generated_at_label,
        generated_by=generated_by,
        summary_metrics=summary_metrics,
        sections=sections,
    )


def render_csv(payload: ReportPayload) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\r\n")

    writer.writerow(["The DGym - PulseFit (Rosario, Batangas)"])
    writer.writerow([_csv_safe(payload.title)])
    writer.writerow(["Period", _csv_safe(payload.period_label)])
    writer.writerow(["Generated At", _csv_safe(payload.generated_at_label)])
    writer.writerow(["Generated By", _csv_safe(payload.generated_by)])
    writer.writerow([])

    writer.writerow(["SUMMARY METRICS"])
    writer.writerow(["Metric", "Value"])
    for label, val in payload.summary_metrics:
        writer.writerow([_csv_safe(label), _csv_safe(val)])

    for section in payload.sections:
        writer.writerow([])
        writer.writerow([_csv_safe(section.heading.upper())])
        writer.writerow([_csv_safe(c) for c in section.columns])
        for row in section.rows:
            writer.writerow([_csv_safe(cell) for cell in row])

    return buf.getvalue().encode("utf-8-sig")


class _DGymReportPDF(FPDF):
    def __init__(self, payload: ReportPayload) -> None:
        super().__init__(orientation="L", unit="mm", format="A4")
        self.payload = payload
        self.set_margins(12, 26, 12)
        self.set_auto_page_break(auto=True, margin=14)
        self.alias_nb_pages()

    def header(self) -> None:
        # Dark obsidian banner matching #09080A + #E50913 red stripe
        self.set_fill_color(9, 8, 10)
        self.rect(0, 0, self.w, 20, "F")
        self.set_fill_color(229, 9, 19)
        self.rect(0, 20, self.w, 1.5, "F")

        self.set_xy(12, 4.5)
        self.set_font("Helvetica", "B", 13)
        self.set_text_color(255, 255, 255)
        self.cell(120, 6, "THE DGYM | PULSEFIT", new_x="RIGHT", new_y="TOP")

        self.set_xy(12, 11.2)
        self.set_font("Helvetica", "", 8.5)
        self.set_text_color(205, 205, 212)
        self.cell(140, 5, _pdf_safe(self.payload.subtitle))

        self.set_xy(self.w - 152, 4.5)
        self.set_font("Helvetica", "B", 11)
        self.set_text_color(255, 255, 255)
        self.cell(140, 6, _pdf_safe(self.payload.title), align="R")

        self.set_xy(self.w - 152, 11.2)
        self.set_font("Helvetica", "", 8.5)
        self.set_text_color(240, 240, 244)
        self.cell(140, 5, _pdf_safe(f"Period: {self.payload.period_label}"), align="R")

        self.set_xy(12, 26)

    def footer(self) -> None:
        self.set_y(-10.5)
        self.set_draw_color(220, 220, 226)
        self.line(12, self.get_y() - 1, self.w - 12, self.get_y() - 1)
        self.set_font("Helvetica", "", 7.5)
        self.set_text_color(107, 107, 107)
        footer_text = _pdf_safe(
            f"Carandang St., Brgy. Namuco, Rosario, Batangas  |  "
            f"Generated by {self.payload.generated_by} on {self.payload.generated_at_label}"
        )
        self.cell(self.w - 54, 5, footer_text, align="L")
        self.cell(30, 5, f"Page {self.page_no()} of {{nb}}", align="R")


def _fit_cell_text(pdf: FPDF, text: str, max_width: float) -> str:
    safe = _pdf_safe(text)
    if pdf.get_string_width(safe) <= max_width:
        return safe
    ellipsis = "..."
    ell_w = pdf.get_string_width(ellipsis)
    lo, hi = 0, len(safe)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if pdf.get_string_width(safe[:mid]) + ell_w <= max_width:
            lo = mid
        else:
            hi = mid - 1
    return (safe[:lo] + ellipsis) if lo > 0 else ellipsis


def render_pdf(payload: ReportPayload) -> bytes:
    pdf = _DGymReportPDF(payload)
    pdf.add_page()

    usable_w = pdf.w - 24  # 273mm on A4 Landscape

    # Summary KPI cards (4 per row)
    if payload.summary_metrics:
        cards_per_row = min(4, max(1, len(payload.summary_metrics)))
        gap = 3.5
        card_w = (usable_w - gap * (cards_per_row - 1)) / cards_per_row
        card_h = 15.5
        start_x = 12.0
        y = pdf.get_y()

        for idx, (label, val) in enumerate(payload.summary_metrics):
            col_i = idx % cards_per_row
            if idx > 0 and col_i == 0:
                y += card_h + 3.0
                if y + card_h > pdf.page_break_trigger:
                    pdf.add_page()
                    y = pdf.get_y()
            x = start_x + col_i * (card_w + gap)
            pdf.set_fill_color(244, 244, 246)
            pdf.set_draw_color(224, 224, 230)
            pdf.rect(x, y, card_w, card_h, "DF")

            pdf.set_xy(x + 3, y + 2.5)
            pdf.set_font("Helvetica", "B", 7.2)
            pdf.set_text_color(107, 107, 107)
            pdf.cell(card_w - 6, 4, _fit_cell_text(pdf, label.upper(), card_w - 6))

            pdf.set_xy(x + 3, y + 7.2)
            pdf.set_font("Helvetica", "B", 10.5)
            pdf.set_text_color(24, 24, 27)
            pdf.cell(card_w - 6, 6, _fit_cell_text(pdf, val, card_w - 6))

        pdf.set_y(y + card_h + 6.5)

    # Data sections
    for section in payload.sections:
        if pdf.get_y() + 20 > pdf.page_break_trigger:
            pdf.add_page()

        pdf.set_font("Helvetica", "B", 10.5)
        pdf.set_text_color(24, 24, 27)
        pdf.cell(usable_w, 6.5, _pdf_safe(section.heading), new_x="LMARGIN", new_y="NEXT")
        pdf.ln(0.8)

        total_weight = sum(section.col_weights) or float(len(section.columns))
        col_widths = [(w / total_weight) * usable_w for w in section.col_weights]

        def draw_table_header() -> None:
            pdf.set_fill_color(33, 33, 33)
            pdf.set_draw_color(33, 33, 33)
            pdf.set_text_color(255, 255, 255)
            pdf.set_font("Helvetica", "B", 8.0)
            for col_idx, col_name in enumerate(section.columns):
                align = "R" if "amount" in col_name.lower() or "revenue" in col_name.lower() else "L"
                pdf.cell(
                    col_widths[col_idx],
                    7.2,
                    _fit_cell_text(pdf, col_name, col_widths[col_idx] - 3),
                    border=1,
                    align=align,
                    fill=True,
                )
            pdf.ln()

        draw_table_header()

        row_h = 6.6
        for r_idx, row in enumerate(section.rows):
            if pdf.get_y() + row_h > pdf.page_break_trigger:
                pdf.add_page()
                pdf.set_font("Helvetica", "B", 9.5)
                pdf.set_text_color(87, 87, 87)
                pdf.cell(usable_w, 5.5, _pdf_safe(f"{section.heading} (cont.)"), new_x="LMARGIN", new_y="NEXT")
                draw_table_header()

            if r_idx % 2 == 0:
                pdf.set_fill_color(255, 255, 255)
            else:
                pdf.set_fill_color(248, 248, 250)
            pdf.set_draw_color(228, 228, 231)
            pdf.set_text_color(33, 33, 33)
            pdf.set_font("Helvetica", "", 7.9)

            for col_idx in range(len(section.columns)):
                val = row[col_idx] if col_idx < len(row) else ""
                col_title = section.columns[col_idx].lower()
                align = (
                    "R"
                    if ("amount" in col_title or "revenue" in col_title or col_title in ("entries", "transactions", "dwell (min)"))
                    else "L"
                )
                pdf.cell(
                    col_widths[col_idx],
                    row_h,
                    _fit_cell_text(pdf, val, col_widths[col_idx] - 3),
                    border="B",
                    align=align,
                    fill=True,
                )
            pdf.ln()

        pdf.ln(5.5)

    return bytes(pdf.output())
