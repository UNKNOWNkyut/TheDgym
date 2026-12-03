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
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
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
from app.services.email_service import send_password_reset_email


def _extract_token(reset_url: str) -> str:
    query = parse_qs(urlparse(reset_url).query)
    tokens = query.get("token") or []
    assert len(tokens) == 1 and tokens[0], f"Expected single token query param in {reset_url!r}"
    return tokens[0]


class PasswordResetFlowTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self._email_patches = [
            patch.object(settings, "SMTP_HOST", ""),
            patch.object(settings, "BREVO_API_KEY", ""),
            patch.object(settings, "RESEND_API_KEY", ""),
        ]
        for p in self._email_patches:
            p.start()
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
        for p in self._email_patches:
            p.stop()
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

    async def test_forgot_password_brevo_https_api_and_clean_url_slash(self) -> None:
        mock_post = AsyncMock(return_value=SimpleNamespace(status_code=201, text='{"messageId":"1"}'))
        mock_client = MagicMock(post=mock_post)
        mock_cm = MagicMock(__aenter__=AsyncMock(return_value=mock_client), __aexit__=AsyncMock(return_value=False))
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1:8000") as client:
            with (
                patch.object(settings, "ENVIRONMENT", "production"),
                patch.object(settings, "FRONTEND_URL", "https://thedgym.onrender.com///"),
                patch.object(settings, "BREVO_API_KEY", "xkeysib-test"),
                patch.object(settings, "SMTP_FROM_EMAIL", "bossiluy0@gmail.com"),
                patch("app.services.email_service.httpx.AsyncClient", return_value=mock_cm),
            ):
                resp = await client.post(
                    "/api/auth/forgot-password",
                    json={"email": "  RESET.MEMBER@THEDGYM.PH  "},
                )
        self.assertEqual(resp.status_code, 200)
        self.assertIsNone(resp.json()["dev_reset_url"])
        self.assertEqual(mock_post.await_count, 1)
        url_called = mock_post.await_args.args[0]
        payload_sent = mock_post.await_args.kwargs["json"]
        self.assertEqual(url_called, "https://api.brevo.com/v3/smtp/email")
        self.assertEqual(payload_sent["to"][0]["email"], "reset.member@thedgym.ph")
        self.assertIn("https://thedgym.onrender.com/reset-password?token=", payload_sent["textContent"])
        self.assertNotIn("//reset-password", payload_sent["textContent"])

    async def test_brevo_failure_returns_false_without_breaking_endpoint(self) -> None:
        mock_post = AsyncMock(return_value=SimpleNamespace(status_code=401, text='{"message":"unauthorized"}'))
        mock_client = MagicMock(post=mock_post)
        mock_cm = MagicMock(__aenter__=AsyncMock(return_value=mock_client), __aexit__=AsyncMock(return_value=False))
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://127.0.0.1:8000") as client:
            with (
                patch.object(settings, "ENVIRONMENT", "production"),
                patch.object(settings, "BREVO_API_KEY", "bad-key"),
                patch("app.services.email_service.httpx.AsyncClient", return_value=mock_cm),
            ):
                resp = await client.post(
                    "/api/auth/forgot-password",
                    json={"email": "reset.member@thedgym.ph"},
                )
                ok = await send_password_reset_email(
                    to_email="reset.member@thedgym.ph",
                    full_name="Reset Member",
                    reset_url="https://thedgym.onrender.com/reset-password?token=abc",
                    expires_minutes=30,
                )
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(ok)

    async def test_resend_https_api_delivery_succeeds(self) -> None:
        mock_post = AsyncMock(return_value=SimpleNamespace(status_code=200, text='{"id":"re_1"}'))
        mock_client = MagicMock(post=mock_post)
        mock_cm = MagicMock(__aenter__=AsyncMock(return_value=mock_client), __aexit__=AsyncMock(return_value=False))
        with (
            patch.object(settings, "RESEND_API_KEY", "re_test_key"),
            patch.object(settings, "SMTP_FROM_EMAIL", "noreply@thedgym.com"),
            patch("app.services.email_service.httpx.AsyncClient", return_value=mock_cm),
        ):
            ok = await send_password_reset_email(
                to_email="reset.member@thedgym.ph",
                full_name="Reset Member",
                reset_url="https://thedgym.onrender.com/reset-password?token=abc",
                expires_minutes=30,
            )
        self.assertTrue(ok)
        self.assertEqual(mock_post.await_args.args[0], "https://api.resend.com/emails")

    async def test_smtp_starttls_587_and_implicit_ssl_465(self) -> None:
        mock_client = MagicMock()
        mock_ctx = MagicMock()
        mock_ctx.__enter__.return_value = mock_client
        mock_ctx.__exit__.return_value = False

        with (
            patch.object(settings, "SMTP_HOST", "smtp.gmail.com"),
            patch.object(settings, "SMTP_PORT", 587),
            patch.object(settings, "SMTP_USE_TLS", True),
            patch.object(settings, "SMTP_USERNAME", "bossiluy0@gmail.com"),
            patch.object(settings, "SMTP_PASSWORD", "app-pass"),
            patch("app.services.email_service.smtplib.SMTP", return_value=mock_ctx) as smtp_cls,
        ):
            ok_587 = await send_password_reset_email(
                to_email="reset.member@thedgym.ph",
                full_name="Reset Member",
                reset_url="http://127.0.0.1:5173/reset-password?token=abc",
                expires_minutes=30,
            )
        self.assertTrue(ok_587)
        smtp_cls.assert_called_once()
        self.assertEqual(mock_client.ehlo.call_count, 2)
        mock_client.starttls.assert_called_once()
        mock_client.login.assert_called_once_with("bossiluy0@gmail.com", "app-pass")
        mock_client.send_message.assert_called_once()

        ssl_client = MagicMock()
        ssl_ctx = MagicMock()
        ssl_ctx.__enter__.return_value = ssl_client
        ssl_ctx.__exit__.return_value = False
        with (
            patch.object(settings, "SMTP_HOST", "smtp.gmail.com"),
            patch.object(settings, "SMTP_PORT", 465),
            patch.object(settings, "SMTP_USERNAME", "bossiluy0@gmail.com"),
            patch.object(settings, "SMTP_PASSWORD", "app-pass"),
            patch("app.services.email_service.smtplib.SMTP_SSL", return_value=ssl_ctx) as ssl_cls,
        ):
            ok_465 = await send_password_reset_email(
                to_email="reset.member@thedgym.ph",
                full_name="Reset Member",
                reset_url="http://127.0.0.1:5173/reset-password?token=abc",
                expires_minutes=30,
            )
        self.assertTrue(ok_465)
        ssl_cls.assert_called_once()
        ssl_client.ehlo.assert_called_once()
        ssl_client.starttls.assert_not_called()
        ssl_client.login.assert_called_once_with("bossiluy0@gmail.com", "app-pass")
        ssl_client.send_message.assert_called_once()


if __name__ == "__main__":
    unittest.main(verbosity=2)
