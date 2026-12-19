
"""Local Top-5 table pruner and improved AI route classifier."""

from __future__ import annotations

from difflib import SequenceMatcher
import math
import re
from typing import Any

from backend.rag.embedder import embed_query, embed_texts


_SQL_HINTS = {
    "total", "sum", "count", "avg", "average", "max", "min",
    "top", "highest", "lowest", "maximum", "minimum",
    "revenue", "sales", "orders", "stock", "price", "margin",
    "rows", "table", "list", "compare", "monthly", "yearly",
    "percentage", "number", "calculate", "calculate",
    "marks", "salary", "enrolled",
    "q1", "q2", "q3", "q4",
}

_SQL_PHRASES = {
    "how many",
    "how much",
    "number of",
    "total number",
    "highest value",
    "lowest value",
    "average marks",
    "average salary",
    "total revenue",
    "sort by",
    "group by",
    "order by",
}

_DOC_HINTS = {
    "policy", "pdf", "document", "contract", "clause", "board",
    "report", "summary", "explain", "agreement", "guideline",
    "handbook", "invoice", "image",
}


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)


def prune_tables(
    question: str,
    schemas: list[dict[str, Any]],
    top_n: int = 5
) -> list[dict[str, Any]]:
    """Shrink large DB schemas locally to Top-N relevant tables."""

    if len(schemas) <= top_n:
        return schemas

    q_lower = question.lower()

    table_texts = [
        f"{t['table_name']}: " + ", ".join(
            f"{c['name']} ({c['type']})"
            for c in t.get("columns", [])
        )
        for t in schemas
    ]

    try:
        q_vec = embed_query(question)
        t_vecs = embed_texts(table_texts)
    except Exception:
        q_vec, t_vecs = None, []

    scored: list[tuple[float, dict[str, Any]]] = []

    for idx, tbl in enumerate(schemas):
        name = str(tbl.get("table_name", "")).lower()

        fuzzy = SequenceMatcher(
            None,
            q_lower,
            table_texts[idx].lower()
        ).ratio()

        exact_bonus = (
            0.35
            if name and re.search(rf"\b{re.escape(name)}\b", q_lower)
            else 0.0
        )

        cos = (
            _cosine(q_vec, t_vecs[idx])
            if q_vec and idx < len(t_vecs)
            else 0.0
        )

        scored.append((
            0.65 * cos + 0.35 * fuzzy + exact_bonus,
            tbl
        ))

    scored.sort(key=lambda item: item[0], reverse=True)

    return [item[1] for item in scored[:top_n]]


def _score_hints(question: str) -> tuple[int, int]:
    """Score SQL and document intent using words and complete phrases."""

    normalized = re.sub(r"[^a-z0-9\s]", " ", question.lower())
    tokens = set(normalized.split())

    sql_score = len(tokens & _SQL_HINTS)

    for phrase in _SQL_PHRASES:
        if phrase in normalized:
            sql_score += 1

    doc_score = len(tokens & _DOC_HINTS)

    return sql_score, doc_score


def choose_route(
    question: str,
    has_tables: bool,
    has_docs: bool
) -> str:
    """Select SQL, VECTOR, or HYBRID based on question intent."""

    if has_tables and not has_docs:
        return "SQL"

    if has_docs and not has_tables:
        return "VECTOR"

    if not has_tables and not has_docs:
        return "VECTOR"

    sql_score, doc_score = _score_hints(question)

    if sql_score > 0 and doc_score > 0:
        return "HYBRID"

    if sql_score > doc_score:
        return "SQL"

    if doc_score > sql_score:
        return "VECTOR"

    return "HYBRID"
