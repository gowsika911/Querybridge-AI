
"""OpenAI-compatible / Groq Llama 3.3 70B fallback adapter."""

from __future__ import annotations

from typing import Any

from openai import OpenAI

from backend.llm.base import BaseLLMClient
from backend.llm.gemini_client import GeminiClient


class OpenAICompatibleClient(BaseLLMClient):
    """Works with Groq or OpenAI."""

    def __init__(
        self,
        api_key: str,
        model: str = "llama-3.3-70b-versatile",
        base_url: str | None = "https://api.groq.com/openai/v1",
    ) -> None:
        if not (api_key or "").strip():
            raise ValueError("API key is required for Groq/OpenAI provider.")

        self._client = OpenAI(
            api_key=api_key.strip(),
            base_url=base_url
        )
        self._model = model

    def generate(
        self,
        system_prompt: str,
        user_prompt: str
    ) -> dict[str, Any]:

        resp = self._client.chat.completions.create(
            model=self._model,
            temperature=0.1,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        )

        text = (
            resp.choices[0].message.content or ""
        ).strip() if resp.choices else ""

        tokens = int(
            getattr(
                getattr(resp, "usage", None),
                "total_tokens",
                0
            ) or 0
        )

        return {
            "text": text,
            "tokens_used": tokens
        }


def build_llm_client(
    provider: str,
    api_key: str | None
) -> BaseLLMClient | None:
    """Select Gemini, Groq or OpenAI based on provider."""

    if not (api_key or "").strip():
        return None

    p = (provider or "gemini").strip().lower()

    if p in {"groq", "llama"}:
        return OpenAICompatibleClient(
            api_key=api_key,
            model="llama-3.3-70b-versatile"
        )

    if p == "openai":
        return OpenAICompatibleClient(
            api_key=api_key,
            model="gpt-4o-mini",
            base_url=None
        )

    return GeminiClient(api_key=api_key)
