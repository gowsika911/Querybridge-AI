"""QueryBridge AI FastAPI entrypoint — Zero-Data-Custody v3.2 Dual-DB + RAM Vault + RLS."""

from __future__ import annotations

import os
import sys
import time
import uuid
from pathlib import Path
from typing import Any, Optional

# Allow running both `uvicorn main:app` from backend/ and `uvicorn backend.main:app` from repo root.
_REPO_ROOT = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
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
from backend.core.config import redact_db_uri, settings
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
    delete_user_artifact,
    get_chat_session,
    load_user_workspace,
    log_audit_event,
    mark_user_threads_disconnected,
    query_company_event_summary,
    save_user_artifact,
    upsert_chat_session,
)

TABULAR_EXTENSIONS = frozenset({".csv", ".xlsx"})
DOCUMENT_EXTENSIONS = frozenset({".pdf", ".docx", ".jpg", ".jpeg", ".png"})
ALLOWED_EXTENSIONS = TABULAR_EXTENSIONS | DOCUMENT_EXTENSIONS


class RegisterRequest(BaseModel):
    email: str = Field(..., description="User email address")
    password: str = Field(..., min_length=6, description="Plaintext password (hashed via Argon2id)")
    company_id: str = Field(default="default", description="Company / tenant identifier")
    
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


class SaveArtifactRequest(BaseModel):
    filename: str = Field(..., min_length=1, description="Output filename")
    content_text: str = Field(..., min_length=1, description="Summary or export text")
    folder_name: str = Field(default="exports", description="Output folder label")
    mime_type: str = Field(default="text/plain", description="MIME type")
    thread_id: Optional[str] = Field(default=None, description="Linked chat thread ID")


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


app = FastAPI(
    title="QueryBridge AI API",
    description="Zero-Data-Custody v3.2 Multi-Tenant Dual-DB backend with RAM Vault, Argon2id Auth & Neon RLS.",
    version="3.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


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
def auth_register(payload: RegisterRequest) -> dict[str, Any]:
    """Register a user storing only an irreversible Argon2id password hash."""
    try:
        res = register_user(
            email=payload.email,
            password=payload.password,
            company_id=payload.company_id,
            db_uri=payload.db_uri,
        )
        log_audit_event(
            settings.app_db_url,
            res["user"]["company_id"],
            res["user"]["id"],
            "AUTH_REGISTER",
            "ok",
        )
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Registration failed: {exc}") from exc


@app.post("/api/auth/login")
def auth_login(payload: LoginRequest) -> dict[str, Any]:
    """Verify email/password against Argon2id hash and return signed JWT."""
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
        )
        return res
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Login failed: {exc}") from exc


@app.post("/api/models")
def discover_provider_models(payload: ModelsRequest) -> dict[str, Any]:
    """List verified active models for the entered Gemini, Groq, or OpenAI API key."""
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
        raise HTTPException(status_code=502, detail=f"Model lookup failed: {exc}") from exc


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
    return load_user_workspace(settings.app_db_url, user["company_id"], user["sub"])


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
    """Save a generated summary or export card to cross-device Output Folders."""
    return save_user_artifact(
        settings.app_db_url,
        user["company_id"],
        user["sub"],
        filename=payload.filename,
        content_text=payload.content_text,
        folder_name=payload.folder_name,
        mime_type=payload.mime_type,
        thread_id=payload.thread_id,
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


@app.get("/api/events/summary")
def get_event_dashboard(user: dict[str, Any] = Depends(require_current_user)) -> dict[str, Any]:
    """Return company-scoped metrics & non-PII audit telemetry for EventDashboard."""
    return query_company_event_summary(settings.app_db_url, user["company_id"])


@app.post("/api/upload-file")
@app.post("/api/upload")
async def upload_file(
    file: UploadFile = File(...),
    db_uri: Optional[str] = Form(default=None),
    category: str = Form(default="general"),
    doc_year: Optional[int] = Form(default=None),
    storage_scope: str = Form(default="confidential"),
    x_db_uri: Optional[str] = Header(default=None, alias="X-DB-URI"),
    x_session_token: Optional[str] = Header(default=None, alias="X-Session-Token"),
    user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """Parse CSV/XLSX/PDF/DOCX/image strictly in RAM and sync to customer Supabase or App DB."""
    t0 = time.monotonic()
    effective_uri, _, _, _ = _resolve_runtime_uris(x_session_token, user, db_uri, None)
    if not effective_uri:
        effective_uri = (x_db_uri or "").strip()
    if not effective_uri and not x_session_token and storage_scope.strip().lower() == "general" and settings.app_db_url:
        effective_uri = settings.app_db_url
    if not effective_uri and not x_session_token:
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
                "Allowed: .pdf, .docx, .xlsx, .csv, .jpg, .jpeg, .png"
            ),
        )

    file_bytes = await file.read()
    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    if len(file_bytes) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds {settings.max_upload_size_mb} MB limit.",
        )

    cid = user["company_id"] if user else "default"
    uid = user["sub"] if user else "anonymous"
    try:
        if not effective_uri and x_session_token:
            expected_cid = user["company_id"] if user else None
            if ext in TABULAR_EXTENSIONS:
                import io
                import pandas as pd

                df = (
                    pd.read_csv(io.BytesIO(file_bytes))
                    if ext == ".csv"
                    else pd.read_excel(io.BytesIO(file_bytes))
                )
                preview_lines = [
                    f"Columns: {', '.join(str(c) for c in df.columns)} | Rows: {len(df)}",
                    df.head(60).to_string(index=False),
                ]
                from backend.rag.chunker import chunk_pages

                ram_chunks = chunk_pages(
                    [{"page": 1, "text": "\n".join(preview_lines)}],
                    filename,
                )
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
                    "chunk_count": len(ram_chunks),
                    "row_count": int(len(df)),
                    "ocr_pages": 0,
                    "category": category,
                    "storage": "session_ram",
                    "action": "indexed_in_ram",
                }
            else:
                from backend.rag.chunker import chunk_pages
                from backend.rag.doc_parser import parse_document

                pages = parse_document(filename, file_bytes)
                ram_chunks = chunk_pages(pages, filename)
                ocr_pages = sum(1 for p in pages if p.get("ocr_used"))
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
                    "chunk_count": len(ram_chunks),
                    "ocr_pages": ocr_pages,
                    "category": category,
                    "storage": "session_ram",
                    "action": "indexed_in_ram",
                }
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

            init_user_supabase(effective_uri)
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
        raise HTTPException(status_code=500, detail=f"Failed to process '{filename}': {exc}") from exc


@app.get("/api/files")
def get_files(
    x_db_uri: Optional[str] = Header(default=None, alias="X-DB-URI"),
    x_session_token: Optional[str] = Header(default=None, alias="X-Session-Token"),
    user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """List synced documents and SQL tables currently inside the user's Supabase DB or RAM session."""
    effective_uri, _, _, _ = _resolve_runtime_uris(x_session_token, user, x_db_uri, None)
    if not effective_uri and x_session_token:
        docs = list_session_docs(x_session_token, expected_company_id=user["company_id"] if user else None)
        return {"documents": docs, "tables": []}
    if not effective_uri:
        raise HTTPException(status_code=400, detail="X-Session-Token or X-DB-URI header is required.")

    try:
        documents = list_documents(effective_uri)
        tables = discover_schema(effective_uri, include_samples=False, use_cache=False)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to inspect Supabase: {exc}") from exc

    return {
        "documents": documents,
        "tables": tables,
    }


@app.delete("/api/files/{target_name}")
def remove_file(
    target_name: str,
    x_db_uri: Optional[str] = Header(default=None, alias="X-DB-URI"),
    x_session_token: Optional[str] = Header(default=None, alias="X-Session-Token"),
    user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """Delete an indexed document (cascade chunks) or drop a user-uploaded SQL table."""
    effective_uri, _, _, _ = _resolve_runtime_uris(x_session_token, user, x_db_uri, None)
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
        raise HTTPException(status_code=400, detail="X-Session-Token or X-DB-URI header is required.")

    try:
        return delete_file_or_table(effective_uri, target_name)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Delete failed: {exc}") from exc


@app.post("/api/chat")
def chat(
    payload: ChatRequest,
    x_session_token: Optional[str] = Header(default=None, alias="X-Session-Token"),
    user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """Route a user question through SQL/RAG with RAM Vault session gate & thread persistence."""
    t0 = time.monotonic()
    cid = user["company_id"] if user else "default"
    uid = user["sub"] if user else "anonymous"
    thread_id = (payload.thread_id or "").strip()

    # Enforce DB Reconnect Gate when user opens/continues a saved thread without a connected session
    if user and thread_id and not x_session_token and not payload.db_uri and not payload.api_key:
        existing_thread = get_chat_session(settings.app_db_url, cid, thread_id)
        if existing_thread is not None or not x_session_token:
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

    session_chunks: list[dict[str, Any]] = []
    if not effective_db and not effective_live and x_session_token:
        session_chunks = search_session_docs(
            x_session_token,
            payload.question,
            top_k=6,
            expected_company_id=user["company_id"] if user else None,
        )

    result: Optional[dict[str, Any]] = None
    try:
        from backend.ai.answer_engine import answer_question  # type: ignore

        result = answer_question(
            question=payload.question,
            db_uri=effective_db,
            live_db_uri=effective_live or None,
            llm_provider=provider,
            api_key=api_key,
            category=payload.category,
            doc_year=payload.doc_year,
            llm_model=llm_model,
            session_chunks=session_chunks or None,
        )
    except ImportError:
        pass

    if result is None:
        try:
            from backend.rag.hybrid_retriever import search_documents

            chunks = search_documents(
                effective_db,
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

    if user:
        active_tid = thread_id or f"thr_{uuid.uuid4().hex[:10]}"
        upsert_chat_session(
            settings.app_db_url,
            cid,
            uid,
            active_tid,
            title=payload.question[:60],
            db_fingerprint=active_fp,
            is_db_connected=True,
        )
        append_chat_message(
            settings.app_db_url,
            cid,
            uid,
            active_tid,
            route=str(result.get("route") or "HYBRID"),
            question=payload.question,
            answer=str(result.get("answer") or ""),
            citations=result.get("citations") or [],
            tokens_used=int(result.get("tokens_used") or 0),
        )
        result["thread_id"] = active_tid

    log_audit_event(
        settings.app_db_url,
        cid,
        uid,
        "QUERY_OK",
        "ok",
        route=str(result.get("route") or "HYBRID"),
        storage_scope="confidential",
        latency_ms=int((time.monotonic() - t0) * 1000),
        tokens_used=int(result.get("tokens_used") or 0),
    )
    return result
