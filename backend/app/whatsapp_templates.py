"""Centralized WhatsApp message templates (WHATSAPP_MODE=manual, wa.me 1-to-1 chat).

All templates are strictly non-clinical and never contain medical details.
"""

from __future__ import annotations

from urllib.parse import quote

from app.config import settings


def is_manual_whatsapp() -> bool:
    return (settings.whatsapp_mode or "manual").strip().lower() == "manual"


def build_public_web_url(path: str, base_override: str | None = None) -> str:
    """Build an absolute public web URL from PUBLIC_WEB_URL + path."""
    p = (path or "").strip()
    if p.startswith("http://") or p.startswith("https://"):
        return p
    base = (base_override or settings.public_web_url or "http://localhost:3000").strip().rstrip("/")
    rel = p if p.startswith("/") else f"/{p}"
    return f"{base}{rel}"


def is_local_public_web_url(url: str | None = None) -> bool:
    """Return True if PUBLIC_WEB_URL is empty or points to localhost/127.0.0.1."""
    val = (url if url is not None else settings.public_web_url or "").strip().lower()
    return (not val) or ("localhost" in val) or ("127.0.0.1" in val)


def extract_first_name(full_name: str | None) -> str:
    parts = (full_name or "").strip().split()
    return parts[0] if parts else "there"


def format_visit_count(visit_count: int, lang: str = "en") -> str:
    if (lang or "en").strip().lower() == "mr":
        return f"{visit_count} भेट" if visit_count == 1 else f"{visit_count} भेटी"
    return f"{visit_count} visit" if visit_count == 1 else f"{visit_count} visits"


def build_wa_me_url(phone_10_digits: str, message: str) -> str:
    digits = "".join(ch for ch in (phone_10_digits or "") if ch.isdigit())
    if len(digits) == 10:
        digits = f"91{digits}"
    elif len(digits) == 11 and digits.startswith("0"):
        digits = f"91{digits[1:]}"
    return f"https://wa.me/{digits}?text={quote(message)}"


def payment_link_message(
    *,
    first_name: str,
    visit_count: int,
    amount_rupees: str,
    payment_url: str,
    patient_first_name: str | None = None,
    lang: str = "en",
) -> str:
    payer_first = extract_first_name(first_name)
    pat_first = extract_first_name(patient_first_name or first_name)
    full_url = build_public_web_url(payment_url)
    vc_text = format_visit_count(visit_count, lang=lang)
    if (lang or "en").strip().lower() == "mr":
        return (
            f"नमस्कार {payer_first}, {pat_first} साठी VivoQuest केअर प्लॅन ({vc_text}) तयार आहे. "
            f"एकूण: Rs {amount_rupees}. ही लिंक 3 दिवसांसाठी वैध आहे: {full_url}"
        )
    return (
        f"Hello {payer_first}, Plan for {pat_first} ({vc_text}) is ready on VivoQuest. "
        f"Total: Rs {amount_rupees}. This link works for 3 days: {full_url}"
    )


def app_link_message(*, first_name: str, app_url: str) -> str:
    fname = extract_first_name(first_name)
    full_url = build_public_web_url(app_url)
    return (
        f"Hello {fname}, your VivoQuest care plan is confirmed. "
        f"Install the app here: {full_url} and sign in with your phone or email using OTP."
    )


def reminder_message(*, first_name: str, case_number: str, link_url: str | None = None) -> str:
    fname = extract_first_name(first_name)
    base_msg = (
        f"Hello {fname}, a quick reminder from VivoQuest regarding your care schedule ({case_number}). "
        f"Please let us know if you need any help."
    )
    if link_url:
        return f"{base_msg} {build_public_web_url(link_url)}"
    return base_msg


def payment_confirmation_message(
    *,
    first_name: str,
    case_number: str,
    amount_rupees: str,
    receipt_number: str,
    receipt_url: str | None = None,
) -> str:
    fname = extract_first_name(first_name)
    msg = (
        f"Hello {fname}, thank you! Your payment of Rs {amount_rupees} for VivoQuest Care Case {case_number} "
        f"is confirmed (Receipt: {receipt_number})."
    )
    if receipt_url:
        msg += f" Receipt PDF: {build_public_web_url(receipt_url)}"
    return msg
