"""Optional LLM rephrasing with a grounding guard.

Disabled unless RG_LLM_PROVIDER, RG_LLM_API_KEY and RG_LLM_MODEL are set in backend/.env.
The model only rewrites an answer that was already built from database facts. The result is
rejected (and the template answer used) if it introduces any number that is not in the facts,
if the request fails, or if it takes longer than the timeout.
"""
from __future__ import annotations

import json
import logging
import re

import httpx

from ..config import settings

log = logging.getLogger("roadguard.llm")
LANG_NAMES = {"en": "English", "ta": "Tamil", "hi": "Hindi"}
_NUM = re.compile(r"\d+(?:[.,]\d+)?")

SYSTEM = (
    "You rewrite answers for a road-safety analysis tool. Rewrite the DRAFT so it reads naturally in {lang}. "
    "Use ONLY information in DRAFT and FACTS. Do not add numbers, events, statistics, locations, causes or advice "
    "that are not present. Keep every number exactly as written. Keep it short. Never claim that an accident or a "
    "confirmed near miss happened; these are algorithmic estimates."
)


def _numbers(text: str) -> set[str]:
    return {n.replace(",", ".").rstrip("0").rstrip(".") for n in _NUM.findall(text)}


def rephrase(draft: str, facts: dict, lang: str) -> tuple[str | None, str | None]:
    """Returns (text, None) on success or (None, reason) when the template answer should be used."""
    if not settings.llm_enabled:
        return None, "llm_not_configured"
    system = SYSTEM.format(lang=LANG_NAMES.get(lang, "English"))
    user = f"FACTS:\n{json.dumps(facts, ensure_ascii=False, default=str)[:6000]}\n\nDRAFT:\n{draft}"
    try:
        if settings.llm_provider == "anthropic":
            r = httpx.post("https://api.anthropic.com/v1/messages", timeout=20, headers={
                "x-api-key": settings.llm_api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                json={"model": settings.llm_model, "max_tokens": 700, "system": system,
                      "messages": [{"role": "user", "content": user}]})
            r.raise_for_status()
            text = "".join(b.get("text", "") for b in r.json().get("content", []))
        elif settings.llm_provider == "openai":
            base = settings.llm_base_url or "https://api.openai.com/v1"
            r = httpx.post(f"{base.rstrip('/')}/chat/completions", timeout=20,
                           headers={"Authorization": f"Bearer {settings.llm_api_key}"},
                           json={"model": settings.llm_model, "max_tokens": 700,
                                 "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]})
            r.raise_for_status()
            text = r.json()["choices"][0]["message"]["content"]
        else:
            return None, "unknown_provider"
    except Exception as exc:  # noqa: BLE001
        log.warning("LLM rephrase failed: %s", exc)
        return None, "llm_request_failed"
    allowed = _numbers(draft) | _numbers(json.dumps(facts, default=str))
    extra = _numbers(text) - allowed
    if extra:
        log.warning("LLM output rejected, new numbers: %s", extra)
        return None, "llm_output_rejected_new_numbers"
    return text.strip(), None
