"""Schema TTL cache using Redis (if REDIS_URL is configured) with in-memory fallback."""

from __future__ import annotations

import hashlib
import json
import threading
import time
from typing import Any, Optional

from backend.core.config import normalize_db_uri, settings

_CACHE_LOCK = threading.Lock()
_MEMORY_CACHE: dict[str, tuple[float, Any]] = {}
_REDIS_CLIENT: Any = None
_REDIS_RETRY_AT = 0.0


def _cache_key(db_uri: str) -> str:
    """Hash normalized URI so DB credentials are never stored as raw cache keys."""
    norm = normalize_db_uri(db_uri)
    digest = hashlib.sha256(norm.encode("utf-8")).hexdigest()[:24]
    return f"qb:schema:{digest}"


def _get_redis():
    global _REDIS_CLIENT, _REDIS_RETRY_AT
    if not settings.redis_url.strip():
        return None
    now = time.monotonic()
    if _REDIS_CLIENT is None and now < _REDIS_RETRY_AT:
        return None
    if _REDIS_CLIENT is None:
        try:
            import redis

            client = redis.from_url(settings.redis_url.strip(), decode_responses=True, socket_timeout=2.0)
            client.ping()
            _REDIS_CLIENT = client
        except Exception:
            _REDIS_RETRY_AT = now + 30.0
            return None
    return _REDIS_CLIENT


def get_cached_schema(db_uri: str) -> Optional[list[dict]]:
    """Return cached table schema list if present and unexpired."""
    key = _cache_key(db_uri)
    client = _get_redis()
    if client is not None:
        try:
            raw = client.get(key)
            if raw:
                return json.loads(raw)
        except Exception:
            pass

    now = time.monotonic()
    with _CACHE_LOCK:
        entry = _MEMORY_CACHE.get(key)
        if not entry:
            return None
        expires_at, data = entry
        if now >= expires_at:
            _MEMORY_CACHE.pop(key, None)
            return None
        return data


def set_cached_schema(db_uri: str, schema: list[dict]) -> None:
    """Store discovered schema with configured TTL."""
    key = _cache_key(db_uri)
    ttl = max(30, settings.schema_cache_ttl_seconds)
    client = _get_redis()
    if client is not None:
        try:
            client.setex(key, ttl, json.dumps(schema))
            return
        except Exception:
            pass

    with _CACHE_LOCK:
        _MEMORY_CACHE[key] = (time.monotonic() + ttl, schema)


def invalidate_schema_cache(db_uri: str) -> None:
    """Clear cached schema after a table is created, updated, or dropped."""
    key = _cache_key(db_uri)
    client = _get_redis()
    if client is not None:
        try:
            client.delete(key)
        except Exception:
            pass

    with _CACHE_LOCK:
        _MEMORY_CACHE.pop(key, None)
