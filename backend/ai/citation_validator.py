"""Validate and deduplicate document citations."""

from __future__ import annotations

import os
from typing import Any


def validate_citations(chunks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Return unique citations with valid filenames and page numbers."""

    citations = []
    seen = set()

    for chunk in chunks:
        if not isinstance(chunk, dict):
            continue

        filename = chunk.get("filename")
        page_number = chunk.get("page_number")

        if not isinstance(filename, str) or not filename.strip():
            continue

        if (
            not isinstance(page_number, int)
            or isinstance(page_number, bool)
            or page_number <= 0
        ):
            continue

        filename = os.path.basename(
            filename.strip().replace("\\", "/")
        )

        if not filename:
            continue

        citation_key = (filename.casefold(), page_number)

        if citation_key in seen:
            continue

        seen.add(citation_key)

        citations.append({
            "filename": filename,
            "page_number": page_number,
        })

    return citations