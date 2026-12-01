"""
Unit & Integration Tests for Self-Service Forgot Password / Reset Password Flow.
Runs cleanly in-process against an isolated temporary SQLite database via ASGITransport
(zero network server required, zero mutation of dgym.db).
"""
import hashlib
import os
import shutil
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault("ENVIRONMENT", "development")

from app.config import settings
from app.core.rate_limit import reset_rate_limit_state
from app.core.security import create_access_token, hash_password, verify_password
from app.database import Base, get_db
from app.main import app
from app.models.audit_log import AuditLog
from app.models.password_reset_token import PasswordResetToken
from app.models.user import User, UserRole


def _extract_token(reset_url: str) -> str:
    query = parse_qs(urlparse(reset_url).query)
    tokens = query.get("token") or []
    assert len(tokens) == 1 and tokens[0], f"Expected single token query param in {reset_url!r}"
    return tokens[0]


class PasswordResetFlowTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self._smtp_patch = patch.object(settings, "SMTP_HOST", "")
        self._smtp_patch.start()
        self.tmp_dir = tempfile.mkdtemp(prefix="dgym_pwreset_")
        self.db_path = os.path.join(self.tmp_dir, "test_reset.db")
        self.engine = create_async_engine(
            f"sqlite+aiosqlite:///{self.db_path}",
            connect_args={"timeout": 30},
        )
        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

        self.SessionLocal = async_sessionmaker(self.engine, expire_on_commit=False)

        async def _override_get_db():
            async with self.SessionLocal() as session:
                yield session

        app.dependency_overrides[get_db] = _override_get_db

        async with self.SessionLocal() as s:
            await reset_rate_limit_state(s)
            self.user = User(
                email="reset.member@thedgym.ph",
                hashed_password=hash_password("OldPassword123!"),
                full_name="Reset Member",
                role=UserRole.MEMBER,
                is_active=True,
            )
            s.add(self.user)
            await s.commit()
            await s.refresh(self.user)

    async def asyncTearDown(self) -> None:
        self._smtp_patch.stop()
        async with self.SessionLocal() as s:
            await reset_rate_limit_state(s)
        app.dependency_overrides.clear()
        await self.engine.dispose()
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    async def test_forgot_password_enumeration_safe_and_stores_hashed_token(self) -> None:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1:8000") as client:
            unknown_resp = await client.post(
                "/api/auth/forgot-password",
                json={"email": "nobody@example.com"},
            )
            self.assertEqual(unknown_resp.status_code, 200)
            unknown_body = unknown_resp.json()
            self.assertIsNone(unknown_body["dev_reset_url"])

            known_resp = await client.post(
                "/api/auth/forgot-password",
                json={"email": "RESET.MEMBER@thedgym.ph"},
                headers={"Origin": "http://127.0.0.1:5173"},
            )
            self.assertEqual(known_resp.status_code, 200)
            known_body = known_resp.json()
            self.assertEqual(known_body["message"], unknown_body["message"])
            self.assertIsNotNone(known_body["dev_reset_url"])
            self.assertTrue(known_body["dev_reset_url"].startswith("http://127.0.0.1:5173/reset-password?token="))

        raw_token = _extract_token(known_body["dev_reset_url"])
        expected_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()

        async with self.SessionLocal() as s:
            tokens = (await s.execute(select(PasswordResetToken))).scalars().all()
            self.assertEqual(len(tokens), 1)
            row = tokens[0]
            self.assertEqual(row.user_id, self.user.id)
            self.assertEqual(row.token_hash, expected_hash)
            self.assertNotEqual(row.token_hash, raw_token)
            self.assertIsNone(row.used_at)

            audit = (
                await s.execute(
                    select(AuditLog).where(AuditLog.action == "PASSWORD_RESET_REQUESTED")
                )
            ).scalar_one_or_none()
            self.assertIsNotNone(audit)
            self.assertEqual(audit.outcome, "SUCCESS")
            self.assertNotIn(raw_token, audit.details or "")

    async def test_forgot_password_never_exposes_dev_url_in_production(self) -> None:
        with patch.object(settings, "ENVIRONMENT", "production"), patch.object(settings, "SMTP_HOST", ""):
            async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1:8000") as client:
                resp = await client.post(
                    "/api/auth/forgot-password",
                    json={"email": "reset.member@thedgym.ph"},
                )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertIsNone(body["dev_reset_url"])

    async def test_valid_reset_updates_password_revokes_prior_sessions_and_invalidates_token(self) -> None:
        old_jwt = create_access_token(
            {"sub": str(self.user.id), "role": self.user.role.value, "email": self.user.email}
        )
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1:8000") as client:
            me_before = await client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {old_jwt}"},
            )
            self.assertEqual(me_before.status_code, 200)

            forgot_resp = await client.post(
                "/api/auth/forgot-password",
                json={"email": "reset.member@thedgym.ph"},
            )
            raw_token = _extract_token(forgot_resp.json()["dev_reset_url"])

            reset_resp = await client.post(
                "/api/auth/reset-password",
                json={
                    "token": raw_token,
                    "new_password": "BrandNewPassword123!",
                    "confirm_password": "BrandNewPassword123!",
                },
            )
            self.assertEqual(reset_resp.status_code, 200)

            # Old session token issued prior to reset must now be rejected.
            me_after = await client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {old_jwt}"},
            )
            self.assertEqual(me_after.status_code, 401)

            # Old password must fail; new password must succeed.
            old_login = await client.post(
                "/api/auth/login",
                json={"email": "reset.member@thedgym.ph", "password": "OldPassword123!"},
            )
            self.assertEqual(old_login.status_code, 401)

            new_login = await client.post(
                "/api/auth/login",
                json={"email": "reset.member@thedgym.ph", "password": "BrandNewPassword123!"},
            )
            self.assertEqual(new_login.status_code, 200)

            # Single-use token replay must fail cleanly (test as anonymous client without stale login cookie).
            client.cookies.clear()
            replay_resp = await client.post(
                "/api/auth/reset-password",
                json={
                    "token": raw_token,
                    "new_password": "AnotherPassword456!",
                    "confirm_password": "AnotherPassword456!",
                },
            )
            self.assertEqual(replay_resp.status_code, 400)

        async with self.SessionLocal() as s:
            refreshed = (
                await s.execute(select(User).where(User.id == self.user.id))
            ).scalar_one()
            self.assertTrue(verify_password("BrandNewPassword123!", refreshed.hashed_password))
            token_row = (await s.execute(select(PasswordResetToken))).scalar_one()
            self.assertIsNotNone(token_row.used_at)

            completed_audit = (
                await s.execute(
                    select(AuditLog).where(AuditLog.action == "PASSWORD_RESET_COMPLETED")
                )
            ).scalar_one_or_none()
            failed_audit = (
                await s.execute(
                    select(AuditLog).where(AuditLog.action == "PASSWORD_RESET_FAILED")
                )
            ).scalar_one_or_none()
            self.assertIsNotNone(completed_audit)
            self.assertIsNotNone(failed_audit)

    async def test_expired_invalid_and_mismatched_reset_requests_rejected(self) -> None:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1:8000") as client:
            forgot_resp = await client.post(
                "/api/auth/forgot-password",
                json={"email": "reset.member@thedgym.ph"},
            )
            raw_token = _extract_token(forgot_resp.json()["dev_reset_url"])

            # Mismatched passwords caught by Pydantic schema (422).
            mismatch_resp = await client.post(
                "/api/auth/reset-password",
                json={
                    "token": raw_token,
                    "new_password": "BrandNewPassword123!",
                    "confirm_password": "DifferentPassword123!",
                },
            )
            self.assertEqual(mismatch_resp.status_code, 422)

            # Non-existent token rejected cleanly (400).
            invalid_resp = await client.post(
                "/api/auth/reset-password",
                json={
                    "token": "not-a-valid-reset-token-string-0000",
                    "new_password": "BrandNewPassword123!",
                    "confirm_password": "BrandNewPassword123!",
                },
            )
            self.assertEqual(invalid_resp.status_code, 400)

            # Backdate token expiry in DB and confirm expired token is rejected (400).
            async with self.SessionLocal() as s:
                row = (await s.execute(select(PasswordResetToken))).scalar_one()
                row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
                await s.commit()

            expired_resp = await client.post(
                "/api/auth/reset-password",
                json={
                    "token": raw_token,
                    "new_password": "BrandNewPassword123!",
                    "confirm_password": "BrandNewPassword123!",
                },
            )
            self.assertEqual(expired_resp.status_code, 400)

        async with self.SessionLocal() as s:
            refreshed = (
                await s.execute(select(User).where(User.id == self.user.id))
            ).scalar_one()
            self.assertTrue(verify_password("OldPassword123!", refreshed.hashed_password))


if __name__ == "__main__":
    unittest.main(verbosity=2)
