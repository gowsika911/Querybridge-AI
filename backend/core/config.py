"""Application settings, URI normalization, and zero-custody helpers."""

from __future__ import annotations

import ipaddress
import os
import re
import secrets
import socket
import warnings
from dataclasses import dataclass, field
from urllib.parse import urlparse, urlsplit, urlunsplit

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
    r2_endpoint_url: str = field(default_factory=lambda: os.getenv("R2_ENDPOINT_URL", "").strip())
    r2_account_id: str = field(default_factory=lambda: os.getenv("R2_ACCOUNT_ID", "").strip())
    r2_access_key_id: str = field(default_factory=lambda: os.getenv("R2_ACCESS_KEY_ID", "").strip())
    r2_secret_access_key: str = field(
        default_factory=lambda: os.getenv("R2_SECRET_ACCESS_KEY", "").strip()
    )
    r2_bucket_name: str = field(default_factory=lambda: os.getenv("R2_BUCKET_NAME", "").strip())
    allow_private_db_uris: bool = field(
        default_factory=lambda: os.getenv("ALLOW_PRIVATE_DB_URIS", "").strip().lower()
        in {"1", "true", "yes"}
    )
    max_inline_blob_mb: int = field(
        default_factory=lambda: int(os.getenv("MAX_INLINE_BLOB_MB", "5"))
    )
    llm_timeout_seconds: float = field(
        default_factory=lambda: float(os.getenv("LLM_TIMEOUT_SECONDS", "45.0"))
    )


settings = Settings()

_EPHEMERAL_FERNET_KEY = Fernet.generate_key()
_EPHEMERAL_JWT_SECRET = secrets.token_urlsafe(48)

_BLOCKED_SSRF_HOSTS = frozenset({
    "localhost",
    "localhost.localdomain",
    "metadata.google.internal",
    "metadata",
    "0.0.0.0",
})


def validate_production_secrets() -> list[str]:
    """Return startup warnings if insecure ephemeral or placeholder secrets are active in production."""
    problems: list[str] = []
    jwt_val = (os.getenv("JWT_SECRET") or settings.jwt_secret or "").strip()
    sess_val = (os.getenv("SESSION_SECRET") or settings.session_secret or "").strip()
    if not jwt_val or "change-this" in jwt_val.lower():
        problems.append("JWT_SECRET is missing or placeholder; sessions will invalidate on restart.")
    if not sess_val or "replace-with" in sess_val.lower():
        problems.append("SESSION_SECRET is missing or placeholder; RAM vault tokens will invalidate on restart.")
    if problems and (os.getenv("APP_ENV") or settings.app_env).strip().lower() == "production":
        for msg in problems:
            warnings.warn(msg, RuntimeWarning, stacklevel=2)
    return problems


def _is_disallowed_ip(ip_obj: ipaddress._BaseAddress) -> bool:
    return bool(
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def assert_safe_public_db_uri(db_uri: str) -> None:
    """Reject loopback, link-local, metadata, and private-network DB URIs (SSRF guard)."""
    cleaned = (db_uri or "").strip()
    if not cleaned:
        return
    if settings.allow_private_db_uris or (os.getenv("ALLOW_PRIVATE_DB_URIS") or "").lower() in {"1", "true", "yes"}:
        return
    parsed = urlparse(cleaned)
    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise ValueError("Database URI must include a valid host.")
    if host in _BLOCKED_SSRF_HOSTS or host.endswith(".local") or host.endswith(".internal"):
        raise ValueError("Private or local network database hosts are not allowed.")
    try:
        ip_obj = ipaddress.ip_address(host)
    except ValueError:
        ip_obj = None
    if ip_obj is not None:
        if _is_disallowed_ip(ip_obj):
            raise ValueError("Private, loopback, or metadata IP database URIs are blocked.")
        return
    try:
        infos = socket.getaddrinfo(host, parsed.port or 5432, type=socket.SOCK_STREAM)
        for info in infos:
            resolved_ip = info[4][0]
            try:
                addr = ipaddress.ip_address(resolved_ip.split("%")[0])
            except ValueError:
                continue
            if _is_disallowed_ip(addr):
                raise ValueError("Database hostname resolves to a restricted internal network address.")
    except socket.gaierror:
        # Defer DNS lookup failures to connector / mocked tests for non-literal external hostnames.
        pass


def get_jwt_secret() -> str:
    """Return configured JWT secret or an ephemeral process-scoped secret."""
    configured = (os.getenv("JWT_SECRET") or settings.jwt_secret or "").strip()
    return configured if configured else _EPHEMERAL_JWT_SECRET


def _get_fernet() -> Fernet:
    secret = (os.getenv("SESSION_SECRET") or settings.session_secret or "").strip()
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
