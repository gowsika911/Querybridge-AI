"""Unit and API contract tests for Member 1 v2 (Auth, Dual-DB, Cache, Connectors, FastAPI)."""

from __future__ import annotations

import io
from unittest.mock import MagicMock, patch

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError

from backend.connectors.excel_csv_loader import (
    _clean_dataframe,
    load_tabular_file,
    sanitize_identifier,
    sanitize_table_name,
)
from backend.connectors.postgres_connector import (
    delete_file_or_table,
    execute_readonly_sql,
)
from backend.core.auth import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from backend.core.cache import (
    get_cached_schema,
    invalidate_schema_cache,
    set_cached_schema,
)
from backend.core.config import (
    decrypt_secret,
    encrypt_secret,
    normalize_db_uri,
    redact_db_uri,
)
from backend.core.session_vault import (
    clear_vault_for_tests,
    compute_db_fingerprint,
    create_session,
    get_session,
    wipe_session,
)
from backend.core.supabase_init import init_user_supabase
from backend.core.workspace_store import clear_workspace_for_tests
from backend.main import app

client = TestClient(app)


def test_uri_normalization_and_redaction():
    assert normalize_db_uri("postgres://u:p@host:5432/db") == "postgresql+psycopg://u:p@host:5432/db"
    assert normalize_db_uri("postgresql://u:p@host:5432/db") == "postgresql+psycopg://u:p@host:5432/db"
    assert "secret123" not in redact_db_uri("postgresql://user:secret123@host:5432/postgres")
    with pytest.raises(ValueError):
        normalize_db_uri("")
    with pytest.raises(ValueError):
        normalize_db_uri("mysql://user:pass@host/db")


def test_encryption_and_argon2id_jwt_roundtrip():
    token = encrypt_secret("my-super-secret-key")
    assert token != "my-super-secret-key"
    assert decrypt_secret(token) == "my-super-secret-key"

    pw_hash = hash_password("StrongPass!2026")
    assert pw_hash.startswith("$argon2")
    assert "StrongPass" not in pw_hash
    assert verify_password("StrongPass!2026", pw_hash) is True
    assert verify_password("WrongPass!2026", pw_hash) is False

    jwt_tok = create_access_token("u-1", "admin@apex.com", role="admin", company_id="apex_01")
    claims = decode_access_token(jwt_tok)
    assert claims["sub"] == "u-1"
    assert claims["company_id"] == "apex_01"


def test_schema_cache_roundtrip():
    uri = "postgresql://u:p@cachehost:5432/postgres"
    invalidate_schema_cache(uri)
    assert get_cached_schema(uri) is None
    sample = [{"table_name": "orders", "row_count": 5, "columns": []}]
    set_cached_schema(uri, sample)
    assert get_cached_schema(uri) == sample
    invalidate_schema_cache(uri)
    assert get_cached_schema(uri) is None


def test_identifier_and_table_sanitization():
    assert sanitize_identifier("Student Name (%)") == "student_name"
    assert sanitize_identifier("2026_Marks") == "t_2026_marks"
    assert sanitize_table_name("Class Marks (Final).xlsx") == "class_marks_final"
    assert sanitize_table_name("qb_chunks.csv") == "user_qb_chunks"
    assert sanitize_table_name("qb_documents.xlsx") == "user_qb_documents"
    assert sanitize_table_name("qb_users.csv") == "user_qb_users"


def test_clean_dataframe_deduplicates_columns():
    df = pd.DataFrame({"Name": ["A"], "name ": ["B"], "1st Rank": [1]})
    cleaned = _clean_dataframe(df)
    assert list(cleaned.columns) == ["name", "name_2", "t_1st_rank"]


def test_init_user_supabase_executes_ddl():
    executed_sql: list[str] = []
    mock_conn = MagicMock()
    mock_conn.execute.side_effect = lambda stmt, *a, **kw: executed_sql.append(str(stmt))
    mock_engine = MagicMock()
    mock_engine.begin.return_value.__enter__.return_value = mock_conn

    with patch("backend.core.supabase_init.create_engine", return_value=mock_engine):
        res = init_user_supabase("postgresql://u:p@host:5432/postgres")

    assert res["pgvector_initialized"] is True
    assert res["read_only"] is False
    joined = "\n".join(executed_sql)
    assert "CREATE EXTENSION IF NOT EXISTS vector" in joined
    assert "qb_documents" in joined
    assert "category" in joined
    assert "qb_chunks" in joined
    assert "hnsw" in joined
    assert "gin" in joined
    mock_engine.dispose.assert_called_once()


def test_init_user_supabase_readonly_graceful():
    mock_conn_begin = MagicMock()
    mock_conn_begin.execute.side_effect = SQLAlchemyError("permission denied for schema public")

    mock_conn_read = MagicMock()
    mock_conn_read.execute.return_value.scalar.return_value = 1

    mock_engine = MagicMock()
    mock_engine.begin.return_value.__enter__.return_value = mock_conn_begin
    mock_engine.connect.return_value.__enter__.return_value = mock_conn_read

    with patch("backend.core.supabase_init.create_engine", return_value=mock_engine):
        res = init_user_supabase("postgresql://readonly:p@host:5432/postgres")

    assert res["read_only"] is True
    assert res["pgvector_initialized"] is True
    mock_engine.dispose.assert_called_once()


def test_execute_readonly_sql_sets_timeout_and_readonly():
    executed_sql: list[str] = []
    mock_result = MagicMock()
    mock_result.keys.return_value = ["count"]
    mock_result.fetchall.return_value = [(42,)]

    def _exec(stmt, *a, **kw):
        executed_sql.append(str(stmt))
        return mock_result

    mock_conn = MagicMock()
    mock_conn.execute.side_effect = _exec
    mock_engine = MagicMock()
    mock_engine.begin.return_value.__enter__.return_value = mock_conn

    with patch("backend.connectors.postgres_connector.get_engine", return_value=mock_engine):
        res = execute_readonly_sql("postgresql://u:p@host:5432/db", "SELECT COUNT(*) AS count FROM students")

    assert res == {"columns": ["count"], "rows": [{"count": 42}], "row_count": 1}
    assert any("SET LOCAL TRANSACTION READ ONLY" in s for s in executed_sql)
    assert any("statement_timeout" in s for s in executed_sql)
    mock_engine.dispose.assert_called_once()


def test_load_tabular_file_and_delete_protection():
    mock_conn = MagicMock()
    mock_engine = MagicMock()
    mock_engine.begin.return_value.__enter__.return_value = mock_conn

    csv_bytes = b"Reg No,Student Name,CGPA\nCS101,Arun,8.9\nCS102,Divya,9.3\n"
    with (
        patch("backend.connectors.excel_csv_loader.get_engine", return_value=mock_engine),
        patch.object(pd.DataFrame, "to_sql") as mock_to_sql,
    ):
        res = load_tabular_file("postgresql://u:p@host:5432/db", "Students Data.csv", csv_bytes)

    assert res["action"] == "table_created"
    assert res["table_name"] == "students_data"
    assert res["row_count"] == 2
    assert res["columns"] == ["reg_no", "student_name", "cgpa"]
    assert mock_to_sql.call_args.kwargs["name"] == "_stg_students_data"
    executed = "\n".join(str(c.args[0]) for c in mock_conn.execute.call_args_list)
    assert 'ALTER TABLE "public"."_stg_students_data" RENAME TO "students_data"' in executed

    buf = io.BytesIO()
    pd.DataFrame({"Course Code": ["CS301"], "Credits": [4]}).to_excel(buf, index=False)
    with (
        patch("backend.connectors.excel_csv_loader.get_engine", return_value=mock_engine),
        patch.object(pd.DataFrame, "to_sql"),
    ):
        xlsx_res = load_tabular_file("postgresql://u:p@host:5432/db", "Courses.xlsx", buf.getvalue())
    assert xlsx_res["file_type"] == "xlsx"
    assert xlsx_res["table_name"] == "courses"

    with pytest.raises(ValueError):
        delete_file_or_table("postgresql://u:p@host:5432/db", "qb_chunks")


def test_api_auth_dual_db_and_delete_endpoints():
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    reg = client.post(
        "/api/auth/register",
        json={"email": "owner@apex.com", "password": "MySecretPassword1!", "company_id": "apex"},
    )
    assert reg.status_code == 200
    token = reg.json()["access_token"]
    assert reg.json()["user"]["company_id"] == "apex"

    bad_login = client.post(
        "/api/auth/login",
        json={"email": "owner@apex.com", "password": "WrongPassword"},
    )
    assert bad_login.status_code == 401

    good_login = client.post(
        "/api/auth/login",
        json={"email": "owner@apex.com", "password": "MySecretPassword1!"},
    )
    assert good_login.status_code == 200

    with (
        patch("backend.main.test_connection", return_value={"connected": True, "postgres_version": "PostgreSQL 16"}),
        patch("backend.main.init_user_supabase", return_value={"pgvector_initialized": True, "read_only": False}),
        patch(
            "backend.main.discover_schema",
            side_effect=[
                [{"table_name": "stock_2026", "row_count": 10, "columns": []}],
                [{"table_name": "orders", "row_count": 500, "columns": []}],
            ],
        ),
        patch("backend.main.list_documents", return_value=[]),
        patch("backend.main.delete_file_or_table", return_value={"deleted": "stock_2026", "kind": "table"}),
    ):
        resp = client.post(
            "/api/connect-supabase",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "db_uri": "postgresql://u:p@supa:5432/postgres",
                "live_db_uri": "postgresql://qb_readonly:p@live:5432/app",
                "llm_provider": "gemini",
                "api_key": "test",
            },
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["live_db_connected"] is True
        assert body["live_tables"][0]["table_name"] == "orders"

        del_resp = client.delete(
            "/api/files/stock_2026",
            headers={"X-DB-URI": "postgresql://u:p@supa:5432/postgres"},
        )
        assert del_resp.status_code == 200
        assert del_resp.json()["kind"] == "table"


def test_session_vault_cross_tenant_and_fingerprint():
    clear_vault_for_tests()
    fp1 = compute_db_fingerprint("postgresql://postgres:SecretPass@db1.supabase.co:5432/postgres")
    fp2 = compute_db_fingerprint("postgresql://postgres:SecretPass@db2.supabase.co:5432/postgres")
    assert fp1 and fp2 and fp1 != fp2
    assert "SecretPass" not in fp1

    sess_tok = create_session(
        company_id="comp_a",
        user_id="user_a",
        db_uri="postgresql://u:p@db1.supabase.co:5432/postgres",
        api_key="gemini-secret",
    )
    decrypted = get_session(sess_tok, expected_company_id="comp_a")
    assert decrypted["api_key"] == "gemini-secret"

    with pytest.raises(PermissionError):
        get_session(sess_tok, expected_company_id="comp_b")

    wipe_session(sess_tok)
    with pytest.raises(PermissionError):
        get_session(sess_tok, expected_company_id="comp_a")


def test_v3_disconnect_gate_artifacts_and_events_lifecycle():
    clear_vault_for_tests()
    clear_workspace_for_tests()

    reg = client.post(
        "/api/auth/register",
        json={"email": "m1@graphines.io", "password": "StrongPass!2026", "company_id": "graphines"},
    )
    assert reg.status_code == 200
    jwt_tok = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {jwt_tok}"}

    with (
        patch("backend.main.test_connection", return_value={"connected": True, "postgres_version": "PostgreSQL 16"}),
        patch("backend.main.init_user_supabase", return_value={"pgvector_initialized": True, "read_only": False}),
        patch("backend.main.discover_schema", return_value=[{"table_name": "employees", "row_count": 148, "columns": []}]),
        patch("backend.main.list_documents", return_value=[]),
        patch("backend.main.load_tabular_file", return_value={"filename": "staff.csv", "table_name": "staff", "row_count": 5}),
    ):
        conn_res = client.post(
            "/api/connect-supabase",
            headers=headers,
            json={"db_uri": "postgresql://postgres:pw@pooler-a.supabase.com:5432/postgres", "llm_provider": "gemini"},
        )
        assert conn_res.status_code == 200
        sess_tok = conn_res.json()["session_token"]
        assert conn_res.json()["db_fingerprint"]

        # Test M5 compatibility alias /api/upload using X-Session-Token
        up_res = client.post(
            "/api/upload",
            headers={**headers, "X-Session-Token": sess_tok},
            files={"file": ("staff.csv", b"id,name\n1,Lakshmanan\n", "text/csv")},
        )
        assert up_res.status_code == 200
        assert up_res.json()["table_name"] == "staff"

        # Save artifact & verify /api/chats cross-device list
        art_res = client.post(
            "/api/artifacts",
            headers=headers,
            json={"filename": "Q4_Summary.md", "content_text": "# Q4 Summary", "folder_name": "finance"},
        )
        assert art_res.status_code == 200

        ws_res = client.get("/api/chats", headers=headers)
        assert ws_res.status_code == 200
        assert ws_res.json()["artifacts"][0]["filename"] == "Q4_Summary.md"

        # Disconnect wipes RAM vault
        disc_res = client.post("/api/disconnect", headers={**headers, "X-Session-Token": sess_tok})
        assert disc_res.status_code == 200
        assert disc_res.json()["chat_history_preserved"] is True

    # Calling /api/chat while disconnected triggers 409 CONNECT_YOUR_DATABASE
    gate_res = client.post(
        "/api/chat",
        headers=headers,
        json={"question": "How many employees?", "thread_id": "thr_existing"},
    )
    assert gate_res.status_code == 409
    assert gate_res.json()["detail"]["code"] == "CONNECT_YOUR_DATABASE"

    # Event & Security summary returns aggregated non-PII telemetry
    ev_res = client.get("/api/events/summary", headers=headers)
    assert ev_res.status_code == 200
    assert ev_res.json()["total_events"] >= 4
    assert ev_res.json()["blocked_attacks"] >= 1

