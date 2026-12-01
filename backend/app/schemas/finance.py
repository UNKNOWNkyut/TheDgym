from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


# EXPENSE CATEGORIES

class ExpenseCategoryCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(
        ...,
        min_length=1,
        max_length=100,
    )

    description: Optional[str] = Field(
        None,
        max_length=1000,
    )


class ExpenseCategoryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(
        None,
        min_length=1,
        max_length=100,
    )

    description: Optional[str] = Field(
        None,
        max_length=1000,
    )

    is_active: Optional[bool] = None


class ExpenseCategoryResponse(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    is_active: bool
    created_by_user_id: Optional[int] = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


# EXPENSES

class ExpenseCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(
        None,
        min_length=1,
        max_length=150,
    )

    category_id: Optional[int] = Field(
        None,
        ge=1,
    )

    amount: Decimal = Field(
        ...,
        gt=0,
        le=Decimal("100000000.00"),
        max_digits=12,
        decimal_places=2,
    )

    expense_date: date

    description: str = Field(
        "",
        max_length=2000,
    )

    receipt_path: Optional[str] = Field(
        None,
        max_length=500,
    )


class ExpenseUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(
        None,
        min_length=1,
        max_length=150,
    )

    category_id: Optional[int] = Field(
        None,
        ge=1,
    )

    amount: Optional[Decimal] = Field(
        None,
        gt=0,
        le=Decimal("100000000.00"),
        max_digits=12,
        decimal_places=2,
    )

    expense_date: Optional[date] = None

    description: Optional[str] = Field(
        None,
        max_length=2000,
    )

    receipt_path: Optional[str] = Field(
        None,
        max_length=500,
    )


class ExpenseResponse(BaseModel):
    id: int

    name: str
    category_id: Optional[int] = None
    category_name: Optional[str] = None

    amount: Decimal
    expense_date: date
    description: str

    receipt_path: Optional[str] = None

    recorded_by_user_id: Optional[int] = None
    recorded_by_name: Optional[str] = None

    is_archived: bool

    created_at: datetime
    updated_at: datetime


# FINANCIAL SUMMARY

class ExpenseCategoryTotal(BaseModel):
    category_id: Optional[int] = None
    category_name: str
    total: Decimal


class FinanceSummaryResponse(BaseModel):
    year: Optional[int] = None
    month: Optional[int] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    period_label: Optional[str] = None

    membership_revenue: Decimal
    pt_revenue: Decimal = Decimal("0.00")
    total_revenue: Decimal = Decimal("0.00")
    total_expenses: Decimal
    profit: Decimal
    expense_count: int = 0
    payment_count: int = 0

    expenses_by_category: list[ExpenseCategoryTotal]


class MonthlyFinancePoint(BaseModel):
    month: int
    month_name: str
    revenue: Decimal
    expenses: Decimal
    net_income: Decimal


class PaymentRecordResponse(BaseModel):
    id: int
    member_id: Optional[int] = None
    member_name: str
    member_code: Optional[str] = None
    plan_name: str
    paid_amount: Decimal
    payment_method: str
    payment_reference: Optional[str] = None
    status: str
    paid_at: datetime


class FinanceTrendPoint(BaseModel):
    label: str
    start_date: date
    end_date: date
    revenue: Decimal
    expenses: Decimal
    net_income: Decimal