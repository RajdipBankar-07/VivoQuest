"""
Server-side translation interface for patient check-in and care-request text.

Privacy rule: Only the raw text string (and source language code) may be sent
to the configured translation provider — NEVER patient names, emails, or IDs.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

import httpx

from app.config import settings


@dataclass
class TranslationResult:
    translated_en: str | None
    status: str  # "NONE" | "DONE" | "FAILED"


class TranslatorInterface(Protocol):
    def translate_to_english(self, text: str, source_lang: str) -> TranslationResult:
        ...

    def translate_text(self, text: str, source_lang: str, target_lang: str = "en") -> TranslationResult:
        ...


class NoOpTranslator:
    """Fallback translator when no provider/key is configured."""

    def translate_to_english(self, text: str, source_lang: str) -> TranslationResult:
        return self.translate_text(text, source_lang, "en")

    def translate_text(self, text: str, source_lang: str, target_lang: str = "en") -> TranslationResult:
        clean = (text or "").strip()
        if not clean:
            return TranslationResult(translated_en=None, status="NONE")
        if source_lang == target_lang:
            return TranslationResult(translated_en=clean, status="DONE")
        return TranslationResult(translated_en=None, status="NONE")


class GoogleTranslateProvider:
    """Google Cloud Translation v2 REST provider (uses TRANSLATION_API_KEY)."""

    def __init__(self, api_key: str, api_url: str = "") -> None:
        self.api_key = api_key
        self.api_url = api_url or "https://translation.googleapis.com/language/translate/v2"

    def translate_to_english(self, text: str, source_lang: str) -> TranslationResult:
        return self.translate_text(text, source_lang, "en")

    def translate_text(self, text: str, source_lang: str, target_lang: str = "en") -> TranslationResult:
        clean = (text or "").strip()
        if not clean:
            return TranslationResult(translated_en=None, status="NONE")
        if source_lang == target_lang:
            return TranslationResult(translated_en=clean, status="DONE")
        try:
            payload: dict[str, str] = {"q": clean, "target": target_lang or "en", "format": "text"}
            if source_lang and source_lang not in ("auto", "other"):
                payload["source"] = source_lang
            resp = httpx.post(
                self.api_url,
                params={"key": self.api_key},
                json=payload,
                timeout=8.0,
            )
            resp.raise_for_status()
            data = resp.json()
            translated = data["data"]["translations"][0]["translatedText"]
            return TranslationResult(translated_en=str(translated).strip(), status="DONE")
        except Exception:
            return TranslationResult(translated_en=None, status="FAILED")


def get_translator() -> TranslatorInterface:
    provider = (settings.translation_provider or "none").strip().lower()
    api_key = (settings.translation_api_key or "").strip()
    if provider == "google" and api_key:
        return GoogleTranslateProvider(api_key=api_key, api_url=settings.translation_api_url)
    return NoOpTranslator()
