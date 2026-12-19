
"""Google Gemini 2.5 Flash client using BYOK API key."""

from __future__ import annotations

from typing import Any

from google import genai
from google.genai import types

from backend.llm.base import BaseLLMClient


class GeminiClient(BaseLLMClient):
    """BYOK Gemini adapter initialized per session."""

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-2.5-flash"
    ) -> None:
        if not (api_key or "").strip():
            raise ValueError("Gemini API key is required.")

        self._client = genai.Client(api_key=api_key.strip())
        self._model = model

    def generate(
        self,
        system_prompt: str,
        user_prompt: str
    ) -> dict[str, Any]:

        resp = self._client.models.generate_content(
            model=self._model,
            contents=user_prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
                temperature=0.1,
            ),
        )

        usage = getattr(resp, "usage_metadata", None)
        tokens = int(
            getattr(usage, "total_token_count", 0) or 0
        )

        return {
            "text": (resp.text or "").strip(),
            "tokens_used": tokens
        }
