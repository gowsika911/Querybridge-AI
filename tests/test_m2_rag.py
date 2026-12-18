"""Unit and integration tests for Member 2 v2 (fastembed, PyMuPDF, RapidOCR, chunker, RRF)."""

from __future__ import annotations

import io
from unittest.mock import MagicMock, patch

import docx
import pymupdf
from fastapi.testclient import TestClient

from backend.main import app
from backend.rag.chunker import chunk_pages
from backend.rag.doc_parser import parse_document, parse_docx, parse_image, parse_pdf
from backend.rag.embedder import embed_query, embed_texts, is_embedder_ready
from backend.rag.hybrid_retriever import index_document, search_documents

client = TestClient(app)


def _make_sample_pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page1 = doc.new_page()
    page1.insert_text(
        (72, 72),
        "Placement Policy 2026. Minimum CGPA required for CS301 eligibility is 7.5.",
    )
    page2 = doc.new_page()
    page2.insert_text(
        (72, 72),
        "Students with register number E102 must submit internship forms before Friday.",
    )
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def _make_scanned_photo_pdf_and_png() -> tuple[bytes, bytes]:
    """Create an image-only PDF (no text layer, like a mobile photo) and raw PNG bytes."""
    src = pymupdf.open()
    sp = src.new_page()
    sp.insert_text((60, 110), "Vendor Bill #INV-909 Total Due Rs 45000", fontsize=22)
    png_bytes = sp.get_pixmap(dpi=150).tobytes("png")
    src.close()

    img_pdf = pymupdf.open()
    p = img_pdf.new_page()
    p.insert_image(p.rect, stream=png_bytes)
    pdf_bytes = img_pdf.tobytes()
    img_pdf.close()
    return pdf_bytes, png_bytes


def _make_sample_docx_bytes() -> bytes:
    d = docx.Document()
    d.add_paragraph("Hostel Rules and Regulations.")
    tbl = d.add_table(rows=2, cols=2)
    tbl.cell(0, 0).text = "Rule Code"
    tbl.cell(0, 1).text = "Description"
    tbl.cell(1, 0).text = "H101"
    tbl.cell(1, 1).text = "Curfew time is 9:30 PM on weekdays."
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_parse_pdf_and_docx_in_memory():
    pdf_pages = parse_pdf(_make_sample_pdf_bytes())
    assert len(pdf_pages) == 2
    assert pdf_pages[0]["page"] == 1
    assert pdf_pages[0]["ocr_used"] is False
    assert "CS301" in pdf_pages[0]["text"]
    assert "E102" in pdf_pages[1]["text"]

    docx_pages = parse_docx(_make_sample_docx_bytes())
    assert len(docx_pages) == 1
    assert "Hostel Rules" in docx_pages[0]["text"]
    assert "H101 | Curfew time is 9:30 PM on weekdays." in docx_pages[0]["text"]

    assert len(parse_document("policy.pdf", _make_sample_pdf_bytes())) == 2


def test_rapidocr_scanned_pdf_and_direct_photo():
    scanned_pdf, png_bytes = _make_scanned_photo_pdf_and_png()

    pdf_pages = parse_pdf(scanned_pdf)
    assert len(pdf_pages) == 1
    assert pdf_pages[0]["ocr_used"] is True
    assert "45000" in pdf_pages[0]["text"]

    img_pages = parse_image(png_bytes)
    assert len(img_pages) == 1
    assert img_pages[0]["ocr_used"] is True
    assert "INV" in img_pages[0]["text"] or "45000" in img_pages[0]["text"]


def test_sentence_aware_chunker_respects_boundaries_and_overlap():
    sentences = [
        f"Sentence number {i} contains exact details about policy item {i}."
        for i in range(1, 90)
    ]
    long_text = " ".join(sentences)
    chunks = chunk_pages(
        [{"page": 3, "text": long_text}],
        filename="docs/handbook.pdf",
        chunk_words=400,
        overlap_words=50,
    )

    assert len(chunks) >= 2
    assert all(c["filename"] == "handbook.pdf" for c in chunks)
    assert all(c["page_number"] == 3 for c in chunks)
    assert [c["chunk_index"] for c in chunks] == list(range(len(chunks)))

    for c in chunks:
        assert c["content"].endswith(".")
        assert len(c["content"].split()) <= 400

    end_of_c0 = chunks[0]["content"].split(".")[-2].strip()
    assert end_of_c0 in chunks[1]["content"]


def test_fastembed_bge_small_384_dimensions():
    assert is_embedder_ready() is True
    vecs = embed_texts(["Placement CGPA policy for CS301.", "Hostel curfew timing."])
    assert len(vecs) == 2
    assert len(vecs[0]) == 384
    assert len(vecs[1]) == 384

    qvec = embed_query("What is the CGPA requirement for CS301?")
    assert len(qvec) == 384

    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "embedder_ready": True}


def test_index_document_metadata_sync_and_rrf_search():
    executed: list[tuple[str, object]] = []

    def _exec(stmt, params=None):
        sql_str = str(stmt)
        executed.append((sql_str, params))
        res = MagicMock()
        if "RETURNING id" in sql_str:
            res.scalar_one.return_value = 7
        return res

    mock_conn = MagicMock()
    mock_conn.execute.side_effect = _exec
    mock_engine = MagicMock()
    mock_engine.begin.return_value.__enter__.return_value = mock_conn

    pdf_bytes = _make_sample_pdf_bytes()
    with patch("backend.rag.hybrid_retriever.get_engine", return_value=mock_engine):
        res = index_document(
            "postgresql://u:p@host:5432/postgres",
            "placement_policy.pdf",
            "pdf",
            pdf_bytes,
            category="hr",
            doc_year=2026,
        )

    assert res["action"] == "chunks_indexed"
    assert res["doc_id"] == 7
    assert res["category"] == "hr"
    assert res["doc_year"] == 2026
    assert res["ocr_pages"] == 0
    assert res["chunk_count"] == 2
    assert any("DELETE FROM qb_documents" in s for s, _ in executed)
    assert any("INSERT INTO qb_documents" in s for s, _ in executed)

    mock_search_conn = MagicMock()
    first_res = MagicMock()
    first_res.scalar.return_value = True
    second_res = MagicMock()
    second_res.fetchall.return_value = [
        (
            "placement_policy.pdf",
            1,
            0,
            "Minimum CGPA required for CS301 eligibility is 7.5.",
            0.032,
            0.88,
            0.45,
            "hr",
            2026,
        )
    ]
    mock_search_conn.execute.side_effect = [first_res, second_res]
    mock_search_engine = MagicMock()
    mock_search_engine.connect.return_value.__enter__.return_value = mock_search_conn

    with patch("backend.rag.hybrid_retriever.get_engine", return_value=mock_search_engine):
        hits = search_documents(
            "postgresql://u:p@host:5432/postgres",
            "CS301 CGPA",
            top_k=5,
            category="hr",
            doc_year=2026,
        )

    assert len(hits) == 1
    assert hits[0]["filename"] == "placement_policy.pdf"
    assert hits[0]["category"] == "hr"
    assert hits[0]["doc_year"] == 2026


def test_api_upload_photo_and_chat_fallback():
    _, png_bytes = _make_scanned_photo_pdf_and_png()
    with (
        patch("backend.main.init_user_supabase", return_value={"pgvector_initialized": True, "read_only": False}),
        patch(
            "backend.rag.hybrid_retriever.index_document",
            return_value={
                "filename": "bill.png",
                "file_type": "png",
                "action": "chunks_indexed",
                "ocr_pages": 1,
                "chunk_count": 1,
                "page_count": 1,
            },
        ),
    ):
        resp = client.post(
            "/api/upload-file",
            data={"db_uri": "postgresql://u:p@host:5432/postgres", "category": "finance", "doc_year": "2026"},
            files={"file": ("bill.png", png_bytes, "image/png")},
        )
    assert resp.status_code == 200
    assert resp.json()["ocr_pages"] == 1

    with patch(
        "backend.rag.hybrid_retriever.search_documents",
        return_value=[{"filename": "bill.png", "page_number": 1, "chunk_index": 0, "content": "Rs 45000", "rrf_score": 0.03}],
    ):
        chat_resp = client.post(
            "/api/chat",
            json={"question": "What is the bill total?", "db_uri": "postgresql://u:p@host:5432/postgres"},
        )
    assert chat_resp.status_code == 200
    assert chat_resp.json()["route"] == "VECTOR"
    assert chat_resp.json()["citations"][0]["filename"] == "bill.png"
