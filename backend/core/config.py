"""Application settings, URI normalization, and zero-custody helpers."""

from __future__ import annotations

import os
import re
import secrets
from dataclasses import dataclass, field
from urllib.parse import urlsplit, urlunsplit

from cryptography.fernet import Fernet, InvalidToken


def _parse_cors_origins(raw: str | None) -> list[str]:
    if not raw:
        return [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:3000",
        ]
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


@dataclass(frozen=True)
class Settings:
    """Runtime settings loaded from environment variables (no customer secrets)."""

    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "development"))
    app_db_url: str = field(
        default_factory=lambda: (os.getenv("APP_DB_URL") or os.getenv("AUTH_DB_URL") or "").strip()
    )
    cors_origins: list[str] = field(
        default_factory=lambda: _parse_cors_origins(os.getenv("CORS_ORIGINS"))
    )
    embedding_model: str = field(
        default_factory=lambda: os.getenv("EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5")
    )
    embedding_dim: int = field(
        default_factory=lambda: int(os.getenv("EMBEDDING_DIM", "384"))
    )
    sql_timeout_ms: int = field(
        default_factory=lambda: int(os.getenv("SQL_TIMEOUT_MS", "5000"))
    )
    max_upload_size_mb: int = field(
        default_factory=lambda: int(os.getenv("MAX_UPLOAD_SIZE_MB", "25"))
    )
    jwt_secret: str = field(default_factory=lambda: os.getenv("JWT_SECRET", ""))
    jwt_expire_minutes: int = field(
        default_factory=lambda: int(os.getenv("JWT_EXPIRE_MINUTES", "1440"))
    )
    session_secret: str = field(default_factory=lambda: os.getenv("SESSION_SECRET", ""))
    redis_url: str = field(default_factory=lambda: os.getenv("REDIS_URL", ""))
    schema_cache_ttl_seconds: int = field(
        default_factory=lambda: int(os.getenv("SCHEMA_CACHE_TTL_SECONDS", "600"))
    )


settings = Settings()

_EPHEMERAL_FERNET_KEY = Fernet.generate_key()
_EPHEMERAL_JWT_SECRET = secrets.token_urlsafe(48)


def get_jwt_secret() -> str:
    """Return configured JWT secret or an ephemeral process-scoped secret."""
    configured = settings.jwt_secret.strip()
    return configured if configured else _EPHEMERAL_JWT_SECRET


def _get_fernet() -> Fernet:
    secret = settings.session_secret.strip()
    if secret:
        try:
            return Fernet(secret.encode("utf-8"))
        except Exception:
            pass
    return Fernet(_EPHEMERAL_FERNET_KEY)


def encrypt_secret(plaintext: str) -> str:
    """Encrypt a runtime secret (e.g., DB URI or API key) in memory."""
    if not plaintext:
        return ""
    return _get_fernet().encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(token: str) -> str:
    """Decrypt a previously encrypted runtime secret."""
    if not token:
        return ""
    try:
        return _get_fernet().decrypt(token.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise ValueError("Invalid or expired encrypted credential token.") from exc


def normalize_db_uri(db_uri: str) -> str:
    """Normalize PostgreSQL URI to SQLAlchemy psycopg3 driver format."""
    cleaned = (db_uri or "").strip()
    if not cleaned:
        raise ValueError("Supabase / PostgreSQL database URI is required.")

    if cleaned.startswith("postgres://"):
        cleaned = "postgresql+psycopg://" + cleaned[len("postgres://") :]
    elif cleaned.startswith("postgresql://"):
        cleaned = "postgresql+psycopg://" + cleaned[len("postgresql://") :]
    elif not cleaned.startswith("postgresql+psycopg://"):
        raise ValueError(
            "Unsupported database URI scheme. Use a PostgreSQL / Supabase Session Pooler URI."
        )

    return cleaned


def redact_db_uri(db_uri: str) -> str:
    """Mask password in database URI before surfacing messages."""
    try:
        parts = urlsplit(db_uri)
        if parts.password:
            netloc = re.sub(r":([^:@]+)@", ":***@", parts.netloc, count=1)
            return urlunsplit((parts.scheme, netloc, parts.path, parts.query, parts.fragment))
    except Exception:
        pass
    return "<redacted-db-uri>"
