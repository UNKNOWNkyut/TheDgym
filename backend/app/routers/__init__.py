from app.routers.auth import router as auth_router
from app.routers.account import router as account_router, uploads_router
from app.routers.users import audit_router, router as users_router
from app.routers.members import router as members_router
from app.routers.membership_plans import router as membership_plans_router
from app.routers.visits import router as visits_router
from app.routers.class_sessions import router as class_sessions_router
from app.routers.pt_sessions import router as pt_sessions_router
from app.routers.finance import router as finance_router
from app.routers.analytics import router as analytics_router
from app.routers.retention import router as retention_router
from app.routers.notifications import router as notifications_router
from app.routers.access_control import router as access_control_router
from app.routers.payments import router as payments_router
from app.routers.progress import router as progress_router
from app.routers.reports import router as reports_router

__all__ = [
    "auth_router",
    "account_router",
    "uploads_router",
    "users_router",
    "audit_router",
    "members_router",
    "membership_plans_router",
    "visits_router",
    "class_sessions_router",
    "pt_sessions_router",
    "finance_router",
    "analytics_router",
    "retention_router",
    "notifications_router",
    "access_control_router",
    "payments_router",
    "progress_router",
    "reports_router",
]