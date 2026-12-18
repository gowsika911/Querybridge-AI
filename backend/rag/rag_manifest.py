"""Lightweight RAG capability manifest for health checks and low-RAM verification."""

from __future__ import annotations

from backend.core.config import settings


def get_rag_manifest() -> dict:
    """Return active embedding, chunking, and document parsing capabilities without loading ONNX."""
    return {
        "embedding_model": settings.embedding_model,
        "dim": settings.embedding_dim,
        "chunk_words": 400,
        "overlap": 50,
        "supported": [".pdf", ".docx", ".png", ".jpg", ".jpeg"],
        "ocr_engine": "RapidOCR-ONNX-200DPI",
        "retrieval": "Hybrid-RRF-HNSW-GIN",
    }
