"""Multi-tenant short-lived Server RAM Vault for runtime DB URIs and BYOK keys."""

from __future__ import annotations

import hashlib
import re
import secrets
import threading
import time
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlparse

from backend.core.config import decrypt_secret, encrypt_secret


@dataclass
class VaultEntry:
    company_id: str
    user_id: str
    enc_db_uri: str
    enc_live_db_uri: str
    llm_provider: str
    enc_api_key: str
    expires_at: float
    llm_model: str = ""
    session_docs: dict[str, dict[str, Any]] = field(default_factory=dict)


_LOCK = threading.Lock()
_VAULT: dict[str, VaultEntry] = {}


def compute_db_fingerprint(db_uri: str = "", live_db_uri: str = "") -> str:
    """Hash host+dbname only (never raw password) to verify same-DB resume."""
    parts: list[str] = []
    for uri in (db_uri, live_db_uri):
        cleaned = (uri or "").strip()
        if not cleaned:
            continue
        parsed = urlparse(cleaned)
        parts.append(f"{parsed.hostname or ''}:{parsed.port or ''}{parsed.path or ''}")
    if not parts:
        return ""
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()[:16]


def _purge_expired_locked() -> None:
    now = time.monotonic()
    for key in [k for k, v in _VAULT.items() if now >= v.expires_at]:
        _VAULT.pop(key, None)


def create_session(
    company_id: str,
    user_id: str,
    db_uri: str = "",
    live_db_uri: str = "",
    llm_provider: str = "gemini",
    api_key: str = "",
    ttl_sec: int = 1800,
    llm_model: str = "",
) -> str:
    """Store Fernet-encrypted credentials in Server RAM under an opaque token."""
    token = secrets.token_urlsafe(32)
    entry = VaultEntry(
        company_id=(company_id or "default").strip() or "default",
        user_id=str(user_id),
        enc_db_uri=encrypt_secret((db_uri or "").strip()),
        enc_live_db_uri=encrypt_secret((live_db_uri or "").strip()),
        llm_provider=(llm_provider or "gemini").strip() or "gemini",
        enc_api_key=encrypt_secret((api_key or "").strip()),
        expires_at=time.monotonic() + max(60, ttl_sec),
        llm_model=(llm_model or "").strip(),
    )
    with _LOCK:
        _purge_expired_locked()
        _VAULT[token] = entry
    return token


def get_session(token: str, expected_company_id: str | None = None, ttl_sec: int = 1800) -> dict:
    """Decrypt vault entry in RAM, verifying tenant scope and sliding TTL."""
    if not token:
        raise PermissionError("Missing session token.")
    with _LOCK:
        _purge_expired_locked()
        entry = _VAULT.get(token)
        if not entry:
            raise PermissionError("Session expired or invalid.")
        if expected_company_id is not None and entry.company_id != expected_company_id:
            raise PermissionError("Cross-tenant session access denied.")
        entry.expires_at = time.monotonic() + max(60, ttl_sec)
        return {
            "company_id": entry.company_id,
            "user_id": entry.user_id,
            "db_uri": decrypt_secret(entry.enc_db_uri),
            "live_db_uri": decrypt_secret(entry.enc_live_db_uri),
            "llm_provider": entry.llm_provider,
            "llm_model": entry.llm_model,
            "api_key": decrypt_secret(entry.enc_api_key),
        }


def wipe_session(token: str) -> None:
    """Immediately delete encrypted session credentials from Server RAM."""
    if not token:
        return
    with _LOCK:
        _VAULT.pop(token, None)


def save_session_doc(
    token: str,
    filename: str,
    chunks: list[dict[str, Any]],
    file_type: str,
    category: str = "confidential",
    expected_company_id: str | None = None,
) -> dict[str, Any]:
    """Store parsed chunks strictly inside this session's ephemeral RAM entry."""
    if not token:
        raise PermissionError("Missing session token.")
    with _LOCK:
        _purge_expired_locked()
        entry = _VAULT.get(token)
        if not entry:
            raise PermissionError("Session expired or invalid.")
        if expected_company_id is not None and entry.company_id != expected_company_id:
            raise PermissionError("Cross-tenant session access denied.")
        entry.session_docs[filename] = {
            "filename": filename,
            "file_type": file_type,
            "category": category,
            "chunk_count": len(chunks),
            "chunks": chunks,
        }
        return {
            "filename": filename,
            "file_type": file_type,
            "category": category,
            "chunk_count": len(chunks),
        }


def list_session_docs(token: str, expected_company_id: str | None = None) -> list[dict[str, Any]]:
    """Return metadata of documents attached inside this RAM session."""
    if not token:
        return []
    with _LOCK:
        _purge_expired_locked()
        entry = _VAULT.get(token)
        if not entry:
            return []
        if expected_company_id is not None and entry.company_id != expected_company_id:
            raise PermissionError("Cross-tenant session access denied.")
        return [
            {
                "filename": doc["filename"],
                "file_type": doc["file_type"],
                "category": doc["category"],
                "chunk_count": doc["chunk_count"],
            }
            for doc in entry.session_docs.values()
        ]


def delete_session_doc(
    token: str,
    filename: str,
    expected_company_id: str | None = None,
) -> bool:
    """Remove a document from this RAM session."""
    if not token:
        return False
    with _LOCK:
        _purge_expired_locked()
        entry = _VAULT.get(token)
        if not entry:
            return False
        if expected_company_id is not None and entry.company_id != expected_company_id:
            raise PermissionError("Cross-tenant session access denied.")
        return entry.session_docs.pop(filename, None) is not None


def search_session_docs(
    token: str,
    query: str,
    top_k: int = 6,
    expected_company_id: str | None = None,
) -> list[dict[str, Any]]:
    """Rank in-RAM session chunks by lexical match (or return leading chunks for broad prompts)."""
    if not token:
        return []
    with _LOCK:
        _purge_expired_locked()
        entry = _VAULT.get(token)
        if not entry:
            return []
        if expected_company_id is not None and entry.company_id != expected_company_id:
            raise PermissionError("Cross-tenant session access denied.")
        all_chunks: list[dict[str, Any]] = []
        for doc in entry.session_docs.values():
            all_chunks.extend(doc.get("chunks") or [])

    if not all_chunks:
        return []

    q_tokens = set(re.findall(r"[a-z0-9]+", (query or "").lower()))
    scored: list[tuple[float, int, dict[str, Any]]] = []
    for idx, ch in enumerate(all_chunks):
        content = str(ch.get("content") or "")
        c_tokens = set(re.findall(r"[a-z0-9]+", content.lower()))
        overlap = len(q_tokens & c_tokens)
        score = float(overlap) / max(1, len(q_tokens)) if q_tokens else 0.0
        scored.append((score, -idx, {**ch, "rrf_score": round(score, 4)}))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [item[2] for item in scored[:top_k]]


def clear_vault_for_tests() -> None:
    """Reset in-RAM vault state (unit tests only)."""
    with _LOCK:
        _VAULT.clear()
