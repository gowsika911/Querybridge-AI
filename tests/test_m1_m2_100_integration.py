"""100-Case Combined Integration Test Suite for Member 1 (v3.2 Core) + Member 2 (RAG & OCR)."""

from __future__ import annotations

import io
from unittest.mock import MagicMock, patch

import pandas as pd
import pymupdf
import pytest
from fastapi.testclient import TestClient

from backend.connectors.excel_csv_loader import (
    load_tabular_file,
    sanitize_identifier,
    sanitize_table_name,
)
from backend.connectors.postgres_connector import delete_file_or_table
from backend.core.auth import create_access_token, decode_access_token, hash_password, verify_password
from backend.core.cache import get_cached_schema, invalidate_schema_cache, set_cached_schema
from backend.core.config import decrypt_secret, encrypt_secret, normalize_db_uri, redact_db_uri
from backend.core.session_vault import (
    clear_vault_for_tests,
    compute_db_fingerprint,
    create_session,
    get_session,
    wipe_session,
)
from backend.core.supabase_init import SYSTEM_TABLES
from backend.core.workspace_store import clear_workspace_for_tests
from backend.main import app
from backend.rag.chunker import chunk_pages
from backend.rag.doc_parser import parse_pdf
from backend.rag.hybrid_retriever import resolve_target_db
from backend.rag.rag_manifest import get_rag_manifest

client = TestClient(app)


# ---------------------------------------------------------------------------
# 1. 25 M1 SECURITY, VAULT, URI & MULTI-TENANT AUTH CASES
# ---------------------------------------------------------------------------
URI_TESTS = [
    (f"postgres://user{i}:SecretPass{i}@pooler-{i}.supabase.com:5432/postgres?sslmode=require", f"SecretPass{i}")
    for i in range(15)
]


@pytest.mark.parametrize("raw_uri,secret", URI_TESTS)
def test_uri_normalization_redaction_and_fingerprint(raw_uri, secret):
    norm = normalize_db_uri(raw_uri)
    assert norm.startswith("postgresql+psycopg://")
    red = redact_db_uri(raw_uri)
    assert secret not in red and "***" in red
    fp = compute_db_fingerprint(raw_uri)
    assert len(fp) == 16 and secret not in fp


TENANT_VAULT_PAIRS = [(f"comp_{i}", f"comp_{i+100}", f"key_val_{i}") for i in range(10)]


@pytest.mark.parametrize("owner_cid,other_cid,api_key", TENANT_VAULT_PAIRS)
def test_ram_vault_fernet_isolation_and_wipe(owner_cid, other_cid, api_key):
    clear_vault_for_tests()
    enc = encrypt_secret(api_key)
    assert enc != api_key and decrypt_secret(enc) == api_key
    tok = create_session(owner_cid, f"u_{owner_cid}", "postgresql://u:p@h:5432/db", api_key=api_key)
    assert get_session(tok, expected_company_id=owner_cid)["api_key"] == api_key
    with pytest.raises(PermissionError):
        get_session(tok, expected_company_id=other_cid)
    wipe_session(tok)
    with pytest.raises(PermissionError):
        get_session(tok, expected_company_id=owner_cid)


# ---------------------------------------------------------------------------
# 2. 25 M1 STAGING-AND-SWAP TABULAR & SYSTEM TABLE GUARD CASES
# ---------------------------------------------------------------------------
IDENTIFIER_CASES = [
    (f"2026 Sales ({i}) %", f"t_2026_sales_{i}") for i in range(12)
] + [
    (f"Dept Name #{i}", f"dept_name_{i}") for i in range(5)
]


@pytest.mark.parametrize("raw_name,expected", IDENTIFIER_CASES)
def test_identifier_sanitization_cases(raw_name, expected):
    assert sanitize_identifier(raw_name) == expected


@pytest.mark.parametrize("sys_tbl", sorted(SYSTEM_TABLES))
def test_protected_system_tables_cannot_be_overwritten_or_dropped(sys_tbl):
    assert sanitize_table_name(f"{sys_tbl}.csv") == f"user_{sys_tbl}"
    with pytest.raises(ValueError):
        delete_file_or_table("postgresql://u:p@h:5432/db", sys_tbl)


# ---------------------------------------------------------------------------
# 3. 25 M2 PARSER, CHUNKER & ZONE ROUTING CASES
# ---------------------------------------------------------------------------
CHUNKER_CASES = [(cw, ow) for cw in (120, 200, 300, 400, 500) for ow in (10, 20, 30, 40, 50)]


@pytest.mark.parametrize("chunk_words,overlap_words", CHUNKER_CASES)
def test_chunker_respects_boundaries_and_page_metadata(chunk_words, overlap_words):
    text = " ".join(f"Policy clause number {i} governs verified tenant data." for i in range(1, 140))
    chunks = chunk_pages([{"page": 2, "text": text}], filename="audit/policy.pdf", chunk_words=chunk_words, overlap_words=overlap_words)
    assert len(chunks) >= 2
    assert all(c["filename"] == "policy.pdf" and c["page_number"] == 2 for c in chunks)
    assert all(len(c["content"].split()) <= chunk_words for c in chunks)


# ---------------------------------------------------------------------------
# 4. 25 END-TO-END M1 + M2 API LIFECYCLE, SCOPE & 409 GATE CASES
# ---------------------------------------------------------------------------
E2E_CASES = [(f"tenant_{i}", f"user{i}@graphines.io", f"Doc_{i}.pdf") for i in range(25)]


@pytest.mark.parametrize("company_id,email,doc_name", E2E_CASES)
def test_m1_m2_combined_auth_vault_upload_chat_and_disconnect_gate(company_id, email, doc_name):
    clear_vault_for_tests()
    clear_workspace_for_tests()

    # Verify general vs confidential routing helper
    assert resolve_target_db("general", {}, "postgresql://app:pw@neon/db") == "postgresql://app:pw@neon/db"
    assert resolve_target_db("confidential", {"db_uri": "postgresql://u:p@supa:5432/pg"}, "") == "postgresql://u:p@supa:5432/pg"

    pw_hash = hash_password("SecurePass#2026")
    assert verify_password("SecurePass#2026", pw_hash)
    jwt_tok = create_access_token(f"uid_{company_id}", email, company_id=company_id)
    assert decode_access_token(jwt_tok)["company_id"] == company_id

    auth_hdr = {"Authorization": f"Bearer {jwt_tok}"}
    pdf = pymupdf.open()
    pg = pdf.new_page()
    pg.insert_text((72, 72), f"{company_id} quarterly report confirms 148 active staff.")
    pdf_bytes = pdf.tobytes()
    pdf.close()
    assert len(parse_pdf(pdf_bytes)) == 1

    with (
        patch("backend.main.test_connection", return_value={"connected": True, "postgres_version": "PostgreSQL 16"}),
        patch("backend.main.init_user_supabase", return_value={"pgvector_initialized": True, "read_only": False}),
        patch("backend.main.discover_schema", return_value=[{"table_name": "employees", "row_count": 148, "columns": []}]),
        patch("backend.main.list_documents", return_value=[]),
        patch("backend.rag.hybrid_retriever.index_document", return_value={"filename": doc_name, "action": "chunks_indexed", "chunk_count": 1}),
        patch("backend.rag.hybrid_retriever.search_documents", return_value=[{"filename": doc_name, "page_number": 1, "chunk_index": 0, "content": "148 active staff", "rrf_score": 0.03}]),
    ):
        conn = client.post("/api/connect-supabase", headers=auth_hdr, json={"db_uri": f"postgresql://u:p@{company_id}.supabase.com:5432/postgres"})
        assert conn.status_code == 200
        sess_tok = conn.json()["session_token"]

        up = client.post(
            "/api/upload",
            headers={**auth_hdr, "X-Session-Token": sess_tok},
            files={"file": (doc_name, pdf_bytes, "application/pdf")},
        )
        assert up.status_code == 200 and up.json()["action"] == "chunks_indexed"

        chat = client.post(
            "/api/chat",
            headers={**auth_hdr, "X-Session-Token": sess_tok},
            json={"question": "How many employees?"},
        )
        assert chat.status_code == 200 and chat.json()["citations"][0]["filename"] == doc_name
        tid = chat.json()["thread_id"]

        disc = client.post("/api/disconnect", headers={**auth_hdr, "X-Session-Token": sess_tok})
        assert disc.status_code == 200

    blocked = client.post("/api/chat", headers=auth_hdr, json={"question": "Follow-up?", "thread_id": tid})
    assert blocked.status_code == 409 and blocked.json()["detail"]["code"] == "CONNECT_YOUR_DATABASE"
    invalidate_schema_cache("postgresql://u:p@cachehost:5432/postgres")
    set_cached_schema("postgresql://u:p@cachehost:5432/postgres", [])
    assert get_cached_schema("postgresql://u:p@cachehost:5432/postgres") == []


def test_rag_manifest_endpoint_and_contract():
    local = get_rag_manifest()
    assert local["dim"] == 384
    assert ".pdf" in local["supported"]
    assert local["chunk_words"] == 400 and local["overlap"] == 50

    resp = client.get("/api/rag/manifest")
    assert resp.status_code == 200
    assert resp.json()["embedding_model"] == "BAAI/bge-small-en-v1.5"
    assert resp.json()["retrieval"] == "Hybrid-RRF-HNSW-GIN"

