"""Tests for table-aware PDF/PPTX parsing, line-preserving chunking, small-doc fast path, sticky thread files, and SSE chat streaming."""

from __future__ import annotations

import io
import json
import zipfile
from unittest.mock import patch

import pymupdf
from fastapi.testclient import TestClient

from backend.ai.answer_engine import _format_chunks_context, _format_sql_rows_context, stream_answer_question
from backend.core.auth import create_access_token
from backend.core.workspace_store import (
    append_chat_message,
    clear_workspace_for_tests,
    save_permanent_user_doc,
    search_permanent_user_docs,
    upsert_chat_session,
)
from backend.main import _rewrite_followup_query, app
from backend.rag.chunker import chunk_pages
from backend.rag.doc_parser import parse_document, parse_pptx

client = TestClient(app)


def _make_sample_pptx_bytes() -> bytes:
    slide_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree>
    <p:sp><p:txBody><a:p><a:r><a:t>Parent Directory Summary</a:t></a:r></a:p></p:txBody></p:sp>
    <p:graphicFrame><a:graphic><a:graphicData><a:tbl>
      <a:tr>
        <a:tc><a:txBody><a:p><a:r><a:t>Student</a:t></a:r></a:p></a:txBody></a:tc>
        <a:tc><a:txBody><a:p><a:r><a:t>Father</a:t></a:r></a:p></a:txBody></a:tc>
      </a:tr>
      <a:tr>
        <a:tc><a:txBody><a:p><a:r><a:t>Ananya</a:t></a:r></a:p></a:txBody></a:tc>
        <a:tc><a:txBody><a:p><a:r><a:t>Karthik</a:t></a:r></a:p></a:txBody></a:tc>
      </a:tr>
    </a:tbl></a:graphicData></a:graphic></p:graphicFrame>
  </p:spTree></p:cSld>
</p:sld>"""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("ppt/slides/slide1.xml", slide_xml)
    return buf.getvalue()


def test_parse_pptx_extracts_slide_text_and_markdown_table():
    pages = parse_document("deck.pptx", _make_sample_pptx_bytes())
    assert len(pages) == 1
    assert pages[0]["page"] == 1
    assert "Parent Directory Summary" in pages[0]["text"]
    assert "| Student | Father |" in pages[0]["text"]
    assert "| Ananya | Karthik |" in pages[0]["text"]
    # Table cell text must not be duplicated as standalone paragraphs
    assert pages[0]["text"].count("Karthik") == 1


def test_parse_pdf_with_table_geometry_does_not_crash():
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((50, 60), "Student | Father | Mother")
    page.insert_text((50, 80), "Ravi | Kumar | Devi")
    pdf_bytes = doc.tobytes()
    doc.close()

    pages = parse_document("table.pdf", pdf_bytes)
    assert len(pages) == 1
    assert "Ravi" in pages[0]["text"]


def test_chunker_preserves_newlines_and_repeating_table_header():
    header = "| S.No | Student | Father | Mother |\n| --- | --- | --- | --- |"
    rows = [f"| {i} | Student{i} | Father{i} | Mother{i} |" for i in range(1, 55)]
    text = header + "\n" + "\n".join(rows)
    chunks = chunk_pages([{"page": 1, "text": text}], filename="parents.xlsx", chunk_words=120, overlap_words=15)

    assert len(chunks) >= 2
    # Must preserve newlines rather than collapsing rows into spaces
    assert "\n" in chunks[0]["content"]
    # Continuation chunk inside a Markdown table should carry the column header
    assert "| S.No | Student | Father | Mother |" in chunks[1]["content"]


def test_format_chunks_and_sql_rows_render_real_newlines():
    chunks_str = _format_chunks_context([
        {"filename": "parents.xlsx", "page_number": 1, "content": "| A | B |\n| --- | --- |\n| 1 | 2 |"}
    ])
    assert "### Source: parents.xlsx (Page/Sheet 1)" in chunks_str
    assert "\\n" not in chunks_str

    sql_str = _format_sql_rows_context([{"name": "Arun", "score": 95}])
    assert "| name | score |" in sql_str
    assert "| Arun | 95 |" in sql_str


def test_small_doc_fast_path_returns_all_ordered_chunks():
    clear_workspace_for_tests()
    chunks = [
        {"page_number": 1, "chunk_index": 2, "content": "Chunk 2 rows 51-63"},
        {"page_number": 1, "chunk_index": 0, "content": "[STATISTICAL PROFILE] Total Rows: 63"},
        {"page_number": 1, "chunk_index": 1, "content": "Chunk 1 rows 1-50"},
    ]
    save_permanent_user_doc(
        "",
        "ws_fast",
        "usr_fast",
        filename="III_CSE_B_Parents_Details_Filled.xlsx",
        file_type="xlsx",
        file_size_bytes=12000,
        chunks=chunks,
    )
    res = search_permanent_user_docs(
        "",
        "ws_fast",
        "usr_fast",
        "extract parent names",
        filenames=["III_CSE_B_Parents_Details_Filled.xlsx"],
        top_k=1,  # Even with top_k=1, small-doc fast path returns all 3 ordered chunks!
    )
    assert len(res) == 3
    assert [c["chunk_index"] for c in res] == [0, 1, 2]


def test_followup_query_rewriter_enriches_anaphoric_questions():
    history = [{"question": "Analyze III_CSE_B_Parents_Details_Filled.xlsx", "answer": "..."}]
    rewritten = _rewrite_followup_query("Extract only Father's Name and Mother's Name", history)
    assert "III_CSE_B_Parents_Details_Filled.xlsx" in rewritten
    assert "Father's Name" in rewritten


def test_stream_answer_question_unmasks_pii_across_chunk_boundary():
    class FakeStreamingLLM:
        def generate_stream(self, system_prompt, user_prompt):
            yield {"text": "Contact "}
            yield {"text": "[PII_"}
            yield {"text": "1] now."}
            yield {"tokens_used": 12}

        def generate(self, system_prompt, user_prompt):
            return {"text": "unused", "tokens_used": 0}

    with patch("backend.ai.answer_engine.build_llm_client", return_value=FakeStreamingLLM()):
        events = list(
            stream_answer_question(
                question="Show email for admin@example.com",
                db_uri="",
                api_key="fake-key",
            )
        )

    deltas = "".join(e["text"] for e in events if e["type"] == "delta")
    assert "admin@example.com" in deltas
    assert "[PII_1]" not in deltas
    done_ev = [e for e in events if e["type"] == "done"][-1]
    assert done_ev["tokens_used"] == 12


def test_chat_stream_endpoint_and_sticky_thread_attachment():
    clear_workspace_for_tests()
    chunks = [
        {"page_number": 1, "chunk_index": 0, "content": "[STATISTICAL PROFILE] Total Rows: 2"},
        {"page_number": 1, "chunk_index": 1, "content": "| Student | Father |\n| --- | --- |\n| Arjun | Ramesh |"},
    ]
    save_permanent_user_doc(
        "",
        "ws_stream",
        "usr_stream",
        filename="parents.xlsx",
        file_type="xlsx",
        file_size_bytes=512,
        chunks=chunks,
    )
    upsert_chat_session("", "ws_stream", "usr_stream", "thr_sticky", "Parents", "", True)
    append_chat_message(
        "",
        "ws_stream",
        "usr_stream",
        "thr_sticky",
        "VECTOR",
        "Analyze parents.xlsx",
        "Uploaded 2 rows.",
        attached_filenames=["parents.xlsx"],
    )

    class FakeStreamLLM:
        def generate_stream(self, system_prompt, user_prompt):
            assert "Arjun" in user_prompt
            yield {"text": "| Arjun | "}
            yield {"text": "Ramesh |"}
            yield {"tokens_used": 25}

        def generate(self, system_prompt, user_prompt):
            return {"text": "| Arjun | Ramesh |", "tokens_used": 25}

    tok = create_access_token("usr_stream", "u@test.io", company_id="ws_stream", name="User")
    with patch("backend.ai.answer_engine.build_llm_client", return_value=FakeStreamLLM()):
        resp = client.post(
            "/api/chat/stream",
            headers={"Authorization": f"Bearer {tok}"},
            json={
                "question": "Extract only student and father names",
                "thread_id": "thr_sticky",
                "llm_provider": "gemini",
                "api_key": "fake-key",
            },
        )

    assert resp.status_code == 200
    assert "text/event-stream" in resp.headers.get("content-type", "")
    lines = [ln[6:].strip() for ln in resp.text.splitlines() if ln.startswith("data: ")]
    parsed = [json.loads(ln) for ln in lines]
    types_seen = [p["type"] for p in parsed]
    assert "meta" in types_seen
    assert "delta" in types_seen
    assert "done" in types_seen
    combined = "".join(p["text"] for p in parsed if p["type"] == "delta")
    assert "| Arjun | Ramesh |" in combined
