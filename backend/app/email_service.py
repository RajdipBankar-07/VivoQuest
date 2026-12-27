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


def _from_header() -> str:
    email = (settings.smtp_from_email or "no-reply@vivoquest.com").strip()
    name = (settings.smtp_from_name or "VivoQuest Care").strip()
    return f"{name} <{email}>" if name else email


def _smtp_login_user() -> str:
    return (settings.smtp_user or settings.smtp_username or "").strip()


def _send_smtp_or_dev(subject: str, to_email: str, body: str) -> bool:
    host = (settings.smtp_host or "").strip()
    if not host:
        return False
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = _from_header()
    msg["To"] = to_email
    msg.set_content(body)
    try:
        with smtplib.SMTP(host, int(settings.smtp_port or 587), timeout=10) as server:
            if settings.smtp_use_tls:
                server.starttls()
            user = _smtp_login_user()
            if user:
                server.login(user, settings.smtp_password)
            server.send_message(msg)
        return True
    except Exception as exc:
        logger.warning("SMTP send failed: %s", type(exc).__name__)
        return False


def send_test_email(to_email: str) -> tuple[bool, str]:
    """Send a test email from Admin Settings without ever exposing SMTP_PASSWORD."""
    host = (settings.smtp_host or "").strip()
    if not host:
        return False, "SMTP_HOST is not configured in .env"
    msg = EmailMessage()
    msg["Subject"] = "VivoQuest SMTP Test Email"
    msg["From"] = _from_header()
    msg["To"] = to_email
    msg.set_content("This is a test email from VivoQuest Admin Settings. Your SMTP settings are working.")
    try:
        with smtplib.SMTP(host, int(settings.smtp_port or 587), timeout=10) as server:
            if settings.smtp_use_tls:
                server.starttls()
            user = _smtp_login_user()
            if user:
                server.login(user, settings.smtp_password)
            server.send_message(msg)
        return True, "Test email sent."
    except Exception as exc:
        return False, f"SMTP error: {type(exc).__name__}"


def send_care_case_payment_link_email(
    *,
    to_email: str,
    payer_name: str,
    visit_count: int,
    amount_rupees: str,
    payment_url: str,
) -> bool:
    """Send payment link email (no medical details). Returns True if SMTP delivered."""
    subject = "VivoQuest Care Plan — Payment Link (Valid for 3 Days)"
    body = (
        f"Hello {payer_name},\n\n"
        f"Your VivoQuest home-care visit schedule ({visit_count} visit{'s' if visit_count != 1 else ''}) is ready.\n"
        f"Total amount: Rs {amount_rupees}\n\n"
        f"Please complete payment within 3 days using this secure link:\n"
        f"{payment_url}\n\n"
        f"— VivoQuest Care Team\n"
    )
    return _send_smtp_or_dev(subject, to_email, body)


def send_care_case_receipt_email(
    *,
    to_email: str,
    payer_name: str,
    receipt_number: str,
    case_number: str,
    amount_rupees: str,
    paid_at_ist: str,
) -> bool:
    """Send payment receipt email to the payer (no medical details). Returns True if SMTP delivered."""
    subject = f"VivoQuest Payment Receipt — {receipt_number}"
    body = (
        f"Hello {payer_name},\n\n"
        f"Thank you. We have received your payment for Care Case {case_number}.\n\n"
        f"Receipt Number: {receipt_number}\n"
        f"Amount Paid: Rs {amount_rupees}\n"
        f"Paid On (IST): {paid_at_ist}\n\n"
        f"Our team will confirm your schedule and share your app link shortly.\n\n"
        f"— VivoQuest Care Team\n"
    )
    return _send_smtp_or_dev(subject, to_email, body)


def send_care_case_app_link_email(
    *,
    to_email: str,
    patient_name: str,
    case_number: str,
    app_download_url: str,
) -> bool:
    """Send app installation & OTP sign-in instructions (no medical details, no password)."""
    subject = "Your VivoQuest Care Plan is Ready"
    body = (
        f"Hello {patient_name},\n\n"
        f"Your VivoQuest home-care schedule ({case_number}) is confirmed.\n\n"
        f"1. Install or open the VivoQuest app:\n"
        f"   {app_download_url}\n\n"
        f"2. Tap 'First time? Sign in with OTP', enter your phone number or email ({to_email}), "
        f"verify the OTP, and create your own password.\n\n"
        f"— VivoQuest Care Team\n"
    )
    return _send_smtp_or_dev(subject, to_email, body)
