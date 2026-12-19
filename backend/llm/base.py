
"""Abstract LLM adapter contract for QueryBridge AI."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any


class BaseLLMClient(ABC):
    """Unified LLM response contract returning text and token usage."""

    @abstractmethod
    def generate(
        self,
        system_prompt: str,
        user_prompt: str
    ) -> dict[str, Any]:
        """Return {'text': str, 'tokens_used': int}."""
        pass
