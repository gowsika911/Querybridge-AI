"""Load uploaded Excel (.xlsx) and CSV (.csv) files directly into user's Supabase DB."""

from __future__ import annotations

import io
import os
import re

import pandas as pd
from sqlalchemy import text

from backend.connectors.postgres_connector import get_engine
from backend.core.cache import invalidate_schema_cache
from backend.core.supabase_init import SYSTEM_TABLES


def sanitize_identifier(name: str, fallback: str = "col") -> str:
    """Convert arbitrary column or table label into a clean PostgreSQL identifier."""
    cleaned = re.sub(r"[^a-z0-9]+", "_", str(name).strip().lower()).strip("_")
    if not cleaned:
        cleaned = fallback
    if cleaned[0].isdigit():
        cleaned = f"t_{cleaned}"
    return cleaned[:63]


def sanitize_table_name(filename: str) -> str:
    """Derive a safe SQL table name from an uploaded filename."""
    stem = os.path.splitext(os.path.basename(filename))[0]
    table_name = sanitize_identifier(stem, fallback="uploaded_table")
    if table_name in SYSTEM_TABLES:
        table_name = f"user_{table_name}"[:63]
    return table_name


def _clean_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    """Normalize column names, deduplicate collisions, and drop all-empty rows."""
    df = df.dropna(how="all").copy()
    if df.empty and len(df.columns) == 0:
        raise ValueError("Uploaded spreadsheet contains no columns or data.")

    seen: dict[str, int] = {}
    new_cols: list[str] = []
    for idx, col in enumerate(df.columns):
        base = sanitize_identifier(col, fallback=f"col_{idx + 1}")
        count = seen.get(base, 0)
        seen[base] = count + 1
        col_name = base if count == 0 else f"{base}_{count + 1}"[:63]
        new_cols.append(col_name)

    df.columns = new_cols
    return df


def _read_tabular_bytes(filename: str, file_bytes: bytes) -> tuple[pd.DataFrame, str]:
    ext = os.path.splitext(filename)[1].lower()
    if ext == ".csv":
        try:
            df = pd.read_csv(io.BytesIO(file_bytes))
        except UnicodeDecodeError:
            df = pd.read_csv(io.BytesIO(file_bytes), encoding="latin-1")
        return df, "csv"

    if ext == ".xlsx":
        df = pd.read_excel(io.BytesIO(file_bytes), engine="openpyxl")
        return df, "xlsx"

    raise ValueError(f"Unsupported tabular file extension '{ext}'. Expected .csv or .xlsx.")


def load_tabular_file(db_uri: str, filename: str, file_bytes: bytes) -> dict:
    """Parse CSV/XLSX bytes and atomically staging-and-swap into user's Supabase."""
    if not file_bytes:
        raise ValueError("Uploaded file is empty.")

    raw_df, file_type = _read_tabular_bytes(filename, file_bytes)
    df = _clean_dataframe(raw_df)
    table_name = sanitize_table_name(filename)
    stg_name = f"_stg_{table_name}"[:63]
    q_tbl = '"' + table_name.replace('"', '""') + '"'
    q_stg = '"' + stg_name.replace('"', '""') + '"'

    engine = get_engine(db_uri)
    try:
        with engine.begin() as conn:
            df.to_sql(
                name=stg_name,
                con=conn,
                schema="public",
                if_exists="replace",
                index=False,
                method="multi",
                chunksize=500,
            )
            conn.execute(text(f'DROP TABLE IF EXISTS "public".{q_tbl}'))
            conn.execute(text(f'ALTER TABLE "public".{q_stg} RENAME TO {q_tbl}'))
    finally:
        engine.dispose()

    invalidate_schema_cache(db_uri)

    return {
        "filename": os.path.basename(filename),
        "file_type": file_type,
        "action": "table_created",
        "table_name": table_name,
        "row_count": int(len(df)),
        "columns": list(df.columns),
    }
