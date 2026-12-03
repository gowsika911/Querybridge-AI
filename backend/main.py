"""QueryBridge AI FastAPI entrypoint — Zero-Data-Custody Dual-DB + Auth + RAG backend."""

from __future__ import annotations

import os
import sys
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
)
from backend.core.config import redact_db_uri, settings
from backend.core.supabase_init import init_user_supabase

TABULAR_EXTENSIONS = frozenset({".csv", ".xlsx"})
DOCUMENT_EXTENSIONS = frozenset({".pdf", ".docx", ".jpg", ".jpeg", ".png"})
ALLOWED_EXTENSIONS = TABULAR_EXTENSIONS | DOCUMENT_EXTENSIONS


class RegisterRequest(BaseModel):
    email: str = Field(..., description="User email address")
    password: str = Field(..., min_length=6, description="Plaintext password (hashed via Argon2id)")
    company_id: str = Field(default="default", description="Company / tenant identifier")
    role: str = Field(default="admin", description="admin | staff | viewer")
    db_uri: Optional[str] = Field(default=None, description="Optional user Postgres URI for qb_users")


class LoginRequest(BaseModel):
    email: str = Field(..., description="Registered email address")
    password: str = Field(..., description="User password")
    db_uri: Optional[str] = Field(default=None, description="Optional user Postgres URI for qb_users")


class ConnectSupabaseRequest(BaseModel):
    db_uri: str = Field(..., description="User's Supabase Session Pooler PostgreSQL URI (Zone 2)")
    live_db_uri: Optional[str] = Field(
        default=None,
        description="Optional read-only Company Live PostgreSQL URI (Zone 1)",
    )
    llm_provider: Optional[str] = Field(default="gemini", description="gemini | openai | ollama")
    api_key: Optional[str] = Field(default=None, description="User's runtime LLM API key")


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, description="Natural language question")
    db_uri: str = Field(..., description="User's Supabase Session Pooler PostgreSQL URI")
    live_db_uri: Optional[str] = Field(
        default=None,
        description="Optional read-only Company Live PostgreSQL URI",
    )
    llm_provider: str = Field(default="gemini", description="gemini | openai | ollama")
    api_key: Optional[str] = Field(default=None, description="User's runtime LLM API key")
    category: Optional[str] = Field(default=None, description="Optional document category filter")
    doc_year: Optional[int] = Field(default=None, description="Optional document year filter")


def _check_embedder_ready() -> bool:
    """Return True if the local fastembed model can be initialized/queried."""
    try:
        from backend.rag.embedder import is_embedder_ready

        return is_embedder_ready()
    except ImportError:
        return False
    except Exception:
        return False


app = FastAPI(
    title="QueryBridge AI API",
    description="Zero-Data-Custody Dual-DB backend with Argon2id Auth, local embeddings, OCR, and pgvector.",
    version="2.0.0",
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


@app.post("/api/auth/register")
def auth_register(payload: RegisterRequest) -> dict[str, Any]:
    """Register a user storing only an irreversible Argon2id password hash."""
    try:
        return register_user(
            email=payload.email,
            password=payload.password,
            company_id=payload.company_id,
            role=payload.role,
            db_uri=payload.db_uri,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Registration failed: {exc}") from exc


@app.post("/api/auth/login")
def auth_login(payload: LoginRequest) -> dict[str, Any]:
    """Verify email/password against Argon2id hash and return signed JWT."""
    try:
        return authenticate_user(
            email=payload.email,
            password=payload.password,
            db_uri=payload.db_uri,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Login failed: {exc}") from exc


@app.post("/api/connect-supabase")
def connect_supabase(
    payload: ConnectSupabaseRequest,
    _user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """Connect User Supabase (Zone 2) + optional Company Live Read-Only DB (Zone 1)."""
    try:
        conn_info = test_connection(payload.db_uri)
        init_info = init_user_supabase(payload.db_uri)
        tables = discover_schema(payload.db_uri, include_samples=True, use_cache=False)
        documents = list_documents(payload.db_uri)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        safe_uri = redact_db_uri(payload.db_uri)
        raise HTTPException(
            status_code=502,
            detail=f"Could not connect or initialize Supabase ({safe_uri}): {exc}",
        ) from exc

    live_tables: list[dict] = []
    live_connected = False
    if payload.live_db_uri and payload.live_db_uri.strip():
        try:
            test_connection(payload.live_db_uri)
            live_tables = discover_schema(
                payload.live_db_uri, include_samples=True, use_cache=False
            )
            live_connected = True
        except Exception as exc:
            safe_live = redact_db_uri(payload.live_db_uri)
            raise HTTPException(
                status_code=502,
                detail=f"Could not connect Company Live DB ({safe_live}): {exc}",
            ) from exc

    return {
        "status": "connected",
        "pgvector_initialized": init_info["pgvector_initialized"],
        "read_only": init_info["read_only"],
        "postgres_version": conn_info.get("postgres_version", ""),
        "tables": tables,
        "documents": documents,
        "live_db_connected": live_connected,
        "live_tables": live_tables,
    }


@app.post("/api/upload-file")
async def upload_file(
    file: UploadFile = File(...),
    db_uri: Optional[str] = Form(default=None),
    category: str = Form(default="general"),
    doc_year: Optional[int] = Form(default=None),
    x_db_uri: Optional[str] = Header(default=None, alias="X-DB-URI"),
    _user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """Parse an uploaded CSV/XLSX/PDF/DOCX/image entirely in RAM and sync to Supabase."""
    effective_uri = (db_uri or x_db_uri or "").strip()
    if not effective_uri:
        raise HTTPException(
            status_code=400,
            detail="db_uri form field or X-DB-URI header is required.",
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

    try:
        if ext in TABULAR_EXTENSIONS:
            return load_tabular_file(effective_uri, filename, file_bytes)

        try:
            from backend.rag.hybrid_retriever import index_document
        except ImportError as exc:
            raise HTTPException(
                status_code=501,
                detail="Document RAG indexing module (backend/rag) is not installed on this branch yet.",
            ) from exc

        init_user_supabase(effective_uri)
        return index_document(
            effective_uri,
            filename,
            ext.lstrip("."),
            file_bytes,
            category=category,
            doc_year=doc_year,
        )
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to process '{filename}': {exc}") from exc


@app.get("/api/files")
def get_files(
    x_db_uri: Optional[str] = Header(default=None, alias="X-DB-URI"),
    _user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """List synced documents and SQL tables currently inside the user's Supabase DB."""
    if not x_db_uri:
        raise HTTPException(status_code=400, detail="X-DB-URI header is required.")

    try:
        documents = list_documents(x_db_uri)
        tables = discover_schema(x_db_uri, include_samples=False, use_cache=False)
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
    _user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """Delete an indexed document (cascade chunks) or drop a user-uploaded SQL table."""
    if not x_db_uri:
        raise HTTPException(status_code=400, detail="X-DB-URI header is required.")

    try:
        return delete_file_or_table(x_db_uri, target_name)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Delete failed: {exc}") from exc


@app.post("/api/chat")
def chat(
    payload: ChatRequest,
    _user: Optional[dict[str, Any]] = Depends(optional_current_user),
) -> dict[str, Any]:
    """Route a user question through SQL, Vector RAG, or Hybrid synthesis."""
    try:
        from backend.ai.answer_engine import answer_question  # type: ignore

        return answer_question(
            question=payload.question,
            db_uri=payload.db_uri,
            live_db_uri=payload.live_db_uri,
            llm_provider=payload.llm_provider,
            api_key=payload.api_key,
            category=payload.category,
            doc_year=payload.doc_year,
        )
    except ImportError:
        pass

    try:
        from backend.rag.hybrid_retriever import search_documents

        chunks = search_documents(
            payload.db_uri,
            payload.question,
            top_k=5,
            category=payload.category,
            doc_year=payload.doc_year,
        )
        citations = [
            {"filename": c["filename"], "page_number": c["page_number"]}
            for c in chunks
        ]
        return {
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
