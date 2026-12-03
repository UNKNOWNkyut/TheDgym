import asyncio
import html
import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr
from typing import Optional

import httpx

from app.config import Settings, settings

logger = logging.getLogger("dgym.security")


def is_smtp_configured(cfg: Optional[Settings] = None) -> bool:
    """Return True when outbound SMTP delivery is configured."""
    resolved = cfg or settings
    return bool(resolved.SMTP_HOST)


def is_email_configured(cfg: Optional[Settings] = None) -> bool:
    """Return True when an HTTPS Email API (Brevo/Resend) or SMTP transport is configured."""
    resolved = cfg or settings
    return bool(resolved.BREVO_API_KEY or resolved.RESEND_API_KEY or resolved.SMTP_HOST)


def _raise_for_api_error(provider: str, resp: httpx.Response) -> None:
    if resp.status_code >= 400:
        raise RuntimeError(f"{provider} HTTP {resp.status_code}: {resp.text[:200]}")


def _send_smtp_email_sync(
    to_email: str,
    subject: str,
    plain_body: str,
    html_body: str,
) -> None:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = formataddr((settings.EMAIL_FROM_NAME, settings.SMTP_FROM_EMAIL))
    msg["To"] = to_email
    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")

    ssl_context = ssl.create_default_context()
    use_implicit_ssl = settings.SMTP_PORT == 465
    client_cm = (
        smtplib.SMTP_SSL(
            settings.SMTP_HOST,
            settings.SMTP_PORT,
            timeout=10,
            context=ssl_context,
        )
        if use_implicit_ssl
        else smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10)
    )
    with client_cm as client:
        client.ehlo()
        if not use_implicit_ssl and settings.SMTP_USE_TLS:
            client.starttls(context=ssl_context)
            client.ehlo()
        if settings.SMTP_USERNAME and settings.SMTP_PASSWORD:
            client.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
        client.send_message(msg)


async def _send_via_brevo(
    to_email: str,
    full_name: str,
    subject: str,
    plain_body: str,
    html_body: str,
) -> None:
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://api.brevo.com/v3/smtp/email",
            headers={
                "api-key": settings.BREVO_API_KEY,
                "Accept": "application/json",
                "Content-Type": "application/json",
            },
            json={
                "sender": {
                    "name": settings.EMAIL_FROM_NAME,
                    "email": settings.SMTP_FROM_EMAIL,
                },
                "to": [{"email": to_email, "name": full_name}],
                "subject": subject,
                "textContent": plain_body,
                "htmlContent": html_body,
            },
        )
    _raise_for_api_error("Brevo", resp)


async def _send_via_resend(
    to_email: str,
    subject: str,
    plain_body: str,
    html_body: str,
) -> None:
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {settings.RESEND_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "from": formataddr((settings.EMAIL_FROM_NAME, settings.SMTP_FROM_EMAIL)),
                "to": [to_email],
                "subject": subject,
                "text": plain_body,
                "html": html_body,
            },
        )
    _raise_for_api_error("Resend", resp)


async def send_password_reset_email(
    to_email: str,
    full_name: str,
    reset_url: str,
    expires_minutes: int,
) -> bool:
    """
    Deliver a password reset email via HTTPS Email API (Brevo/Resend) or SMTP.
    In non-production environments without an email provider, log the dev reset link clearly instead of faking delivery.
    """
    if not is_email_configured():
        if settings.ENVIRONMENT != "production":
            logger.info(
                "[DEV PASSWORD RESET] email=%s reset_url=%s expires_in=%sm",
                to_email,
                reset_url,
                expires_minutes,
            )
        else:
            logger.warning(
                "No email transport configured (BREVO_API_KEY, RESEND_API_KEY, or SMTP_HOST); "
                "unable to deliver password reset email."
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

    if settings.BREVO_API_KEY:
        provider = "brevo"
    elif settings.RESEND_API_KEY:
        provider = "resend"
    else:
        provider = "smtp"

    try:
        if provider == "brevo":
            await _send_via_brevo(to_email, greeting, subject, plain_body, html_body)
        elif provider == "resend":
            await _send_via_resend(to_email, subject, plain_body, html_body)
        else:
            await asyncio.to_thread(
                _send_smtp_email_sync, to_email, subject, plain_body, html_body
            )
        logger.info("Password reset email sent via provider=%s", provider)
        return True
    except Exception as exc:
        logger.exception(
            "Failed to send password reset email provider=%s host=%s port=%s error_type=%s: %s",
            provider,
            settings.SMTP_HOST or "-",
            settings.SMTP_PORT,
            type(exc).__name__,
            exc,
        )
        if provider == "smtp" and isinstance(exc, (TimeoutError, OSError)):
            logger.warning(
                "SMTP connection failed (Render Free tier blocks outbound ports 25/465/587). "
                "Configure BREVO_API_KEY or RESEND_API_KEY for HTTPS (port 443) delivery."
            )
        return False
