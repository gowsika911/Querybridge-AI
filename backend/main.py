"""QueryBridge AI FastAPI entrypoint — Zero-Data-Custody v3.2 Dual-DB + RAM Vault + RLS."""

from __future__ import annotations

import csv
import io
import json
import logging
import os
import re
import sys
import threading
import time
import uuid
from collections import defaultdict, deque
from pathlib import Path
from typing import Any, Optional

# Allow running both `uvicorn main:app` from backend/ and `uvicorn backend.main:app` from repo root.
_REPO_ROOT = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from backend.connectors.excel_csv_loader import load_tabular_file
from backend.connectors.postgres_connector import (
    delete_file_or_table,
    discover_schema,
    list_documents,
    test_connection,
)
from backend.core.auth import (
    authenticate_user,
    optional_current_user,
    register_user,
    require_current_user,
)
from backend.core.cache import invalidate_schema_cache
from backend.core.config import redact_db_uri, settings, validate_production_secrets
from backend.core.session_vault import (
    compute_db_fingerprint,
    create_session,
    delete_session_doc,
    get_session,
    list_session_docs,
    save_session_doc,
    search_session_docs,
    wipe_session,
)
from backend.core.supabase_init import init_user_supabase
from backend.core.workspace_store import (
    append_chat_message,
    delete_chat_session,
    delete_permanent_user_doc,
    delete_permanent_user_docs_batch,
    delete_user_artifact,
    get_chat_session,
    get_recent_thread_messages,
    get_user_artifact,
    list_permanent_user_docs,
    load_user_workspace,
    log_audit_event,
    mark_user_threads_disconnected,
    query_company_event_summary,
    save_permanent_user_doc,
    save_user_artifact,
    search_permanent_user_docs,
    upsert_chat_session,
)

TABULAR_EXTENSIONS = frozenset({".csv", ".xlsx"})
DOCUMENT_EXTENSIONS = frozenset({".pdf", ".docx", ".pptx", ".jpg", ".jpeg", ".png"})
ALLOWED_EXTENSIONS = TABULAR_EXTENSIONS | DOCUMENT_EXTENSIONS


class RegisterRequest(BaseModel):
    email: str = Field(..., description="User email address")
    password: str = Field(..., min_length=6, description="Plaintext password (hashed via Argon2id)")
    name: Optional[str] = Field(default=None, description="Display full name / username")
    company_id: Optional[str] = Field(default=None, description="Optional organization ID (defaults to isolated ws_<id>)")
    db_uri: Optional[str] = Field(default=None, description="Optional central App DB URI")


class LoginRequest(BaseModel):
    email: str = Field(..., description="Registered email address")
    password: str = Field(..., description="User password")
    db_uri: Optional[str] = Field(default=None, description="Optional central App DB URI")


class ConnectSupabaseRequest(BaseModel):
    db_uri: Optional[str] = Field(default=None, description="Primary PostgreSQL / Supabase URI (Zone 2)")
    live_db_uri: Optional[str] = Field(
        default=None,
        description="Optional read-only Company Live PostgreSQL URI (Zone 3)",
    )
    llm_provider: Optional[str] = Field(default="gemini", description="gemini | groq | openai | ollama")
    llm_model: Optional[str] = Field(default=None, description="Selected LLM model ID")
    api_key: Optional[str] = Field(default=None, description="User's runtime LLM API key")


class ModelsRequest(BaseModel):
    llm_provider: str = Field(default="gemini", description="gemini | groq | openai")
    api_key: str = Field(..., min_length=1, description="Runtime BYOK API key (never persisted)")
    verify: bool = Field(default=True, description="Probe candidate models to filter deprecated 404 models")


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, description="Natural language question")
    thread_id: Optional[str] = Field(default=None, description="Existing or new chat thread ID")
    db_uri: Optional[str] = Field(default=None, description="Optional direct Supabase URI (prefer X-Session-Token)")
    live_db_uri: Optional[str] = Field(default=None, description="Optional read-only Company Live URI")
    llm_provider: str = Field(default="gemini", description="gemini | groq | openai | ollama")
    llm_model: Optional[str] = Field(default=None, description="Optional selected model ID")
    api_key: Optional[str] = Field(default=None, description="Optional runtime LLM API key")
    category: Optional[str] = Field(default=None, description="Optional document category filter")
    doc_year: Optional[int] = Field(default=None, description="Optional document year filter")
    attached_filenames: Optional[list[str]] = Field(
        default=None,
        description="Optional list of attached document filenames to prioritize in retrieval",
    )
    output_format: Optional[str] = Field(
        default=None,
        description="Optional preferred response format: auto | table | bullets | summary | detailed | json",
    )


class SaveArtifactRequest(BaseModel):
    filename: str = Field(..., min_length=1, description="Output filename")
    content_text: str = Field(..., min_length=1, description="Summary or export text")
    folder_name: str = Field(default="exports", description="Output folder label")
    mime_type: str = Field(default="text/plain", description="MIME type")
    thread_id: Optional[str] = Field(default=None, description="Linked chat thread ID")


class BatchDeleteFilesRequest(BaseModel):
    filenames: list[str] = Field(..., min_length=1, description="One or more uploaded filenames to delete from Neon")


def _check_embedder_ready() -> bool:
    """Return True if the local fastembed model can be initialized/queried."""
    try:
        from backend.rag.embedder import is_embedder_ready

        return is_embedder_ready()
    except ImportError:
        return False
    except Exception:
        return False


def _resolve_runtime_uris(
    x_session_token: Optional[str],
    user: Optional[dict[str, Any]],
    fallback_db_uri: Optional[str] = None,
    fallback_live_uri: Optional[str] = None,
) -> tuple[str, str, str, Optional[str]]:
    """Resolve DB URIs from ephemeral RAM Vault (preferred) or direct payload/header."""
    if x_session_token:
        expected_cid = user["company_id"] if user else None
        try:
            sess = get_session(x_session_token, expected_company_id=expected_cid)
        except PermissionError as exc:
            raise HTTPException(
                status_code=403 if user else 401,
                detail=str(exc),
            ) from exc
        return (
            sess.get("db_uri", ""),
            sess.get("live_db_uri", ""),
            sess.get("llm_provider", "gemini"),
            sess.get("api_key") or None,
        )
    return (
        (fallback_db_uri or "").strip(),
        (fallback_live_uri or "").strip(),
        "gemini",
        None,
    )


_LOGGER = logging.getLogger("querybridge")
_RL_LOCK = threading.Lock()
_RL_BUCKETS: dict[str, deque[float]] = defaultdict(deque)


def _client_ip(request: Optional[Request]) -> str:
    if request is None:
        return "local"
    fwd = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    if fwd:
        return fwd
    return request.client.host if request.client else "unknown"


def _enforce_rate_limit(bucket: str, identity: str, max_calls: int, window_sec: int = 60) -> None:
    """In-memory sliding-window rate limiter protecting auth, model probes, and uploads."""
    if os.getenv("PYTEST_CURRENT_TEST"):
        return
    now = time.monotonic()
    key = f"{bucket}:{identity}"
    with _RL_LOCK:
        dq = _RL_BUCKETS[key]
        cutoff = now - window_sec
        while dq and dq[0] < cutoff:
            dq.popleft()
        if len(dq) >= max_calls:
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please wait a minute and try again.",
            )
        dq.append(now)


def _safe_download_filename(name: str, fallback: str = "report.txt") -> str:
    base = os.path.basename(name or fallback)
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or fallback


validate_production_secrets()

app = FastAPI(
    title="QueryBridge AI API",
    description="Zero-Data-Custody v3.2 Multi-Tenant Dual-DB backend with RAM Vault, Argon2id Auth & Neon RLS.",
    version="3.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=r"https://querybridge-[a-z0-9-]+-lakshmanan-ts-projects\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def _security_headers_middleware(request: Request, call_next: Any) -> Response:
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    """Liveness and local embedder readiness check."""
    return {
        "status": "ok",
        "embedder_ready": _check_embedder_ready(),
    }


@app.get("/api/rag/manifest")
def rag_manifest() -> dict[str, Any]:
    """Return Member 2 RAG capability manifest without triggering heavy ONNX downloads."""
    try:
        from backend.rag.rag_manifest import get_rag_manifest

        return get_rag_manifest()
    except ImportError as exc:
        raise HTTPException(status_code=501, detail="Member 2 RAG manifest not merged.") from exc


@app.post("/api/auth/register")
def auth_register(payload: RegisterRequest, request: Request) -> dict[str, Any]:
    """Register a user storing only an irreversible Argon2id password hash."""
    _enforce_rate_limit("auth_register", _client_ip(request), max_calls=12, window_sec=60)
    try:
        res = register_user(
            email=payload.email,
            password=payload.password,
            company_id=payload.company_id,
            db_uri=payload.db_uri,
            name=payload.name,
        )
        log_audit_event(
            settings.app_db_url,
            res["user"]["company_id"],
            res["user"]["id"],
            "AUTH_REGISTER",
            "ok",
            user_name=res["user"].get("name", ""),
            user_email=res["user"].get("email", ""),
        )
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        _LOGGER.exception("Registration error: %s", exc)
        raise HTTPException(status_code=500, detail="Registration failed due to a server error.") from exc


@app.post("/api/auth/login")
def auth_login(payload: LoginRequest, request: Request) -> dict[str, Any]:
    """Verify email/password against Argon2id hash and return signed JWT."""
    _enforce_rate_limit("auth_login", f"{_client_ip(request)}:{(payload.email or '').lower()}", max_calls=15, window_sec=60)
    try:
        res = authenticate_user(
            email=payload.email,
            password=payload.password,
            db_uri=payload.db_uri,
        )
        log_audit_event(
            settings.app_db_url,
            res["user"]["company_id"],
            res["user"]["id"],
            "AUTH_LOGIN",
            "ok",
            user_name=res["user"].get("name", ""),
            user_email=res["user"].get("email", ""),
        )
        return res
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        _LOGGER.exception("Login error: %s", exc)
        raise HTTPException(status_code=500, detail="Login failed due to a server error.") from exc


@app.post("/api/models")
def discover_provider_models(payload: ModelsRequest, request: Request) -> dict[str, Any]:
    """List verified active models for the entered Gemini, Groq, or OpenAI API key."""
    _enforce_rate_limit("models_probe", _client_ip(request), max_calls=20, window_sec=60)
    try:
        from backend.llm.openai_client import list_provider_models

        return list_provider_models(
            provider=payload.llm_provider,
            api_key=payload.api_key,
            verify=payload.verify,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        _LOGGER.warning("Model lookup error: %s", exc)
        raise HTTPException(status_code=502, detail="Failed to retrieve models from AI provider.") from exc


@app.post("/api/connect-supabase")
def connect_supabase(
    payload: ConnectSupabaseRequest,
    user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """Connect User Postgres / Supabase + optional Company Live RO DB and mint RAM session_token."""
    t0 = time.monotonic()
    primary_uri = (payload.db_uri or payload.live_db_uri or "").strip()
    clean_key = (payload.api_key or "").strip()
    if not primary_uri and not clean_key:
        raise HTTPException(status_code=400, detail="Database URI or API Key is required.")

    if primary_uri:
        try:
            conn_info = test_connection(primary_uri)
            init_info = init_user_supabase(primary_uri)
            tables = discover_schema(primary_uri, include_samples=False, use_cache=False)
            documents = list_documents(primary_uri)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            safe_uri = redact_db_uri(primary_uri)
            raise HTTPException(
                status_code=502,
                detail=f"Could not connect or initialize Database ({safe_uri}): {exc}",
            ) from exc
    else:
        conn_info = {}
        init_info = {"pgvector_initialized": False, "read_only": True}
        tables = []
        documents = []

    live_tables: list[dict] = []
    live_connected = False
    extra_live = (payload.live_db_uri or "").strip()
    if extra_live and extra_live != primary_uri:
        try:
            test_connection(extra_live)
            live_tables = discover_schema(
                extra_live, include_samples=False, use_cache=False
            )
            live_connected = True
        except Exception as exc:
            safe_live = redact_db_uri(extra_live)
            raise HTTPException(
                status_code=502,
                detail=f"Could not connect Company Live DB ({safe_live}): {exc}",
            ) from exc

    cid = user["company_id"] if user else "default"
    uid = user["sub"] if user else "anonymous"
    session_token = create_session(
        company_id=cid,
        user_id=uid,
        db_uri=primary_uri,
        live_db_uri=extra_live if extra_live != primary_uri else "",
        llm_provider=payload.llm_provider or "gemini",
        api_key=payload.api_key or "",
        llm_model=payload.llm_model or "",
    )
    fingerprint = compute_db_fingerprint(primary_uri, extra_live if extra_live != primary_uri else "")
    log_audit_event(
        settings.app_db_url,
        cid,
        uid,
        "CONNECT_BYOS",
        "ok",
        storage_scope="confidential",
        latency_ms=int((time.monotonic() - t0) * 1000),
    )

    return {
        "status": "connected",
        "session_token": session_token,
        "db_fingerprint": fingerprint,
        "pgvector_initialized": init_info["pgvector_initialized"],
        "read_only": init_info["read_only"],
        "postgres_version": conn_info.get("postgres_version", ""),
        "tables": tables,
        "documents": documents,
        "live_db_connected": live_connected,
        "live_tables": live_tables,
    }


@app.post("/api/disconnect")
def disconnect_session(
    x_session_token: str = Header(..., alias="X-Session-Token"),
    user: dict[str, Any] = Depends(require_current_user),
) -> dict[str, Any]:
    """Wipe encrypted DB URIs and API keys from RAM immediately while preserving chat history."""
    try:
        sess = get_session(x_session_token, expected_company_id=user["company_id"])
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc

    if sess.get("db_uri"):
        invalidate_schema_cache(sess["db_uri"])
    if sess.get("live_db_uri"):
        invalidate_schema_cache(sess["live_db_uri"])

    wipe_session(x_session_token)
    mark_user_threads_disconnected(settings.app_db_url, user["company_id"], user["sub"])
    log_audit_event(settings.app_db_url, user["company_id"], user["sub"], "DISCONNECT", "ok")
    return {
        "status": "disconnected",
        "chat_history_preserved": True,
        "supabase_data_deleted": False,
    }


@app.get("/api/chats")
def list_user_chats_and_artifacts(user: dict[str, Any] = Depends(require_current_user)) -> dict[str, Any]:
    """Cross-device sync: returns saved chat threads, messages & output folders from App DB."""
    ws = load_user_workspace(settings.app_db_url, user["company_id"], user["sub"])
    ws["user"] = {"email": user.get("email", ""), "name": user.get("name", "")}
    return ws


@app.delete("/api/chats/{thread_id}")
def remove_chat_thread(
    thread_id: str,
    user: dict[str, Any] = Depends(require_current_user),
) -> dict[str, Any]:
    """Delete a saved chat thread scoped by tenant and user."""
    deleted = delete_chat_session(settings.app_db_url, user["company_id"], user["sub"], thread_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Thread '{thread_id}' not found.")
    return {"deleted": thread_id}


@app.get("/api/artifacts")
def list_artifacts(user: dict[str, Any] = Depends(require_current_user)) -> dict[str, Any]:
    ws = load_user_workspace(settings.app_db_url, user["company_id"], user["sub"])
    return {"artifacts": ws["artifacts"]}


@app.post("/api/artifacts")
def create_artifact(
    payload: SaveArtifactRequest,
    user: dict[str, Any] = Depends(require_current_user),
) -> dict[str, Any]:
    """Generate real binary + text export (PDF/XLSX/DOCX/CSV/MD) and persist in Neon."""
    fname = os.path.basename(payload.filename or "report.txt")
    raw_bytes, resolved_mime = _render_artifact_bytes(fname, payload.content_text)
    mime_to_save = payload.mime_type if payload.mime_type and payload.mime_type != "text/plain" else resolved_mime
    return save_user_artifact(
        settings.app_db_url,
        user["company_id"],
        user["sub"],
        filename=fname,
        content_text=payload.content_text,
        folder_name=payload.folder_name,
        mime_type=mime_to_save,
        thread_id=payload.thread_id,
        raw_bytes=raw_bytes,
        user_name=user.get("name", ""),
        user_email=user.get("email", ""),
    )


@app.delete("/api/artifacts/{artifact_id}")
def remove_artifact(
    artifact_id: int,
    user: dict[str, Any] = Depends(require_current_user),
) -> dict[str, Any]:
    deleted = delete_user_artifact(settings.app_db_url, user["company_id"], user["sub"], artifact_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Artifact '{artifact_id}' not found.")
    return {"deleted": artifact_id}


def _parse_markdown_or_text_rows(content_text: str) -> list[dict[str, Any]]:
    """Extract tabular rows from Markdown pipe tables or fall back to structured lines for Excel/CSV export."""
    lines = [ln.strip() for ln in (content_text or "").splitlines() if ln.strip()]
    pipe_lines = [ln for ln in lines if "|" in ln]
    if len(pipe_lines) >= 2:
        cleaned = []
        for ln in pipe_lines:
            cells = [c.strip() for c in ln.strip("|").split("|")]
            if all(set(c) <= {"-", ":", " "} for c in cells if c):
                continue
            cleaned.append(cells)
        if len(cleaned) >= 2:
            headers = [h or f"col_{i+1}" for i, h in enumerate(cleaned[0])]
            rows_out: list[dict[str, Any]] = []
            for r in cleaned[1:]:
                rows_out.append({headers[i]: (r[i] if i < len(r) else "") for i in range(len(headers))})
            if rows_out:
                return rows_out
    return [{"Section": f"Line {i+1}", "Content": ln} for i, ln in enumerate(lines)] or [
        {"Section": "Report", "Content": content_text or "Empty export"}
    ]


def _render_csv_bytes(content_text: str) -> bytes:
    """Render structured rows as UTF-8 CSV bytes in RAM."""
    rows = _parse_markdown_or_text_rows(content_text)
    buf = io.StringIO()
    headers = list(rows[0].keys()) if rows else ["Report"]
    writer = csv.DictWriter(buf, fieldnames=headers)
    writer.writeheader()
    for row in rows:
        writer.writerow(row)
    return buf.getvalue().encode("utf-8")


def _render_artifact_bytes(filename: str, content_text: str) -> tuple[bytes, str]:
    """Render PDF, Excel (.xlsx), Word (.docx), CSV, or Markdown/Text purely in RAM."""
    fname = os.path.basename(filename or "report.txt")
    lower = fname.lower()
    title = fname.rsplit(".", 1)[0].replace("_", " ") if "." in fname else fname
    from backend.ai.exporter import export_docx_bytes, export_excel_bytes, export_pdf_bytes

    if lower.endswith(".pdf"):
        return export_pdf_bytes(title, content_text), "application/pdf"
    if lower.endswith(".xlsx"):
        rows = _parse_markdown_or_text_rows(content_text)
        return (
            export_excel_bytes(rows, sheet_name="QueryBridgeExport"),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
    if lower.endswith(".docx"):
        return (
            export_docx_bytes(title, content_text),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
    if lower.endswith(".csv"):
        return _render_csv_bytes(content_text), "text/csv; charset=utf-8"
    if lower.endswith(".md"):
        return (content_text or "").encode("utf-8"), "text/markdown; charset=utf-8"
    return (content_text or "").encode("utf-8"), "text/plain; charset=utf-8"


@app.get("/api/artifacts/{artifact_id}/download")
def download_artifact(
    artifact_id: int,
    user: dict[str, Any] = Depends(require_current_user),
) -> Response:
    """Download stored binary report (or render on the fly for legacy rows) from Neon."""
    art = get_user_artifact(settings.app_db_url, user["company_id"], user["sub"], artifact_id)
    if not art:
        raise HTTPException(status_code=404, detail=f"Artifact '{artifact_id}' not found.")

    fname = _safe_download_filename(art.get("filename") or f"report_{artifact_id}.txt")
    content_text = str(art.get("content_text") or "")
    stored_raw = art.get("file_data")
    if isinstance(stored_raw, (bytes, bytearray)) and len(stored_raw) > 0:
        raw = bytes(stored_raw)
        _, default_media = _render_artifact_bytes(fname, "")
        media = art.get("mime_type") or default_media
    else:
        raw, media = _render_artifact_bytes(fname, content_text)

    return Response(
        content=raw,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@app.get("/api/events/summary")
def get_event_dashboard(user: dict[str, Any] = Depends(require_current_user)) -> dict[str, Any]:
    """Return tenant- and user-scoped metrics & non-PII audit telemetry for EventDashboard."""
    return query_company_event_summary(settings.app_db_url, user["company_id"], user_id=user["sub"])


@app.post("/api/upload-file")
@app.post("/api/upload")
async def upload_file(
    request: Request,
    file: UploadFile = File(...),
    db_uri: Optional[str] = Form(default=None),
    category: str = Form(default="general"),
    doc_year: Optional[int] = Form(default=None),
    storage_scope: str = Form(default="confidential"),
    x_db_uri: Optional[str] = Header(default=None, alias="X-DB-URI"),
    x_session_token: Optional[str] = Header(default=None, alias="X-Session-Token"),
    user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """Parse CSV/XLSX/PDF/DOCX/image strictly in RAM and sync to Neon/R2 or customer DB."""
    t0 = time.monotonic()
    _enforce_rate_limit(
        "upload_file",
        user["sub"] if user else _client_ip(request),
        max_calls=30,
        window_sec=60,
    )
    effective_uri, _, _, _ = _resolve_runtime_uris(x_session_token, user, db_uri, None)
    if not effective_uri:
        effective_uri = (x_db_uri or "").strip()
    if not effective_uri and not x_session_token and not user and storage_scope.strip().lower() == "general" and settings.app_db_url:
        effective_uri = settings.app_db_url
    if not effective_uri and not x_session_token and not user:
        raise HTTPException(
            status_code=400,
            detail="X-Session-Token, db_uri form field, or X-DB-URI header is required.",
        )

    filename = os.path.basename(file.filename or "")
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Unsupported file type '{ext}'. "
                "Allowed: .pdf, .docx, .pptx, .xlsx, .csv, .jpg, .jpeg, .png"
            ),
        )

    file_bytes = await file.read()
    file_size_bytes = len(file_bytes)
    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    if file_size_bytes > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds {settings.max_upload_size_mb} MB limit.",
        )

    cid = user["company_id"] if user else "default"
    uid = user["sub"] if user else "anonymous"

    def _parse_chunks_in_ram() -> tuple[list[dict[str, Any]], Optional[int], int]:
        from backend.rag.chunker import chunk_pages

        if ext in TABULAR_EXTENSIONS:
            import io
            import pandas as pd

            def _build_sheet_profile(frame: Any, sheet_label: str) -> str:
                lines_out = [
                    f"[STATISTICAL PROFILE] {sheet_label} | Total Rows: {len(frame)} | Total Columns: {len(frame.columns)}",
                    f"Columns: {', '.join(str(c) for c in frame.columns)}",
                ]
                for col in list(frame.columns)[:40]:
                    ser = frame[col]
                    null_cnt = int(ser.isna().sum())
                    cleaned = ser.dropna().astype(str).str.strip()
                    non_empty = cleaned[(cleaned != "") & (cleaned != "-")]
                    blank_cnt = len(ser) - len(non_empty)
                    nunique = int(non_empty.nunique())
                    if pd.api.types.is_numeric_dtype(ser) and nunique > 15:
                        lines_out.append(
                            f"- {col}: numeric min={ser.min()}, max={ser.max()}, mean={round(float(ser.mean()), 2)}, missing={blank_cnt}"
                        )
                    elif 1 <= nunique <= 25:
                        counts = non_empty.value_counts().head(15)
                        dist = ", ".join(f"{val}: {int(cnt)}" for val, cnt in counts.items())
                        extra = f", Blank/NA: {blank_cnt}" if blank_cnt else ""
                        lines_out.append(f"- {col} ({nunique} distinct): {dist}{extra}")
                    else:
                        lines_out.append(f"- {col}: {nunique} unique values, missing/blank={blank_cnt}")
                return "\n".join(lines_out)

            def _df_to_markdown_chunks(
                frame: Any,
                section_label: str,
                fname: str,
                page_num: int,
                rows_per_chunk: int = 25,
            ) -> list[dict[str, Any]]:
                """Convert DataFrame rows into Markdown table chunks with repeating headers."""
                cols = [str(c) for c in frame.columns]
                if not cols:
                    return []
                head_line = "| " + " | ".join(cols) + " |"
                sep_line = "| " + " | ".join(["---"] * len(cols)) + " |"
                records = frame.fillna("").to_dict(orient="records")
                if not records:
                    return [
                        {
                            "filename": fname,
                            "page_number": page_num,
                            "chunk_index": 0,
                            "content": f"{section_label} (0 rows)\n{head_line}\n{sep_line}",
                        }
                    ]
                out_chunks: list[dict[str, Any]] = []
                for start in range(0, len(records), rows_per_chunk):
                    batch = records[start : start + rows_per_chunk]
                    row_lines = [
                        "| "
                        + " | ".join(
                            re.sub(r"\s+", " ", str(rec.get(c, ""))).strip().replace("|", "\\|")
                            for c in cols
                        )
                        + " |"
                        for rec in batch
                    ]
                    end_row = start + len(batch)
                    body = "\n".join(
                        [
                            f"{section_label} | Rows {start + 1}-{end_row} of {len(records)}",
                            head_line,
                            sep_line,
                            *row_lines,
                        ]
                    )
                    out_chunks.append(
                        {
                            "filename": fname,
                            "page_number": page_num,
                            "chunk_index": 0,
                            "content": body,
                        }
                    )
                return out_chunks

            max_rows_per_sheet = 5000
            if ext == ".csv":
                df = pd.read_csv(io.BytesIO(file_bytes)).head(max_rows_per_sheet)
                profile_chunk = {
                    "filename": filename,
                    "page_number": 1,
                    "chunk_index": 0,
                    "content": _build_sheet_profile(df, "CSV"),
                }
                row_chunks = _df_to_markdown_chunks(df, "CSV", filename, page_num=1)
                for idx, ch in enumerate(row_chunks, start=1):
                    ch["chunk_index"] = idx
                return [profile_chunk] + row_chunks, int(len(df)), 0

            xl = pd.ExcelFile(io.BytesIO(file_bytes))
            profile_lines: list[str] = [
                f"[WORKBOOK SUMMARY] File: {filename} | Total Sheets: {len(xl.sheet_names)} | Sheet Names: {', '.join(str(s) for s in xl.sheet_names[:25])}"
            ]
            row_chunks: list[dict[str, Any]] = []
            total_rows = 0
            for s_idx, sheet_name in enumerate(xl.sheet_names[:25], start=1):
                sdf = pd.read_excel(xl, sheet_name=sheet_name).head(max_rows_per_sheet)
                total_rows += int(len(sdf))
                profile_lines.append("")
                profile_lines.append(_build_sheet_profile(sdf, f"Sheet {s_idx} ({sheet_name})"))
                row_chunks.extend(
                    _df_to_markdown_chunks(
                        sdf,
                        f"Sheet {s_idx}: {sheet_name}",
                        filename,
                        page_num=s_idx,
                    )
                )

            profile_chunk = {
                "filename": filename,
                "page_number": 1,
                "chunk_index": 0,
                "content": "\n".join(profile_lines),
            }
            for idx, ch in enumerate(row_chunks, start=1):
                ch["chunk_index"] = idx
            return [profile_chunk] + row_chunks, total_rows, 0

        from backend.rag.doc_parser import parse_document

        pages = parse_document(filename, file_bytes)
        chunks_out = chunk_pages(pages, filename)
        ocr_cnt = sum(1 for p in pages if p.get("ocr_used"))
        return chunks_out, None, ocr_cnt

    try:
        if user and (not effective_uri or storage_scope.strip().lower() == "neon"):
            ram_chunks, row_cnt, ocr_pages = _parse_chunks_in_ram()
            out = save_permanent_user_doc(
                settings.app_db_url,
                cid,
                uid,
                filename=filename,
                file_type=ext.lstrip("."),
                file_size_bytes=file_size_bytes,
                chunks=ram_chunks,
                category=category,
                doc_year=doc_year,
                row_count=row_cnt,
                ocr_pages=ocr_pages,
                raw_bytes=file_bytes,
                user_name=user.get("name", ""),
                user_email=user.get("email", ""),
            )
        elif not effective_uri and x_session_token:
            expected_cid = user["company_id"] if user else None
            ram_chunks, row_cnt, ocr_pages = _parse_chunks_in_ram()
            save_session_doc(
                x_session_token,
                filename,
                ram_chunks,
                file_type=ext.lstrip("."),
                category=category,
                expected_company_id=expected_cid,
            )
            out = {
                "filename": filename,
                "file_type": ext.lstrip("."),
                "file_size_bytes": file_size_bytes,
                "chunk_count": len(ram_chunks),
                "ocr_pages": ocr_pages,
                "category": category,
                "storage": "session_ram",
                "action": "indexed_in_ram",
            }
            if row_cnt is not None:
                out["row_count"] = row_cnt
        elif ext in TABULAR_EXTENSIONS:
            out = load_tabular_file(effective_uri, filename, file_bytes)
        else:
            try:
                from backend.rag.hybrid_retriever import index_document
            except ImportError as exc:
                raise HTTPException(
                    status_code=501,
                    detail="Document RAG indexing module (backend/rag) is not installed on this branch yet.",
                ) from exc

            init_info = init_user_supabase(effective_uri)
            if init_info.get("read_only") and user:
                ram_chunks, row_cnt, ocr_pages = _parse_chunks_in_ram()
                out = save_permanent_user_doc(
                    settings.app_db_url,
                    cid,
                    uid,
                    filename=filename,
                    file_type=ext.lstrip("."),
                    file_size_bytes=file_size_bytes,
                    chunks=ram_chunks,
                    category=category,
                    doc_year=doc_year,
                    row_count=row_cnt,
                    ocr_pages=ocr_pages,
                    raw_bytes=file_bytes,
                    user_name=user.get("name", ""),
                    user_email=user.get("email", ""),
                )
            else:
                out = index_document(
                    effective_uri,
                    filename,
                    ext.lstrip("."),
                    file_bytes,
                    category=category,
                    doc_year=doc_year,
                )

        log_audit_event(
            settings.app_db_url,
            cid,
            uid,
            "UPLOAD_DOC",
            "ok",
            storage_scope="confidential",
            latency_ms=int((time.monotonic() - t0) * 1000),
        )
        return out
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        _LOGGER.exception("File upload processing failed for %s: %s", filename, exc)
        raise HTTPException(status_code=500, detail=f"Failed to process '{filename}'.") from exc


@app.get("/api/files")
def get_files(
    x_db_uri: Optional[str] = Header(default=None, alias="X-DB-URI"),
    x_session_token: Optional[str] = Header(default=None, alias="X-Session-Token"),
    user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """List permanently stored user documents, connected DB docs/tables, or RAM session docs."""
    effective_uri, _, _, _ = _resolve_runtime_uris(x_session_token, user, x_db_uri, None)
    perm_docs = (
        list_permanent_user_docs(settings.app_db_url, user["company_id"], user["sub"])
        if user
        else []
    )

    if not effective_uri:
        sess_docs = (
            list_session_docs(x_session_token, expected_company_id=user["company_id"] if user else None)
            if x_session_token
            else []
        )
        if not x_session_token and not user:
            raise HTTPException(status_code=400, detail="X-Session-Token, X-DB-URI, or auth token is required.")
        seen = {d["filename"] for d in perm_docs}
        merged = perm_docs + [d for d in sess_docs if d["filename"] not in seen]
        return {"documents": merged, "tables": []}

    try:
        db_docs = list_documents(effective_uri)
        tables = discover_schema(effective_uri, include_samples=False, use_cache=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        _LOGGER.warning("Database inspection failed: %s", exc)
        raise HTTPException(status_code=502, detail="Failed to inspect connected database.") from exc

    seen = {d["filename"] for d in perm_docs}
    merged = perm_docs + [d for d in db_docs if d["filename"] not in seen]
    return {
        "documents": merged,
        "tables": tables,
    }


@app.post("/api/files/batch-delete")
def batch_remove_files(
    payload: BatchDeleteFilesRequest,
    user: dict[str, Any] = Depends(require_current_user),
) -> dict[str, Any]:
    """Delete one or more permanently stored user documents from Neon in one confirmed batch."""
    removed = delete_permanent_user_docs_batch(
        settings.app_db_url,
        user["company_id"],
        user["sub"],
        payload.filenames,
    )
    return {"deleted": removed, "count": len(removed), "kind": "app_db"}


@app.delete("/api/files/{target_name}")
def remove_file(
    target_name: str,
    x_db_uri: Optional[str] = Header(default=None, alias="X-DB-URI"),
    x_session_token: Optional[str] = Header(default=None, alias="X-Session-Token"),
    user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """Delete a permanently stored user document, RAM doc, or connected DB table/document."""
    effective_uri, _, _, _ = _resolve_runtime_uris(x_session_token, user, x_db_uri, None)
    if user and delete_permanent_user_doc(settings.app_db_url, user["company_id"], user["sub"], target_name):
        return {"deleted": target_name, "kind": "app_db"}

    if not effective_uri and x_session_token:
        removed = delete_session_doc(
            x_session_token,
            target_name,
            expected_company_id=user["company_id"] if user else None,
        )
        if not removed:
            raise HTTPException(status_code=404, detail=f"File '{target_name}' not found.")
        return {"deleted": target_name, "kind": "session_ram"}
    if not effective_uri:
        raise HTTPException(status_code=404 if user else 400, detail=f"File '{target_name}' not found." if user else "X-Session-Token or X-DB-URI header is required.")

    try:
        return delete_file_or_table(effective_uri, target_name)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Delete failed: {exc}") from exc


_FOLLOWUP_RE = re.compile(
    r"\b(it|that|this|those|these|them|above|previous|earlier|same|only|extract|filter|expand|explain|more)\b",
    re.IGNORECASE,
)


def _rewrite_followup_query(question: str, recent_history: list[dict[str, Any]]) -> str:
    """Enrich short or anaphoric follow-ups with recent thread keywords for sharper RAG recall."""
    q = (question or "").strip()
    if not recent_history or not q:
        return q
    words = q.split()
    if len(words) < 9 or _FOLLOWUP_RE.search(q):
        last_turn = recent_history[-1]
        prev_q = str(last_turn.get("question") or "").strip()[:140]
        if prev_q and prev_q.lower() not in q.lower():
            return f"{prev_q} — {q}"
    return q


def _map_llm_http_error(exc: Exception) -> HTTPException:
    msg = str(exc).lower()
    if any(tok in msg for tok in ("api_key_invalid", "invalid_api_key", "api key not valid", "401", "403", "unauthorized")):
        return HTTPException(
            status_code=401,
            detail="Invalid or expired AI API key. Please verify your key in Workspace Setup.",
        )
    if any(tok in msg for tok in ("429", "resource_exhausted", "rate limit", "quota", "too many requests")):
        return HTTPException(
            status_code=429,
            detail="AI provider rate limit or quota reached. Wait a moment or switch models.",
        )
    if any(tok in msg for tok in ("timeout", "timed out", "readtimeout", "connecttimeout")):
        return HTTPException(
            status_code=504,
            detail="The AI provider timed out while generating a response. Please try again.",
        )
    _LOGGER.exception("Chat execution failed: %s", exc)
    return HTTPException(
        status_code=502,
        detail="Could not complete the AI request. Please check your connection and try again.",
    )


def _prepare_chat_context(
    payload: ChatRequest,
    x_session_token: Optional[str],
    user: Optional[dict[str, Any]],
) -> dict[str, Any]:
    """Validate session gates, resolve runtime keys/DBs, thread memory, and RAG chunks."""
    cid = user["company_id"] if user else "default"
    uid = user["sub"] if user else "anonymous"
    thread_id = (payload.thread_id or "").strip()

    if user and thread_id and not x_session_token and not payload.db_uri and not payload.api_key:
        existing_thread = get_chat_session(settings.app_db_url, cid, thread_id)
        if existing_thread is not None:
            log_audit_event(settings.app_db_url, cid, uid, "DISCONNECT_GATE", "blocked")
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "CONNECT_YOUR_DATABASE",
                    "message": "Connect your database to continue this chat or start a New Chat.",
                },
            )

    effective_db, effective_live, vault_provider, vault_key = _resolve_runtime_uris(
        x_session_token,
        user,
        payload.db_uri,
        payload.live_db_uri,
    )
    active_key = (vault_key if x_session_token else payload.api_key) or ""
    if not effective_db and not effective_live and not active_key.strip():
        if user:
            log_audit_event(settings.app_db_url, cid, uid, "DISCONNECT_GATE", "blocked")
        raise HTTPException(
            status_code=409,
            detail={
                "code": "CONNECT_YOUR_DATABASE",
                "message": "Connect your database to continue this chat or start a New Chat.",
            },
        )

    active_fp = compute_db_fingerprint(effective_db, effective_live)
    if user and thread_id:
        existing = get_chat_session(settings.app_db_url, cid, thread_id)
        if existing and existing.get("db_fingerprint") and active_fp != existing["db_fingerprint"]:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "DB_MISMATCH_START_NEW_CHAT",
                    "message": "A different database is connected. Start a New Chat or reconnect the original database.",
                },
            )

    provider = vault_provider if x_session_token else payload.llm_provider
    api_key = vault_key if x_session_token else payload.api_key
    llm_model = payload.llm_model
    if x_session_token and not llm_model:
        try:
            sess_meta = get_session(
                x_session_token,
                expected_company_id=user["company_id"] if user else None,
            )
            llm_model = sess_meta.get("llm_model") or None
        except PermissionError:
            llm_model = None

    recent_history = (
        get_recent_thread_messages(settings.app_db_url, cid, uid, thread_id, limit=6)
        if user and thread_id
        else []
    )

    # Keep follow-ups scoped to files previously attached in this thread when user doesn't re-attach.
    effective_filenames = [f for f in (payload.attached_filenames or []) if f]
    if not effective_filenames and recent_history:
        for turn in reversed(recent_history):
            prior_files = turn.get("attached_files") or []
            if prior_files:
                effective_filenames = [f for f in prior_files if f]
                break

    search_query = _rewrite_followup_query(payload.question, recent_history)

    session_chunks: list[dict[str, Any]] = []
    if user:
        session_chunks = search_permanent_user_docs(
            settings.app_db_url,
            cid,
            uid,
            search_query,
            filenames=effective_filenames or None,
            top_k=8,
        )
    if not session_chunks and not effective_db and not effective_live and x_session_token:
        session_chunks = search_session_docs(
            x_session_token,
            search_query,
            top_k=8,
            expected_company_id=user["company_id"] if user else None,
        )

    return {
        "cid": cid,
        "uid": uid,
        "thread_id": thread_id,
        "active_fp": active_fp,
        "effective_db": effective_db,
        "effective_live": effective_live,
        "provider": provider,
        "api_key": api_key,
        "llm_model": llm_model,
        "recent_history": recent_history,
        "effective_filenames": effective_filenames,
        "session_chunks": session_chunks,
    }


def _persist_chat_turn(
    ctx: dict[str, Any],
    payload: ChatRequest,
    user: Optional[dict[str, Any]],
    *,
    route: str,
    answer: str,
    citations: list[dict[str, Any]],
    tokens_used: int,
    t0: float,
    active_tid: Optional[str] = None,
) -> Optional[str]:
    """Save user/assistant chat turn and log telemetry after completion."""
    cid = ctx["cid"]
    uid = ctx["uid"]
    tid_out: Optional[str] = active_tid
    if user:
        tid_out = active_tid or ctx["thread_id"] or f"thr_{uuid.uuid4().hex[:10]}"
        upsert_chat_session(
            settings.app_db_url,
            cid,
            uid,
            tid_out,
            title=payload.question[:60],
            db_fingerprint=ctx["active_fp"],
            is_db_connected=True,
            user_name=user.get("name", ""),
            user_email=user.get("email", ""),
        )
        append_chat_message(
            settings.app_db_url,
            cid,
            uid,
            tid_out,
            route=route,
            question=payload.question,
            answer=answer,
            citations=citations,
            tokens_used=tokens_used,
            attached_filenames=ctx["effective_filenames"] or payload.attached_filenames,
            user_name=user.get("name", ""),
            user_email=user.get("email", ""),
        )

    log_audit_event(
        settings.app_db_url,
        cid,
        uid,
        "QUERY_OK",
        "ok",
        route=route,
        storage_scope="confidential",
        latency_ms=int((time.monotonic() - t0) * 1000),
        tokens_used=tokens_used,
        user_name=user.get("name", "") if user else "",
        user_email=user.get("email", "") if user else "",
    )
    return tid_out


@app.post("/api/chat")
def chat(
    payload: ChatRequest,
    x_session_token: Optional[str] = Header(default=None, alias="X-Session-Token"),
    user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """Route a user question through SQL/RAG with RAM Vault session gate & thread persistence."""
    t0 = time.monotonic()
    ctx = _prepare_chat_context(payload, x_session_token, user)

    result: Optional[dict[str, Any]] = None
    try:
        from backend.ai.answer_engine import answer_question  # type: ignore

        result = answer_question(
            question=payload.question,
            db_uri=ctx["effective_db"],
            live_db_uri=ctx["effective_live"] or None,
            llm_provider=ctx["provider"],
            api_key=ctx["api_key"],
            category=payload.category,
            doc_year=payload.doc_year,
            llm_model=ctx["llm_model"],
            session_chunks=ctx["session_chunks"] or None,
            history=ctx["recent_history"] or None,
            output_format=payload.output_format,
        )
    except ImportError:
        pass
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise _map_llm_http_error(exc) from exc

    if result is None:
        try:
            from backend.rag.hybrid_retriever import search_documents

            chunks = search_documents(
                ctx["effective_db"],
                payload.question,
                top_k=5,
                category=payload.category,
                doc_year=payload.doc_year,
            )
            citations = [
                {"filename": c["filename"], "page_number": c["page_number"]}
                for c in chunks
            ]
            result = {
                "answer": (
                    "AI answer synthesis (Member 3) is not merged yet. "
                    f"Retrieved {len(chunks)} relevant document chunk(s) locally."
                ),
                "route": "VECTOR",
                "sql_used": None,
                "citations": citations,
                "chunks": chunks,
                "tokens_used": 0,
            }
        except ImportError as exc:
            raise HTTPException(
                status_code=501,
                detail="AI chat engine (Member 3) and RAG retriever (Member 2) are not merged yet.",
            ) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Chat failed: {exc}") from exc

    saved_tid = _persist_chat_turn(
        ctx,
        payload,
        user,
        route=str(result.get("route") or "HYBRID"),
        answer=str(result.get("answer") or ""),
        citations=result.get("citations") or [],
        tokens_used=int(result.get("tokens_used") or 0),
        t0=t0,
    )
    if saved_tid:
        result["thread_id"] = saved_tid

    return result


@app.post("/api/chat/stream")
def chat_stream(
    payload: ChatRequest,
    x_session_token: Optional[str] = Header(default=None, alias="X-Session-Token"),
    user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> StreamingResponse:
    """Stream SQL/RAG synthesis incrementally over Server-Sent Events (SSE)."""
    t0 = time.monotonic()
    ctx = _prepare_chat_context(payload, x_session_token, user)
    assigned_tid = (ctx["thread_id"] or f"thr_{uuid.uuid4().hex[:10]}") if user else None

    def _event_gen():
        from backend.ai.answer_engine import stream_answer_question

        route = "HYBRID"
        citations: list[dict[str, Any]] = []
        tokens_used = 0
        answer_parts: list[str] = []

        try:
            for ev in stream_answer_question(
                question=payload.question,
                db_uri=ctx["effective_db"],
                live_db_uri=ctx["effective_live"] or None,
                llm_provider=ctx["provider"],
                api_key=ctx["api_key"],
                category=payload.category,
                doc_year=payload.doc_year,
                llm_model=ctx["llm_model"],
                session_chunks=ctx["session_chunks"] or None,
                history=ctx["recent_history"] or None,
            ):
                etype = ev.get("type")
                if etype == "meta":
                    route = str(ev.get("route") or "HYBRID")
                    citations = ev.get("citations") or []
                    meta_payload = {
                        "type": "meta",
                        "thread_id": assigned_tid,
                        "route": route,
                        "sql_used": ev.get("sql_used"),
                        "citations": citations,
                        "rows": ev.get("rows") or [],
                        "chunks": ev.get("chunks") or [],
                    }
                    yield f"data: {json.dumps(meta_payload)}\n\n"
                elif etype == "delta":
                    delta_txt = str(ev.get("text") or "")
                    if delta_txt:
                        answer_parts.append(delta_txt)
                        yield f"data: {json.dumps({'type': 'delta', 'text': delta_txt})}\n\n"
                elif etype == "done":
                    tokens_used = int(ev.get("tokens_used") or 0)
                    final_text = str(ev.get("answer") or "".join(answer_parts)).strip()
                    saved_tid = _persist_chat_turn(
                        ctx,
                        payload,
                        user,
                        route=route,
                        answer=final_text,
                        citations=citations,
                        tokens_used=tokens_used,
                        t0=t0,
                        active_tid=assigned_tid,
                    )
                    yield f"data: {json.dumps({'type': 'done', 'thread_id': saved_tid, 'tokens_used': tokens_used})}\n\n"
        except HTTPException as exc:
            yield f"data: {json.dumps({'type': 'error', 'status': exc.status_code, 'detail': exc.detail})}\n\n"
        except ValueError as exc:
            yield f"data: {json.dumps({'type': 'error', 'status': 400, 'detail': str(exc)})}\n\n"
        except Exception as exc:
            mapped = _map_llm_http_error(exc)
            yield f"data: {json.dumps({'type': 'error', 'status': mapped.status_code, 'detail': mapped.detail})}\n\n"

    return StreamingResponse(
        _event_gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
