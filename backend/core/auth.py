"""One-way Argon2id password hashing and JWT authentication helpers."""

from __future__ import annotations

import datetime as dt
import os
import re
import threading
import uuid
from typing import Any, Optional

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool

from backend.core.config import get_jwt_secret, normalize_db_uri, settings

_PASSWORD_HASHER = PasswordHasher()
_BEARER_SCHEME = HTTPBearer(auto_error=False)

# Ephemeral in-memory fallback store used only when AUTH_DB_URL / db_uri is omitted in local dev.
_MEMORY_LOCK = threading.Lock()
_MEMORY_USERS: dict[str, dict[str, Any]] = {}


def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using irreversible one-way Argon2id."""
    if not plain_password or len(plain_password) < 6:
        raise ValueError("Password must be at least 6 characters long.")
    return _PASSWORD_HASHER.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored Argon2id hash."""
    if not plain_password or not password_hash:
        return False
    try:
        return bool(_PASSWORD_HASHER.verify(password_hash, plain_password))
    except VerifyMismatchError:
        return False
    except Exception:
        return False


def create_access_token(
    user_id: str,
    email: str,
    role: str = "admin",
    company_id: str = "default",
    name: str = "",
) -> str:
    """Issue a signed HS256 JWT access token."""
    now = dt.datetime.now(dt.timezone.utc)
    exp = now + dt.timedelta(minutes=settings.jwt_expire_minutes)
    payload = {
        "sub": user_id,
        "email": email,
        "name": name,
        "role": role,
        "company_id": company_id,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm="HS256")


def decode_access_token(token: str) -> dict[str, Any]:
    """Decode and validate a signed JWT access token."""
    try:
        return jwt.decode(token, get_jwt_secret(), algorithms=["HS256"])
    except jwt.ExpiredSignatureError as exc:
        raise ValueError("Authentication token has expired.") from exc
    except jwt.InvalidTokenError as exc:
        raise ValueError("Invalid authentication token.") from exc


def _resolve_auth_db_uri(db_uri: Optional[str]) -> Optional[str]:
    env_uri = (os.getenv("APP_DB_URL") or os.getenv("AUTH_DB_URL") or settings.app_db_url or "").strip()
    candidate = (db_uri or env_uri or "").strip()
    return normalize_db_uri(candidate) if candidate else None


def _ensure_users_table(conn: Any) -> None:
    conn.execute(
        text(
            """
            CREATE TABLE IF NOT EXISTS qb_companies (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                plan TEXT NOT NULL DEFAULT 'standard',
                monthly_token_limit INT NOT NULL DEFAULT 1000000,
                created_at TIMESTAMP DEFAULT NOW()
            );
            """
        )
    )
    conn.execute(
        text(
            """
            CREATE TABLE IF NOT EXISTS qb_users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                full_name TEXT NOT NULL DEFAULT '',
                role TEXT NOT NULL DEFAULT 'admin',
                company_id TEXT NOT NULL DEFAULT 'default',
                created_at TIMESTAMP DEFAULT NOW()
            );
            """
        )
    )
    conn.execute(
        text("ALTER TABLE qb_users ADD COLUMN IF NOT EXISTS full_name TEXT NOT NULL DEFAULT '';")
    )


def register_user(
    email: str,
    password: str,
    company_id: Optional[str] = None,
    role: str = "viewer",
    db_uri: Optional[str] = None,
    name: Optional[str] = None,
) -> dict[str, Any]:
    """Register a user storing ONLY the Argon2id hash and an isolated ws_<id> workspace by default."""
    clean_email = (email or "").strip().lower()
    if not re.fullmatch(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", clean_email):
        raise ValueError("A valid email address is required.")

    clean_name = (name or "").strip()
    pw_hash = hash_password(password)
    user_id = str(uuid.uuid4())
    raw_cid = (company_id or "").strip()
    clean_company = raw_cid if raw_cid else f"ws_{uuid.uuid4().hex[:10]}"
    clean_role = role if role in {"admin", "staff", "viewer"} else "viewer"

    sa_uri = _resolve_auth_db_uri(db_uri)
    if sa_uri:
        engine = create_engine(sa_uri, poolclass=NullPool, connect_args={"connect_timeout": 10})
        try:
            with engine.begin() as conn:
                _ensure_users_table(conn)
                conn.execute(
                    text(
                        "INSERT INTO qb_companies (id, name) VALUES (:cid, :cname) "
                        "ON CONFLICT (id) DO NOTHING"
                    ),
                    {"cid": clean_company, "cname": clean_company},
                )
                existing = conn.execute(
                    text("SELECT 1 FROM qb_users WHERE email = :email"),
                    {"email": clean_email},
                ).scalar()
                if existing:
                    raise ValueError("An account with this email already exists.")
                conn.execute(
                    text(
                        """
                        INSERT INTO qb_users (id, email, password_hash, full_name, role, company_id)
                        VALUES (:id, :email, :password_hash, :full_name, :role, :company_id)
                        """
                    ),
                    {
                        "id": user_id,
                        "email": clean_email,
                        "password_hash": pw_hash,
                        "full_name": clean_name,
                        "role": clean_role,
                        "company_id": clean_company,
                    },
                )
        finally:
            engine.dispose()
    else:
        with _MEMORY_LOCK:
            if clean_email in _MEMORY_USERS:
                raise ValueError("An account with this email already exists.")
            _MEMORY_USERS[clean_email] = {
                "id": user_id,
                "email": clean_email,
                "password_hash": pw_hash,
                "name": clean_name,
                "role": clean_role,
                "company_id": clean_company,
            }

    token = create_access_token(user_id, clean_email, clean_role, clean_company, name=clean_name)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user_id,
            "email": clean_email,
            "name": clean_name,
            "role": clean_role,
            "company_id": clean_company,
        },
    }


def authenticate_user(
    email: str,
    password: str,
    db_uri: Optional[str] = None,
) -> dict[str, Any]:
    """Authenticate an email + password against its stored Argon2id hash and issue JWT."""
    clean_email = (email or "").strip().lower()
    if not clean_email or not password:
        raise ValueError("Email and password are required.")

    user_row: Optional[dict[str, Any]] = None
    sa_uri = _resolve_auth_db_uri(db_uri)
    if sa_uri:
        engine = create_engine(sa_uri, poolclass=NullPool, connect_args={"connect_timeout": 10})
        try:
            with engine.begin() as conn:
                exists = conn.execute(
                    text("SELECT to_regclass('public.qb_users') IS NOT NULL")
                ).scalar()
                if exists:
                    conn.execute(
                        text("ALTER TABLE qb_users ADD COLUMN IF NOT EXISTS full_name TEXT NOT NULL DEFAULT '';")
                    )
                    row = conn.execute(
                        text(
                            "SELECT id, email, password_hash, role, company_id, COALESCE(full_name, '') "
                            "FROM qb_users WHERE email = :email"
                        ),
                        {"email": clean_email},
                    ).fetchone()
                    if row:
                        user_row = {
                            "id": row[0],
                            "email": row[1],
                            "password_hash": row[2],
                            "role": row[3],
                            "company_id": row[4],
                            "name": row[5] or "",
                        }
        finally:
            engine.dispose()
    else:
        with _MEMORY_LOCK:
            user_row = _MEMORY_USERS.get(clean_email)

    if not user_row or not verify_password(password, user_row["password_hash"]):
        raise PermissionError("Invalid email or password.")

    user_name = str(user_row.get("name") or "")
    token = create_access_token(
        user_row["id"],
        user_row["email"],
        user_row["role"],
        user_row["company_id"],
        name=user_name,
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user_row["id"],
            "email": user_row["email"],
            "name": user_name,
            "role": user_row["role"],
            "company_id": user_row["company_id"],
        },
    }


def optional_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_BEARER_SCHEME),
) -> Optional[dict[str, Any]]:
    """Decode Bearer JWT if supplied; returns None when omitted for public/BYOS flows."""
    if credentials is None or not credentials.credentials:
        return None
    try:
        return decode_access_token(credentials.credentials)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc


def require_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_BEARER_SCHEME),
) -> dict[str, Any]:
    """Require a valid Bearer JWT for multi-tenant protected endpoints."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(status_code=401, detail="Authentication token is required.")
    try:
        return decode_access_token(credentials.credentials)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
