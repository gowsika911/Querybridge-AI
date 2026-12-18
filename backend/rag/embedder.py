"""Local CPU-friendly 384-dim embedding engine using fastembed (BAAI/bge-small-en-v1.5)."""

from __future__ import annotations

import threading
from typing import Iterable

from fastembed import TextEmbedding

from backend.core.config import settings

_MODEL_LOCK = threading.Lock()
_EMBEDDER: TextEmbedding | None = None


def get_embedder() -> TextEmbedding:
    """Return a singleton cached TextEmbedding instance loaded once per process."""
    global _EMBEDDER
    if _EMBEDDER is None:
        with _MODEL_LOCK:
            if _EMBEDDER is None:
                _EMBEDDER = TextEmbedding(model_name=settings.embedding_model)
    return _EMBEDDER


def is_embedder_ready() -> bool:
    """Ensure the embedding model is initialized and returns expected dimensions."""
    model = get_embedder()
    return model is not None


def _validate_dim(vec: Iterable[float]) -> list[float]:
    as_list = [float(x) for x in vec]
    if len(as_list) != settings.embedding_dim:
        raise ValueError(
            f"Expected {settings.embedding_dim}-dim embedding, got {len(as_list)}."
        )
    return as_list


def embed_texts(texts: list[str]) -> list[list[float]]:
    """Generate 384-dim embeddings locally for a batch of document chunks."""
    if not texts:
        return []
    model = get_embedder()
    vectors = list(model.embed(texts, batch_size=64))
    return [_validate_dim(v) for v in vectors]


def embed_query(query: str) -> list[float]:
    """Generate a 384-dim embedding locally for a single search query."""
    cleaned = (query or "").strip()
    if not cleaned:
        raise ValueError("Query text cannot be empty.")
    model = get_embedder()
    vectors = list(model.query_embed(cleaned))
    if not vectors:
        raise RuntimeError("Embedding model returned no vectors for query.")
    return _validate_dim(vectors[0])
