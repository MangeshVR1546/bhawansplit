"""Verification and password-reset email delivery with local dev fallback."""

from email.message import EmailMessage
import hashlib
import logging
import secrets
import smtplib

from app.config import get_settings

logger = logging.getLogger("bhawansplit.email")


def generate_6_digit_code() -> str:
    """Generate a cryptographically random 6-digit numeric code."""
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_code(code: str) -> str:
    """Hash a verification/reset code with SHA-256 + JWT secret salt."""
    secret = get_settings().jwt_secret
    return hashlib.sha256(f"{secret}:{code}".encode("utf-8")).hexdigest()


def send_code_email(to_email: str, purpose: str, code: str) -> str | None:
    """
    Send a 6-digit code via SMTP if configured; otherwise log in development.

    Returns the code ONLY in development when SMTP is not configured so local
    testers can complete verification and password-reset flows without an inbox.
    """
    settings = get_settings()
    subject = (
        "BhawanSplit — Verify your email"
        if purpose == "verify"
        else "BhawanSplit — Password reset code"
    )
    body = (
        f"Your BhawanSplit verification code is: {code}\n\n"
        "This code expires in 15 minutes. If you did not request this, ignore this email."
    )

    if settings.smtp_configured:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = settings.smtp_from
        msg["To"] = to_email
        msg.set_content(body)
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
            smtp.starttls()
            if settings.smtp_user and settings.smtp_password:
                smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(msg)
        return None

    logger.info("[DEV EMAIL %s] to=%s code=%s", purpose, to_email, code)
    if settings.environment == "development":
        return code
    return None
