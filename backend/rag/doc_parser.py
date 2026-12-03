"""In-memory PDF (PyMuPDF + RapidOCR fallback), Word (.docx), and image OCR extraction."""

from __future__ import annotations

import io
import os
import re
import threading

import docx
import pymupdf
from docx.oxml.table import CT_Tbl
from docx.oxml.text.paragraph import CT_P
from docx.table import Table
from docx.text.paragraph import Paragraph
from rapidocr_onnxruntime import RapidOCR

_OCR_LOCK = threading.Lock()
_OCR_ENGINE: RapidOCR | None = None

IMAGE_EXTENSIONS = frozenset({".jpg", ".jpeg", ".png"})


def get_ocr_engine() -> RapidOCR:
    """Return a singleton RapidOCR ONNX engine loaded lazily on CPU."""
    global _OCR_ENGINE
    if _OCR_ENGINE is None:
        with _OCR_LOCK:
            if _OCR_ENGINE is None:
                _OCR_ENGINE = RapidOCR()
    return _OCR_ENGINE


def _normalize_text(raw: str) -> str:
    """Collapse excessive blank lines and trailing spaces while preserving paragraphs."""
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in raw.splitlines()]
    text = "\n".join(lines)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def _ocr_image_bytes(image_bytes: bytes) -> str:
    """Run local ONNX OCR on raw image bytes (PNG/JPG) entirely in RAM."""
    if not image_bytes:
        return ""
    ocr = get_ocr_engine()
    result, _ = ocr(image_bytes)
    if not result:
        return ""
    lines = [str(item[1]).strip() for item in result if len(item) >= 2 and str(item[1]).strip()]
    return _normalize_text("\n".join(lines))


def parse_pdf(file_bytes: bytes, ocr_char_threshold: int = 20) -> list[dict]:
    """Extract per-page text from PDF bytes, falling back to local OCR on image/scanned pages."""
    if not file_bytes:
        raise ValueError("Uploaded PDF file is empty.")

    pages: list[dict] = []
    doc = pymupdf.open(stream=file_bytes, filetype="pdf")
    try:
        for idx in range(len(doc)):
            page = doc.load_page(idx)
            cleaned = _normalize_text(page.get_text("text"))
            ocr_used = False

            # Mobile-photo or scanned PDF pages have little/no embedded text layer.
            if len(cleaned) < ocr_char_threshold:
                pix = page.get_pixmap(dpi=200)
                ocr_text = _ocr_image_bytes(pix.tobytes("png"))
                if len(ocr_text) > len(cleaned):
                    cleaned = ocr_text
                    ocr_used = True

            if cleaned:
                pages.append({"page": idx + 1, "text": cleaned, "ocr_used": ocr_used})
    finally:
        doc.close()

    if not pages:
        raise ValueError("PDF contains no extractable text or recognizable OCR text.")
    return pages


def parse_image(file_bytes: bytes) -> list[dict]:
    """Extract text from an uploaded mobile photo (.jpg/.jpeg/.png) via local OCR."""
    if not file_bytes:
        raise ValueError("Uploaded image file is empty.")
    text = _ocr_image_bytes(file_bytes)
    if not text:
        raise ValueError("No readable text detected in the uploaded image.")
    return [{"page": 1, "text": text, "ocr_used": True}]


def parse_docx(file_bytes: bytes, words_per_section: int = 500) -> list[dict]:
    """Extract paragraphs and tables in document order from Word (.docx) bytes."""
    if not file_bytes:
        raise ValueError("Uploaded Word (.docx) file is empty.")

    document = docx.Document(io.BytesIO(file_bytes))
    blocks: list[str] = []

    for child in document.element.body.iterchildren():
        if isinstance(child, CT_P):
            para = Paragraph(child, document)
            txt = para.text.strip()
            if txt:
                blocks.append(txt)
        elif isinstance(child, CT_Tbl):
            table = Table(child, document)
            row_lines: list[str] = []
            for row in table.rows:
                cells = [cell.text.strip().replace("\n", " ") for cell in row.cells]
                if any(cells):
                    row_lines.append(" | ".join(cells))
            if row_lines:
                blocks.append("\n".join(row_lines))

    if not blocks:
        raise ValueError("Word document contains no extractable text or tables.")

    sections: list[dict] = []
    current_blocks: list[str] = []
    current_words = 0

    for block in blocks:
        w_count = len(block.split())
        if current_blocks and current_words + w_count > words_per_section:
            sections.append(
                {
                    "page": len(sections) + 1,
                    "text": _normalize_text("\n\n".join(current_blocks)),
                    "ocr_used": False,
                }
            )
            current_blocks = [block]
            current_words = w_count
        else:
            current_blocks.append(block)
            current_words += w_count

    if current_blocks:
        sections.append(
            {
                "page": len(sections) + 1,
                "text": _normalize_text("\n\n".join(current_blocks)),
                "ocr_used": False,
            }
        )

    return sections


def parse_document(filename: str, file_bytes: bytes) -> list[dict]:
    """Parse .pdf, .docx, or .jpg/.jpeg/.png bytes into structured [{page, text, ocr_used}] blocks."""
    ext = os.path.splitext(filename)[1].lower()
    if ext == ".pdf":
        return parse_pdf(file_bytes)
    if ext == ".docx":
        return parse_docx(file_bytes)
    if ext in IMAGE_EXTENSIONS:
        return parse_image(file_bytes)
    raise ValueError(
        f"Unsupported document extension '{ext}'. Expected .pdf, .docx, .jpg, .jpeg, or .png."
    )
