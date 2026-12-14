"""Expo push notification service with provider switch (expo | none) and failure isolation."""

from __future__ import annotations

import logging
from typing import Any

import httpx
from sqlalchemy.orm import Session

from .config import settings
from .models import DeviceToken

logger = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


def send_expo_push(
    tokens: list[str],
    title: str,
    body: str,
    data: dict[str, Any] | None = None,
) -> int:
    """Send push messages to Expo push tokens. Never raises; returns count attempted."""
    valid_tokens = [t.strip() for t in tokens if t and t.strip()]
    if not valid_tokens:
        return 0
    if (settings.push_provider or "none").strip().lower() != "expo":
        return 0

    headers: dict[str, str] = {
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    if settings.expo_access_token:
        headers["Authorization"] = f"Bearer {settings.expo_access_token}"

    messages = [
        {
            "to": tok,
            "sound": "default",
            "title": title,
            "body": body,
            "data": data or {},
        }
        for tok in valid_tokens
    ]
    try:
        resp = httpx.post(EXPO_PUSH_URL, json=messages, headers=headers, timeout=8.0)
        if resp.status_code >= 400:
            logger.warning("Expo push HTTP %s: %s", resp.status_code, resp.text[:300])
            return 0
        return len(valid_tokens)
    except Exception as exc:
        logger.warning("Expo push failed (non-fatal): %s", exc)
        return 0


def send_push_to_user(
    db: Session,
    user_id: int | None,
    title: str,
    body: str,
    data: dict[str, Any] | None = None,
) -> int:
    """Look up user's registered device tokens and send push without ever raising."""
    if not user_id:
        return 0
    if (settings.push_provider or "none").strip().lower() != "expo":
        return 0
    try:
        rows = db.query(DeviceToken).filter(DeviceToken.user_id == user_id).all()
        tokens = [r.token for r in rows]
        if not tokens:
            return 0
        return send_expo_push(tokens, title, body, data=data)
    except Exception as exc:
        logger.warning("send_push_to_user(%s) failed (non-fatal): %s", user_id, exc)
        return 0
