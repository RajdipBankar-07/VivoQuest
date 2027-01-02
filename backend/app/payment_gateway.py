"""Payment gateway abstraction (Razorpay India INR + Mock dev provider)."""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import hmac
import secrets
from typing import Protocol

import httpx
from fastapi import HTTPException

from app.config import settings


@dataclass
class PaymentLinkResult:
    link_id: str
    short_url: str
    status: str


@dataclass
class OrderResult:
    order_id: str
    amount_paise: int
    currency: str
    status: str


@dataclass
class PaymentLinkStatusResult:
    link_id: str
    status: str  # created | paid | expired | cancelled
    amount_paise: int
    payment_id: str = ""


@dataclass
class RefundResult:
    refund_id: str
    status: str


class PaymentGateway(Protocol):
    provider_name: str

    def create_payment_link(
        self,
        *,
        amount_paise: int,
        reference_id: str,
        description: str,
        customer_name: str,
        customer_phone: str,
        customer_email: str,
        expire_by_epoch: int,
        callback_url: str = "",
    ) -> PaymentLinkResult:
        ...

    def cancel_link(self, link_id: str) -> bool:
        ...

    def get_status(self, link_id: str) -> PaymentLinkStatusResult:
        ...

    def refund(self, payment_id: str, amount_paise: int, notes: dict[str, str] | None = None) -> RefundResult:
        ...

    def fetch_payment_refunds(self, payment_id: str) -> list[dict]:
        ...

    def fetch_payment_details(self, payment_id: str) -> dict | None:
        ...

    def verify_webhook(self, raw_body: bytes, signature_header: str) -> bool:
        ...

    def create_order(self, *, amount_paise: int, receipt: str, notes: dict[str, str] | None = None) -> OrderResult:
        ...

    def verify_payment_signature(self, order_id: str, payment_id: str, signature: str) -> bool:
        ...


class RazorpayGateway:
    provider_name = "razorpay"

    def _auth(self) -> tuple[str, str]:
        if not settings.razorpay_key_id or not settings.razorpay_key_secret:
            raise HTTPException(status_code=503, detail="Razorpay is not configured")
        return settings.razorpay_key_id, settings.razorpay_key_secret

    def create_payment_link(
        self,
        *,
        amount_paise: int,
        reference_id: str,
        description: str,
        customer_name: str,
        customer_phone: str,
        customer_email: str,
        expire_by_epoch: int,
        callback_url: str = "",
    ) -> PaymentLinkResult:
        payload: dict = {
            "amount": int(amount_paise),
            "currency": "INR",
            "accept_partial": False,
            "reference_id": reference_id[:40],
            "description": description[:255],
            "expire_by": int(expire_by_epoch),
            "customer": {
                "name": customer_name[:120],
                "contact": f"+91{customer_phone}" if not customer_phone.startswith("+") else customer_phone,
                "email": customer_email[:255],
            },
            "notify": {"sms": False, "email": False},
            "reminder_enable": False,
            "notes": {"case_number": reference_id[:40]},
        }
        if callback_url:
            payload["callback_url"] = callback_url
            payload["callback_method"] = "get"
        try:
            resp = httpx.post(
                "https://api.razorpay.com/v1/payment_links",
                auth=self._auth(),
                json=payload,
                timeout=10.0,
            )
            if resp.status_code >= 400:
                raise HTTPException(status_code=502, detail=f"Razorpay payment link failed ({resp.status_code}).")
            data = resp.json()
            return PaymentLinkResult(
                link_id=str(data.get("id") or ""),
                short_url=str(data.get("short_url") or ""),
                status=str(data.get("status") or "created"),
            )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail="Razorpay unreachable.") from exc

    def cancel_link(self, link_id: str) -> bool:
        if not link_id:
            return False
        try:
            resp = httpx.post(
                f"https://api.razorpay.com/v1/payment_links/{link_id}/cancel",
                auth=self._auth(),
                timeout=10.0,
            )
            return resp.status_code < 400
        except Exception:
            return False

    def get_status(self, link_id: str) -> PaymentLinkStatusResult:
        resp = httpx.get(
            f"https://api.razorpay.com/v1/payment_links/{link_id}",
            auth=self._auth(),
            timeout=10.0,
        )
        if resp.status_code >= 400:
            raise HTTPException(status_code=502, detail="Failed to fetch Razorpay payment link status.")
        data = resp.json()
        payments = data.get("payments") or []
        pay_id = str(payments[0].get("payment_id") or "") if payments and isinstance(payments[0], dict) else ""
        return PaymentLinkStatusResult(
            link_id=str(data.get("id") or link_id),
            status=str(data.get("status") or "created").lower(),
            amount_paise=int(data.get("amount") or 0),
            payment_id=pay_id,
        )

    def refund(self, payment_id: str, amount_paise: int, notes: dict[str, str] | None = None) -> RefundResult:
        try:
            resp = httpx.post(
                f"https://api.razorpay.com/v1/payments/{payment_id}/refund",
                auth=self._auth(),
                json={"amount": int(amount_paise), "notes": notes or {}},
                timeout=10.0,
            )
            if resp.status_code >= 400:
                raise HTTPException(status_code=502, detail="Razorpay refund failed.")
            data = resp.json()
            return RefundResult(
                refund_id=str(data.get("id") or ""),
                status=str(data.get("status") or "processed"),
            )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail="Razorpay unreachable for refund.") from exc

    def fetch_payment_refunds(self, payment_id: str) -> list[dict]:
        try:
            resp = httpx.get(
                f"https://api.razorpay.com/v1/payments/{payment_id}/refunds",
                auth=self._auth(),
                timeout=10.0,
            )
            if resp.status_code >= 400:
                return []
            data = resp.json()
            items = data.get("items") if isinstance(data, dict) else []
            return items if isinstance(items, list) else []
        except Exception:
            return []

    def verify_webhook(self, raw_body: bytes, signature_header: str) -> bool:
        secret = (settings.razorpay_webhook_secret or "").strip()
        if not secret and settings.env == "development":
            secret = "dev-webhook-secret"
        if not secret or not signature_header:
            return False
        expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(signature_header, expected)

    def create_order(self, *, amount_paise: int, receipt: str, notes: dict[str, str] | None = None) -> OrderResult:
        payload = {
            "amount": int(amount_paise),
            "currency": "INR",
            "receipt": receipt[:40],
            "notes": notes or {},
        }
        try:
            resp = httpx.post(
                "https://api.razorpay.com/v1/orders",
                auth=self._auth(),
                json=payload,
                timeout=10.0,
            )
            if resp.status_code >= 400:
                raise HTTPException(status_code=502, detail=f"Razorpay order creation failed ({resp.status_code}).")
            data = resp.json()
            return OrderResult(
                order_id=str(data.get("id") or ""),
                amount_paise=int(data.get("amount") or amount_paise),
                currency=str(data.get("currency") or "INR"),
                status=str(data.get("status") or "created"),
            )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail="Razorpay unreachable for order creation.") from exc

    def verify_payment_signature(self, order_id: str, payment_id: str, signature: str) -> bool:
        secret = (settings.razorpay_key_secret or "").strip()
        if not secret or not order_id or not payment_id or not signature:
            return False
        expected = hmac.new(
            secret.encode("utf-8"),
            f"{order_id}|{payment_id}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        return hmac.compare_digest(signature, expected)

    def fetch_payment_details(self, payment_id: str) -> dict | None:
        key_id = (settings.razorpay_key_id or "").strip()
        key_secret = (settings.razorpay_key_secret or "").strip()
        if not key_id or not key_secret or not payment_id:
            return None
        try:
            resp = httpx.get(
                f"https://api.razorpay.com/v1/payments/{payment_id}",
                auth=(key_id, key_secret),
                timeout=10.0,
            )
            if resp.status_code >= 400:
                return None
            data = resp.json()
            return data if isinstance(data, dict) else None
        except Exception:
            return None


class MockGateway:
    provider_name = "mock"

    def create_payment_link(
        self,
        *,
        amount_paise: int,
        reference_id: str,
        description: str,
        customer_name: str,
        customer_phone: str,
        customer_email: str,
        expire_by_epoch: int,
        callback_url: str = "",
    ) -> PaymentLinkResult:
        _ = (amount_paise, reference_id, description, customer_name, customer_phone, customer_email, expire_by_epoch, callback_url)
        return PaymentLinkResult(
            link_id=f"plink_mock_{secrets.token_hex(6)}",
            short_url="",
            status="created",
        )

    def cancel_link(self, link_id: str) -> bool:
        return bool(link_id)

    def get_status(self, link_id: str) -> PaymentLinkStatusResult:
        return PaymentLinkStatusResult(link_id=link_id, status="created", amount_paise=0, payment_id="")

    def refund(self, payment_id: str, amount_paise: int, notes: dict[str, str] | None = None) -> RefundResult:
        _ = (payment_id, amount_paise, notes)
        return RefundResult(refund_id=f"rfnd_mock_{secrets.token_hex(6)}", status="processed")

    def fetch_payment_refunds(self, payment_id: str) -> list[dict]:
        _ = payment_id
        return []

    def fetch_payment_details(self, payment_id: str) -> dict | None:
        _ = payment_id
        return None

    def verify_webhook(self, raw_body: bytes, signature_header: str) -> bool:
        secret = (settings.razorpay_webhook_secret or "").strip() or "dev-webhook-secret"
        if not signature_header:
            return False
        expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(signature_header, expected)

    def create_order(self, *, amount_paise: int, receipt: str, notes: dict[str, str] | None = None) -> OrderResult:
        _ = (receipt, notes)
        return OrderResult(
            order_id=f"order_mock_{secrets.token_hex(6)}",
            amount_paise=int(amount_paise),
            currency="INR",
            status="created",
        )

    def verify_payment_signature(self, order_id: str, payment_id: str, signature: str) -> bool:
        return bool(order_id and payment_id and signature)


def get_payment_gateway() -> PaymentGateway:
    if (settings.payment_provider or "mock").strip().lower() == "razorpay":
        if not (settings.razorpay_key_id or "").strip() or not (settings.razorpay_key_secret or "").strip():
            raise HTTPException(status_code=503, detail="Razorpay is not configured")
        return RazorpayGateway()
    return MockGateway()


def is_payment_test_mode() -> bool:
    provider = (settings.payment_provider or "mock").strip().lower()
    if provider != "razorpay":
        return True
    return bool((settings.razorpay_key_id or "").startswith("rzp_test_"))
