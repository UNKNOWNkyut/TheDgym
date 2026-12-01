import asyncio
import html
import logging
import smtplib
from email.message import EmailMessage
from typing import Optional

from app.config import Settings, settings

logger = logging.getLogger("dgym.security")


def is_smtp_configured(cfg: Optional[Settings] = None) -> bool:
    """Return True when outbound SMTP delivery is configured."""
    resolved = cfg or settings
    return bool(resolved.SMTP_HOST)


def _send_smtp_email_sync(
    to_email: str,
    subject: str,
    plain_body: str,
    html_body: str,
) -> None:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.SMTP_FROM_EMAIL
    msg["To"] = to_email
    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

    with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as client:
        if settings.SMTP_USE_TLS:
            client.starttls()
        if settings.SMTP_USERNAME and settings.SMTP_PASSWORD:
            client.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
        client.send_message(msg)


async def send_password_reset_email(
    to_email: str,
    full_name: str,
    reset_url: str,
    expires_minutes: int,
) -> bool:
    """
    Deliver a password reset email when SMTP is configured.
    In non-production environments without SMTP, log the dev reset link clearly instead of faking delivery.
    """
    if not is_smtp_configured():
        if settings.ENVIRONMENT != "production":
            logger.info(
                "[DEV PASSWORD RESET] email=%s reset_url=%s expires_in=%sm",
                to_email,
                reset_url,
                expires_minutes,
            )
        else:
            logger.warning(
                "SMTP_HOST is not configured; unable to deliver password reset email."
            )
        return False

    greeting = full_name.strip() or "Member"
    safe_greeting = html.escape(greeting)
    safe_url = html.escape(reset_url, quote=True)
    subject = "Reset Your The DGym Account Password"
    plain_body = (
        f"Hi {greeting},\n\n"
        f"We received a request to reset the password for your The DGym account.\n"
        f"Open the link below within {expires_minutes} minutes to choose a new password:\n\n"
        f"{reset_url}\n\n"
        "If you did not request this change, you can safely ignore this email."
    )
    html_body = (
        f"<p>Hi {safe_greeting},</p>"
        f"<p>We received a request to reset the password for your <strong>The DGym</strong> account.</p>"
        f"<p><a href=\"{safe_url}\">Reset Password</a> (valid for {expires_minutes} minutes, single use)</p>"
        "<p>If you did not request this change, you can safely ignore this email.</p>"
    )

    try:
        await asyncio.to_thread(_send_smtp_email_sync, to_email, subject, plain_body, html_body)
        return True
    except Exception as exc:
        logger.warning("Failed to send password reset email via SMTP: %s", exc)
        return False
