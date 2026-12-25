
"""Local Ollama LLM adapter using OpenAI-compatible API."""

from __future__ import annotations

from typing import Any

from openai import OpenAI

from backend.core.config import settings
from backend.llm.base import BaseLLMClient


class OllamaClient(BaseLLMClient):
    """Connects to a locally running Ollama server."""

    def __init__(
        self,
        model: str = "phi3:mini",
        base_url: str = "http://localhost:11434/v1",
    ) -> None:
        self._client = OpenAI(
            api_key="ollama",
            base_url=base_url,
            timeout=settings.llm_timeout_seconds,
        )
        self._model = model

    def generate(
        self,
        system_prompt: str,
        user_prompt: str,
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
                0,
            ) or 0
        )

        return {
            "text": text,
            "tokens_used": tokens,
        }
