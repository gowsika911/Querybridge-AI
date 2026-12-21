"""Transactional document ingestion and Hybrid RRF (pgvector + tsvector) retrieval."""

from __future__ import annotations

import hashlib
import os
from typing import Optional

from sqlalchemy import text

from backend.connectors.postgres_connector import get_engine
from backend.rag.chunker import chunk_pages
from backend.rag.doc_parser import parse_document
from backend.rag.embedder import embed_query, embed_texts

_RRF_QUERY = text(
    """
    WITH filtered_docs AS (
        SELECT id, filename, category, doc_year
        FROM qb_documents
        WHERE (CAST(:category AS TEXT) IS NULL OR category = CAST(:category AS TEXT))
          AND (CAST(:doc_year AS INT) IS NULL OR doc_year = CAST(:doc_year AS INT))
    ),
    vec_hits AS (
        SELECT c.id,
               1.0 - (c.embedding <=> CAST(:qvec AS vector)) AS vector_score,
               ROW_NUMBER() OVER (
                   ORDER BY c.embedding <=> CAST(:qvec AS vector) ASC
               ) AS vec_rank
        FROM qb_chunks c
        JOIN filtered_docs fd ON fd.id = c.doc_id
        WHERE c.embedding IS NOT NULL
        ORDER BY c.embedding <=> CAST(:qvec AS vector) ASC
        LIMIT :candidate_k
    ),
    fts_hits AS (
        SELECT c.id,
               ts_rank_cd(c.tsv, plainto_tsquery('english', :q)) AS keyword_score,
               ROW_NUMBER() OVER (
                   ORDER BY ts_rank_cd(c.tsv, plainto_tsquery('english', :q)) DESC
               ) AS fts_rank
        FROM qb_chunks c
        JOIN filtered_docs fd ON fd.id = c.doc_id
        WHERE c.tsv @@ plainto_tsquery('english', :q)
        ORDER BY keyword_score DESC
        LIMIT :candidate_k
    ),
    fused AS (
        SELECT COALESCE(v.id, k.id) AS chunk_id,
               COALESCE(v.vector_score, 0.0) AS vector_score,
               COALESCE(k.keyword_score, 0.0) AS keyword_score,
               COALESCE(1.0 / (60.0 + v.vec_rank), 0.0)
                 + COALESCE(1.0 / (60.0 + k.fts_rank), 0.0) AS rrf_score
        FROM vec_hits v
        FULL OUTER JOIN fts_hits k ON v.id = k.id
    )
    SELECT d.filename,
           c.page_number,
           c.chunk_index,
           c.content,
           f.rrf_score,
           f.vector_score,
           f.keyword_score,
           d.category,
           d.doc_year
    FROM fused f
    JOIN qb_chunks c ON c.id = f.chunk_id
    JOIN qb_documents d ON d.id = c.doc_id
    ORDER BY f.rrf_score DESC
    LIMIT :top_k
    """
)


def resolve_target_db(storage_scope: str, session: dict, app_db_url: str) -> str:
    """Route confidential uploads to Customer Supabase (Zone 2) or general docs to App DB (Zone 1)."""
    scope = (storage_scope or "confidential").strip().lower()
    if scope == "general":
        if not (app_db_url or "").strip():
            raise ValueError("APP_DB_URL is required for general workspace storage.")
        return app_db_url.strip()
    db_uri = (session.get("db_uri") or "").strip()
    if not db_uri:
        raise ValueError("Connect your Supabase BYOS URI before indexing confidential documents.")
    return db_uri


def _format_pgvector(vec: list[float]) -> str:
    """Format a float vector as a pgvector literal string '[0.1,0.2,...]'."""
    return "[" + ",".join(f"{x:.8f}" for x in vec) + "]"


def index_document(
    db_uri: str,
    filename: str,
    file_type: str,
    file_bytes: bytes,
    category: str = "general",
    doc_year: Optional[int] = None,
) -> dict:
    """Parse (with OCR fallback if needed), chunk, embed locally, and sync to Supabase."""
    clean_filename = os.path.basename(filename)
    clean_category = (category or "general").strip().lower() or "general"
    file_hash = hashlib.sha256(file_bytes).hexdigest()

    pages = parse_document(clean_filename, file_bytes)
    ocr_pages = sum(1 for p in pages if p.get("ocr_used"))
    chunks = chunk_pages(pages, filename=clean_filename, chunk_words=400, overlap_words=50)
    if not chunks:
        raise ValueError(f"No chunks generated from '{clean_filename}'.")

    embeddings = embed_texts([c["content"] for c in chunks])

    engine = get_engine(db_uri)
    try:
        with engine.begin() as conn:
            conn.execute(
                text("DELETE FROM qb_documents WHERE filename = :filename"),
                {"filename": clean_filename},
            )

            doc_id = conn.execute(
                text(
                    """
                    INSERT INTO qb_documents (filename, file_type, file_hash, category, doc_year, updated_at)
                    VALUES (:filename, :file_type, :file_hash, :category, :doc_year, NOW())
                    RETURNING id
                    """
                ),
                {
                    "filename": clean_filename,
                    "file_type": file_type,
                    "file_hash": file_hash,
                    "category": clean_category,
                    "doc_year": doc_year,
                },
            ).scalar_one()

            chunk_rows = [
                {
                    "doc_id": doc_id,
                    "page_number": chunk["page_number"],
                    "chunk_index": chunk["chunk_index"],
                    "content": chunk["content"],
                    "embedding": _format_pgvector(emb),
                }
                for chunk, emb in zip(chunks, embeddings)
            ]

            conn.execute(
                text(
                    """
                    INSERT INTO qb_chunks (doc_id, page_number, chunk_index, content, embedding)
                    VALUES (:doc_id, :page_number, :chunk_index, :content, CAST(:embedding AS vector))
                    """
                ),
                chunk_rows,
            )
    finally:
        engine.dispose()

    return {
        "filename": clean_filename,
        "file_type": file_type,
        "file_hash": file_hash,
        "category": clean_category,
        "doc_year": doc_year,
        "action": "chunks_indexed",
        "doc_id": int(doc_id),
        "page_count": len(pages),
        "ocr_pages": ocr_pages,
        "chunk_count": len(chunks),
    }


def search_documents(
    db_uri: str,
    question: str,
    top_k: int = 5,
    category: Optional[str] = None,
    doc_year: Optional[int] = None,
) -> list[dict]:
    """Run Hybrid RRF Search (pgvector cosine + Postgres tsvector) with optional metadata filters."""
    if top_k <= 0:
        raise ValueError("top_k must be positive.")

    query_vec = embed_query(question)
    qvec_literal = _format_pgvector(query_vec)
    candidate_k = max(top_k * 4, 20)
    clean_category = category.strip().lower() if category and category.strip() else None

    engine = get_engine(db_uri)
    try:
        with engine.connect() as conn:
            exists = conn.execute(
                text("SELECT to_regclass('public.qb_chunks') IS NOT NULL")
            ).scalar()
            if not exists:
                return []

            rows = conn.execute(
                _RRF_QUERY,
                {
                    "qvec": qvec_literal,
                    "q": question.strip(),
                    "candidate_k": candidate_k,
                    "top_k": top_k,
                    "category": clean_category,
                    "doc_year": doc_year,
                },
            ).fetchall()

            return [
                {
                    "filename": row[0],
                    "page_number": int(row[1]),
                    "chunk_index": int(row[2]),
                    "content": row[3],
                    "rrf_score": float(row[4]),
                    "vector_score": float(row[5]),
                    "keyword_score": float(row[6]),
                    "category": row[7],
                    "doc_year": row[8],
                }
                for row in rows
            ]
    finally:
        engine.dispose()
