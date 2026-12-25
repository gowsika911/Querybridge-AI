
"""End-to-end M3 answer orchestration connecting M1 connectors and M2 RAG."""

from __future__ import annotations

from typing import Any

from backend.ai.router import choose_route, prune_tables
from backend.ai.sql_agent import run_text_to_sql
from backend.ai.citation_validator import validate_citations

from backend.connectors.postgres_connector import (
    discover_schema,
    list_documents,
)

from backend.llm.openai_client import build_llm_client
from backend.rag.hybrid_retriever import search_documents


def _mask_pii_if_available(
    text: str,
) -> tuple[str, dict[str, str]]:
    """Mask PII when the security module is available."""
    try:
        from backend.security.pii_masker import mask_text

        return mask_text(text)
    except ImportError:
        return text, {}


def _unmask_pii_if_available(
    text: str,
    pii_map: dict[str, str],
) -> str:
    """Restore masked values in the final answer."""
    if not pii_map:
        return text

    try:
        from backend.security.pii_masker import unmask_text

        return unmask_text(text, pii_map)
    except ImportError:
        return text


_STYLE_GUIDE = (
    "Formatting & Quality Rules (ChatGPT Standard):\n"
    "- Match the user's exact format request (e.g. if they ask for 'bullet points alone', respond "
    "with clean section headings (####) and nested bullet points (- /   -) only, with zero filler).\n"
    "- When analyzing a spreadsheet/document, deliver a thorough, well-organized breakdown: "
    "overview stats (total rows, sheets, gender/key groups), schema/columns by section, exact "
    "category counts & distributions from [STATISTICAL PROFILE] / data, and key data-quality observations.\n"
    "- Use clean Markdown headings, bullets, **bold** labels, Markdown tables for comparisons, "
    "and fenced code blocks (```sql, ```json) where appropriate.\n"
    "- Write naturally without noisy bracket citations inside sentences unless explicitly asked."
)


def _format_history_block(history: list[dict[str, str]] | None) -> str:
    """Format up to 6 recent Q/A turns concisely for multi-turn conversation continuity."""
    if not history:
        return ""
    lines: list[str] = ["Recent Conversation History:"]
    for idx, turn in enumerate(history[-6:], start=1):
        q = str(turn.get("question") or "").strip()[:400]
        a = str(turn.get("answer") or "").strip()[:700]
        if q or a:
            lines.append(f"Turn {idx} User: {q}")
            if a:
                lines.append(f"Turn {idx} Assistant: {a}")
    return "\n".join(lines) if len(lines) > 1 else ""


def answer_question(
    question: str,
    db_uri: str,
    live_db_uri: str | None = None,
    llm_provider: str = "gemini",
    api_key: str | None = None,
    category: str | None = None,
    doc_year: int | None = None,
    llm_model: str | None = None,
    session_chunks: list[dict[str, Any]] | None = None,
    history: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    """Orchestrate SQL, VECTOR, HYBRID, and direct LLM multi-turn question answering."""

    target_sql_uri = (live_db_uri or db_uri or "").strip()
    target_doc_uri = (db_uri or "").strip()

    # 1. Discover database schema and available documents.
    schemas = (
        discover_schema(target_sql_uri, include_samples=False)
        if target_sql_uri else []
    )

    docs = (
        list_documents(target_doc_uri)
        if target_doc_uri else []
    )

    # 2. Decide the retrieval route.
    route = choose_route(
        question,
        has_tables=bool(schemas),
        has_docs=bool(docs) or bool(session_chunks),
    )

    # 3. Initialize the selected LLM provider.
    llm = build_llm_client(llm_provider, api_key, model=llm_model)

    sql_used: str | None = None
    rows: list[dict[str, Any]] = []
    chunks: list[dict[str, Any]] = []
    total_tokens = 0

    # 4. SQL route or SQL part of HYBRID route.
    if route in {"SQL", "HYBRID"} and schemas and llm is not None:
        pruned = prune_tables(question, schemas, top_n=5)

        # Keep the PII mapping in backend memory.
        # Only masked question is sent to the SQL-generation LLM.
        masked_sql_question, sql_pii_map = (
            _mask_pii_if_available(question)
        )

        try:
            sql_res = run_text_to_sql(
                masked_sql_question,
                pruned,
                target_sql_uri,
                llm,
                pii_map=sql_pii_map,
            )

            sql_used = sql_res["sql"]
            rows = sql_res["result"]["rows"]
            total_tokens += int(sql_res["tokens_used"])

        except Exception:
            if route == "SQL" and (docs or session_chunks):
                route = "VECTOR"
            else:
                raise

    # 5. VECTOR route or document part of HYBRID route.
    if route in {"VECTOR", "HYBRID"} and target_doc_uri and docs:
        chunks = search_documents(
            target_doc_uri,
            question,
            top_k=5,
            category=category,
            doc_year=doc_year,
        )
    elif route in {"VECTOR", "HYBRID"} and session_chunks:
        chunks = list(session_chunks)

    # 6. Prepare and validate document citations.
    citations = validate_citations(chunks)

    # 7. If no API key is supplied, return retrieved information.
    if llm is None:
        snippet = (
            chunks[0]["content"][:300]
            if chunks
            else "Provide a Gemini or Groq API key for full AI synthesis."
        )

        return {
            "answer": (
                f"Retrieved {len(rows)} SQL row(s) and "
                f"{len(chunks)} document excerpt(s). {snippet}"
            ),
            "route": route,
            "sql_used": sql_used,
            "citations": citations,
            "rows": rows,
            "chunks": chunks,
            "tokens_used": total_tokens,
        }

    # 8. Prepare context, conversation history, and question for the final LLM.
    history_block = _format_history_block(history)
    history_prefix = f"{history_block}\n\n" if history_block else ""

    if not target_sql_uri and not target_doc_uri and not chunks:
        route = "LLM"
        llm_input = f"{history_prefix}Question: {question}" if history_prefix else question
        masked_input, pii_map = _mask_pii_if_available(llm_input)
        system_prompt = (
            "You are QueryBridge AI, an accurate and crisp executive data assistant. "
            "No database or documents are connected in this session yet; answer clearly using "
            "any conversation history provided.\n" + _STYLE_GUIDE
        )
    elif not target_sql_uri and not target_doc_uri and chunks:
        route = "VECTOR"
        raw_context = f"Attached Document Chunks: {chunks}"
        llm_input = (
            f"{history_prefix}Context:\n{raw_context}\n\n"
            f"Question: {question}"
        )
        masked_input, pii_map = _mask_pii_if_available(llm_input)
        system_prompt = (
            "You are QueryBridge AI. Answer strictly from the provided Attached Document Chunks "
            "and Statistical Profiles (plus Recent Conversation History for follow-ups). "
            "If requested data is missing, state: 'Not found in connected data'.\n"
            + _STYLE_GUIDE
        )
    else:
        raw_context = (
            f"SQL Rows ({len(rows)}): {rows[:25]}\n\n"
            f"Document Chunks: {chunks}"
        )

        llm_input = (
            f"{history_prefix}Context:\n{raw_context}\n\n"
            f"Question: {question}"
        )

        # Mask the complete input in one pass to avoid token collisions.
        masked_input, pii_map = _mask_pii_if_available(llm_input)

        system_prompt = (
            "You are QueryBridge AI. Answer strictly from the provided SQL Rows and Document Chunks "
            "(plus Recent Conversation History for follow-ups). "
            "If requested data is missing, state: 'Not found in connected data'.\n"
            + _STYLE_GUIDE
        )

    # 9. Generate the final answer using masked input.
    llm_out = llm.generate(
        system_prompt,
        masked_input,
    )

    total_tokens += int(llm_out.get("tokens_used", 0))

    final_answer = _unmask_pii_if_available(
        llm_out.get("text", ""),
        pii_map,
    )

    # 10. Return the response expected by main.py.
    return {
        "answer": final_answer,
        "route": route,
        "sql_used": sql_used,
        "citations": citations,
        "rows": rows,
        "chunks": chunks,
        "tokens_used": total_tokens,
    }
