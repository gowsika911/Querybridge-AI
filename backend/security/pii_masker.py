"""Basic pattern-based PII masking for QueryBridge AI."""

from __future__ import annotations

import re


PII_PATTERNS = [
    # Email addresses
    re.compile(
        r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"
    ),

    # Indian PAN numbers
    re.compile(
        r"\b[A-Z]{5}[0-9]{4}[A-Z]\b",
        re.IGNORECASE,
    ),

    # Aadhaar-like 12-digit numbers
    re.compile(
        r"(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)"
    ),

    # Indian mobile numbers (10 digits, optionally with +91)
    re.compile(
        r"(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)"
    ),
]


def mask_text(text: str) -> tuple[str, dict[str, str]]:
    """Replace recognized PII with placeholders."""

    if not isinstance(text, str):
        raise TypeError("Input must be a string.")

    pii_map: dict[str, str] = {}
    value_to_token: dict[str, str] = {}

    def replace_match(match: re.Match[str]) -> str:
        original = match.group(0)

        if original not in value_to_token:
            token = f"[PII_{len(value_to_token) + 1}]"
            value_to_token[original] = token
            pii_map[token] = original

        return value_to_token[original]

    masked_text = text

    for pattern in PII_PATTERNS:
        masked_text = pattern.sub(replace_match, masked_text)

    return masked_text, pii_map


def unmask_text(text: str, pii_map: dict[str, str]) -> str:
    """Restore original values from generated placeholders."""

    if not isinstance(text, str):
        raise TypeError("Input must be a string.")

    if not isinstance(pii_map, dict):
        raise TypeError("PII map must be a dictionary.")

    for token, original in pii_map.items():
        if isinstance(token, str) and isinstance(original, str):
            text = text.replace(token, original)

    return text
