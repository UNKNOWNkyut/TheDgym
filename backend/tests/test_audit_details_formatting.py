import ast
import os
import re
import sys
import unittest
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
os.environ.setdefault("ENVIRONMENT", "development")

from app.models.user import UserRole
from app.services.audit import format_human_label, format_php, format_role_name

BACKEND_APP_DIR = Path(__file__).resolve().parents[1] / "app"

FORBIDDEN_AUDIT_FRAGMENTS = (
    "is_active=",
    "role=",
    "plan_slug=",
    "pending_verification=",
    "member_id=",
    "pt_session_id=",
    "paid_amount=",
    "status=",
    "distance=",
    "confidence=",
    "threshold=",
    "accuracy=",
    "updated=",
    "risk=",
    "Face++",
    "XGBoost",
    "Xendit",
    "temporarily disabled in development",
)

PYTHON_BOOL_TOKEN_RE = re.compile(r"\b(?:True|False)\b")


def _extract_string_fragments(node: ast.AST) -> list[str]:
    fragments: list[str] = []
    for child in ast.walk(node):
        if isinstance(child, ast.Constant) and isinstance(child.value, str):
            fragments.append(child.value)
    return fragments


class TestAuditDetailsFormatting(unittest.TestCase):
    def test_format_role_name(self):
        self.assertEqual(format_role_name("admin"), "Admin")
        self.assertEqual(format_role_name("registered_user"), "Registered User")
        self.assertEqual(format_role_name(UserRole.TRAINER), "Trainer")
        self.assertEqual(format_role_name(None), "User")

    def test_format_php(self):
        self.assertEqual(format_php(1999), "₱1,999")
        self.assertEqual(format_php(Decimal("1500.00")), "₱1,500")
        self.assertEqual(format_php(499.5), "₱499.50")
        self.assertEqual(format_php(None), "₱0")

    def test_format_human_label(self):
        self.assertEqual(format_human_label("philsys"), "PhilSys National ID")
        self.assertEqual(format_human_label("drivers_license"), "Driver's License")
        self.assertEqual(format_human_label("duplicate_email"), "email address")
        self.assertEqual(format_human_label("lost_stolen"), "lost or stolen")

    def test_all_record_audit_log_calls_use_plain_sentences(self):
        call_count = 0
        for py_file in sorted(BACKEND_APP_DIR.rglob("*.py")):
            source = py_file.read_text(encoding="utf-8")
            tree = ast.parse(source, filename=str(py_file))

            # Collect variable string assignments (e.g. verify_detail in auth.py)
            assigned_strings: dict[str, list[str]] = {}
            for node in ast.walk(tree):
                if isinstance(node, ast.Assign):
                    frags = _extract_string_fragments(node.value)
                    for target in node.targets:
                        if isinstance(target, ast.Name):
                            assigned_strings.setdefault(target.id, []).extend(frags)

            for node in ast.walk(tree):
                if not isinstance(node, ast.Call):
                    continue
                is_record_call = (
                    isinstance(node.func, ast.Name) and node.func.id == "record_audit_log"
                ) or (
                    isinstance(node.func, ast.Attribute) and node.func.attr == "record_audit_log"
                )
                if not is_record_call:
                    continue

                call_count += 1
                details_kw = next((kw for kw in node.keywords if kw.arg == "details"), None)
                rel = py_file.relative_to(BACKEND_APP_DIR.parent)
                self.assertIsNotNone(
                    details_kw,
                    f"{rel}:{node.lineno} record_audit_log(...) is missing human-readable details=",
                )
                fragments = _extract_string_fragments(details_kw.value)
                if isinstance(details_kw.value, ast.Name):
                    fragments.extend(assigned_strings.get(details_kw.value.id, []))

                combined = " ".join(fragments)
                for bad in FORBIDDEN_AUDIT_FRAGMENTS:
                    self.assertNotIn(
                        bad,
                        combined,
                        f"{rel}:{node.lineno} contains forbidden jargon/syntax {bad!r}: {combined!r}",
                    )
                self.assertIsNone(
                    PYTHON_BOOL_TOKEN_RE.search(combined),
                    f"{rel}:{node.lineno} contains Python boolean literal in details: {combined!r}",
                )

        self.assertGreaterEqual(call_count, 60)
