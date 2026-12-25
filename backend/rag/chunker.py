"""Sentence-aware 400-word text chunker with 50-word overlap."""

from __future__ import annotations

import os
import re


def _split_into_sentences(text: str) -> list[str]:
    """Split text into sentences/lines without cutting mid-sentence."""
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]
    sentences: list[str] = []
    for para in paragraphs:
        parts = re.split(r"(?<=[.!?])\s+|\n", para)
        for part in parts:
            cleaned = part.strip()
            if cleaned:
                sentences.append(cleaned)
    return sentences


def _split_oversized_sentence(sentence: str, max_words: int) -> list[str]:
    """Fallback split only when a single sentence/table block exceeds max_words."""
    words = sentence.split()
    if len(words) <= max_words:
        return [sentence]
    return [
        " ".join(words[i : i + max_words])
        for i in range(0, len(words), max_words)
    ]


def _extract_table_header(lines: list[str]) -> list[str] | None:
    """Return the active 2-line Markdown table header if lines end inside a table."""
    for i in range(len(lines) - 1):
        head = lines[i].strip()
        sep = lines[i + 1].strip()
        if (
            head.startswith("|")
            and head.endswith("|")
            and sep.startswith("|")
            and "---" in sep
        ):
            # Walk forward; if any non-table line appears after it, table ended.
            active = True
            for tail in lines[i + 2 :]:
                t = tail.strip()
                if t and not (t.startswith("|") and t.endswith("|")):
                    active = False
            if active:
                return [head, sep]
    return None


def chunk_pages(
    pages: list[dict],
    filename: str,
    chunk_words: int = 400,
    overlap_words: int = 50,
) -> list[dict]:
    """Split extracted [{page, text}] pages into ~400-word line-preserving chunks with overlap."""
    if chunk_words <= 0:
        raise ValueError("chunk_words must be positive.")
    if overlap_words < 0 or overlap_words >= chunk_words:
        raise ValueError("overlap_words must be >= 0 and < chunk_words.")

    clean_filename = os.path.basename(filename)
    chunks: list[dict] = []
    chunk_index = 0

    for page_obj in pages:
        page_number = int(page_obj.get("page", 1))
        text = (page_obj.get("text") or "").strip()
        if not text:
            continue

        raw_sentences = _split_into_sentences(text)
        sentences: list[str] = []
        for s in raw_sentences:
            sentences.extend(_split_oversized_sentence(s, chunk_words))

        current_sents: list[str] = []
        current_word_count = 0

        for sent in sentences:
            sent_words = len(sent.split())
            if current_sents and current_word_count + sent_words > chunk_words:
                chunks.append(
                    {
                        "filename": clean_filename,
                        "page_number": page_number,
                        "chunk_index": chunk_index,
                        "content": "\n".join(current_sents),
                    }
                )
                chunk_index += 1

                active_header = _extract_table_header(current_sents)
                overlap_sents: list[str] = []
                overlap_count = 0
                for prev_sent in reversed(current_sents):
                    pw = len(prev_sent.split())
                    if overlap_sents and overlap_count + pw > overlap_words:
                        break
                    if pw > overlap_words and not overlap_sents:
                        break
                    overlap_sents.insert(0, prev_sent)
                    overlap_count += pw

                # Preserve Markdown table header if next line continues a pipe table.
                if (
                    active_header
                    and sent.strip().startswith("|")
                    and not any("---" in ln for ln in overlap_sents)
                ):
                    current_sents = active_header + [
                        s for s in overlap_sents if s not in active_header
                    ] + [sent]
                else:
                    current_sents = overlap_sents + [sent]
                current_word_count = sum(len(s.split()) for s in current_sents)
            else:
                current_sents.append(sent)
                current_word_count += sent_words

        if current_sents:
            chunks.append(
                {
                    "filename": clean_filename,
                    "page_number": page_number,
                    "chunk_index": chunk_index,
                    "content": "\n".join(current_sents),
                }
            )
            chunk_index += 1

    return chunks
