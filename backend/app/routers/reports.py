"""
Reports Router — Downloadable CSV & PDF Reports for The DGym / PulseFit.
"""

from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import require_roles
from app.database import get_db
from app.models.user import User, UserRole
from app.services.audit import record_audit_log
from app.services.report_export import (
    ReportFormat,
    ReportType,
    build_report_payload,
    render_csv,
    render_pdf,
)

router = APIRouter(prefix="/api/reports", tags=["Reports"])

_ADMIN_ONLY_REPORT_TYPES = frozenset({"overview", "financial", "expenses", "payments"})


@router.get(
    "/export",
    summary="Export period-filtered gym report in CSV or PDF format",
)
async def export_report(
    request: Request,
    report_type: ReportType = Query(...),
    format: ReportFormat = Query("csv"),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    all_time: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles([UserRole.ADMIN, UserRole.STAFF])),
):
    if report_type in _ADMIN_ONLY_REPORT_TYPES and current_user.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator privileges required for financial and executive reports.",
        )

    try:
        payload = await build_report_payload(
            db,
            report_type=report_type,
            start_date=start_date,
            end_date=end_date,
            year=year,
            month=month,
            all_time=all_time,
            generated_by=current_user.full_name or current_user.email,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if format == "csv":
        content = render_csv(payload)
        media_type = "text/csv; charset=utf-8"
    else:
        content = render_pdf(payload)
        media_type = "application/pdf"

    if payload.start_date is not None and payload.end_date is not None:
        filename = (
            f"thedgym_{report_type}_{payload.start_date.isoformat()}_to_{payload.end_date.isoformat()}.{format}"
        )
    else:
        filename = f"thedgym_{report_type}_all_time.{format}"

    raw_report_type = report_type.value if hasattr(report_type, "value") else str(report_type)
    report_label = raw_report_type.replace("_", " ").lower()
    raw_format = format.value if hasattr(format, "value") else str(format)
    await record_audit_log(
        db,
        action="REPORT_EXPORTED",
        outcome="SUCCESS",
        actor=current_user,
        target_type="report",
        target_id=f"{report_type}:{format}",
        request=request,
        details=f"Exported the {report_label} report as a {raw_format.upper()} file for {payload.period_label}.",
    )
    await db.commit()

    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )
