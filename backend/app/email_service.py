"""Email delivery helper with SMTP support and local dev console fallback."""

from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

from .config import settings

logger = logging.getLogger(__name__)


def send_family_invite_email(
    *,
    to_email: str,
    family_name: str,
    patient_name: str,
    relation: str,
    invite_link: str,
    invite_token: str,
    otp_code: str,
    app_download_url: str,
) -> bool:
    """Send family invite email via SMTP if configured; otherwise print invite link to console.

    Returns True if delivered via SMTP, False if logged to console in dev mode.
    """
    subject = f"{patient_name} invited you to their VivoQuest Care Circle"
    body = (
        f"Hello {family_name},\n\n"
        f"{patient_name} invited you as their {relation} to join their VivoQuest Care Circle.\n\n"
        f"1. Install the VivoQuest app:\n"
        f"   {app_download_url}\n\n"
        f"2. Open this single-use link (valid for 48 hours) to set your password and sign in:\n"
        f"   {invite_link}\n\n"
        f"If the link does not open the app automatically, open VivoQuest, tap 'Accept Family Invite', "
        f"and use:\n"
        f"   Invite Token: {invite_token}\n"
        f"   Or Email: {to_email} / Code: {otp_code}\n\n"
        f"— VivoQuest Care Team\n"
    )

    host = (settings.smtp_host or "").strip()
    if not host:
        print(
            "\n"
            "================ VIVOQUEST DEV FAMILY INVITE EMAIL ================\n"
            f"To: {to_email} ({family_name}, {relation})\n"
            f"Patient: {patient_name}\n"
            f"Download App: {app_download_url}\n"
            f"Invite Link (48h, single-use): {invite_link}\n"
            f"Invite Token: {invite_token}\n"
            f"OTP Code: {otp_code}\n"
            "===================================================================\n",
            flush=True,
        )
        return False

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.smtp_from_email or "no-reply@vivoquest.com"
    msg["To"] = to_email
    msg.set_content(body)

    try:
        with smtplib.SMTP(host, int(settings.smtp_port or 587), timeout=10) as server:
            if settings.smtp_use_tls:
                server.starttls()
            if settings.smtp_username:
                server.login(settings.smtp_username, settings.smtp_password)
            server.send_message(msg)
        return True
    except Exception as exc:
        logger.warning("SMTP invite email failed for %s (falling back to console log): %s", to_email, exc)
        print(
            "\n"
            "================ VIVOQUEST DEV FAMILY INVITE (SMTP FALLBACK) ================\n"
            f"To: {to_email}\n"
            f"Invite Link (48h, single-use): {invite_link}\n"
            f"Invite Token: {invite_token}\n"
            "=============================================================================\n",
            flush=True,
        )
        return False


def send_password_reset_email(*, to_email: str, otp_code: str, expires_minutes: int = 15) -> bool:
    """Send password reset OTP via SMTP if configured; print to console only in non-production."""
    subject = "VivoQuest Password Reset Code"
    body = (
        f"Hello,\n\n"
        f"Your VivoQuest password reset code is: {otp_code}\n\n"
        f"This single-use code expires in {expires_minutes} minutes.\n"
        f"If you did not request a password reset, you can safely ignore this email.\n\n"
        f"— VivoQuest Care Team\n"
    )
    host = (settings.smtp_host or "").strip()
    is_prod = (settings.env or "development").strip().lower() == "production"
    if not host:
        if not is_prod:
            print(
                "\n================ VIVOQUEST DEV PASSWORD RESET EMAIL ================\n"
                f"To: {to_email}\n"
                f"OTP Code (valid {expires_minutes} min, single-use): {otp_code}\n"
                "====================================================================\n",
                flush=True,
            )
        else:
            logger.error("SMTP is not configured in production; password reset email not sent for %s", to_email)
        return False

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.smtp_from_email or "no-reply@vivoquest.com"
    msg["To"] = to_email
    msg.set_content(body)
    try:
        with smtplib.SMTP(host, int(settings.smtp_port or 587), timeout=10) as server:
            if settings.smtp_use_tls:
                server.starttls()
            if settings.smtp_username:
                server.login(settings.smtp_username, settings.smtp_password)
            server.send_message(msg)
        return True
    except Exception as exc:
        logger.warning("SMTP password reset email failed for %s: %s", to_email, exc)
        if not is_prod:
            print(
                "\n================ VIVOQUEST DEV PASSWORD RESET (SMTP FALLBACK) ================\n"
                f"To: {to_email}\n"
                f"OTP Code (valid {expires_minutes} min): {otp_code}\n"
                "==============================================================================\n",
                flush=True,
            )
        return False
