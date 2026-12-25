
"""End-to-end M3 answer orchestration connecting M1 connectors and M2 RAG."""

from __future__ import annotations

from typing import Any, Iterator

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
    "- Tone & Warmth: Write like a thoughtful, warm, articulate human assistant (like ChatGPT)—natural, "
    "conversational, clear, and genuinely helpful rather than robotic or dry. However, if the user asks "
    "for a strict constrained output (e.g. 'bullet points alone', 'table only', 'names only'), obey that "
    "strictly with zero intro/outro filler.\n"
    "- Direct Opening & Flow: Start cleanly with a crisp direct takeaway sentence, then organize the "
    "answer with clear Markdown headings (`###`), well-spaced bullet points, and **bold** key labels.\n"
    "- Structured Extraction: Whenever extracting records, student/parent details (e.g. Father's Name, "
    "Mother's Name, Register Number, phone), entities, or multi-row lists, ALWAYS present them as a cleanly "
    "aligned Markdown table (`| Column | ... |`) or neatly structured key-value bullets covering EVERY "
    "matching record present in the context—never dump unaligned raw text or stop after a few samples.\n"
    "- Deep Document Breakdown: When analyzing a spreadsheet or document, provide a rich, thorough breakdown "
    "(overview metrics, section/sheet structure, exact category counts from [STATISTICAL PROFILE] / data, "
    "notable patterns, and data-quality observations) plus one helpful next-step offer at the end unless strict format was requested.\n"
    "- Grounding: Base every fact strictly on the provided Document Chunks / SQL Rows and Recent Conversation "
    "History. Never invent names or numbers; if missing, clearly note 'Not found in connected data'.\n"
    "- Clean Readability: Never clutter sentences with raw inline bracket citations unless asked."
)


_OUTPUT_FORMAT_RULES = {
    "table": "\nOUTPUT FORMAT REQUIREMENT: Present the extracted information strictly in a cleanly aligned Markdown table (`| Col | ... |`) with clear column headers, preceded at most by one short title line.",
    "bullets": "\nOUTPUT FORMAT REQUIREMENT: Present the answer using clean section headings (`###`) and well-organized nested Markdown bullet points (`-` / `  -`) with **bold** labels.",
    "summary": "\nOUTPUT FORMAT REQUIREMENT: Present a concise, high-impact Executive Summary with a 2-sentence overview followed by 4-6 crisp takeaway bullets highlighting key figures and insights.",
    "detailed": "\nOUTPUT FORMAT REQUIREMENT: Provide an exhaustive, deeply detailed breakdown with clear sections, exact numbers, tables, patterns, and observations.",
    "json": "\nOUTPUT FORMAT REQUIREMENT: Return the extracted/structured result strictly inside a single valid fenced ```json code block matching the schema of the data.",
}


def _format_history_block(history: list[dict[str, Any]] | None) -> str:
    """Format up to 6 recent Q/A turns for multi-turn conversation continuity."""
    if not history:
        return ""
    lines: list[str] = ["Recent Conversation History:"]
    for idx, turn in enumerate(history[-6:], start=1):
        q = str(turn.get("question") or "").strip()[:600]
        a = str(turn.get("answer") or "").strip()[:2000]
        if q or a:
            lines.append(f"Turn {idx} User: {q}")
            if a:
                lines.append(f"Turn {idx} Assistant: {a}")
    return "\n".join(lines) if len(lines) > 1 else ""


def _format_chunks_context(chunks: list[dict[str, Any]]) -> str:
    """Render retrieved document chunks as clean readable sections with real newlines."""
    if not chunks:
        return "None"
    blocks: list[str] = []
    for ch in chunks:
        fname = str(ch.get("filename") or "document")
        pg = ch.get("page_number", 1)
        body = str(ch.get("content") or "").strip()
        if body:
            blocks.append(f"### Source: {fname} (Page/Sheet {pg})\n{body}")
    return "\n\n".join(blocks) if blocks else "None"


def _format_sql_rows_context(rows: list[dict[str, Any]], max_rows: int = 50) -> str:
    """Render SQL query result rows as a compact Markdown table for accurate LLM synthesis."""
    if not rows:
        return "0 rows returned."
    sample = rows[:max_rows]
    cols = list(sample[0].keys())
    head = "| " + " | ".join(str(c) for c in cols) + " |"
    sep = "| " + " | ".join(["---"] * len(cols)) + " |"
    body_lines = [
        "| " + " | ".join(str(r.get(c, "")).replace("\n", " ").replace("|", "\\|") for c in cols) + " |"
        for r in sample
    ]
    suffix = f"\n(Showing first {max_rows} of {len(rows)} rows)" if len(rows) > max_rows else ""
    return f"Total SQL Rows: {len(rows)}\n{head}\n{sep}\n" + "\n".join(body_lines) + suffix


def _prepare_answer_execution(
    question: str,
    db_uri: str,
    live_db_uri: str | None = None,
    llm_provider: str = "gemini",
    api_key: str | None = None,
    category: str | None = None,
    doc_year: int | None = None,
    llm_model: str | None = None,
    session_chunks: list[dict[str, Any]] | None = None,
    history: list[dict[str, Any]] | None = None,
    output_format: str | None = None,
) -> dict[str, Any]:
    """Run schema discovery, SQL/RAG retrieval, and prompt construction once for sync & stream routes."""
    target_sql_uri = (live_db_uri or db_uri or "").strip()
    target_doc_uri = (db_uri or "").strip()

    schemas = (
        discover_schema(target_sql_uri, include_samples=False)
        if target_sql_uri else []
    )
    docs = (
        list_documents(target_doc_uri)
        if target_doc_uri else []
    )

    route = choose_route(
        question,
        has_tables=bool(schemas),
        has_docs=bool(docs) or bool(session_chunks),
    )

    llm = build_llm_client(llm_provider, api_key, model=llm_model)

    sql_used: str | None = None
    rows: list[dict[str, Any]] = []
    chunks: list[dict[str, Any]] = []
    total_tokens = 0

    if route in {"SQL", "HYBRID"} and schemas and llm is not None:
        pruned = prune_tables(question, schemas, top_n=5)
        masked_sql_question, sql_pii_map = _mask_pii_if_available(question)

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

    if route in {"VECTOR", "HYBRID"} and target_doc_uri and docs:
        chunks = search_documents(
            target_doc_uri,
            question,
            top_k=8,
            category=category,
            doc_year=doc_year,
        )
    elif route in {"VECTOR", "HYBRID"} and session_chunks:
        chunks = list(session_chunks)

    citations = validate_citations(chunks)

    if llm is None:
        snippet = (
            chunks[0]["content"][:300]
            if chunks
            else "Provide a Gemini or Groq API key for full AI synthesis."
        )
        return {
            "llm": None,
            "route": route,
            "sql_used": sql_used,
            "citations": citations,
            "rows": rows,
            "chunks": chunks,
            "tokens_used": total_tokens,
            "fallback_answer": (
                f"Retrieved {len(rows)} SQL row(s) and "
                f"{len(chunks)} document excerpt(s). {snippet}"
            ),
        }

    history_block = _format_history_block(history)
    history_prefix = f"{history_block}\n\n" if history_block else ""
    chunks_context = _format_chunks_context(chunks)

    fmt_rule = _OUTPUT_FORMAT_RULES.get((output_format or "").strip().lower(), "")

    if not target_sql_uri and not target_doc_uri and not chunks:
        route = "LLM"
        llm_input = f"{history_prefix}Question: {question}" if history_prefix else question
        masked_input, pii_map = _mask_pii_if_available(llm_input)
        system_prompt = (
            "You are QueryBridge AI, an accurate and thorough executive data assistant. "
            "No database or documents are connected in this session yet; answer clearly using "
            "any conversation history provided.\n" + _STYLE_GUIDE + fmt_rule
        )
    elif not target_sql_uri and not target_doc_uri and chunks:
        route = "VECTOR"
        llm_input = (
            f"{history_prefix}Attached Document Context:\n{chunks_context}\n\n"
            f"Question: {question}"
        )
        masked_input, pii_map = _mask_pii_if_available(llm_input)
        system_prompt = (
            "You are QueryBridge AI. Answer strictly from the provided Attached Document Context "
            "and Statistical Profiles (plus Recent Conversation History for follow-ups).\n"
            + _STYLE_GUIDE + fmt_rule
        )
    else:
        sql_context = _format_sql_rows_context(rows)
        llm_input = (
            f"{history_prefix}Database Query Results:\n{sql_context}\n\n"
            f"Document Context:\n{chunks_context}\n\n"
            f"Question: {question}"
        )
        masked_input, pii_map = _mask_pii_if_available(llm_input)
        system_prompt = (
            "You are QueryBridge AI. Answer strictly from the provided Database Query Results "
            "and Document Context (plus Recent Conversation History for follow-ups).\n"
            + _STYLE_GUIDE + fmt_rule
        )

    return {
        "llm": llm,
        "route": route,
        "sql_used": sql_used,
        "citations": citations,
        "rows": rows,
        "chunks": chunks,
        "tokens_used": total_tokens,
        "system_prompt": system_prompt,
        "masked_input": masked_input,
        "pii_map": pii_map,
    }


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
    history: list[dict[str, Any]] | None = None,
    output_format: str | None = None,
) -> dict[str, Any]:
    """Orchestrate SQL, VECTOR, HYBRID, and direct LLM multi-turn question answering."""
    prep = _prepare_answer_execution(
        question=question,
        db_uri=db_uri,
        live_db_uri=live_db_uri,
        llm_provider=llm_provider,
        api_key=api_key,
        category=category,
        doc_year=doc_year,
        llm_model=llm_model,
        session_chunks=session_chunks,
        history=history,
        output_format=output_format,
    )

    llm = prep["llm"]
    if llm is None:
        return {
            "answer": prep["fallback_answer"],
            "route": prep["route"],
            "sql_used": prep["sql_used"],
            "citations": prep["citations"],
            "rows": prep["rows"],
            "chunks": prep["chunks"],
            "tokens_used": prep["tokens_used"],
        }

    llm_out = llm.generate(prep["system_prompt"], prep["masked_input"])
    total_tokens = int(prep["tokens_used"]) + int(llm_out.get("tokens_used", 0))
    final_answer = _unmask_pii_if_available(llm_out.get("text", ""), prep["pii_map"])

    return {
        "answer": final_answer,
        "route": prep["route"],
        "sql_used": prep["sql_used"],
        "citations": prep["citations"],
        "rows": prep["rows"],
        "chunks": prep["chunks"],
        "tokens_used": total_tokens,
    }


def stream_answer_question(
    question: str,
    db_uri: str,
    live_db_uri: str | None = None,
    llm_provider: str = "gemini",
    api_key: str | None = None,
    category: str | None = None,
    doc_year: int | None = None,
    llm_model: str | None = None,
    session_chunks: list[dict[str, Any]] | None = None,
    history: list[dict[str, Any]] | None = None,
    output_format: str | None = None,
) -> Iterator[dict[str, Any]]:
    """Yield streaming meta, token deltas (with buffered PII unmasking), and final metadata."""
    prep = _prepare_answer_execution(
        question=question,
        db_uri=db_uri,
        live_db_uri=live_db_uri,
        llm_provider=llm_provider,
        api_key=api_key,
        category=category,
        doc_year=doc_year,
        llm_model=llm_model,
        session_chunks=session_chunks,
        history=history,
        output_format=output_format,
    )

    yield {
        "type": "meta",
        "route": prep["route"],
        "sql_used": prep["sql_used"],
        "citations": prep["citations"],
        "rows": prep["rows"],
        "chunks": prep["chunks"],
    }

    llm = prep["llm"]
    if llm is None:
        yield {"type": "delta", "text": prep["fallback_answer"]}
        yield {
            "type": "done",
            "answer": prep["fallback_answer"],
            "tokens_used": prep["tokens_used"],
        }
        return

    pii_map: dict[str, str] = prep["pii_map"]
    total_tokens = int(prep["tokens_used"])
    stream_fn = getattr(llm, "generate_stream", None)

    if callable(stream_fn):
        buf = ""
        full_parts: list[str] = []
        for event in stream_fn(prep["system_prompt"], prep["masked_input"]):
            if isinstance(event, dict):
                if "tokens_used" in event:
                    total_tokens += int(event.get("tokens_used") or 0)
                delta = str(event.get("text") or "")
            else:
                delta = str(event or "")
            if not delta:
                continue

            if not pii_map:
                full_parts.append(delta)
                yield {"type": "delta", "text": delta}
                continue

            buf += delta
            # Hold only a partial "[PII_..." prefix at the tail so tokens are unmasked cleanly.
            last_open = buf.rfind("[")
            if last_open != -1 and "]" not in buf[last_open:] and len(buf) - last_open <= 16:
                flush_seg = buf[:last_open]
                buf = buf[last_open:]
            else:
                flush_seg = buf
                buf = ""
            if flush_seg:
                unmasked = _unmask_pii_if_available(flush_seg, pii_map)
                full_parts.append(unmasked)
                yield {"type": "delta", "text": unmasked}

        if buf:
            unmasked = _unmask_pii_if_available(buf, pii_map)
            full_parts.append(unmasked)
            yield {"type": "delta", "text": unmasked}

        yield {
            "type": "done",
            "answer": "".join(full_parts).strip(),
            "tokens_used": total_tokens,
        }
        return

    llm_out = llm.generate(prep["system_prompt"], prep["masked_input"])
    total_tokens += int(llm_out.get("tokens_used", 0))
    final_answer = _unmask_pii_if_available(llm_out.get("text", ""), pii_map)
    yield {"type": "delta", "text": final_answer}
    yield {
        "type": "done",
        "answer": final_answer,
        "tokens_used": total_tokens,
    }
