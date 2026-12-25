"""100+ test cases verifying Gemini & Groq live model discovery, single-URI setup, and BYOK routing."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from backend.core.session_vault import clear_vault_for_tests, create_session, get_session
from backend.llm.gemini_client import GeminiClient
from backend.llm.openai_client import OpenAICompatibleClient, build_llm_client, list_provider_models
from backend.main import app

client = TestClient(app)


# ---------------------------------------------------------------------------
# 1. Groq free-tier dynamic model discovery (25 cases)
# ---------------------------------------------------------------------------

_GROQ_CHAT_MODELS = [
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
    "llama3-70b-8192",
    "llama3-8b-8192",
    "mixtral-8x7b-32768",
    "gemma2-9b-it",
    "qwen-2.5-32b",
    "qwen-qwq-32b",
    "deepseek-r1-distill-llama-70b",
    "deepseek-r1-distill-qwen-32b",
    "meta-llama/llama-4-scout-17b-16e-instruct",
    "meta-llama/llama-4-maverick-17b-128e-instruct",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "moonshotai/kimi-k2-instruct",
    "allam-2-7b",
    "compound-beta",
    "compound-beta-mini",
    "llama-3.3-70b-specdec",
    "qwen/qwen3-32b",
]


@pytest.mark.parametrize("model_id", _GROQ_CHAT_MODELS)
def test_groq_free_key_lists_all_active_chat_models(model_id: str):
    payload_data = [{"id": m, "active": True} for m in _GROQ_CHAT_MODELS] + [
        {"id": "whisper-large-v3", "active": True},
        {"id": "whisper-large-v3-turbo", "active": True},
        {"id": "playai-tts", "active": True},
        {"id": "deprecated-model", "active": False},
    ]
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"data": payload_data}

    with patch("backend.llm.openai_client.httpx.get", return_value=mock_resp):
        res = client.post(
            "/api/models",
            json={"llm_provider": "groq", "api_key": "gsk_test_free_key_123456"},
        )

    assert res.status_code == 200
    body = res.json()
    assert body["provider"] == "groq"
    ids = [m["id"] for m in body["models"]]
    assert model_id in ids
    assert "whisper-large-v3" not in ids
    assert "playai-tts" not in ids
    assert "deprecated-model" not in ids


@pytest.mark.parametrize("status_code", [400, 401, 403, 429, 500])
def test_groq_invalid_or_error_status_maps_cleanly(status_code: int):
    mock_resp = MagicMock()
    mock_resp.status_code = status_code
    with patch("backend.llm.openai_client.httpx.get", return_value=mock_resp):
        res = client.post(
            "/api/models",
            json={"llm_provider": "groq", "api_key": "gsk_bad_key_0000"},
        )
    assert res.status_code == 400


# ---------------------------------------------------------------------------
# 2. Gemini 404 filtering & verified working models (25 cases)
# ---------------------------------------------------------------------------

_GEMINI_MODEL_MATRIX = [
    ("gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite", "OK", True),
    ("gemini-3.1-flash-lite", "Gemini 3.1 Flash Lite", "OK", True),
    ("gemini-helium", "Gemini Helium", "OK", True),
    ("gemini-4-helium", "Gemini 4 Helium", "OK", True),
    ("gemini-2.5-flash", "Gemini 2.5 Flash", "404 NOT_FOUND no longer available", False),
    ("gemini-2.5-flash-lite", "Gemini 2.5 Flash-Lite", "404 NOT_FOUND no longer available", False),
    ("gemini-2.5-pro", "Gemini 2.5 Pro", "404 NOT_FOUND no longer available", False),
    ("gemini-4-argon", "Gemini 4 Argon", "404 NOT_FOUND no longer available", False),
    ("gemini-omni-flash-preview", "Gemini Omni Flash Preview", "429 RESOURCE_EXHAUSTED quota", False),
    ("gemini-omni-1.2-flash", "Gemini Omni 1.2 Flash", "429 RESOURCE_EXHAUSTED quota", False),
    ("gemini-4-carbon", "Gemini 4 Carbon", "429 RESOURCE_EXHAUSTED quota", False),
    ("gemini-4-neon", "Gemini 4 Neon", "429 RESOURCE_EXHAUSTED quota", False),
    ("gemini-3.5-flash", "Gemini 3.5 Flash", "503 UNAVAILABLE", False),
    ("gemini-3.6-flash", "Gemini 3.6 Flash", "504 DEADLINE_EXCEEDED", False),
    ("gemini-3.7-flash", "Gemini 3.7 Flash", "503 UNAVAILABLE", False),
    ("gemini-3.8-flash", "Gemini 3.8 Flash", "503 UNAVAILABLE", False),
    ("gemini-4-hydrogen", "Gemini 4 Hydrogen", "503 UNAVAILABLE", False),
    ("gemini-2.5-flash-image", "Nano Banana", "OK", False),
    ("gemini-3-pro-image", "Nano Banana Pro", "OK", False),
    ("gemini-nano-banana-3", "Nano Banana 3", "OK", False),
]


@pytest.mark.parametrize("model_id,disp,outcome,expected_included", _GEMINI_MODEL_MATRIX)
def test_gemini_discovery_filters_404_and_images_returns_working(
    model_id: str, disp: str, outcome: str, expected_included: bool
):
    sdk_models = [
        SimpleNamespace(
            name=f"models/{mid}",
            display_name=dname,
            supported_actions=["generateContent"],
        )
        for mid, dname, _, _ in _GEMINI_MODEL_MATRIX
    ]

    def fake_generate_content(model: str, contents: str):
        for mid, _, out, _ in _GEMINI_MODEL_MATRIX:
            if model == mid:
                if out == "OK":
                    return SimpleNamespace(text="OK")
                raise RuntimeError(out)
        raise RuntimeError("404 NOT_FOUND")

    mock_client = MagicMock()
    mock_client.models.list.return_value = sdk_models
    mock_client.models.generate_content.side_effect = fake_generate_content

    with patch("backend.llm.openai_client.genai.Client", return_value=mock_client):
        res = list_provider_models("gemini", "AQ.test_key_valid_123", verify=True)

    ids = [m["id"] for m in res["models"]]
    assert (model_id in ids) is expected_included
    assert res["default_model"] == "gemini-3.5-flash-lite"


@pytest.mark.parametrize(
    "bad_error",
    [
        "403 PERMISSION_DENIED API_KEY_INVALID",
        "401 UNAUTHENTICATED API key not valid",
        "400 INVALID_ARGUMENT API key not valid",
        "403 Forbidden",
        "API_KEY_INVALID",
    ],
)
def test_gemini_invalid_key_raises_400_cleanly(bad_error: str):
    mock_client = MagicMock()
    mock_client.models.list.side_effect = RuntimeError(bad_error)
    with patch("backend.llm.openai_client.genai.Client", return_value=mock_client):
        res = client.post(
            "/api/models",
            json={"llm_provider": "gemini", "api_key": "bad_key_12345"},
        )
    assert res.status_code == 400


# ---------------------------------------------------------------------------
# 3. Single-DB Setup + Selected Model End-to-End Wiring (25 cases)
# ---------------------------------------------------------------------------

_SELECTED_MODEL_CASES = [
    ("gemini", "gemini-3.5-flash-lite", GeminiClient),
    ("gemini", "gemini-3.1-flash-lite", GeminiClient),
    ("gemini", "gemini-helium", GeminiClient),
    ("gemini", "gemini-4-helium", GeminiClient),
    ("gemini", None, GeminiClient),
    ("groq", "llama-3.3-70b-versatile", OpenAICompatibleClient),
    ("groq", "llama-3.1-8b-instant", OpenAICompatibleClient),
    ("groq", "openai/gpt-oss-120b", OpenAICompatibleClient),
    ("groq", "qwen/qwen3-32b", OpenAICompatibleClient),
    ("groq", "deepseek-r1-distill-llama-70b", OpenAICompatibleClient),
    ("groq", None, OpenAICompatibleClient),
    ("llama", "llama-3.3-70b-versatile", OpenAICompatibleClient),
    ("openai", "gpt-4o-mini", OpenAICompatibleClient),
    ("openai", "gpt-4.1-mini", OpenAICompatibleClient),
    ("openai", None, OpenAICompatibleClient),
]


@pytest.mark.parametrize("provider,model_name,expected_cls", _SELECTED_MODEL_CASES)
def test_build_llm_client_and_session_vault_preserve_selected_model(
    provider: str, model_name: str | None, expected_cls: type
):
    clear_vault_for_tests()
    inst = build_llm_client(provider, "test-byok-secret-1234", model=model_name)
    assert isinstance(inst, expected_cls)
    if model_name:
        assert inst._model == model_name

    tok = create_session(
        company_id="graphines",
        user_id="u_setup",
        db_uri="postgresql://ro:pw@db.example.com:5432/app",
        llm_provider=provider,
        llm_model=model_name or "",
        api_key="test-byok-secret-1234",
    )
    sess = get_session(tok, expected_company_id="graphines")
    assert sess["llm_provider"] == provider
    assert sess["llm_model"] == (model_name or "")
    assert sess["api_key"] == "test-byok-secret-1234"


@pytest.mark.parametrize(
    "payload",
    [
        {"db_uri": "postgresql://ro:pw@host1:5432/app", "live_db_uri": None, "llm_provider": "gemini", "llm_model": "gemini-3.5-flash-lite", "api_key": "AQ.k1"},
        {"db_uri": "postgresql://ro:pw@host2:5432/app", "live_db_uri": None, "llm_provider": "gemini", "llm_model": "gemini-3.1-flash-lite", "api_key": "AQ.k2"},
        {"db_uri": "postgresql://ro:pw@host3:5432/app", "live_db_uri": None, "llm_provider": "groq", "llm_model": "llama-3.3-70b-versatile", "api_key": "gsk_1"},
        {"db_uri": "postgresql://ro:pw@host4:5432/app", "live_db_uri": None, "llm_provider": "groq", "llm_model": "llama-3.1-8b-instant", "api_key": "gsk_2"},
        {"db_uri": None, "live_db_uri": "postgresql://ro:pw@host5:5432/app", "llm_provider": "groq", "llm_model": "openai/gpt-oss-120b", "api_key": "gsk_3"},
        {"db_uri": "postgresql://ro:pw@host6:5432/app", "live_db_uri": "postgresql://ro:pw@host6:5432/app", "llm_provider": "openai", "llm_model": "gpt-4o-mini", "api_key": "sk-1"},
        {"db_uri": "postgresql://ro:pw@host7:5432/app", "llm_provider": "gemini", "llm_model": "gemini-4-helium", "api_key": "AQ.k3"},
        {"db_uri": "postgresql://ro:pw@host8:5432/app", "llm_provider": "gemini", "llm_model": "gemini-helium", "api_key": "AQ.k4"},
        {"db_uri": "postgresql://ro:pw@host9:5432/app", "llm_provider": "groq", "llm_model": "gemma2-9b-it", "api_key": "gsk_4"},
        {"db_uri": "postgresql://ro:pw@host10:5432/app", "llm_provider": "groq", "llm_model": "mixtral-8x7b-32768", "api_key": "gsk_5"},
    ],
)
def test_connect_supabase_single_uri_and_model_roundtrip(payload: dict):
    clear_vault_for_tests()
    with (
        patch("backend.main.test_connection", return_value={"connected": True, "postgres_version": "PostgreSQL 16"}),
        patch("backend.main.init_user_supabase", return_value={"pgvector_initialized": False, "read_only": True}),
        patch("backend.main.discover_schema", return_value=[{"table_name": "sales", "row_count": 42, "columns": []}]),
        patch("backend.main.list_documents", return_value=[]),
    ):
        resp = client.post("/api/connect-supabase", json=payload)

    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "connected"
    sess = get_session(data["session_token"])
    assert sess["llm_provider"] == payload["llm_provider"]
    assert sess["llm_model"] == payload["llm_model"]
    assert sess["api_key"] == payload["api_key"]


# ---------------------------------------------------------------------------
# 4. API Validation, Missing Key/URI & OpenAI model discovery (25 cases)
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    "bad_models_payload",
    [
        {"llm_provider": "gemini", "api_key": ""},
        {"llm_provider": "groq", "api_key": ""},
        {"llm_provider": "groq", "api_key": "   "},
        {"llm_provider": "unknown_provider", "api_key": "sk-123456"},
        {"llm_provider": "ollama", "api_key": "local-key"},
    ],
)
def test_models_endpoint_rejects_empty_key_or_invalid_provider(bad_models_payload: dict):
    res = client.post("/api/models", json=bad_models_payload)
    assert res.status_code in (400, 422)


@pytest.mark.parametrize(
    "openai_model_id,expected",
    [
        ("gpt-4o-mini", True),
        ("gpt-4o", True),
        ("gpt-4.1", True),
        ("gpt-4.1-mini", True),
        ("o3-mini", True),
        ("o4-mini", True),
        ("gpt-4o-audio-preview", False),
        ("gpt-4o-realtime-preview", False),
        ("gpt-4o-mini-tts", False),
        ("gpt-4o-transcribe", False),
        ("text-embedding-3-small", False),
        ("dall-e-3", False),
    ],
)
def test_openai_model_filtering(openai_model_id: str, expected: bool):
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"data": [{"id": openai_model_id}]}
    with patch("backend.llm.openai_client.httpx.get", return_value=mock_resp):
        res = client.post("/api/models", json={"llm_provider": "openai", "api_key": "sk-valid-test-123"})
    assert res.status_code == 200
    ids = [m["id"] for m in res.json()["models"]]
    assert (openai_model_id in ids) is expected


@pytest.mark.parametrize(
    "empty_payload",
    [
        {"db_uri": "", "live_db_uri": "", "api_key": ""},
        {"db_uri": None, "live_db_uri": None, "api_key": None},
        {"db_uri": "   ", "live_db_uri": "   ", "api_key": "   "},
        {},
        {"db_uri": "   "},
    ],
)
def test_connect_supabase_rejects_missing_uri_and_key(empty_payload: dict):
    res = client.post("/api/connect-supabase", json=empty_payload)
    assert res.status_code in (400, 422)


@pytest.mark.parametrize(
    "key_only_payload",
    [
        {"llm_provider": "gemini", "llm_model": "gemini-3.5-flash-lite", "api_key": "AQ.123"},
        {"db_uri": "", "llm_provider": "groq", "llm_model": "llama-3.3-70b-versatile", "api_key": "gsk_123"},
        {"live_db_uri": "", "llm_provider": "openai", "llm_model": "gpt-4o-mini", "api_key": "sk-123"},
    ],
)
def test_connect_supabase_allows_api_key_without_db_uri(key_only_payload: dict):
    clear_vault_for_tests()
    res = client.post("/api/connect-supabase", json=key_only_payload)
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "connected"
    assert body["tables"] == []
    sess = get_session(body["session_token"])
    assert sess["db_uri"] == ""
    assert sess["api_key"] == key_only_payload["api_key"]


def test_session_ram_upload_list_chat_and_delete_without_db():
    clear_vault_for_tests()
    conn_res = client.post(
        "/api/connect-supabase",
        json={"db_uri": None, "llm_provider": "groq", "llm_model": "llama-3.3-70b-versatile", "api_key": "gsk_live_test"},
    )
    assert conn_res.status_code == 200
    sess_tok = conn_res.json()["session_token"]
    headers = {"X-Session-Token": sess_tok}

    up_res = client.post(
        "/api/upload-file",
        headers=headers,
        files={"file": ("quarterly.csv", b"region,revenue\nNorth America,4200000\n", "text/csv")},
    )
    assert up_res.status_code == 200
    up_body = up_res.json()
    assert up_body["storage"] == "session_ram"
    assert up_body["action"] == "indexed_in_ram"
    assert up_body["row_count"] == 1

    files_res = client.get("/api/files", headers=headers)
    assert files_res.status_code == 200
    assert files_res.json()["documents"][0]["filename"] == "quarterly.csv"

    fake_llm = MagicMock()
    fake_llm.generate.return_value = {"text": "North America revenue is 4200000 [quarterly.csv p.1].", "tokens_used": 25}
    with patch("backend.ai.answer_engine.build_llm_client", return_value=fake_llm):
        chat_res = client.post(
            "/api/chat",
            headers=headers,
            json={"question": "What is North America revenue?", "llm_provider": "groq"},
        )
    assert chat_res.status_code == 200
    assert "4200000" in chat_res.json()["answer"]

    del_res = client.delete("/api/files/quarterly.csv", headers=headers)
    assert del_res.status_code == 200
    assert del_res.json()["kind"] == "session_ram"


def test_registered_username_permanent_app_db_files_and_pdf_excel_downloads():
    from backend.core.workspace_store import clear_workspace_for_tests

    clear_vault_for_tests()
    clear_workspace_for_tests()

    # Use in-memory fallback cleanly if APP_DB_URL is empty during isolated unit test
    with patch("backend.core.auth._resolve_auth_db_uri", return_value=None):
        reg = client.post(
            "/api/auth/register",
            json={
                "name": "Lakshmanan T",
                "email": "laksh_name_test@graphines.io",
                "password": "StrongPassword!2026",
                "company_id": "default",
            },
        )
        assert reg.status_code == 200
        assert reg.json()["user"]["name"] == "Lakshmanan T"
        jwt_tok = reg.json()["access_token"]
        auth_h = {"Authorization": f"Bearer {jwt_tok}"}

        login = client.post(
            "/api/auth/login",
            json={"email": "laksh_name_test@graphines.io", "password": "StrongPassword!2026"},
        )
        assert login.status_code == 200
        assert login.json()["user"]["name"] == "Lakshmanan T"

        up = client.post(
            "/api/upload-file",
            headers=auth_h,
            files={"file": ("Student_Details.csv", b"student,marks\nArun,95\n", "text/csv")},
        )
        assert up.status_code == 200
        assert up.json()["storage"] == "app_db"
        assert up.json()["action"] == "stored_forever"

        listed = client.get("/api/files", headers=auth_h)
        assert listed.status_code == 200
        assert listed.json()["documents"][0]["filename"] == "Student_Details.csv"

        fake_llm = MagicMock()
        fake_llm.generate.return_value = {"text": "Arun scored 95 [Student_Details.csv p.1].", "tokens_used": 18}
        with patch("backend.ai.answer_engine.build_llm_client", return_value=fake_llm):
            chat_res = client.post(
                "/api/chat",
                headers=auth_h,
                json={
                    "question": "What marks did Arun get?",
                    "llm_provider": "groq",
                    "api_key": "gsk_test",
                    "attached_filenames": ["Student_Details.csv"],
                },
            )
        assert chat_res.status_code == 200
        assert "95" in chat_res.json()["answer"]

        art_pdf = client.post(
            "/api/artifacts",
            headers=auth_h,
            json={"filename": "Summary.pdf", "content_text": "Arun scored 95 marks.", "mime_type": "application/pdf"},
        )
        assert art_pdf.status_code == 200
        dl_pdf = client.get(f"/api/artifacts/{art_pdf.json()['id']}/download", headers=auth_h)
        assert dl_pdf.status_code == 200
        assert dl_pdf.content.startswith(b"%PDF")

        art_xls = client.post(
            "/api/artifacts",
            headers=auth_h,
            json={"filename": "Scores.xlsx", "content_text": "| student | marks |\n| --- | --- |\n| Arun | 95 |"},
        )
        assert art_xls.status_code == 200
        dl_xls = client.get(f"/api/artifacts/{art_xls.json()['id']}/download", headers=auth_h)
        assert dl_xls.status_code == 200
        assert dl_xls.content.startswith(b"PK")

        del_doc = client.delete("/api/files/Student_Details.csv", headers=auth_h)
        assert del_doc.status_code == 200
        assert del_doc.json()["kind"] == "app_db"


def test_all_formats_export_raw_bytes_and_batch_delete():
    from dataclasses import replace
    from backend.core.config import settings
    from backend.core.workspace_store import clear_workspace_for_tests

    clear_workspace_for_tests()
    clear_vault_for_tests()

    with (
        patch("backend.main.settings", replace(settings, app_db_url="")),
        patch("backend.core.auth._resolve_auth_db_uri", return_value=None),
    ):
        reg = client.post(
            "/api/auth/register",
            json={
                "email": "lakshmanan_batch@querybridge.test",
                "password": "StrongPassword!123",
                "name": "Lakshmanan Batch",
                "company_id": "cmp_batch",
            },
        )
        assert reg.status_code == 200
        auth_h = {"Authorization": f"Bearer {reg.json()['access_token']}"}

        # Uploading with storage_scope=neon forces Neon permanent storage even if db_uri is set
        for fname, raw in [
            ("Doc_A.csv", b"col1,col2\nalpha,10\n"),
            ("Doc_B.csv", b"col1,col2\nbeta,20\n"),
        ]:
            up = client.post(
                "/api/upload-file",
                headers=auth_h,
                data={"storage_scope": "neon", "db_uri": "postgresql://ro:pw@db.example.com:5432/app"},
                files={"file": (fname, raw, "text/csv")},
            )
            assert up.status_code == 200
            assert up.json()["storage"] == "app_db"

        # Save & download ALL 5 formats (PDF, XLSX, DOCX, CSV, MD)
        cases = [
            ("Report.pdf", "| item | val |\n| --- | --- |\n| X | 100 |", b"%PDF", "PDF"),
            ("Sheet.xlsx", "| item | val |\n| --- | --- |\n| X | 100 |", b"PK", "XLSX"),
            ("Brief.docx", "Summary paragraph for Word document.", b"PK", "DOCX"),
            ("Table.csv", "| item | val |\n| --- | --- |\n| X | 100 |", b"item,val", "CSV"),
            ("Notes.md", "# Report\n\nKey takeaway here.", b"# Report", "MD"),
        ]
        for fname, body, magic, expected_fmt in cases:
            saved = client.post(
                "/api/artifacts",
                headers=auth_h,
                json={"filename": fname, "content_text": body},
            )
            assert saved.status_code == 200
            s_json = saved.json()
            assert s_json["file_format"] == expected_fmt
            assert s_json["has_raw_file"] is True
            dl = client.get(f"/api/artifacts/{s_json['id']}/download", headers=auth_h)
            assert dl.status_code == 200
            assert dl.content.startswith(magic)

        # Batch delete both uploaded files cleanly
        bdel = client.post(
            "/api/files/batch-delete",
            headers=auth_h,
            json={"filenames": ["Doc_A.csv", "Doc_B.csv"]},
        )
        assert bdel.status_code == 200
        assert set(bdel.json()["deleted"]) == {"Doc_A.csv", "Doc_B.csv"}

        after = client.get("/api/files", headers=auth_h)
        assert after.status_code == 200
        assert after.json()["documents"] == []


def test_production_hardening_ssrf_workspace_isolation_r2_and_multisheet_excel():
    import io
    import pandas as pd
    from dataclasses import replace
    from backend.core.config import assert_safe_public_db_uri, settings
    from backend.core.object_storage import build_r2_object_key, _sign_r2_headers
    from backend.core.workspace_store import clear_workspace_for_tests
    from backend.security.sql_validator import SQLValidator, validate_sql

    clear_workspace_for_tests()
    clear_vault_for_tests()

    # 1. SSRF blocks loopback, link-local metadata, and private IPs
    for bad_uri in (
        "postgresql://u:p@127.0.0.1:5432/postgres",
        "postgresql://u:p@169.254.169.254:5432/postgres",
        "postgresql://u:p@10.0.0.5:5432/postgres",
        "postgresql://u:p@localhost:5432/postgres",
    ):
        with pytest.raises(ValueError):
            assert_safe_public_db_uri(bad_uri)

    # 2. Unified SQLValidator blocks both PII and credential columns; allows safe UNION
    val = SQLValidator()
    for secret_col in ("password_hash", "api_key", "secret", "email", "phone"):
        res = val.validate_query(f"SELECT {secret_col} FROM staff")
        assert res["valid"] is False
    assert validate_sql("SELECT name FROM staff UNION SELECT name FROM interns").endswith(";")

    # 3. SigV4 signing helper & R2 object storage routing
    key = build_r2_object_key("uploads", "ws_abc", "u1", "My Report (1).pdf", tag="1234")
    assert key == "uploads/ws_abc/u1/1234_My_Report_1_.pdf"
    signed = _sign_r2_headers(
        "PUT",
        "https://acct.r2.cloudflarestorage.com/qb-bucket/" + key,
        b"pdf-bytes",
        "ak_test",
        "sk_test",
        {"content-type": "application/pdf"},
    )
    assert signed["authorization"].startswith("AWS4-HMAC-SHA256 Credential=ak_test/")

    with (
        patch("backend.main.settings", replace(settings, app_db_url="")),
        patch("backend.core.auth._resolve_auth_db_uri", return_value=None),
    ):
        # 4. Registration without company_id yields isolated ws_<id>
        reg = client.post(
            "/api/auth/register",
            json={
                "email": "isolated_ws_user@graphines.io",
                "password": "StrongPassword!2026",
                "name": "Isolated User",
            },
        )
        assert reg.status_code == 200
        cid = reg.json()["user"]["company_id"]
        assert cid.startswith("ws_")
        auth_h = {"Authorization": f"Bearer {reg.json()['access_token']}"}

        # 5. Multi-sheet Excel with >60 rows indexes Sheet 2 & row 90
        buf = io.BytesIO()
        df1 = pd.DataFrame([{"id": i, "note": f"row_{i}"} for i in range(1, 95)])
        df2 = pd.DataFrame([{"dept": "R&D", "lead": "Kavya"}])
        with pd.ExcelWriter(buf, engine="openpyxl") as writer:
            df1.to_excel(writer, sheet_name="SheetOne", index=False)
            df2.to_excel(writer, sheet_name="SheetTwo", index=False)
        up = client.post(
            "/api/upload-file",
            headers=auth_h,
            files={"file": ("MultiSheet.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert up.status_code == 200
        assert up.json()["row_count"] == 95
        docs_perm = client.get("/api/files", headers=auth_h)
        assert docs_perm.status_code == 200

        fake_llm = MagicMock()
        fake_llm.generate.return_value = {"text": "Kavya leads R&D.", "tokens_used": 14}
        with patch("backend.ai.answer_engine.build_llm_client", return_value=fake_llm):
            q = client.post(
                "/api/chat",
                headers=auth_h,
                json={
                    "question": "Who leads R&D on SheetTwo?",
                    "llm_provider": "groq",
                    "api_key": "gsk_test",
                    "attached_filenames": ["MultiSheet.xlsx"],
                },
            )
        assert q.status_code == 200
        assert "Kavya" in q.json()["answer"]
        assert "[STATISTICAL PROFILE]" in fake_llm.generate.call_args.args[1]


def test_multiturn_conversation_context_style_guide_and_llm_error_mapping():
    from dataclasses import replace
    from backend.core.config import settings
    from backend.core.workspace_store import clear_workspace_for_tests

    clear_workspace_for_tests()
    clear_vault_for_tests()

    with (
        patch("backend.main.settings", replace(settings, app_db_url="")),
        patch("backend.core.auth._resolve_auth_db_uri", return_value=None),
    ):
        reg = client.post(
            "/api/auth/register",
            json={
                "email": "multiturn_user@graphines.io",
                "password": "StrongPassword!2026",
                "name": "Multi Turn User",
            },
        )
        assert reg.status_code == 200
        auth_h = {"Authorization": f"Bearer {reg.json()['access_token']}"}

        fake_llm = MagicMock()
        fake_llm.generate.side_effect = [
            {"text": "### Summary\n- Point 1: Revenue up 20%\n- Point 2: Costs down 5%", "tokens_used": 25},
            {"text": "### Point 2 Explained\nCosts dropped due to automation.\n\n```sql\nSELECT 1;\n```", "tokens_used": 30},
        ]
        with patch("backend.ai.answer_engine.build_llm_client", return_value=fake_llm):
            t1 = client.post(
                "/api/chat",
                headers=auth_h,
                json={"question": "Summarize Q4 metrics", "llm_provider": "groq", "api_key": "gsk_test"},
            )
            assert t1.status_code == 200
            tid = t1.json()["thread_id"]

            t2 = client.post(
                "/api/chat",
                headers=auth_h,
                json={
                    "question": "Explain point 2",
                    "thread_id": tid,
                    "llm_provider": "groq",
                    "api_key": "gsk_test",
                },
            )
            assert t2.status_code == 200
            sys_prompt_2 = fake_llm.generate.call_args_list[1].args[0]
            user_prompt_2 = fake_llm.generate.call_args_list[1].args[1]
            assert "Formatting & Quality Rules" in sys_prompt_2
            assert "Summarize Q4 metrics" in user_prompt_2
            assert "Costs down 5%" in user_prompt_2

        # Verify actionable LLM HTTP errors
        bad_key_llm = MagicMock()
        bad_key_llm.generate.side_effect = RuntimeError("401 INVALID_API_KEY")
        with patch("backend.ai.answer_engine.build_llm_client", return_value=bad_key_llm):
            r401 = client.post(
                "/api/chat",
                headers=auth_h,
                json={"question": "Hi", "llm_provider": "groq", "api_key": "bad"},
            )
            assert r401.status_code == 401

        rate_llm = MagicMock()
        rate_llm.generate.side_effect = RuntimeError("429 RESOURCE_EXHAUSTED")
        with patch("backend.ai.answer_engine.build_llm_client", return_value=rate_llm):
            r429 = client.post(
                "/api/chat",
                headers=auth_h,
                json={"question": "Hi", "llm_provider": "groq", "api_key": "gsk_test"},
            )
            assert r429.status_code == 429

        timeout_llm = MagicMock()
        timeout_llm.generate.side_effect = TimeoutError("ReadTimeout while contacting provider")
        with patch("backend.ai.answer_engine.build_llm_client", return_value=timeout_llm):
            r504 = client.post(
                "/api/chat",
                headers=auth_h,
                json={"question": "Hi", "llm_provider": "groq", "api_key": "gsk_test"},
            )
            assert r504.status_code == 504


def test_gemini_client_falls_back_on_503_504_and_probe_uses_12s_deadline():
    captured_timeouts: list[int | None] = []

    def fake_client(**kwargs):
        opts = kwargs.get("http_options")
        captured_timeouts.append(getattr(opts, "timeout", None))
        mc = MagicMock()
        mc.models.list.return_value = [
            SimpleNamespace(name="models/gemini-3.5-flash-lite", display_name="Flash Lite", supported_actions=["generateContent"]),
            SimpleNamespace(name="models/gemini-3.8-flash", display_name="3.8 Flash", supported_actions=["generateContent"]),
        ]

        def gen(model: str, contents: str, config=None):
            if model == "gemini-3.8-flash":
                raise RuntimeError("503 UNAVAILABLE")
            return SimpleNamespace(text="OK", usage_metadata=SimpleNamespace(total_token_count=9))

        mc.models.generate_content.side_effect = gen
        return mc

    with patch("backend.llm.openai_client.genai.Client", side_effect=fake_client):
        res = list_provider_models("gemini", "AQ.test_key_1234", verify=True)

    assert captured_timeouts[0] is not None and captured_timeouts[0] >= 10_000
    assert [m["id"] for m in res["models"]] == ["gemini-3.5-flash-lite"]

    with patch("backend.llm.gemini_client.genai.Client", side_effect=fake_client):
        gc = GeminiClient("AQ.test_key_1234", model="gemini-3.8-flash")
        out = gc.generate("sys", "hi")
    assert out["text"] == "OK"
    assert gc._model == "gemini-3.5-flash-lite"





