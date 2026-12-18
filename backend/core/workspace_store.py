"""Cross-device App DB store (chats, output folders, and non-PII audit events) with Neon RLS."""

from __future__ import annotations

import datetime as dt
import json
import threading
from typing import Any, Optional

from sqlalchemy import text

from backend.connectors.postgres_connector import get_engine

_MEM_LOCK = threading.Lock()
_MEM_SESSIONS: dict[str, dict[str, Any]] = {}
_MEM_CHATS: list[dict[str, Any]] = []
_MEM_ARTIFACTS: list[dict[str, Any]] = []
_MEM_EVENTS: list[dict[str, Any]] = []
_ART_SEQ = 0


def _now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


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
) -> None:
    """Record operational telemetry ONLY (never prompts, SQL rows, or secrets)."""
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                conn.execute(
                    text(
                        """
                        INSERT INTO qb_audit_events
                            (company_id, user_id, event_type, route, storage_scope, status, latency_ms, tokens_used)
                        VALUES (:cid, :uid, :etype, :route, :scope, :status, :lat, :tok)
                        """
                    ),
                    {
                        "cid": cid,
                        "uid": user_id,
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
            pass
        finally:
            engine.dispose()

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


def query_company_event_summary(app_db_uri: str, company_id: str) -> dict[str, Any]:
    """Return company-scoped metrics & recent audit events for EventDashboard."""
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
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
        except Exception:
            pass
        finally:
            engine.dispose()

    with _MEM_LOCK:
        events = [dict(e) for e in reversed(_MEM_EVENTS) if e["company_id"] == cid][:50]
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
) -> dict[str, Any]:
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                conn.execute(
                    text(
                        """
                        INSERT INTO qb_chat_sessions (id, company_id, user_id, title, db_fingerprint, is_db_connected)
                        VALUES (:tid, :cid, :uid, :title, :fp, :conn_flag)
                        ON CONFLICT (id) DO UPDATE SET
                            db_fingerprint = COALESCE(EXCLUDED.db_fingerprint, qb_chat_sessions.db_fingerprint),
                            is_db_connected = EXCLUDED.is_db_connected,
                            last_active_at = NOW()
                        """
                    ),
                    {
                        "tid": thread_id,
                        "cid": cid,
                        "uid": user_id,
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
        except Exception:
            pass
        finally:
            engine.dispose()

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
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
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
        except Exception:
            pass
        finally:
            engine.dispose()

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
) -> None:
    cid = (company_id or "default").strip() or "default"
    cites_json = json.dumps(citations or [])
    if app_db_uri:
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                conn.execute(
                    text(
                        """
                        INSERT INTO qb_chats
                            (company_id, user_id, thread_id, route, question, answer, citations_json, tokens_used)
                        VALUES (:cid, :uid, :tid, :route, :q, :a, :cites, :tok)
                        """
                    ),
                    {
                        "cid": cid,
                        "uid": user_id,
                        "tid": thread_id,
                        "route": route,
                        "q": question,
                        "a": answer,
                        "cites": cites_json,
                        "tok": int(tokens_used),
                    },
                )
            return
        except Exception:
            pass
        finally:
            engine.dispose()

    with _MEM_LOCK:
        _MEM_CHATS.append(
            {
                "company_id": cid,
                "user_id": user_id,
                "thread_id": thread_id,
                "route": route,
                "question": question,
                "answer": answer,
                "citations": citations or [],
                "tokens_used": int(tokens_used),
                "created_at": _now_iso(),
            }
        )


def mark_user_threads_disconnected(app_db_uri: str, company_id: str, user_id: str) -> None:
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                conn.execute(
                    text(
                        "UPDATE qb_chat_sessions SET is_db_connected = FALSE "
                        "WHERE company_id = :cid AND user_id = :uid"
                    ),
                    {"cid": cid, "uid": user_id},
                )
            return
        except Exception:
            pass
        finally:
            engine.dispose()

    with _MEM_LOCK:
        for sess in _MEM_SESSIONS.values():
            if sess["company_id"] == cid and sess["user_id"] == user_id:
                sess["is_db_connected"] = False


def delete_chat_session(app_db_uri: str, company_id: str, user_id: str, thread_id: str) -> bool:
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                res = conn.execute(
                    text(
                        "DELETE FROM qb_chat_sessions "
                        "WHERE id = :tid AND company_id = :cid AND user_id = :uid RETURNING id"
                    ),
                    {"tid": thread_id, "cid": cid, "uid": user_id},
                ).scalar()
                if res:
                    return True
        except Exception:
            pass
        finally:
            engine.dispose()

    with _MEM_LOCK:
        entry = _MEM_SESSIONS.get(thread_id)
        if entry and entry["company_id"] == cid and entry["user_id"] == user_id:
            _MEM_SESSIONS.pop(thread_id, None)
            _MEM_CHATS[:] = [c for c in _MEM_CHATS if c["thread_id"] != thread_id]
            return True
    return False


def save_user_artifact(
    app_db_uri: str,
    company_id: str,
    user_id: str,
    filename: str,
    content_text: str,
    folder_name: str = "exports",
    mime_type: str = "text/plain",
    thread_id: Optional[str] = None,
) -> dict[str, Any]:
    global _ART_SEQ
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                art_id = conn.execute(
                    text(
                        """
                        INSERT INTO qb_user_artifacts
                            (company_id, user_id, thread_id, folder_name, filename, mime_type, content_text)
                        VALUES (:cid, :uid, :tid, :folder, :fn, :mime, :body)
                        RETURNING id
                        """
                    ),
                    {
                        "cid": cid,
                        "uid": user_id,
                        "tid": thread_id,
                        "folder": folder_name,
                        "fn": filename,
                        "mime": mime_type,
                        "body": content_text,
                    },
                ).scalar()
                return {
                    "id": int(art_id),
                    "company_id": cid,
                    "thread_id": thread_id,
                    "folder_name": folder_name,
                    "filename": filename,
                    "mime_type": mime_type,
                    "content_text": content_text,
                }
        except Exception:
            pass
        finally:
            engine.dispose()

    with _MEM_LOCK:
        _ART_SEQ += 1
        item = {
            "id": _ART_SEQ,
            "company_id": cid,
            "user_id": user_id,
            "thread_id": thread_id,
            "folder_name": folder_name,
            "filename": filename,
            "mime_type": mime_type,
            "content_text": content_text,
            "created_at": _now_iso(),
        }
        _MEM_ARTIFACTS.insert(0, item)
        return dict(item)


def delete_user_artifact(app_db_uri: str, company_id: str, user_id: str, artifact_id: int) -> bool:
    cid = (company_id or "default").strip() or "default"
    if app_db_uri:
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                deleted = conn.execute(
                    text(
                        "DELETE FROM qb_user_artifacts WHERE id = :aid AND company_id = :cid AND user_id = :uid RETURNING id"
                    ),
                    {"aid": artifact_id, "cid": cid, "uid": user_id},
                ).scalar()
                if deleted:
                    return True
        except Exception:
            pass
        finally:
            engine.dispose()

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
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                s_rows = conn.execute(
                    text(
                        """
                        SELECT id, title, db_fingerprint, is_db_connected, last_active_at
                        FROM qb_chat_sessions
                        WHERE company_id = :cid AND user_id = :uid
                        ORDER BY last_active_at DESC
                        LIMIT 50
                        """
                    ),
                    {"cid": cid, "uid": user_id},
                ).fetchall()
                c_rows = conn.execute(
                    text(
                        """
                        SELECT thread_id, route, question, answer, citations_json, tokens_used
                        FROM qb_chats
                        WHERE company_id = :cid AND user_id = :uid
                        ORDER BY id ASC
                        """
                    ),
                    {"cid": cid, "uid": user_id},
                ).fetchall()
                a_rows = conn.execute(
                    text(
                        """
                        SELECT id, thread_id, folder_name, filename, mime_type, content_text
                        FROM qb_user_artifacts
                        WHERE company_id = :cid AND user_id = :uid
                        ORDER BY id DESC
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
                            "content_text": a[5],
                        }
                        for a in a_rows
                    ],
                }
        except Exception:
            pass
        finally:
            engine.dispose()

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
        _ART_SEQ = 0
