"""
SMS verification provider interface for phone OTPs and family invites.

When SMS_PROVIDER is 'none' or SMS_API_KEY is unset, NoOpSmsProvider is used.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from app.config import settings


@dataclass
class SmsSendResult:
    sent: bool
    provider: str
    detail: str = ""


class SmsProviderInterface(Protocol):
    def send_otp(self, phone: str, message: str) -> SmsSendResult:
        ...


class NoOpSmsProvider:
    def send_otp(self, phone: str, message: str) -> SmsSendResult:
        return SmsSendResult(sent=False, provider="none", detail="No SMS provider configured")


def get_sms_provider() -> SmsProviderInterface:
    provider = (settings.sms_provider or "none").strip().lower()
    if provider == "none" or not (settings.sms_api_key or "").strip():
        return NoOpSmsProvider()
    return NoOpSmsProvider()
