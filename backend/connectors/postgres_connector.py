"""PostgreSQL / Supabase connector: health check, cached schema discovery, and safe SQL."""

from __future__ import annotations

import datetime as dt
import decimal
import os
import uuid
from typing import Any

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.pool import NullPool

from backend.core.cache import (
    get_cached_schema,
    invalidate_schema_cache,
    set_cached_schema,
)
from backend.core.config import assert_safe_public_db_uri, normalize_db_uri, settings
from backend.security.sql_validator import sql_validator
from backend.core.supabase_init import SYSTEM_TABLES

_TEXT_DATA_TYPES = frozenset(
    {"text", "character varying", "character", "varchar", "char", "citext"}
)


def _quote_ident(identifier: str) -> str:
    """Safely double-quote a PostgreSQL identifier."""
    return '"' + identifier.replace('"', '""') + '"'


def _serialize_value(val: Any) -> Any:
    """Convert non-JSON-native Postgres types to serializable Python primitives."""
    if val is None or isinstance(val, (str, int, float, bool)):
        return val
    if isinstance(val, decimal.Decimal):
        return float(val)
    if isinstance(val, (dt.datetime, dt.date, dt.time)):
        return val.isoformat()
    if isinstance(val, uuid.UUID):
        return str(val)
    if isinstance(val, (bytes, bytearray, memoryview)):
        return "<binary>"
    return str(val)


def get_engine(db_uri: str, enforce_public_host: bool = False) -> Engine:
    """Create a NullPool SQLAlchemy engine for external DBs (with optional SSRF check)."""
    if enforce_public_host:
        assert_safe_public_db_uri(db_uri)
    sa_uri = normalize_db_uri(db_uri)
    return create_engine(
        sa_uri,
        poolclass=NullPool,
        connect_args={"connect_timeout": 10},
    )


def test_connection(db_uri: str) -> dict:
    """Verify database connectivity and pgvector extension status."""
    engine = get_engine(db_uri, enforce_public_host=True)
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
            pg_version = conn.execute(text("SELECT version()")).scalar() or ""
            has_vector = bool(
                conn.execute(
                    text("SELECT 1 FROM pg_extension WHERE extname = 'vector'")
                ).scalar()
            )
        return {
            "connected": True,
            "pgvector_enabled": has_vector,
            "postgres_version": pg_version.split(",")[0],
        }
    finally:
        engine.dispose()


def discover_schema(
    db_uri: str,
    include_samples: bool = False,
    use_cache: bool = True,
) -> list[dict]:
    """Return user tables, columns/types, row counts (metadata-only by default)."""
    if use_cache and not include_samples:
        cached = get_cached_schema(db_uri)
        if cached is not None:
            return cached

    engine = get_engine(db_uri, enforce_public_host=True)
    try:
        with engine.connect() as conn:
            table_rows = conn.execute(
                text(
                    """
                    SELECT c.relname AS table_name,
                           GREATEST(COALESCE(c.reltuples, 0)::bigint, 0) AS est_rows
                    FROM pg_class c
                    JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public'
                      AND c.relkind IN ('r', 'p')
                    ORDER BY c.relname
                    """
                )
            ).fetchall()

            row_estimates = {
                row[0]: int(row[1] or 0)
                for row in table_rows
                if row[0] not in SYSTEM_TABLES
            }
            table_names = list(row_estimates.keys())
            if not table_names:
                return []

            col_rows = conn.execute(
                text(
                    """
                    SELECT table_name, column_name, data_type
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                    ORDER BY table_name, ordinal_position
                    """
                )
            ).fetchall()

            cols_by_table: dict[str, list[dict]] = {name: [] for name in table_names}
            for tbl_name, col_name, data_type in col_rows:
                if tbl_name in cols_by_table:
                    cols_by_table[tbl_name].append(
                        {"name": col_name, "type": data_type}
                    )

            schema_list: list[dict] = []
            for tbl_name in table_names:
                q_tbl = f'"public".{_quote_ident(tbl_name)}'
                row_count = row_estimates.get(tbl_name, 0)

                enriched_cols: list[dict] = []
                for col in cols_by_table[tbl_name]:
                    col_entry: dict[str, Any] = {
                        "name": col["name"],
                        "type": col["type"],
                    }
                    if include_samples and col["type"].lower() in _TEXT_DATA_TYPES:
                        q_col = _quote_ident(col["name"])
                        try:
                            samples = conn.execute(
                                text(
                                    f"SELECT DISTINCT {q_col} FROM {q_tbl} "
                                    f"WHERE {q_col} IS NOT NULL LIMIT 5"
                                )
                            ).fetchall()
                            col_entry["sample_values"] = [
                                str(s[0])[:80] for s in samples if s[0] is not None
                            ]
                        except Exception:
                            col_entry["sample_values"] = []
                    enriched_cols.append(col_entry)

                schema_list.append(
                    {
                        "table_name": tbl_name,
                        "row_count": row_count,
                        "columns": enriched_cols,
                    }
                )

            if use_cache and not include_samples:
                set_cached_schema(db_uri, schema_list)

            return schema_list
    finally:
        engine.dispose()


def list_documents(db_uri: str) -> list[dict]:
    """List synced documents stored in qb_documents along with chunk counts and metadata."""
    engine = get_engine(db_uri)
    try:
        with engine.connect() as conn:
            exists = conn.execute(
                text("SELECT to_regclass('public.qb_documents') IS NOT NULL")
            ).scalar()
            if not exists:
                return []

            rows = conn.execute(
                text(
                    """
                    SELECT d.id,
                           d.filename,
                           d.file_type,
                           d.file_hash,
                           d.category,
                           d.doc_year,
                           d.updated_at,
                           COUNT(c.id) AS chunk_count
                    FROM qb_documents d
                    LEFT JOIN qb_chunks c ON c.doc_id = d.id
                    GROUP BY d.id, d.filename, d.file_type, d.file_hash,
                             d.category, d.doc_year, d.updated_at
                    ORDER BY d.updated_at DESC, d.filename ASC
                    """
                )
            ).fetchall()

            return [
                {
                    "id": row[0],
                    "filename": row[1],
                    "file_type": row[2],
                    "file_hash": row[3],
                    "category": row[4],
                    "doc_year": row[5],
                    "updated_at": _serialize_value(row[6]),
                    "chunk_count": int(row[7]),
                }
                for row in rows
            ]
    finally:
        engine.dispose()


def delete_file_or_table(db_uri: str, target_name: str) -> dict:
    """Delete an indexed document (cascade chunks) or drop a user-uploaded SQL table."""
    clean_name = os.path.basename((target_name or "").strip())
    if not clean_name:
        raise ValueError("Target filename or table name is required.")
    if clean_name in SYSTEM_TABLES:
        raise ValueError(f"Cannot delete protected system table '{clean_name}'.")

    engine = get_engine(db_uri)
    try:
        with engine.begin() as conn:
            has_docs = bool(
                conn.execute(
                    text("SELECT to_regclass('public.qb_documents') IS NOT NULL")
                ).scalar()
            )
            if has_docs:
                deleted_doc = conn.execute(
                    text("DELETE FROM qb_documents WHERE filename = :fn RETURNING id"),
                    {"fn": clean_name},
                ).scalar()
                if deleted_doc is not None:
                    return {"deleted": clean_name, "kind": "document"}

            table_exists = bool(
                conn.execute(
                    text(
                        """
                        SELECT 1 FROM information_schema.tables
                        WHERE table_schema = 'public'
                          AND table_type = 'BASE TABLE'
                          AND table_name = :tbl
                        """
                    ),
                    {"tbl": clean_name},
                ).scalar()
            )
            if table_exists:
                conn.execute(text(f'DROP TABLE IF EXISTS "public".{_quote_ident(clean_name)}'))
                invalidate_schema_cache(db_uri)
                return {"deleted": clean_name, "kind": "table"}
    finally:
        engine.dispose()

    raise FileNotFoundError(f"No document or table named '{clean_name}' was found.")



def execute_readonly_sql(
    db_uri: str,
    sql: str,
    timeout_ms: int | None = None,
    params: dict[str, Any] | None = None,
) -> dict:
    """Execute a validated SELECT query with bound parameters."""

    effective_timeout = int(timeout_ms or settings.sql_timeout_ms)
    if effective_timeout <= 0:
        effective_timeout = 5000

    validation = sql_validator.validate_query(sql)

    if not validation["valid"]:
       raise ValueError(validation["message"])

    sql = validation["query"]

    engine = get_engine(db_uri, enforce_public_host=True)
    try:
        with engine.begin() as conn:
            conn.execute(text("SET LOCAL TRANSACTION READ ONLY"))
            conn.execute(
                text("SELECT set_config('statement_timeout', :ms, true)"),
                {"ms": str(effective_timeout)},
            )

            result = conn.execute(text(sql), params or {})
            columns = list(result.keys())
            raw_rows = result.fetchall()
            rows = [
                {
                    col: _serialize_value(val)
                    for col, val in zip(columns, row)
                }
                for row in raw_rows
            ]

            return {
                "columns": columns,
                "rows": rows,
                "row_count": len(rows),
            }
    finally:
        engine.dispose()
