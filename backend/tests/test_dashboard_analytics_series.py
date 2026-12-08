import os
import sys
import unittest
from datetime import date, datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
os.environ.setdefault("ENVIRONMENT", "development")

from app.models.member import MemberStatus
from app.routers.analytics import _compute_monthly_member_joins, _compute_risk_tier_trend


class TestDashboardAnalyticsSeries(unittest.TestCase):
    def test_monthly_member_joins_empty_returns_12_zero_months(self):
        series = _compute_monthly_member_joins([], 2026)
        self.assertEqual(len(series), 12)
        self.assertEqual([s.label for s in series], [
            "Jan", "Feb", "Mar", "Apr", "May", "Jun",
            "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
        ])
        self.assertTrue(all(s.joined_count == 0 and s.active_count == 0 for s in series))

    def test_monthly_member_joins_filters_year_and_accumulates_active(self):
        members_rows = [
            (1, datetime(2025, 11, 10, 4, 0, tzinfo=timezone.utc), MemberStatus.ACTIVE),
            (2, datetime(2026, 2, 15, 4, 0, tzinfo=timezone.utc), MemberStatus.ACTIVE),
            (3, datetime(2026, 2, 20, 4, 0, tzinfo=timezone.utc), MemberStatus.EXPIRED),
            (4, datetime(2026, 5, 1, 4, 0, tzinfo=timezone.utc), MemberStatus.ACTIVE),
        ]
        series = _compute_monthly_member_joins(members_rows, 2026)
        self.assertEqual(series[0].joined_count, 0)  # Jan
        self.assertEqual(series[0].active_count, 1)  # Carryover from 2025
        self.assertEqual(series[1].joined_count, 2)  # Feb
        self.assertEqual(series[1].active_count, 2)  # Active only (#1 + #2)
        self.assertEqual(series[4].joined_count, 1)  # May
        self.assertEqual(series[4].active_count, 3)  # #1 + #2 + #4

    def test_risk_tier_trend_classifies_skips_future_and_anchors_today(self):
        today = date(2026, 12, 8)
        buckets = [
            (date(2026, 12, 1), date(2026, 12, 1), "Dec 1"),
            (date(2026, 12, 8), date(2026, 12, 8), "Dec 8"),
            (date(2026, 12, 9), date(2026, 12, 9), "Dec 9"),
        ]
        members_rows = [
            (1, datetime(2026, 10, 1, 0, 0, tzinfo=timezone.utc), MemberStatus.ACTIVE),
            (2, datetime(2026, 10, 1, 0, 0, tzinfo=timezone.utc), MemberStatus.ACTIVE),
            (3, datetime(2026, 10, 1, 0, 0, tzinfo=timezone.utc), MemberStatus.ACTIVE),
        ]
        visits_by_member = {
            1: [
                date(2026, 11, 10),
                date(2026, 11, 15),
                date(2026, 11, 20),
                date(2026, 11, 25),
                date(2026, 11, 29),
            ],
            2: [
                date(2026, 11, 10),
                date(2026, 11, 22),
            ],
            3: [
                date(2026, 11, 1),
            ],
        }
        live_counts = {"LOW": 5, "MEDIUM": 2, "HIGH": 1}

        trend = _compute_risk_tier_trend(
            buckets,
            members_rows,
            visits_by_member,
            live_counts,
            today,
        )
        # Future bucket (Dec 9) skipped
        self.assertEqual(len(trend), 2)
        # Dec 1 classified historically from visit cadence/recency
        self.assertEqual(trend[0].label, "Dec 1")
        self.assertEqual((trend[0].low_risk, trend[0].medium_risk, trend[0].high_risk), (1, 1, 1))
        # Dec 8 (today) anchored to live Prediction counts
        self.assertEqual(trend[1].label, "Dec 8")
        self.assertEqual((trend[1].low_risk, trend[1].medium_risk, trend[1].high_risk), (5, 2, 1))

    def test_risk_tier_trend_empty_members(self):
        buckets = [(date(2026, 12, 1), date(2026, 12, 1), "Dec 1")]
        trend = _compute_risk_tier_trend(buckets, [], {}, {}, date(2026, 12, 8))
        self.assertEqual(len(trend), 1)
        self.assertEqual((trend[0].low_risk, trend[0].medium_risk, trend[0].high_risk), (0, 0, 0))


if __name__ == "__main__":
    unittest.main()
