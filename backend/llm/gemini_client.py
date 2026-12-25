
"""Google Gemini client using BYOK API key and live-verified fallback models."""

from __future__ import annotations

import os
import time
from typing import Any, Iterator

from google import genai
from google.genai import types

from backend.core.config import settings
from backend.llm.base import BaseLLMClient


def _is_rate_or_transient(msg: str) -> bool:
    low = msg.lower()
    return any(
        tok in low
        for tok in (
            "404",
            "not_found",
            "no longer available",
            "429",
            "resource_exhausted",
            "quota",
            "503",
            "unavailable",
            "504",
            "deadline",
            "timed out",
            "timeout",
        )
    )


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
        user_prompt: str,
        temperature: float = 0.2,
        max_output_tokens: int = 4096,
    ) -> dict[str, Any]:
        candidates = [self._model] + [m for m in self._FALLBACK_MODELS if m != self._model]
        resp = None
        last_exc: Exception | None = None
        for model_name in candidates:
            for retry_idx in range(2):
                try:
                    resp = self._client.models.generate_content(
                        model=model_name,
                        contents=user_prompt,
                        config=types.GenerateContentConfig(
                            system_instruction=system_prompt,
                            temperature=temperature,
                            max_output_tokens=max_output_tokens,
                        ),
                    )
                    self._model = model_name
                    break
                except Exception as exc:
                    last_exc = exc
                    low = str(exc).lower()
                    if any(tok in low for tok in ("api_key_invalid", "api key not valid", "401", "403")):
                        raise
                    if "429" in low or "resource_exhausted" in low or "quota" in low:
                        if retry_idx == 0 and not os.getenv("PYTEST_CURRENT_TEST"):
                            time.sleep(0.9)
                            continue
                        break
                    if _is_rate_or_transient(low):
                        break
                    raise
            if resp is not None:
                break

        if resp is None:
            raise last_exc or RuntimeError("No supported Gemini model succeeded.")

        usage = getattr(resp, "usage_metadata", None)
        tokens = int(getattr(usage, "total_token_count", 0) or 0)

        return {
            "text": (resp.text or "").strip(),
            "tokens_used": tokens,
        }

    def generate_stream(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.2,
        max_output_tokens: int = 4096,
    ) -> Iterator[dict[str, Any]]:
        """Yield incremental Gemini text deltas + trailing token usage."""
        candidates = [self._model] + [m for m in self._FALLBACK_MODELS if m != self._model]
        last_exc: Exception | None = None
        for model_name in candidates:
            emitted_any = False
            tokens = 0
            try:
                stream = self._client.models.generate_content_stream(
                    model=model_name,
                    contents=user_prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system_prompt,
                        temperature=temperature,
                        max_output_tokens=max_output_tokens,
                    ),
                )
                for chunk in stream:
                    usage = getattr(chunk, "usage_metadata", None)
                    if usage and getattr(usage, "total_token_count", None):
                        tokens = int(usage.total_token_count or 0)
                    delta = getattr(chunk, "text", None) or ""
                    if delta:
                        emitted_any = True
                        yield {"text": delta}
                self._model = model_name
                if tokens:
                    yield {"tokens_used": tokens}
                return
            except Exception as exc:
                last_exc = exc
                low = str(exc).lower()
                if emitted_any or any(tok in low for tok in ("api_key_invalid", "api key not valid", "401", "403")):
                    raise
                if _is_rate_or_transient(low):
                    continue
                raise

        if last_exc is not None:
            raise last_exc
