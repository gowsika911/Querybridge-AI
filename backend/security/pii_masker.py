"""PII masking utilities combining M3 placeholder reversible masking and M4 redaction."""

from __future__ import annotations

import re
from typing import Any


PII_PATTERNS = [
    # Email addresses
    re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
    # Indian PAN numbers
    re.compile(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b", re.IGNORECASE),
    # Aadhaar-like 12-digit numbers
    re.compile(r"(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)"),
    # Indian mobile numbers (10 digits, optionally with +91)
    re.compile(r"(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)"),
]


def mask_text(text: str) -> tuple[str, dict[str, str]]:
    """Replace recognized PII with reversible session-only tokens."""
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


class PIIMasker:
    """Irreversible category-tagged PII masker for logs and sanitized outputs."""

    PATTERNS = {
        "email": r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b",
        "phone": r"(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)",
        "aadhaar": r"\b\d{4}\s?\d{4}\s?\d{4}\b",
        "pan": r"\b[A-Z]{5}\d{4}[A-Z]\b",
    }

    def mask(self, text: Any) -> Any:
        if not isinstance(text, str):
            return text

        masked_text = text
        for data_type, pattern in self.PATTERNS.items():
            masked_text = re.sub(
                pattern,
                lambda match, dt=data_type: f"[{dt.upper()}_MASKED]",
                masked_text,
                flags=re.IGNORECASE,
            )
        return masked_text


pii_masker = PIIMasker()
