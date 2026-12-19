import re


class PIIMasker:

    PATTERNS = {
        "email": r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b",
        "phone": r"(?<!\d)(?:\+91[\s-]?)?[6-9]\d{9}(?!\d)",
        "aadhaar": r"\b\d{4}\s?\d{4}\s?\d{4}\b",
        "pan": r"\b[A-Z]{5}\d{4}[A-Z]\b",
    }

    def mask(self, text: str) -> str:
        if not isinstance(text, str):
            return text

        masked_text = text

        for data_type, pattern in self.PATTERNS.items():
            masked_text = re.sub(
                pattern,
                lambda match: f"[{data_type.upper()}_MASKED]",
                masked_text,
                flags=re.IGNORECASE
            )

        return masked_text


pii_masker = PIIMasker()