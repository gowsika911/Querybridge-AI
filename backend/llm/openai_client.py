
"""OpenAI-compatible / Groq, OpenAI, Gemini, and Ollama provider adapters & live model discovery."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
import os
import time
from typing import Any, Iterator

import httpx
from google import genai
from google.genai import types
from openai import OpenAI

from backend.core.config import settings
from backend.llm.base import BaseLLMClient
from backend.llm.gemini_client import GeminiClient
from backend.llm.ollama_client import OllamaClient

_AUDIO_OR_GUARD_MARKERS = ("whisper", "playai-tts", "orpheus", "distil-whisper")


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
            base_url=base_url,
            timeout=settings.llm_timeout_seconds,
        )
        self._model = model

    def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.2,
        max_tokens: int = 4096,
    ) -> dict[str, Any]:
        last_exc: Exception | None = None
        resp = None
        for attempt in range(2):
            try:
                resp = self._client.chat.completions.create(
                    model=self._model,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                )
                break
            except Exception as exc:
                last_exc = exc
                low = str(exc).lower()
                if attempt == 0 and any(tok in low for tok in ("429", "rate limit", "503", "timeout")):
                    if not os.getenv("PYTEST_CURRENT_TEST"):
                        time.sleep(0.9)
                    continue
                raise

        if resp is None:
            raise last_exc or RuntimeError("OpenAI-compatible request failed.")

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

    def generate_stream(
        self,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.2,
        max_tokens: int = 4096,
    ) -> Iterator[dict[str, Any]]:
        """Yield incremental OpenAI/Groq text deltas + trailing token usage."""
        fallback_models = [self._model]
        if "groq.com" in str(getattr(self._client, "base_url", "")):
            for m in ("openai/gpt-oss-120b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"):
                if m not in fallback_models:
                    fallback_models.append(m)

        last_exc: Exception | None = None
        for model_name in fallback_models:
            emitted_any = False
            try:
                try:
                    stream = self._client.chat.completions.create(
                        model=model_name,
                        temperature=temperature,
                        max_tokens=max_tokens,
                        stream=True,
                        stream_options={"include_usage": True},
                        messages=[
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                    )
                except Exception as opt_exc:
                    if "stream_options" in str(opt_exc).lower():
                        stream = self._client.chat.completions.create(
                            model=model_name,
                            temperature=temperature,
                            max_tokens=max_tokens,
                            stream=True,
                            messages=[
                                {"role": "system", "content": system_prompt},
                                {"role": "user", "content": user_prompt},
                            ],
                        )
                    else:
                        raise

                self._model = model_name
                for chunk in stream:
                    usage = getattr(chunk, "usage", None)
                    if usage and getattr(usage, "total_tokens", None):
                        yield {"tokens_used": int(usage.total_tokens or 0)}
                    if chunk.choices:
                        delta = getattr(chunk.choices[0].delta, "content", None) or ""
                        if delta:
                            emitted_any = True
                            yield {"text": delta}
                return
            except Exception as exc:
                last_exc = exc
                low = str(exc).lower()
                if not emitted_any and ("404" in low or "does not exist" in low or "not_found" in low):
                    continue
                raise

        if last_exc is not None:
            raise last_exc


def _probe_gemini_model(client: genai.Client, model_id: str) -> tuple[str, str]:
    """Return ('ok' | 'busy' | 'unavailable', reason) for one Gemini model."""
    try:
        client.models.generate_content(model=model_id, contents="OK")
        return ("ok", "verified")
    except Exception as exc:
        msg = str(exc).lower()
        if "404" in msg or "not_found" in msg or "no longer available" in msg:
            return ("unavailable", "404_not_found")
        if "429" in msg or "resource_exhausted" in msg or "quota" in msg:
            return ("unavailable", "429_quota")
        if "api_key_invalid" in msg or "api key not valid" in msg or "403" in msg or "401" in msg:
            raise ValueError("Invalid Gemini API key.") from exc
        if "503" in msg or "504" in msg or "unavailable" in msg or "deadline" in msg or "timeout" in msg:
            return ("busy", "transient")
        return ("unavailable", "unsupported")


_GEMINI_NON_CHAT_MARKERS = (
    "image",
    "nano-banana",
    "tts",
    "lyria",
    "deep-research",
    "antigravity-preview",
    "embedding",
)


def list_provider_models(
    provider: str,
    api_key: str,
    verify: bool = True,
) -> dict[str, Any]:
    """Discover active, valid models associated with the supplied BYOK API key."""
    p = (provider or "gemini").strip().lower()
    key = (api_key or "").strip()
    if not key:
        raise ValueError("API key is required to list available models.")

    if p == "gemini":
        # Google Gemini API rejects deadlines under 10s with 400 INVALID_ARGUMENT.
        client = genai.Client(api_key=key, http_options=types.HttpOptions(timeout=12_000))
        try:
            raw_models = list(client.models.list())
        except Exception as exc:
            msg = str(exc).lower()
            if "api" in msg and ("invalid" in msg or "403" in msg or "401" in msg or "400" in msg):
                raise ValueError("Invalid Gemini API key.") from exc
            raise ValueError(f"Failed to query Gemini models: {exc}") from exc

        candidates: list[dict[str, str]] = []
        for m in raw_models:
            actions = getattr(m, "supported_actions", None) or []
            name = (getattr(m, "name", "") or "").replace("models/", "")
            low = name.lower()
            if (
                "generateContent" in actions
                and "gemini" in low
                and not any(marker in low for marker in _GEMINI_NON_CHAT_MARKERS)
            ):
                candidates.append(
                    {
                        "id": name,
                        "label": getattr(m, "display_name", None) or name,
                    }
                )

        if not verify:
            return {
                "provider": "gemini",
                "models": [{"id": c["id"], "label": c["label"], "status": "listed"} for c in candidates],
                "default_model": candidates[0]["id"] if candidates else "gemini-3.5-flash-lite",
            }

        preferred_order = {
            "gemini-3.5-flash-lite": 0,
            "gemini-3.1-flash-lite": 1,
            "gemini-helium": 2,
            "gemini-3.5-flash": 3,
            "gemini-4-helium": 4,
        }
        verified_ok: list[dict[str, str]] = []

        with ThreadPoolExecutor(max_workers=8) as pool:
            futs = {pool.submit(_probe_gemini_model, client, c["id"]): c for c in candidates}
            for fut in as_completed(futs):
                c = futs[fut]
                status, _ = fut.result()
                if status == "ok":
                    verified_ok.append({"id": c["id"], "label": c["label"], "status": "verified"})

        verified_ok.sort(key=lambda item: (preferred_order.get(item["id"], 99), item["id"]))
        return {
            "provider": "gemini",
            "models": verified_ok,
            "default_model": verified_ok[0]["id"] if verified_ok else "",
        }

    if p in {"groq", "llama"}:
        resp = httpx.get(
            "https://api.groq.com/openai/v1/models",
            headers={"Authorization": f"Bearer {key}"},
            timeout=10.0,
        )
        if resp.status_code in (401, 403):
            raise ValueError("Invalid Groq API key.")
        if resp.status_code >= 400:
            raise ValueError(f"Groq models check failed ({resp.status_code}).")
        data = resp.json().get("data") or []
        groq_preferred = {
            "llama-3.3-70b-versatile": 0,
            "llama-3.1-8b-instant": 1,
            "openai/gpt-oss-120b": 2,
            "openai/gpt-oss-20b": 3,
        }
        models = []
        for item in data:
            mid = str(item.get("id") or "").strip()
            if not mid:
                continue
            if item.get("active") is False:
                continue
            if any(marker in mid.lower() for marker in _AUDIO_OR_GUARD_MARKERS):
                continue
            models.append({"id": mid, "label": mid, "status": "verified"})
        models.sort(key=lambda item: (groq_preferred.get(item["id"], 99), item["id"]))
        return {
            "provider": "groq",
            "models": models,
            "default_model": models[0]["id"] if models else "",
        }

    if p == "openai":
        resp = httpx.get(
            "https://api.openai.com/v1/models",
            headers={"Authorization": f"Bearer {key}"},
            timeout=10.0,
        )
        if resp.status_code in (401, 403):
            raise ValueError("Invalid OpenAI API key.")
        if resp.status_code >= 400:
            raise ValueError(f"OpenAI models check failed ({resp.status_code}).")
        data = resp.json().get("data") or []
        models = []
        for item in data:
            mid = str(item.get("id") or "").strip()
            low = mid.lower()
            if low.startswith(("gpt-", "o1", "o3", "o4", "chatgpt-")) and "audio" not in low and "realtime" not in low and "tts" not in low and "transcribe" not in low:
                models.append({"id": mid, "label": mid, "status": "verified"})
        models.sort(key=lambda item: item["id"])
        return {
            "provider": "openai",
            "models": models,
            "default_model": "gpt-4o-mini" if any(m["id"] == "gpt-4o-mini" for m in models) else (models[0]["id"] if models else ""),
        }

    raise ValueError(f"Unsupported LLM provider: {p}")


def build_llm_client(
    provider: str,
    api_key: str | None,
    model: str | None = None,
) -> BaseLLMClient | None:
    """Select Gemini, Groq, OpenAI or local Ollama."""

    p = (provider or "gemini").strip().lower()

    # Ollama is local and does not require an API key.
    if p == "ollama":
        return OllamaClient()

    # Cloud providers require an API key.
    if not (api_key or "").strip():
        return None

    chosen_model = (model or "").strip()

    if p in {"groq", "llama"}:
        return OpenAICompatibleClient(
            api_key=api_key,
            model=chosen_model or "llama-3.3-70b-versatile",
        )

    if p == "openai":
        return OpenAICompatibleClient(
            api_key=api_key,
            model=chosen_model or "gpt-4o-mini",
            base_url=None,
        )

    if p == "gemini":
        return GeminiClient(
            api_key=api_key,
            model=chosen_model or "gemini-3.5-flash-lite",
        )

    raise ValueError(f"Unsupported LLM provider: {p}")
