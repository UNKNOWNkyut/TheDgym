from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field

from app.models.visit import VisitType
from app.models.class_session import ClassType, ClassStatus
from app.models.pt_session import PTSessionStatus
from app.schemas.common_types import UtcDatetime


# Visit Schemas

class VisitCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    member_id: int = Field(..., ge=1)
    visit_type: VisitType = VisitType.WALK_IN
    notes: Optional[str] = Field(None, max_length=1000)


class VisitCheckOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    checked_out_at: Optional[datetime] = None  # defaults to now if omitted


class VisitResponse(BaseModel):
    id: int
    member_id: int
    member_code: Optional[str] = None
    member_name: Optional[str] = None
    visit_type: VisitType
    entry_method: Optional[str] = "manual"
    checked_in_at: UtcDatetime
    checked_out_at: Optional[UtcDatetime] = None
    notes: Optional[str] = None
    recorded_by_user_id: Optional[int] = None
    created_at: UtcDatetime

    class Config:
        from_attributes = True


class DailyVisitCount(BaseModel):
    date: str
    count: int


class VisitDailySummaryResponse(BaseModel):
    start_date: str
    end_date: str
    total_visits: int
    days: List[DailyVisitCount] = []


# Class Session Schemas

class ClassSessionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = Field(None, max_length=2000)
    coach_id: Optional[int] = Field(None, ge=1)
    class_type: ClassType = ClassType.OPEN_GYM
    scheduled_at: datetime
    duration_minutes: int = Field(default=60, ge=15, le=480)
    max_capacity: int = Field(default=20, ge=1, le=200)
    location: Optional[str] = Field(None, max_length=150)
    notes: Optional[str] = Field(None, max_length=1000)


class ClassSessionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(None, min_length=1, max_length=150)
    description: Optional[str] = Field(None, max_length=2000)
    coach_id: Optional[int] = Field(None, ge=1)
    class_type: Optional[ClassType] = None
    scheduled_at: Optional[datetime] = None
    duration_minutes: Optional[int] = Field(None, ge=15, le=480)
    max_capacity: Optional[int] = Field(None, ge=1, le=200)
    status: Optional[ClassStatus] = None
    location: Optional[str] = Field(None, max_length=150)
    notes: Optional[str] = Field(None, max_length=1000)


class EnrollmentResponse(BaseModel):
    id: int
    member_id: int
    member_code: Optional[str] = None
    member_name: Optional[str] = None
    enrolled_at: datetime

    class Config:
        from_attributes = True


class ClassSessionResponse(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    coach_id: Optional[int] = None
    coach_name: Optional[str] = None
    class_type: ClassType
    scheduled_at: datetime
    duration_minutes: int
    max_capacity: int
    enrolled_count: int
    status: ClassStatus
    location: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime
    enrollments: List[EnrollmentResponse] = []

    class Config:
        from_attributes = True


class EnrollMemberCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    member_id: int = Field(..., ge=1)
    notes: Optional[str] = Field(None, max_length=500)


# PT Session Schemas

class PTSessionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    trainer_id: Optional[int] = Field(None, ge=1)
    member_id: int = Field(..., ge=1)
    package_id: Optional[str] = Field(None, max_length=64)
    scheduled_at: datetime
    duration_minutes: int = Field(default=60, ge=15, le=240)
    notes: Optional[str] = Field(None, max_length=1000)
    coach_notes: Optional[str] = Field(None, max_length=1000)


class PTSessionBookCreate(BaseModel):
    """Schema for a Member submitting a PT booking request."""
    model_config = ConfigDict(extra="forbid")

    trainer_id: int = Field(..., ge=1)
    package_id: Optional[str] = Field(None, max_length=64)
    scheduled_at: datetime
    duration_minutes: int = Field(default=60, ge=15, le=240)
    notes: Optional[str] = Field(None, max_length=1000)


class PTSessionApprove(BaseModel):
    model_config = ConfigDict(extra="forbid")

    coach_notes: Optional[str] = Field(None, max_length=1000)


class PTSessionReject(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: Optional[str] = Field(None, max_length=1000)


class PTSessionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    trainer_id: Optional[int] = Field(None, ge=1)
    scheduled_at: Optional[datetime] = None
    duration_minutes: Optional[int] = Field(None, ge=15, le=240)
    status: Optional[PTSessionStatus] = None
    notes: Optional[str] = Field(None, max_length=1000)
    coach_notes: Optional[str] = Field(None, max_length=1000)
    rejection_reason: Optional[str] = Field(None, max_length=1000)


class PTSessionResponse(BaseModel):
    id: int
    trainer_id: Optional[int] = None
    trainer_name: Optional[str] = None
    member_id: int
    member_code: Optional[str] = None
    member_name: Optional[str] = None
    package_id: Optional[str] = None
    package_name: Optional[str] = None
    price_php: Optional[Decimal] = None
    payment_status: str = "unpaid"
    payment_reference: Optional[str] = None
    xendit_invoice_id: Optional[str] = None
    xendit_invoice_url: Optional[str] = None
    scheduled_at: datetime
    duration_minutes: int
    status: PTSessionStatus
    notes: Optional[str] = None
    coach_notes: Optional[str] = None
    rejection_reason: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class TrainerPackageIncomeItem(BaseModel):
    package_id: str
    package_name: str
    bookings_count: int
    revenue: Decimal


class TrainerIncomeTrendPoint(BaseModel):
    label: str
    start_date: date
    end_date: date
    income: Decimal
    count: int = 0


class TrainerPTPaymentItem(BaseModel):
    id: int
    pt_session_id: Optional[int] = None
    member_name: str
    member_code: Optional[str] = None
    package_name: str
    paid_amount: Decimal
    payment_method: str
    payment_reference: str
    paid_at: datetime


class TrainerIncomeResponse(BaseModel):
    trainer_id: Optional[int] = None
    period_label: str
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    total_income: Decimal
    all_time_income: Decimal
    paid_bookings_count: int
    pending_unpaid_count: int = 0
    package_breakdown: List[TrainerPackageIncomeItem] = []
    trend: List[TrainerIncomeTrendPoint] = []
    recent_payments: List[TrainerPTPaymentItem] = []


class TrainerPublicResponse(BaseModel):
    id: int
    full_name: str
    email: str
    specialties: List[str] = []
    bio: Optional[str] = None
    phone: Optional[str] = None

    class Config:
        from_attributes = True

