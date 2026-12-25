"""Cross-device App DB store (chats, output folders, and non-PII audit events) with Neon RLS."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
import threading
import uuid
from contextlib import contextmanager
from typing import Any, Iterator, Optional

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.pool import QueuePool

from backend.core.config import normalize_db_uri, settings
from backend.core.object_storage import (
    build_r2_object_key,
    delete_from_r2,
    delete_many_from_r2,
    download_bytes_from_r2,
    is_r2_configured,
    upload_bytes_to_r2,
)

_MEM_LOCK = threading.Lock()
_POOL_LOCK = threading.Lock()
_APP_ENGINES: dict[str, Engine] = {}
_MEM_SESSIONS: dict[str, dict[str, Any]] = {}
_MEM_CHATS: list[dict[str, Any]] = []
_MEM_ARTIFACTS: list[dict[str, Any]] = []
_MEM_EVENTS: list[dict[str, Any]] = []
_MEM_DOCS: dict[tuple[str, str, str], dict[str, Any]] = {}
_BOOTSTRAPPED_URIS: set[str] = set()
_ART_SEQ = 0


def _get_app_engine(app_db_uri: str) -> Engine:
    """Return a bounded, health-checked QueuePool engine cached per APP_DB_URL."""
    sa_uri = normalize_db_uri(app_db_uri)
    with _POOL_LOCK:
        eng = _APP_ENGINES.get(sa_uri)
        if eng is None:
            eng = create_engine(
                sa_uri,
                poolclass=QueuePool,
                pool_size=5,
                max_overflow=10,
                pool_pre_ping=True,
                pool_recycle=300,
                connect_args={"connect_timeout": 10},
            )
            _APP_ENGINES[sa_uri] = eng
        return eng


@contextmanager
def _app_db_conn(app_db_uri: str, company_id: str) -> Iterator[Any]:
    """Acquire a pooled transaction connection bound with tenant RLS."""
    engine = _get_app_engine(app_db_uri)
    with engine.begin() as conn:
        _bind_rls(conn, company_id)
        yield conn


def _now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def _format_size_label(size_bytes: int) -> str:
    sz = max(0, int(size_bytes or 0))
    if sz >= 1024 * 1024:
        return f"{sz / (1024 * 1024):.1f} MB"
    if sz >= 1024:
        return f"{round(sz / 1024)} KB"
    return f"{sz} B"


def _format_ext(filename: str, fallback: str = "") -> str:
    if "." in (filename or ""):
        return filename.rsplit(".", 1)[-1].strip().upper() or fallback.upper() or "DOC"
    return (fallback or "DOC").strip().upper()


def _resolve_user_identity(
    conn: Any,
    user_id: Optional[str],
    user_name: str = "",
    user_email: str = "",
) -> tuple[str, str]:
    """Lookup human-readable user_name & user_email from qb_users when not explicitly supplied."""
    name = (user_name or "").strip()
    email = (user_email or "").strip()
    if (name and email) or not user_id or user_id == "anonymous":
        return name, email
    try:
        row = conn.execute(
            text("SELECT full_name, email FROM qb_users WHERE id = :uid"),
            {"uid": str(user_id)},
        ).fetchone()
        if row:
            db_email = (row[1] or "").strip()
            db_name = (row[0] or "").strip() or (db_email.split("@")[0] if db_email else "")
            return name or db_name, email or db_email
    except Exception:
        pass
    return name, email


def _ensure_unified_neon_schema(conn: Any, app_db_uri: str = "") -> None:
    """Idempotently add readable columns, raw binary storage, and Neon Console views."""
    key = (app_db_uri or "__default__").strip()
    if key in _BOOTSTRAPPED_URIS:
        return
    ddl_statements = [
        "ALTER TABLE qb_users ADD COLUMN IF NOT EXISTS full_name TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_chat_sessions ADD COLUMN IF NOT EXISTS user_name TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_chat_sessions ADD COLUMN IF NOT EXISTS user_email TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_chats ADD COLUMN IF NOT EXISTS user_name TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_chats ADD COLUMN IF NOT EXISTS user_email TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_chats ADD COLUMN IF NOT EXISTS attached_files_json TEXT NOT NULL DEFAULT '[]';",
        "ALTER TABLE qb_audit_events ADD COLUMN IF NOT EXISTS user_name TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_audit_events ADD COLUMN IF NOT EXISTS user_email TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_user_artifacts ADD COLUMN IF NOT EXISTS user_name TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_user_artifacts ADD COLUMN IF NOT EXISTS user_email TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_user_artifacts ADD COLUMN IF NOT EXISTS file_format TEXT NOT NULL DEFAULT 'TXT';",
        "ALTER TABLE qb_user_artifacts ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT NOT NULL DEFAULT 0;",
        "ALTER TABLE qb_user_artifacts ADD COLUMN IF NOT EXISTS file_size_label TEXT NOT NULL DEFAULT '0 B';",
        "ALTER TABLE qb_user_artifacts ADD COLUMN IF NOT EXISTS has_raw_file BOOLEAN NOT NULL DEFAULT FALSE;",
        "ALTER TABLE qb_user_artifacts ADD COLUMN IF NOT EXISTS r2_object_key TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_user_artifacts ADD COLUMN IF NOT EXISTS file_data BYTEA;",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS user_id TEXT NOT NULL DEFAULT 'anonymous';",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS user_name TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS user_email TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS file_format TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT NOT NULL DEFAULT 0;",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS file_size_label TEXT NOT NULL DEFAULT '0 B';",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS row_count INT;",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS ocr_pages INT NOT NULL DEFAULT 0;",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS has_raw_file BOOLEAN NOT NULL DEFAULT FALSE;",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS r2_object_key TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS file_data BYTEA;",
        "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS full_text_preview TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE qb_documents DROP CONSTRAINT IF EXISTS qb_documents_company_id_filename_key;",
        "CREATE UNIQUE INDEX IF NOT EXISTS qb_documents_company_user_fn_idx ON qb_documents (company_id, user_id, filename);",
    ]
    for stmt in ddl_statements:
        try:
            with conn.begin_nested():
                conn.execute(text(stmt))
        except Exception:
            pass
    try:
        with conn.begin_nested():
            conn.execute(
                text(
                    "DROP VIEW IF EXISTS v_users_overview, v_conversations_readable, "
                    "v_uploaded_documents_readable, v_generated_documents_readable CASCADE;"
                )
            )
    except Exception:
        pass
    view_statements = [
        """
        CREATE OR REPLACE VIEW v_users_overview AS
        SELECT
            u.id AS user_id,
            COALESCE(NULLIF(u.full_name, ''), split_part(u.email, '@', 1)) AS user_name,
            u.email AS user_email,
            u.company_id,
            u.role,
            u.password_hash,
            (SELECT COUNT(*) FROM qb_chat_sessions s WHERE s.user_id = u.id) AS total_chats,
            (SELECT COUNT(*) FROM qb_chats c WHERE c.user_id = u.id) AS total_messages,
            (SELECT COUNT(*) FROM qb_documents d WHERE d.user_id = u.id) AS uploaded_documents,
            (SELECT COUNT(*) FROM qb_user_artifacts a WHERE a.user_id = u.id) AS generated_documents,
            u.created_at
        FROM qb_users u
        ORDER BY u.created_at DESC;
        """,
        """
        CREATE OR REPLACE VIEW v_conversations_readable AS
        SELECT
            c.id AS message_id,
            COALESCE(NULLIF(c.user_name, ''), NULLIF(u.full_name, ''), split_part(COALESCE(u.email, ''), '@', 1)) AS user_name,
            COALESCE(NULLIF(c.user_email, ''), u.email, '') AS user_email,
            c.company_id,
            c.thread_id,
            COALESCE(s.title, c.session_label) AS chat_title,
            c.route,
            c.question,
            c.answer,
            c.attached_files_json,
            c.citations_json,
            c.tokens_used,
            c.created_at
        FROM qb_chats c
        LEFT JOIN qb_users u ON u.id = c.user_id
        LEFT JOIN qb_chat_sessions s ON s.id = c.thread_id
        ORDER BY c.id DESC;
        """,
        """
        CREATE OR REPLACE VIEW v_uploaded_documents_readable AS
        SELECT
            d.id AS doc_id,
            COALESCE(NULLIF(d.user_name, ''), NULLIF(u.full_name, ''), split_part(COALESCE(u.email, ''), '@', 1)) AS user_name,
            COALESCE(NULLIF(d.user_email, ''), u.email, '') AS user_email,
            d.company_id,
            d.filename,
            COALESCE(NULLIF(d.file_format, ''), UPPER(d.file_type)) AS file_format,
            d.file_size_bytes,
            COALESCE(NULLIF(d.file_size_label, ''), d.file_size_bytes::TEXT || ' B') AS file_size_label,
            d.has_raw_file,
            d.r2_object_key,
            d.row_count,
            d.ocr_pages,
            (SELECT COUNT(*) FROM qb_chunks ch WHERE ch.doc_id = d.id) AS vector_chunks,
            d.full_text_preview,
            d.updated_at
        FROM qb_documents d
        LEFT JOIN qb_users u ON u.id = d.user_id
        ORDER BY d.updated_at DESC;
        """,
        """
        CREATE OR REPLACE VIEW v_generated_documents_readable AS
        SELECT
            a.id AS artifact_id,
            COALESCE(NULLIF(a.user_name, ''), NULLIF(u.full_name, ''), split_part(COALESCE(u.email, ''), '@', 1)) AS user_name,
            COALESCE(NULLIF(a.user_email, ''), u.email, '') AS user_email,
            a.company_id,
            a.thread_id,
            COALESCE(s.title, a.folder_name) AS source_chat,
            a.filename,
            a.file_format,
            a.mime_type,
            a.file_size_bytes,
            a.file_size_label,
            a.has_raw_file,
            a.r2_object_key,
            LEFT(a.content_text, 400) AS answer_preview,
            a.created_at
        FROM qb_user_artifacts a
        LEFT JOIN qb_users u ON u.id = a.user_id
        LEFT JOIN qb_chat_sessions s ON s.id = a.thread_id
        ORDER BY a.id DESC;
        """,
    ]
    for vstmt in view_statements:
        try:
            with conn.begin_nested():
                conn.execute(text(vstmt))
        except Exception:
            pass
    _BOOTSTRAPPED_URIS.add(key)


def _bind_rls(conn: Any, company_id: str) -> None:
    conn.execute(
        text("SELECT set_config('app.current_company_id', :cid, true)"),
        {"cid": company_id},
    )


def log_audit_event(
    app_db_uri: str,
    company_id: str,
    user_id: Optional[str],
    event_type: str,
    status: str,
    route: Optional[str] = None,
    storage_scope: Optional[str] = None,
    latency_ms: int = 0,
    tokens_used: int = 0,
    user_name: str = "",
    user_email: str = "",
) -> None:
    """Record operational telemetry ONLY (never prompts, SQL rows, or secrets)."""
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        try:
            with _app_db_conn(app_db_uri, cid) as conn:
                _ensure_unified_neon_schema(conn, app_db_uri)
                uname, uemail = _resolve_user_identity(conn, user_id, user_name, user_email)
                conn.execute(
                    text(
                        """
                        INSERT INTO qb_audit_events
                            (company_id, user_id, user_name, user_email, event_type, route, storage_scope, status, latency_ms, tokens_used)
                        VALUES (:cid, :uid, :uname, :uemail, :etype, :route, :scope, :status, :lat, :tok)
                        """
                    ),
                    {
                        "cid": cid,
                        "uid": user_id,
                        "uname": uname,
                        "uemail": uemail,
                        "etype": event_type,
                        "route": route,
                        "scope": storage_scope,
                        "status": status,
                        "lat": int(latency_ms),
                        "tok": int(tokens_used),
                    },
                )
            return
        except Exception:
            # Telemetry is best-effort; never fail main user requests if audit logging hiccups.
            return

    with _MEM_LOCK:
        _MEM_EVENTS.append(
            {
                "company_id": cid,
                "user_id": user_id,
                "event_type": event_type,
                "route": route,
                "storage_scope": storage_scope,
                "status": status,
                "latency_ms": int(latency_ms),
                "tokens_used": int(tokens_used),
                "created_at": _now_iso(),
            }
        )


def query_company_event_summary(
    app_db_uri: str,
    company_id: str,
    user_id: Optional[str] = None,
) -> dict[str, Any]:
    """Return tenant- and user-scoped metrics & recent audit events for EventDashboard."""
    cid = (company_id or "default").strip() or "default"
    scope_by_user = bool(user_id and cid == "default")
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            if scope_by_user:
                rows = conn.execute(
                    text(
                        """
                        SELECT event_type, route, storage_scope, status, latency_ms, tokens_used, created_at
                        FROM qb_audit_events
                        WHERE company_id = :cid AND user_id = :uid
                        ORDER BY created_at DESC
                        LIMIT 50
                        """
                    ),
                    {"cid": cid, "uid": user_id},
                ).fetchall()
            else:
                rows = conn.execute(
                    text(
                        """
                        SELECT event_type, route, storage_scope, status, latency_ms, tokens_used, created_at
                        FROM qb_audit_events
                        WHERE company_id = :cid
                        ORDER BY created_at DESC
                        LIMIT 50
                        """
                    ),
                    {"cid": cid},
                ).fetchall()
            events = [
                {
                    "event_type": r[0],
                    "route": r[1],
                    "storage_scope": r[2],
                    "status": r[3],
                    "latency_ms": int(r[4] or 0),
                    "tokens_used": int(r[5] or 0),
                    "created_at": r[6].isoformat() if hasattr(r[6], "isoformat") else str(r[6]),
                }
                for r in rows
            ]
            return _aggregate_events(events)

    with _MEM_LOCK:
        events = [
            dict(e)
            for e in reversed(_MEM_EVENTS)
            if e["company_id"] == cid and (not scope_by_user or e["user_id"] == user_id)
        ][:50]
    return _aggregate_events(events)


def _aggregate_events(events: list[dict[str, Any]]) -> dict[str, Any]:
    total = len(events)
    queries = sum(1 for e in events if e["event_type"] == "QUERY_OK")
    blocked = sum(1 for e in events if e["status"] == "blocked")
    avg_lat = round(sum(e["latency_ms"] for e in events) / total) if total else 0
    total_tokens = sum(e["tokens_used"] for e in events)
    return {
        "total_events": total,
        "total_queries": queries,
        "blocked_attacks": blocked,
        "avg_latency_ms": avg_lat,
        "tokens_used": total_tokens,
        "events": events,
    }


def upsert_chat_session(
    app_db_uri: str,
    company_id: str,
    user_id: str,
    thread_id: str,
    title: str,
    db_fingerprint: str,
    is_db_connected: bool = True,
    user_name: str = "",
    user_email: str = "",
) -> dict[str, Any]:
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            _ensure_unified_neon_schema(conn, app_db_uri)
            uname, uemail = _resolve_user_identity(conn, user_id, user_name, user_email)
            conn.execute(
                text(
                    """
                    INSERT INTO qb_chat_sessions (id, company_id, user_id, user_name, user_email, title, db_fingerprint, is_db_connected)
                    VALUES (:tid, :cid, :uid, :uname, :uemail, :title, :fp, :conn_flag)
                    ON CONFLICT (id) DO UPDATE SET
                        user_name = COALESCE(NULLIF(EXCLUDED.user_name, ''), qb_chat_sessions.user_name),
                        user_email = COALESCE(NULLIF(EXCLUDED.user_email, ''), qb_chat_sessions.user_email),
                        db_fingerprint = COALESCE(EXCLUDED.db_fingerprint, qb_chat_sessions.db_fingerprint),
                        is_db_connected = EXCLUDED.is_db_connected,
                        last_active_at = NOW()
                    """
                ),
                {
                    "tid": thread_id,
                    "cid": cid,
                    "uid": user_id,
                    "uname": uname,
                    "uemail": uemail,
                    "title": title[:120],
                    "fp": db_fingerprint or None,
                    "conn_flag": is_db_connected,
                },
            )
        return {
            "id": thread_id,
            "company_id": cid,
            "user_id": user_id,
            "title": title[:120],
            "db_fingerprint": db_fingerprint,
            "is_db_connected": is_db_connected,
        }

    with _MEM_LOCK:
        existing = _MEM_SESSIONS.get(thread_id)
        if existing:
            if not existing.get("db_fingerprint") and db_fingerprint:
                existing["db_fingerprint"] = db_fingerprint
            existing["is_db_connected"] = is_db_connected
            existing["last_active_at"] = _now_iso()
            return dict(existing)
        entry = {
            "id": thread_id,
            "company_id": cid,
            "user_id": user_id,
            "title": title[:120],
            "db_fingerprint": db_fingerprint,
            "is_db_connected": is_db_connected,
            "last_active_at": _now_iso(),
        }
        _MEM_SESSIONS[thread_id] = entry
        return dict(entry)


def get_chat_session(app_db_uri: str, company_id: str, thread_id: str) -> Optional[dict[str, Any]]:
    if not thread_id:
        return None
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            row = conn.execute(
                text(
                    """
                    SELECT id, company_id, user_id, title, db_fingerprint, is_db_connected
                    FROM qb_chat_sessions
                    WHERE id = :tid AND company_id = :cid
                    """
                ),
                {"tid": thread_id, "cid": cid},
            ).fetchone()
            if row:
                return {
                    "id": row[0],
                    "company_id": row[1],
                    "user_id": row[2],
                    "title": row[3],
                    "db_fingerprint": row[4] or "",
                    "is_db_connected": bool(row[5]),
                }
        return None

    with _MEM_LOCK:
        entry = _MEM_SESSIONS.get(thread_id)
        if entry and entry["company_id"] == cid:
            return dict(entry)
    return None


def append_chat_message(
    app_db_uri: str,
    company_id: str,
    user_id: str,
    thread_id: str,
    route: str,
    question: str,
    answer: str,
    citations: list[dict[str, Any]] | None = None,
    tokens_used: int = 0,
    attached_filenames: list[str] | None = None,
    user_name: str = "",
    user_email: str = "",
) -> None:
    cid = (company_id or "default").strip() or "default"
    cites_json = json.dumps(citations or [])
    attached_json = json.dumps([f for f in (attached_filenames or []) if f])
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            _ensure_unified_neon_schema(conn, app_db_uri)
            uname, uemail = _resolve_user_identity(conn, user_id, user_name, user_email)
            conn.execute(
                text(
                    """
                    INSERT INTO qb_chats
                        (company_id, user_id, user_name, user_email, thread_id, route, question, answer, attached_files_json, citations_json, tokens_used)
                    VALUES (:cid, :uid, :uname, :uemail, :tid, :route, :q, :a, :afiles, :cites, :tok)
                    """
                ),
                {
                    "cid": cid,
                    "uid": user_id,
                    "uname": uname,
                    "uemail": uemail,
                    "tid": thread_id,
                    "route": route,
                    "q": question,
                    "a": answer,
                    "afiles": attached_json,
                    "cites": cites_json,
                    "tok": int(tokens_used),
                },
            )
        return

    with _MEM_LOCK:
        _MEM_CHATS.append(
            {
                "company_id": cid,
                "user_id": user_id,
                "thread_id": thread_id,
                "route": route,
                "question": question,
                "answer": answer,
                "attached_files": list(attached_filenames or []),
                "citations": citations or [],
                "tokens_used": int(tokens_used),
                "created_at": _now_iso(),
            }
        )


def get_recent_thread_messages(
    app_db_uri: str,
    company_id: str,
    user_id: str,
    thread_id: str,
    limit: int = 6,
) -> list[dict[str, Any]]:
    """Return the last N chronological Q/A turns (plus attached_files) for multi-turn context."""
    if not thread_id:
        return []
    cid = (company_id or "default").strip() or "default"
    safe_limit = max(1, min(12, int(limit or 6)))
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            rows = conn.execute(
                text(
                    """
                    SELECT question, answer, COALESCE(attached_files_json, '[]')
                    FROM qb_chats
                    WHERE company_id = :cid AND user_id = :uid AND thread_id = :tid
                    ORDER BY id DESC
                    LIMIT :lim
                    """
                ),
                {"cid": cid, "uid": user_id, "tid": thread_id, "lim": safe_limit},
            ).fetchall()
        ordered = list(reversed(rows))
        out: list[dict[str, Any]] = []
        for r in ordered:
            try:
                afiles = json.loads(r[2] or "[]")
            except Exception:
                afiles = []
            out.append(
                {
                    "question": str(r[0] or ""),
                    "answer": str(r[1] or ""),
                    "attached_files": afiles if isinstance(afiles, list) else [],
                }
            )
        return out

    with _MEM_LOCK:
        matches = [
            c
            for c in _MEM_CHATS
            if c["company_id"] == cid and c["user_id"] == user_id and c["thread_id"] == thread_id
        ]
    return [
        {
            "question": str(m.get("question") or ""),
            "answer": str(m.get("answer") or ""),
            "attached_files": list(m.get("attached_files") or []),
        }
        for m in matches[-safe_limit:]
    ]


def mark_user_threads_disconnected(app_db_uri: str, company_id: str, user_id: str) -> None:
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            conn.execute(
                text(
                    "UPDATE qb_chat_sessions SET is_db_connected = FALSE "
                    "WHERE company_id = :cid AND user_id = :uid"
                ),
                {"cid": cid, "uid": user_id},
            )
        return

    with _MEM_LOCK:
        for sess in _MEM_SESSIONS.values():
            if sess["company_id"] == cid and sess["user_id"] == user_id:
                sess["is_db_connected"] = False


def delete_chat_session(app_db_uri: str, company_id: str, user_id: str, thread_id: str) -> bool:
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            res = conn.execute(
                text(
                    "DELETE FROM qb_chat_sessions "
                    "WHERE id = :tid AND company_id = :cid AND user_id = :uid RETURNING id"
                ),
                {"tid": thread_id, "cid": cid, "uid": user_id},
            ).scalar()
            return bool(res)

    with _MEM_LOCK:
        entry = _MEM_SESSIONS.get(thread_id)
        if entry and entry["company_id"] == cid and entry["user_id"] == user_id:
            _MEM_SESSIONS.pop(thread_id, None)
            _MEM_CHATS[:] = [c for c in _MEM_CHATS if c["thread_id"] != thread_id]
            return True
    return False


def _store_binary_payload(
    prefix: str,
    company_id: str,
    user_id: str,
    filename: str,
    raw_bytes: bytes | None,
    mime_type: str,
    tag: str = "",
) -> tuple[str, bytes | None, bool]:
    """Route raw binaries to Cloudflare R2 when configured, else cap inline Neon storage."""
    if raw_bytes is None:
        return "", None, False
    if is_r2_configured():
        r2_key = build_r2_object_key(prefix, company_id, user_id, filename, tag=tag)
        upload_bytes_to_r2(r2_key, raw_bytes, content_type=mime_type or "application/octet-stream")
        return r2_key, None, True
    max_inline_bytes = max(1, settings.max_inline_blob_mb) * 1024 * 1024
    if len(raw_bytes) <= max_inline_bytes:
        return "", raw_bytes, True
    # Preserve text chunks & metadata cleanly without overflowing Neon's 512 MB free tier.
    return "", None, False


def save_user_artifact(
    app_db_uri: str,
    company_id: str,
    user_id: str,
    filename: str,
    content_text: str,
    folder_name: str = "exports",
    mime_type: str = "text/plain",
    thread_id: Optional[str] = None,
    raw_bytes: bytes | None = None,
    user_name: str = "",
    user_email: str = "",
) -> dict[str, Any]:
    global _ART_SEQ
    cid = (company_id or "default").strip() or "default"
    fmt = _format_ext(filename, "TXT")
    payload_bytes = raw_bytes if raw_bytes is not None else None
    size_bytes = len(payload_bytes) if payload_bytes is not None else len((content_text or "").encode("utf-8"))
    size_label = _format_size_label(size_bytes)

    if app_db_uri:
        r2_key, inline_blob, has_raw = _store_binary_payload(
            "exports",
            cid,
            user_id,
            filename,
            payload_bytes,
            mime_type,
            tag=uuid.uuid4().hex[:10],
        )
        with _app_db_conn(app_db_uri, cid) as conn:
            _ensure_unified_neon_schema(conn, app_db_uri)
            uname, uemail = _resolve_user_identity(conn, user_id, user_name, user_email)
            art_id = conn.execute(
                text(
                    """
                    INSERT INTO qb_user_artifacts
                        (company_id, user_id, user_name, user_email, thread_id, folder_name, filename, file_format, mime_type, file_size_bytes, file_size_label, has_raw_file, r2_object_key, file_data, content_text)
                    VALUES (:cid, :uid, :uname, :uemail, :tid, :folder, :fn, :fmt, :mime, :sz, :szl, :has_raw, :r2k, :fdata, :body)
                    RETURNING id
                    """
                ),
                {
                    "cid": cid,
                    "uid": user_id,
                    "uname": uname,
                    "uemail": uemail,
                    "tid": thread_id,
                    "folder": folder_name,
                    "fn": filename,
                    "fmt": fmt,
                    "mime": mime_type,
                    "sz": size_bytes,
                    "szl": size_label,
                    "has_raw": has_raw,
                    "r2k": r2_key,
                    "fdata": inline_blob,
                    "body": content_text,
                },
            ).scalar()
            return {
                "id": int(art_id),
                "company_id": cid,
                "thread_id": thread_id,
                "folder_name": folder_name,
                "filename": filename,
                "file_format": fmt,
                "mime_type": mime_type,
                "file_size_bytes": size_bytes,
                "file_size_label": size_label,
                "has_raw_file": has_raw,
                "r2_object_key": r2_key,
                "content_text": content_text,
            }

    has_raw = payload_bytes is not None
    with _MEM_LOCK:
        _ART_SEQ += 1
        item = {
            "id": _ART_SEQ,
            "company_id": cid,
            "user_id": user_id,
            "thread_id": thread_id,
            "folder_name": folder_name,
            "filename": filename,
            "file_format": fmt,
            "mime_type": mime_type,
            "file_size_bytes": size_bytes,
            "file_size_label": size_label,
            "has_raw_file": has_raw,
            "r2_object_key": "",
            "file_data": payload_bytes,
            "content_text": content_text,
            "created_at": _now_iso(),
        }
        _MEM_ARTIFACTS.insert(0, item)
        return {k: v for k, v in item.items() if k != "file_data"}


def delete_user_artifact(app_db_uri: str, company_id: str, user_id: str, artifact_id: int) -> bool:
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            row = conn.execute(
                text(
                    "DELETE FROM qb_user_artifacts WHERE id = :aid AND company_id = :cid AND user_id = :uid "
                    "RETURNING id, COALESCE(r2_object_key, '')"
                ),
                {"aid": artifact_id, "cid": cid, "uid": user_id},
            ).fetchone()
            if row:
                if row[1]:
                    delete_from_r2(str(row[1]))
                return True
        return False

    with _MEM_LOCK:
        before = len(_MEM_ARTIFACTS)
        _MEM_ARTIFACTS[:] = [
            a
            for a in _MEM_ARTIFACTS
            if not (a["id"] == artifact_id and a["company_id"] == cid and a["user_id"] == user_id)
        ]
        return len(_MEM_ARTIFACTS) < before


def load_user_workspace(app_db_uri: str, company_id: str, user_id: str) -> dict[str, Any]:
    """Return user's cross-device chat threads, messages, and saved output artifacts."""
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            _ensure_unified_neon_schema(conn, app_db_uri)
            s_rows = conn.execute(
                text(
                    """
                    SELECT id, title, db_fingerprint, is_db_connected, last_active_at
                    FROM qb_chat_sessions
                    WHERE company_id = :cid AND user_id = :uid
                    ORDER BY last_active_at DESC
                    LIMIT 25
                    """
                ),
                {"cid": cid, "uid": user_id},
            ).fetchall()
            tids = [r[0] for r in s_rows]
            c_rows = (
                conn.execute(
                    text(
                        """
                        SELECT thread_id, route, question, answer, citations_json, tokens_used
                        FROM qb_chats
                        WHERE company_id = :cid AND user_id = :uid AND thread_id = ANY(:tids)
                        ORDER BY id ASC
                        """
                    ),
                    {"cid": cid, "uid": user_id, "tids": tids},
                ).fetchall()
                if tids
                else []
            )
            a_rows = conn.execute(
                text(
                    """
                    SELECT id, thread_id, folder_name, filename, mime_type,
                           COALESCE(NULLIF(file_format, ''), UPPER(SPLIT_PART(filename, '.', 2))),
                           COALESCE(file_size_bytes, 0),
                           COALESCE(NULLIF(file_size_label, ''), '0 B'),
                           COALESCE(has_raw_file, FALSE),
                           COALESCE(r2_object_key, '')
                    FROM qb_user_artifacts
                    WHERE company_id = :cid AND user_id = :uid
                    ORDER BY id DESC
                    LIMIT 50
                    """
                ),
                {"cid": cid, "uid": user_id},
            ).fetchall()

            msgs_by_thread: dict[str, list[dict[str, Any]]] = {}
            for tid, route, q, a, cites, tok in c_rows:
                msgs_by_thread.setdefault(tid, []).extend(
                    [
                        {"role": "u", "text": q},
                        {
                            "role": "a",
                            "route": route,
                            "text": a,
                            "citations": json.loads(cites or "[]"),
                            "tokens_used": int(tok or 0),
                        },
                    ]
                )

            return {
                "threads": [
                    {
                        "id": r[0],
                        "title": r[1],
                        "db_fingerprint": r[2] or "",
                        "is_db_connected": bool(r[3]),
                        "messages": msgs_by_thread.get(r[0], []),
                    }
                    for r in s_rows
                ],
                "artifacts": [
                    {
                        "id": int(a[0]),
                        "thread_id": a[1],
                        "folder_name": a[2],
                        "filename": a[3],
                        "mime_type": a[4],
                        "file_format": a[5] or _format_ext(a[3], "TXT"),
                        "file_size_bytes": int(a[6] or 0),
                        "file_size_label": a[7] or _format_size_label(int(a[6] or 0)),
                        "has_raw_file": bool(a[8]),
                        "r2_object_key": a[9] or "",
                    }
                    for a in a_rows
                ],
            }

    with _MEM_LOCK:
        sessions = [
            dict(s)
            for s in _MEM_SESSIONS.values()
            if s["company_id"] == cid and s["user_id"] == user_id
        ]
        sessions.reverse()
        threads: list[dict[str, Any]] = []
        for s in sessions:
            msgs: list[dict[str, Any]] = []
            for c in _MEM_CHATS:
                if c["thread_id"] == s["id"]:
                    msgs.append({"role": "u", "text": c["question"]})
                    msgs.append(
                        {
                            "role": "a",
                            "route": c["route"],
                            "text": c["answer"],
                            "citations": c["citations"],
                            "tokens_used": c["tokens_used"],
                        }
                    )
            threads.append(
                {
                    "id": s["id"],
                    "title": s["title"],
                    "db_fingerprint": s.get("db_fingerprint", ""),
                    "is_db_connected": bool(s.get("is_db_connected", False)),
                    "messages": msgs,
                }
            )
        artifacts = [
            dict(a) for a in _MEM_ARTIFACTS if a["company_id"] == cid and a["user_id"] == user_id
        ]
    return {"threads": threads, "artifacts": artifacts}


def clear_workspace_for_tests() -> None:
    global _ART_SEQ
    with _MEM_LOCK:
        _MEM_SESSIONS.clear()
        _MEM_CHATS.clear()
        _MEM_ARTIFACTS.clear()
        _MEM_EVENTS.clear()
        _MEM_DOCS.clear()
        _ART_SEQ = 0


def get_user_artifact(
    app_db_uri: str,
    company_id: str,
    user_id: str,
    artifact_id: int,
) -> Optional[dict[str, Any]]:
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            _ensure_unified_neon_schema(conn, app_db_uri)
            row = conn.execute(
                text(
                    """
                    SELECT id, thread_id, folder_name, filename, mime_type, content_text,
                           file_data, COALESCE(r2_object_key, ''), created_at
                    FROM qb_user_artifacts
                    WHERE id = :aid AND company_id = :cid AND user_id = :uid
                    """
                ),
                {"aid": artifact_id, "cid": cid, "uid": user_id},
            ).fetchone()
            if row:
                raw_blob = bytes(row[6]) if row[6] is not None else None
                r2_key = str(row[7] or "")
                if raw_blob is None and r2_key and is_r2_configured():
                    try:
                        raw_blob = download_bytes_from_r2(r2_key)
                    except FileNotFoundError:
                        raw_blob = None
                return {
                    "id": int(row[0]),
                    "thread_id": row[1],
                    "folder_name": row[2],
                    "filename": row[3],
                    "mime_type": row[4],
                    "content_text": row[5],
                    "file_data": raw_blob,
                    "r2_object_key": r2_key,
                    "created_at": row[8].isoformat() if hasattr(row[8], "isoformat") else str(row[8]),
                }
        return None

    with _MEM_LOCK:
        for a in _MEM_ARTIFACTS:
            if a["id"] == artifact_id and a["company_id"] == cid and a["user_id"] == user_id:
                return dict(a)
    return None


def _ensure_permanent_docs_schema(conn: Any) -> None:
    _ensure_unified_neon_schema(conn)


def save_permanent_user_doc(
    app_db_uri: str,
    company_id: str,
    user_id: str,
    filename: str,
    file_type: str,
    file_size_bytes: int,
    chunks: list[dict[str, Any]],
    category: str = "confidential",
    doc_year: Optional[int] = None,
    row_count: Optional[int] = None,
    ocr_pages: int = 0,
    raw_bytes: bytes | None = None,
    user_name: str = "",
    user_email: str = "",
) -> dict[str, Any]:
    """Persist user's uploaded file (R2/Neon binary + extracted text + chunks)."""
    cid = (company_id or "default").strip() or "default"
    uid = str(user_id or "anonymous")
    clean_name = filename.strip()
    fmt = _format_ext(clean_name, file_type)
    size_label = _format_size_label(file_size_bytes)
    content_blob = "\n".join(str(c.get("content") or "") for c in chunks)
    preview_text = content_blob[:4000]
    fhash = hashlib.sha256((raw_bytes if raw_bytes is not None else content_blob.encode("utf-8", errors="ignore"))).hexdigest()[:32]
    now_iso = _now_iso()

    if app_db_uri:
        embeddings: list[list[float]] | None = None
        try:
            from backend.rag.embedder import embed_texts

            texts = [str(c.get("content") or "") for c in chunks]
            if texts:
                embeddings = embed_texts(texts)
        except Exception:
            embeddings = None

        r2_key, inline_blob, has_raw = _store_binary_payload(
            "uploads",
            cid,
            uid,
            clean_name,
            raw_bytes,
            "application/octet-stream",
            tag=fhash[:10],
        )

        with _app_db_conn(app_db_uri, cid) as conn:
            _ensure_unified_neon_schema(conn, app_db_uri)
            uname, uemail = _resolve_user_identity(conn, uid, user_name, user_email)
            old_r2_row = conn.execute(
                text(
                    "SELECT COALESCE(r2_object_key, '') FROM qb_documents "
                    "WHERE company_id = :cid AND user_id = :uid AND filename = :fn"
                ),
                {"cid": cid, "uid": uid, "fn": clean_name},
            ).fetchone()
            doc_id = conn.execute(
                text(
                    """
                    INSERT INTO qb_documents
                        (company_id, user_id, user_name, user_email, filename, file_type, file_format, file_hash, category, doc_year, file_size_bytes, file_size_label, row_count, ocr_pages, has_raw_file, r2_object_key, file_data, full_text_preview, updated_at)
                    VALUES (:cid, :uid, :uname, :uemail, :fn, :ft, :fmt, :fh, :cat, :dy, :sz, :szl, :rc, :ocr, :has_raw, :r2k, :fdata, :preview, NOW())
                    ON CONFLICT (company_id, user_id, filename) DO UPDATE SET
                        user_name = COALESCE(NULLIF(EXCLUDED.user_name, ''), qb_documents.user_name),
                        user_email = COALESCE(NULLIF(EXCLUDED.user_email, ''), qb_documents.user_email),
                        file_type = EXCLUDED.file_type,
                        file_format = EXCLUDED.file_format,
                        file_hash = EXCLUDED.file_hash,
                        category = EXCLUDED.category,
                        doc_year = EXCLUDED.doc_year,
                        file_size_bytes = EXCLUDED.file_size_bytes,
                        file_size_label = EXCLUDED.file_size_label,
                        row_count = EXCLUDED.row_count,
                        ocr_pages = EXCLUDED.ocr_pages,
                        has_raw_file = EXCLUDED.has_raw_file,
                        r2_object_key = CASE WHEN EXCLUDED.r2_object_key <> '' THEN EXCLUDED.r2_object_key ELSE qb_documents.r2_object_key END,
                        file_data = CASE WHEN EXCLUDED.r2_object_key <> '' THEN NULL ELSE COALESCE(EXCLUDED.file_data, qb_documents.file_data) END,
                        full_text_preview = EXCLUDED.full_text_preview,
                        updated_at = NOW()
                    RETURNING id
                    """
                ),
                {
                    "cid": cid,
                    "uid": uid,
                    "uname": uname,
                    "uemail": uemail,
                    "fn": clean_name,
                    "ft": file_type,
                    "fmt": fmt,
                    "fh": fhash,
                    "cat": category,
                    "dy": doc_year,
                    "sz": int(file_size_bytes),
                    "szl": size_label,
                    "rc": row_count,
                    "ocr": int(ocr_pages),
                    "has_raw": has_raw,
                    "r2k": r2_key,
                    "fdata": inline_blob,
                    "preview": preview_text,
                },
            ).scalar()
            if old_r2_row and old_r2_row[0] and r2_key and old_r2_row[0] != r2_key:
                delete_from_r2(str(old_r2_row[0]))

            conn.execute(text("DELETE FROM qb_chunks WHERE doc_id = :did"), {"did": doc_id})
            rows_with_vec: list[dict[str, Any]] = []
            rows_no_vec: list[dict[str, Any]] = []
            for idx, ch in enumerate(chunks):
                base_row = {
                    "cid": cid,
                    "did": doc_id,
                    "pg": int(ch.get("page_number") or 1),
                    "cidx": int(ch.get("chunk_index") if ch.get("chunk_index") is not None else idx),
                    "txt": str(ch.get("content") or ""),
                }
                if embeddings and idx < len(embeddings):
                    rows_with_vec.append(
                        {
                            **base_row,
                            "vec": "[" + ",".join(f"{float(v):.6f}" for v in embeddings[idx]) + "]",
                        }
                    )
                else:
                    rows_no_vec.append(base_row)

            if rows_with_vec:
                conn.execute(
                    text(
                        """
                        INSERT INTO qb_chunks (company_id, doc_id, page_number, chunk_index, content, embedding)
                        VALUES (:cid, :did, :pg, :cidx, :txt, CAST(:vec AS vector))
                        """
                    ),
                    rows_with_vec,
                )
            if rows_no_vec:
                conn.execute(
                    text(
                        """
                        INSERT INTO qb_chunks (company_id, doc_id, page_number, chunk_index, content)
                        VALUES (:cid, :did, :pg, :cidx, :txt)
                        """
                    ),
                    rows_no_vec,
                )
        return {
            "filename": clean_name,
            "file_type": file_type,
            "file_size_bytes": int(file_size_bytes),
            "chunk_count": len(chunks),
            "row_count": row_count,
            "ocr_pages": int(ocr_pages),
            "category": category,
            "uploaded_at": now_iso,
            "r2_object_key": r2_key,
            "storage": "app_db",
            "action": "stored_forever",
        }

    with _MEM_LOCK:
        _MEM_DOCS[(cid, uid, clean_name)] = {
            "filename": clean_name,
            "file_type": file_type,
            "file_size_bytes": int(file_size_bytes),
            "chunk_count": len(chunks),
            "row_count": row_count,
            "ocr_pages": int(ocr_pages),
            "category": category,
            "uploaded_at": now_iso,
            "chunks": chunks,
        }
    return {
        "filename": clean_name,
        "file_type": file_type,
        "file_size_bytes": int(file_size_bytes),
        "chunk_count": len(chunks),
        "row_count": row_count,
        "ocr_pages": int(ocr_pages),
        "category": category,
        "uploaded_at": now_iso,
        "storage": "app_db",
        "action": "stored_forever",
    }


def list_permanent_user_docs(app_db_uri: str, company_id: str, user_id: str) -> list[dict[str, Any]]:
    cid = (company_id or "default").strip() or "default"
    uid = str(user_id or "anonymous")
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            exists = conn.execute(text("SELECT to_regclass('public.qb_documents') IS NOT NULL")).scalar()
            if not exists:
                return []
            _ensure_unified_neon_schema(conn, app_db_uri)
            rows = conn.execute(
                text(
                    """
                    SELECT d.filename,
                           d.file_type,
                           d.category,
                           COALESCE(d.file_size_bytes, 0),
                           d.row_count,
                           COALESCE(d.ocr_pages, 0),
                           d.updated_at,
                           COUNT(c.id) AS chunk_count
                    FROM qb_documents d
                    LEFT JOIN qb_chunks c ON c.doc_id = d.id
                    WHERE d.company_id = :cid AND d.user_id = :uid
                    GROUP BY d.id, d.filename, d.file_type, d.category, d.file_size_bytes, d.row_count, d.ocr_pages, d.updated_at
                    ORDER BY d.updated_at DESC
                    """
                ),
                {"cid": cid, "uid": uid},
            ).fetchall()
            return [
                {
                    "filename": r[0],
                    "file_type": r[1],
                    "category": r[2],
                    "file_size_bytes": int(r[3] or 0),
                    "row_count": int(r[4]) if r[4] is not None else None,
                    "ocr_pages": int(r[5] or 0),
                    "uploaded_at": r[6].isoformat() if hasattr(r[6], "isoformat") else str(r[6]),
                    "chunk_count": int(r[7] or 0),
                    "storage": "app_db",
                }
                for r in rows
            ]

    with _MEM_LOCK:
        return [
            {
                "filename": d["filename"],
                "file_type": d["file_type"],
                "category": d["category"],
                "file_size_bytes": d["file_size_bytes"],
                "row_count": d["row_count"],
                "ocr_pages": d["ocr_pages"],
                "uploaded_at": d["uploaded_at"],
                "chunk_count": d["chunk_count"],
                "storage": "app_db",
            }
            for (c, u, _), d in _MEM_DOCS.items()
            if c == cid and u == uid
        ]


def delete_permanent_user_doc(app_db_uri: str, company_id: str, user_id: str, filename: str) -> bool:
    cid = (company_id or "default").strip() or "default"
    uid = str(user_id or "anonymous")
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            row = conn.execute(
                text(
                    "DELETE FROM qb_documents WHERE company_id = :cid AND user_id = :uid AND filename = :fn "
                    "RETURNING id, COALESCE(r2_object_key, '')"
                ),
                {"cid": cid, "uid": uid, "fn": filename},
            ).fetchone()
            if row:
                if row[1]:
                    delete_from_r2(str(row[1]))
                return True
        return False

    with _MEM_LOCK:
        return _MEM_DOCS.pop((cid, uid, filename), None) is not None


def delete_permanent_user_docs_batch(
    app_db_uri: str,
    company_id: str,
    user_id: str,
    filenames: list[str],
) -> list[str]:
    """Delete one or more permanently stored user documents atomically."""
    cid = (company_id or "default").strip() or "default"
    uid = str(user_id or "anonymous")
    clean = [f.strip() for f in (filenames or []) if (f or "").strip()]
    if not clean:
        return []
    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            rows = conn.execute(
                text(
                    "DELETE FROM qb_documents WHERE company_id = :cid AND user_id = :uid AND filename = ANY(:fns) "
                    "RETURNING filename, COALESCE(r2_object_key, '')"
                ),
                {"cid": cid, "uid": uid, "fns": clean},
            ).fetchall()
            r2_keys = [str(r[1]) for r in rows if r[1]]
            if r2_keys:
                delete_many_from_r2(r2_keys)
            return [str(r[0]) for r in rows]

    removed: list[str] = []
    with _MEM_LOCK:
        for fn in clean:
            if _MEM_DOCS.pop((cid, uid, fn), None) is not None:
                removed.append(fn)
    return removed


_SMALL_DOC_FAST_PATH_CHARS = 28_000
_SMALL_DOC_FAST_PATH_MAX_CHUNKS = 35


def search_permanent_user_docs(
    app_db_uri: str,
    company_id: str,
    user_id: str,
    query: str,
    filenames: list[str] | None = None,
    top_k: int = 8,
) -> list[dict[str, Any]]:
    """Retrieve full small/medium docs cleanly (fast path) or top-K HNSW + lexical chunks."""
    cid = (company_id or "default").strip() or "default"
    uid = str(user_id or "anonymous")
    clean_files = [f.strip() for f in (filenames or []) if (f or "").strip()]
    candidates: list[dict[str, Any]] = []

    if app_db_uri:
        with _app_db_conn(app_db_uri, cid) as conn:
            exists = conn.execute(text("SELECT to_regclass('public.qb_documents') IS NOT NULL")).scalar()
            if not exists:
                return []
            _ensure_unified_neon_schema(conn, app_db_uri)
            file_filter = "AND d.filename = ANY(:fns)" if clean_files else ""
            params: dict[str, Any] = {"cid": cid, "uid": uid, "q": query or ""}
            if clean_files:
                params["fns"] = clean_files

            # Small-Document Fast Path: return ALL chunks in exact page/row order for complete extraction.
            stats_sql = f"""
                SELECT COUNT(c.id) AS cnt, COALESCE(SUM(LENGTH(c.content)), 0) AS chars
                FROM qb_chunks c
                JOIN qb_documents d ON d.id = c.doc_id
                WHERE d.company_id = :cid AND d.user_id = :uid
                  {file_filter}
            """
            stats_row = conn.execute(text(stats_sql), params).fetchone()
            chunk_cnt = int(stats_row[0] or 0) if stats_row else 0
            total_chars = int(stats_row[1] or 0) if stats_row else 0
            if 0 < chunk_cnt <= _SMALL_DOC_FAST_PATH_MAX_CHUNKS and total_chars <= _SMALL_DOC_FAST_PATH_CHARS:
                full_sql = f"""
                    SELECT d.filename, c.page_number, c.chunk_index, c.content
                    FROM qb_chunks c
                    JOIN qb_documents d ON d.id = c.doc_id
                    WHERE d.company_id = :cid AND d.user_id = :uid
                      {file_filter}
                    ORDER BY d.filename ASC, c.page_number ASC, c.chunk_index ASC, c.id ASC
                """
                full_rows = conn.execute(text(full_sql), params).fetchall()
                return [
                    {
                        "filename": r[0],
                        "page_number": int(r[1] or 1),
                        "chunk_index": int(r[2] or 0),
                        "content": r[3],
                        "rrf_score": 1.0,
                    }
                    for r in full_rows
                ]

            q_vec_str: str | None = None
            try:
                from backend.rag.embedder import embed_query

                q_vec = embed_query(query)
                q_vec_str = "[" + ",".join(f"{float(v):.6f}" for v in q_vec) + "]"
            except Exception:
                q_vec_str = None

            rows = []
            if q_vec_str is not None:
                params["qvec"] = q_vec_str
                vec_sql = f"""
                    SELECT d.filename, c.page_number, c.chunk_index, c.content,
                           1.0 - (c.embedding <=> CAST(:qvec AS vector)) AS sim
                    FROM qb_chunks c
                    JOIN qb_documents d ON d.id = c.doc_id
                    WHERE d.company_id = :cid AND d.user_id = :uid
                      AND c.embedding IS NOT NULL
                      {file_filter}
                    ORDER BY c.embedding <=> CAST(:qvec AS vector) ASC
                    LIMIT 40
                """
                rows = conn.execute(text(vec_sql), params).fetchall()

            if not rows:
                fts_sql = f"""
                    SELECT d.filename, c.page_number, c.chunk_index, c.content,
                           ts_rank_cd(c.tsv, plainto_tsquery('english', :q)) AS sim
                    FROM qb_chunks c
                    JOIN qb_documents d ON d.id = c.doc_id
                    WHERE d.company_id = :cid AND d.user_id = :uid
                      AND c.tsv @@ plainto_tsquery('english', :q)
                      {file_filter}
                    ORDER BY sim DESC, c.id ASC
                    LIMIT 40
                """
                rows = conn.execute(text(fts_sql), params).fetchall()

            if not rows:
                fallback_sql = f"""
                    SELECT d.filename, c.page_number, c.chunk_index, c.content, 0.0 AS sim
                    FROM qb_chunks c
                    JOIN qb_documents d ON d.id = c.doc_id
                    WHERE d.company_id = :cid AND d.user_id = :uid
                      {file_filter}
                    ORDER BY c.id DESC
                    LIMIT 40
                """
                rows = conn.execute(text(fallback_sql), params).fetchall()

            for r in rows:
                candidates.append(
                    {
                        "filename": r[0],
                        "page_number": int(r[1] or 1),
                        "chunk_index": int(r[2] or 0),
                        "content": r[3],
                        "vec_sim": float(r[4] or 0.0),
                    }
                )
    else:
        with _MEM_LOCK:
            for (c, u, fn), doc in _MEM_DOCS.items():
                if c != cid or u != uid:
                    continue
                if clean_files and fn not in clean_files:
                    continue
                for ch in doc.get("chunks") or []:
                    candidates.append({**ch, "vec_sim": 0.0})

        if candidates:
            total_chars = sum(len(str(ch.get("content") or "")) for ch in candidates)
            if len(candidates) <= _SMALL_DOC_FAST_PATH_MAX_CHUNKS and total_chars <= _SMALL_DOC_FAST_PATH_CHARS:
                candidates.sort(
                    key=lambda ch: (
                        str(ch.get("filename") or ""),
                        int(ch.get("page_number") or 1),
                        int(ch.get("chunk_index") or 0),
                    )
                )
                return [{**ch, "rrf_score": 1.0} for ch in candidates]

    if not candidates:
        return []

    q_tokens = set(re.findall(r"[a-z0-9]+", (query or "").lower()))
    scored: list[tuple[float, int, dict[str, Any]]] = []
    for idx, ch in enumerate(candidates):
        c_tokens = set(re.findall(r"[a-z0-9]+", str(ch.get("content") or "").lower()))
        lex = float(len(q_tokens & c_tokens)) / max(1, len(q_tokens)) if q_tokens else 0.0
        # Prioritize deterministic [STATISTICAL PROFILE] chunks (chunk_index == 0) for full-file analytics
        is_profile = int(ch.get("chunk_index") or 0) == 0 and "[STATISTICAL PROFILE]" in str(ch.get("content") or "")
        boost = 0.55 if is_profile else 0.0
        combined = float(ch.get("vec_sim") or 0.0) * 0.7 + lex * 0.3 + boost
        scored.append((combined, -idx, {**ch, "rrf_score": round(combined, 4)}))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    selected = [item[2] for item in scored[:top_k]]
    # Preserve natural document order when presenting selected chunks to the LLM.
    selected.sort(
        key=lambda ch: (
            str(ch.get("filename") or ""),
            int(ch.get("page_number") or 1),
            int(ch.get("chunk_index") or 0),
        )
    )
    return selected
