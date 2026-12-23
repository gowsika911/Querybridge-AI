"""Cross-device App DB store (chats, output folders, and non-PII audit events) with Neon RLS."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
import threading
from typing import Any, Optional

from sqlalchemy import text

from backend.connectors.postgres_connector import get_engine

_MEM_LOCK = threading.Lock()
_MEM_SESSIONS: dict[str, dict[str, Any]] = {}
_MEM_CHATS: list[dict[str, Any]] = []
_MEM_ARTIFACTS: list[dict[str, Any]] = []
_MEM_EVENTS: list[dict[str, Any]] = []
_MEM_DOCS: dict[tuple[str, str, str], dict[str, Any]] = {}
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
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                row = conn.execute(
                    text(
                        """
                        SELECT id, thread_id, folder_name, filename, mime_type, content_text, created_at
                        FROM qb_user_artifacts
                        WHERE id = :aid AND company_id = :cid AND user_id = :uid
                        """
                    ),
                    {"aid": artifact_id, "cid": cid, "uid": user_id},
                ).fetchone()
                if row:
                    return {
                        "id": int(row[0]),
                        "thread_id": row[1],
                        "folder_name": row[2],
                        "filename": row[3],
                        "mime_type": row[4],
                        "content_text": row[5],
                        "created_at": row[6].isoformat() if hasattr(row[6], "isoformat") else str(row[6]),
                    }
        except Exception:
            pass
        finally:
            engine.dispose()

    with _MEM_LOCK:
        for a in _MEM_ARTIFACTS:
            if a["id"] == artifact_id and a["company_id"] == cid and a["user_id"] == user_id:
                return dict(a)
    return None


def _ensure_permanent_docs_schema(conn: Any) -> None:
    conn.execute(text("ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS user_id TEXT NOT NULL DEFAULT 'anonymous';"))
    conn.execute(text("ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT NOT NULL DEFAULT 0;"))
    conn.execute(text("ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS row_count INT;"))
    conn.execute(text("ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS ocr_pages INT NOT NULL DEFAULT 0;"))
    conn.execute(text("ALTER TABLE qb_documents DROP CONSTRAINT IF EXISTS qb_documents_company_id_filename_key;"))
    conn.execute(
        text(
            "CREATE UNIQUE INDEX IF NOT EXISTS qb_documents_company_user_fn_idx "
            "ON qb_documents (company_id, user_id, filename);"
        )
    )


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
) -> dict[str, Any]:
    """Persist user's uploaded file & chunks permanently in Neon App DB (qb_documents + qb_chunks)."""
    cid = (company_id or "default").strip() or "default"
    uid = str(user_id or "anonymous")
    clean_name = filename.strip()
    content_blob = "\n".join(str(c.get("content") or "") for c in chunks)
    fhash = hashlib.sha256(content_blob.encode("utf-8", errors="ignore")).hexdigest()[:32]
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

        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                _ensure_permanent_docs_schema(conn)
                doc_id = conn.execute(
                    text(
                        """
                        INSERT INTO qb_documents
                            (company_id, user_id, filename, file_type, file_hash, category, doc_year, file_size_bytes, row_count, ocr_pages, updated_at)
                        VALUES (:cid, :uid, :fn, :ft, :fh, :cat, :dy, :sz, :rc, :ocr, NOW())
                        ON CONFLICT (company_id, user_id, filename) DO UPDATE SET
                            file_type = EXCLUDED.file_type,
                            file_hash = EXCLUDED.file_hash,
                            category = EXCLUDED.category,
                            doc_year = EXCLUDED.doc_year,
                            file_size_bytes = EXCLUDED.file_size_bytes,
                            row_count = EXCLUDED.row_count,
                            ocr_pages = EXCLUDED.ocr_pages,
                            updated_at = NOW()
                        RETURNING id
                        """
                    ),
                    {
                        "cid": cid,
                        "uid": uid,
                        "fn": clean_name,
                        "ft": file_type,
                        "fh": fhash,
                        "cat": category,
                        "dy": doc_year,
                        "sz": int(file_size_bytes),
                        "rc": row_count,
                        "ocr": int(ocr_pages),
                    },
                ).scalar()

                conn.execute(text("DELETE FROM qb_chunks WHERE doc_id = :did"), {"did": doc_id})
                for idx, ch in enumerate(chunks):
                    vec_str = (
                        "[" + ",".join(f"{float(v):.6f}" for v in embeddings[idx]) + "]"
                        if embeddings and idx < len(embeddings)
                        else None
                    )
                    if vec_str is not None:
                        conn.execute(
                            text(
                                """
                                INSERT INTO qb_chunks (company_id, doc_id, page_number, chunk_index, content, embedding)
                                VALUES (:cid, :did, :pg, :cidx, :txt, CAST(:vec AS vector))
                                """
                            ),
                            {
                                "cid": cid,
                                "did": doc_id,
                                "pg": int(ch.get("page_number") or 1),
                                "cidx": int(ch.get("chunk_index") if ch.get("chunk_index") is not None else idx),
                                "txt": str(ch.get("content") or ""),
                                "vec": vec_str,
                            },
                        )
                    else:
                        conn.execute(
                            text(
                                """
                                INSERT INTO qb_chunks (company_id, doc_id, page_number, chunk_index, content)
                                VALUES (:cid, :did, :pg, :cidx, :txt)
                                """
                            ),
                            {
                                "cid": cid,
                                "did": doc_id,
                                "pg": int(ch.get("page_number") or 1),
                                "cidx": int(ch.get("chunk_index") if ch.get("chunk_index") is not None else idx),
                                "txt": str(ch.get("content") or ""),
                            },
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
                "storage": "app_db",
                "action": "stored_forever",
            }
        finally:
            engine.dispose()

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
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                exists = conn.execute(text("SELECT to_regclass('public.qb_documents') IS NOT NULL")).scalar()
                if not exists:
                    return []
                _ensure_permanent_docs_schema(conn)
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
        except Exception:
            pass
        finally:
            engine.dispose()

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
        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                deleted = conn.execute(
                    text(
                        "DELETE FROM qb_documents WHERE company_id = :cid AND user_id = :uid AND filename = :fn RETURNING id"
                    ),
                    {"cid": cid, "uid": uid, "fn": filename},
                ).scalar()
                if deleted:
                    return True
        except Exception:
            pass
        finally:
            engine.dispose()

    with _MEM_LOCK:
        return _MEM_DOCS.pop((cid, uid, filename), None) is not None


def search_permanent_user_docs(
    app_db_uri: str,
    company_id: str,
    user_id: str,
    query: str,
    filenames: list[str] | None = None,
    top_k: int = 6,
) -> list[dict[str, Any]]:
    """Retrieve matching chunks from user's permanently stored docs (with vector + lexical ranking)."""
    cid = (company_id or "default").strip() or "default"
    uid = str(user_id or "anonymous")
    clean_files = [f.strip() for f in (filenames or []) if (f or "").strip()]
    candidates: list[dict[str, Any]] = []

    if app_db_uri:
        q_vec_str: str | None = None
        try:
            from backend.rag.embedder import embed_query

            q_vec = embed_query(query)
            q_vec_str = "[" + ",".join(f"{float(v):.6f}" for v in q_vec) + "]"
        except Exception:
            q_vec_str = None

        engine = get_engine(app_db_uri)
        try:
            with engine.begin() as conn:
                _bind_rls(conn, cid)
                exists = conn.execute(text("SELECT to_regclass('public.qb_documents') IS NOT NULL")).scalar()
                if not exists:
                    return []
                _ensure_permanent_docs_schema(conn)
                if clean_files:
                    sql = """
                        SELECT d.filename, c.page_number, c.chunk_index, c.content,
                               CASE WHEN c.embedding IS NOT NULL AND CAST(:qvec AS TEXT) IS NOT NULL
                                    THEN 1.0 - (c.embedding <=> CAST(:qvec AS vector))
                                    ELSE 0.0 END AS sim
                        FROM qb_chunks c
                        JOIN qb_documents d ON d.id = c.doc_id
                        WHERE d.company_id = :cid AND d.user_id = :uid AND d.filename = ANY(:fns)
                        ORDER BY sim DESC, c.id ASC
                        LIMIT 40
                    """
                    rows = conn.execute(text(sql), {"cid": cid, "uid": uid, "fns": clean_files, "qvec": q_vec_str}).fetchall()
                else:
                    sql = """
                        SELECT d.filename, c.page_number, c.chunk_index, c.content,
                               CASE WHEN c.embedding IS NOT NULL AND CAST(:qvec AS TEXT) IS NOT NULL
                                    THEN 1.0 - (c.embedding <=> CAST(:qvec AS vector))
                                    ELSE 0.0 END AS sim
                        FROM qb_chunks c
                        JOIN qb_documents d ON d.id = c.doc_id
                        WHERE d.company_id = :cid AND d.user_id = :uid
                        ORDER BY sim DESC, c.id ASC
                        LIMIT 40
                    """
                    rows = conn.execute(text(sql), {"cid": cid, "uid": uid, "qvec": q_vec_str}).fetchall()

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
        except Exception:
            candidates = []
        finally:
            engine.dispose()
    else:
        with _MEM_LOCK:
            for (c, u, fn), doc in _MEM_DOCS.items():
                if c != cid or u != uid:
                    continue
                if clean_files and fn not in clean_files:
                    continue
                for ch in doc.get("chunks") or []:
                    candidates.append({**ch, "vec_sim": 0.0})

    if not candidates:
        return []

    q_tokens = set(re.findall(r"[a-z0-9]+", (query or "").lower()))
    scored: list[tuple[float, int, dict[str, Any]]] = []
    for idx, ch in enumerate(candidates):
        c_tokens = set(re.findall(r"[a-z0-9]+", str(ch.get("content") or "").lower()))
        lex = float(len(q_tokens & c_tokens)) / max(1, len(q_tokens)) if q_tokens else 0.0
        combined = float(ch.get("vec_sim") or 0.0) * 0.7 + lex * 0.3
        scored.append((combined, -idx, {**ch, "rrf_score": round(combined, 4)}))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [item[2] for item in scored[:top_k]]
