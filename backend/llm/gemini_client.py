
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
        "gemini-3.5-flash",
        "gemini-4-helium",
        "gemini-helium",
    )

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-3.5-flash-lite"
    ) -> None:
        if not (api_key or "").strip():
            raise ValueError("Gemini API key is required.")

        timeout_ms = max(5000, int(settings.llm_timeout_seconds * 1000))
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
                msg = str(exc)
                if "404" in msg or "NOT_FOUND" in msg or "no longer available" in msg.lower():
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
