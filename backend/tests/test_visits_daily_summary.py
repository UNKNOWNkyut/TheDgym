import asyncio
import os
import sys
import unittest
from datetime import date, datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

from fastapi import HTTPException

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
os.environ.setdefault("ENVIRONMENT", "development")

from app.models.user import UserRole
from app.routers.visits import _aggregate_daily_visits, get_visits_daily_summary


class TestVisitsDailySummary(unittest.TestCase):
    def test_aggregate_daily_visits_uses_manila_day_boundaries(self):
        # 2026-12-07 17:30 UTC is 2026-12-08 01:30 Manila (+8)
        timestamps = [
            datetime(2026, 12, 7, 17, 30, tzinfo=timezone.utc),
            datetime(2026, 12, 8, 9, 0, tzinfo=timezone.utc),
            datetime(2026, 12, 7, 10, 0, tzinfo=timezone.utc),  # 18:00 Manila Dec 7
            datetime(2026, 11, 30, 10, 0, tzinfo=timezone.utc),  # out of range
        ]
        res = _aggregate_daily_visits(timestamps, date(2026, 12, 1), date(2026, 12, 8))
        self.assertEqual([(r.date, r.count) for r in res], [
            ("2026-12-07", 1),
            ("2026-12-08", 2),
        ])

    def test_aggregate_daily_visits_empty(self):
        self.assertEqual(
            _aggregate_daily_visits([], date(2026, 1, 1), date(2026, 12, 31)),
            [],
        )

    def test_trainer_without_member_id_raises_403(self):
        trainer = SimpleNamespace(id=7, role=UserRole.TRAINER)
        mock_db = AsyncMock()
        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(
                get_visits_daily_summary(
                    days=365,
                    member_id=None,
                    db=mock_db,
                    current_user=trainer,
                )
            )
        self.assertEqual(ctx.exception.status_code, 403)


if __name__ == "__main__":
    unittest.main()
