"""Auto-initialize pgvector extension, document tables, and indexes in user's Supabase."""

from __future__ import annotations

from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.pool import NullPool

from backend.core.config import normalize_db_uri, settings

SYSTEM_TABLES = frozenset(
    {
        "qb_documents",
        "qb_chunks",
        "qb_users",
        "qb_companies",
        "qb_chat_sessions",
        "qb_chats",
        "qb_user_artifacts",
        "qb_audit_events",
    }
)

_DDL_STATEMENTS = [
    "CREATE EXTENSION IF NOT EXISTS vector;",
    """
    CREATE TABLE IF NOT EXISTS qb_documents (
        id SERIAL PRIMARY KEY,
        filename TEXT UNIQUE NOT NULL,
        file_type TEXT NOT NULL,
        file_hash TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'general',
        doc_year INT,
        updated_at TIMESTAMP DEFAULT NOW()
    );
    """,
    "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general';",
    "ALTER TABLE qb_documents ADD COLUMN IF NOT EXISTS doc_year INT;",
    f"""
    CREATE TABLE IF NOT EXISTS qb_chunks (
        id SERIAL PRIMARY KEY,
        doc_id INT NOT NULL REFERENCES qb_documents(id) ON DELETE CASCADE,
        page_number INT NOT NULL DEFAULT 1,
        chunk_index INT NOT NULL,
        content TEXT NOT NULL,
        tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
        embedding vector({settings.embedding_dim})
    );
    """,
    """
    CREATE INDEX IF NOT EXISTS qb_chunks_vec_idx
    ON qb_chunks USING hnsw (embedding vector_cosine_ops);
    """,
    """
    CREATE INDEX IF NOT EXISTS qb_chunks_tsv_idx
    ON qb_chunks USING gin (tsv);
    """,
]


def _is_permission_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return (
        "permission denied" in msg
        or "insufficientprivilege" in msg
        or "read-only transaction" in msg
        or "must be owner" in msg
    )


def init_user_supabase(db_uri: str) -> dict:
    """Create pgvector extension, qb_documents, qb_chunks, and indexes in user's Supabase DB.

    If the user connects with a restricted read-only role (Mode A), DDL permission errors
    are handled gracefully so existing tables can still be queried.
    """
    sa_uri = normalize_db_uri(db_uri)
    engine = create_engine(
        sa_uri,
        poolclass=NullPool,
        connect_args={"connect_timeout": 10},
    )
    try:
        try:
            with engine.begin() as conn:
                for stmt in _DDL_STATEMENTS:
                    conn.execute(text(stmt))
            return {
                "pgvector_initialized": True,
                "read_only": False,
                "tables_created": ["qb_documents", "qb_chunks"],
            }
        except SQLAlchemyError as exc:
            if _is_permission_error(exc):
                with engine.connect() as conn:
                    has_vector = bool(
                        conn.execute(
                            text("SELECT 1 FROM pg_extension WHERE extname = 'vector'")
                        ).scalar()
                    )
                    has_docs = bool(
                        conn.execute(
                            text("SELECT to_regclass('public.qb_documents') IS NOT NULL")
                        ).scalar()
                    )
                return {
                    "pgvector_initialized": has_vector and has_docs,
                    "read_only": True,
                    "tables_created": [],
                    "note": "Connected with read-only privileges; skipped DDL setup.",
                }
            raise
    finally:
        engine.dispose()
