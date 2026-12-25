
"""Google Gemini client using BYOK API key and live-verified fallback models."""

from __future__ import annotations

from typing import Any

from google import genai
from google.genai import types

from backend.core.config import settings
from backend.llm.base import BaseLLMClient


class GeminiClient(BaseLLMClient):
    """BYOK Gemini adapter initialized per session."""

    _FALLBACK_MODELS = (
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-helium",
        "gemini-3.5-flash",
        "gemini-4-helium",
    )

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-3.5-flash-lite"
    ) -> None:
        if not (api_key or "").strip():
            raise ValueError("Gemini API key is required.")

        timeout_ms = max(10_000, int(settings.llm_timeout_seconds * 1000))
        self._client = genai.Client(
            api_key=api_key.strip(),
            http_options=types.HttpOptions(timeout=timeout_ms),
        )
        self._model = (model or "gemini-3.5-flash-lite").strip()

    def generate(
        self,
        system_prompt: str,
        user_prompt: str
    ) -> dict[str, Any]:
        candidates = [self._model] + [m for m in self._FALLBACK_MODELS if m != self._model]
        resp = None
        last_exc: Exception | None = None
        for model_name in candidates:
            try:
                resp = self._client.models.generate_content(
                    model=model_name,
                    contents=user_prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system_prompt,
                        temperature=0.1,
                    ),
                )
                self._model = model_name
                break
            except Exception as exc:
                last_exc = exc
                low = str(exc).lower()
                if any(tok in low for tok in ("api_key_invalid", "api key not valid", "401", "403", "429", "resource_exhausted", "quota")):
                    raise
                if any(tok in low for tok in ("404", "not_found", "no longer available", "503", "unavailable", "504", "deadline", "timed out", "timeout")):
                    continue
                raise

        if resp is None:
            raise last_exc or RuntimeError("No supported Gemini model succeeded.")

        usage = getattr(resp, "usage_metadata", None)
        tokens = int(
            getattr(usage, "total_token_count", 0) or 0
        )

        return {
            "text": (resp.text or "").strip(),
            "tokens_used": tokens
        }
