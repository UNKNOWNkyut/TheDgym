from datetime import datetime
from typing import List, Optional, Dict, Any
from pydantic import BaseModel


class HourlyCheckinStat(BaseModel):
    hour: int
    hour_label: str
    count: int


class ClassPopularityStat(BaseModel):
    name: str
    class_type: str
    total_enrollments: int


class DailyVisitStat(BaseModel):
    date: str
    label: str
    count: int


class MonthlyMemberJoinStat(BaseModel):
    month: int
    label: str
    joined_count: int
    active_count: int


class RiskTierTrendPoint(BaseModel):
    date: str
    label: str
    low_risk: int
    medium_risk: int
    high_risk: int


class AnalyticsOverviewResponse(BaseModel):
    total_visits_this_month: int
    attendance_growth_pct: float
    active_members_count: int
    average_dwell_minutes: int
    peak_hour: str
    period_start_date: Optional[str] = None
    period_end_date: Optional[str] = None
    period_label: Optional[str] = None
    hourly_distribution: List[HourlyCheckinStat]
    daily_visits: List[DailyVisitStat] = []
    monthly_member_joins: List[MonthlyMemberJoinStat] = []
    risk_tier_trend: List[RiskTierTrendPoint] = []
    popular_classes: List[ClassPopularityStat]


class ChurnOverviewResponse(BaseModel):
    total_members_assessed: int
    high_risk_count: int
    medium_risk_count: int
    low_risk_count: int
    overall_retention_rate_pct: float


class AtRiskMemberItem(BaseModel):
    member_id: int
    member_code: str
    full_name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    active_plan_name: Optional[str] = None
    days_since_last_checkin: int
    visit_frequency_weekly: float
    churn_probability: float
    risk_tier: str
    top_risk_factors: List[str]
    predicted_at: datetime


class MemberChurnDetailResponse(BaseModel):
    member_id: int
    member_code: str
    full_name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    status: str
    churn_probability: float
    risk_tier: str
    top_risk_factors: List[str]
    features: Dict[str, Any]
    predicted_at: datetime
