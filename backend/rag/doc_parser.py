"""In-memory PDF (PyMuPDF + table extraction + RapidOCR fallback), Word (.docx), PowerPoint (.pptx), and image OCR extraction."""

from __future__ import annotations

import io
import os
import re
import threading
from typing import Any
import xml.etree.ElementTree as ET
import zipfile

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


def _rows_to_markdown_table(rows: list[list[Any]]) -> str:
    """Format a 2D table matrix into a clean Markdown pipe table."""
    cleaned_rows: list[list[str]] = []
    max_cols = 0
    for row in rows:
        cells = [re.sub(r"\s+", " ", str(cell or "")).strip().replace("|", "\\|") for cell in row]
        if any(cells):
            cleaned_rows.append(cells)
            max_cols = max(max_cols, len(cells))
    if not cleaned_rows or max_cols == 0:
        return ""
    padded = [r + [""] * (max_cols - len(r)) for r in cleaned_rows]
    header = padded[0]
    lines = [
        "| " + " | ".join(header) + " |",
        "| " + " | ".join(["---"] * max_cols) + " |",
    ]
    for r in padded[1:]:
        lines.append("| " + " | ".join(r) + " |")
    return "\n".join(lines)


def _extract_pdf_markdown_tables(page: Any) -> list[str]:
    """Detect structured tables on a PDF page via PyMuPDF and format as Markdown tables."""
    tables_md: list[str] = []
    try:
        finder = page.find_tables()
        for tbl in getattr(finder, "tables", None) or []:
            matrix = tbl.extract()
            if matrix and len(matrix) >= 2:
                md = _rows_to_markdown_table(matrix)
                if md:
                    tables_md.append(md)
    except Exception:
        return []
    return tables_md


def parse_pdf(file_bytes: bytes, ocr_char_threshold: int = 20) -> list[dict]:
    """Extract per-page text + Markdown tables from PDF bytes, falling back to OCR on scanned pages."""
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

            tables_md = [] if ocr_used else _extract_pdf_markdown_tables(page)
            if tables_md:
                table_section = "\n\n".join(
                    f"[Structured Table {t_idx}]\n{md}" for t_idx, md in enumerate(tables_md, start=1)
                )
                cleaned = f"{cleaned}\n\n{table_section}".strip() if cleaned else table_section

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


def parse_pptx(file_bytes: bytes) -> list[dict]:
    """Extract per-slide text and Markdown tables from PowerPoint (.pptx) bytes in RAM."""
    if not file_bytes:
        raise ValueError("Uploaded PowerPoint (.pptx) file is empty.")

    ns_a = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    slides_out: list[dict] = []

    try:
        zf = zipfile.ZipFile(io.BytesIO(file_bytes))
    except zipfile.BadZipFile as exc:
        raise ValueError("Invalid PowerPoint (.pptx) archive.") from exc

    with zf:
        slide_names = [
            n for n in zf.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)
        ]
        slide_names.sort(key=lambda n: int(re.search(r"slide(\d+)\.xml", n).group(1)))

        for idx, sname in enumerate(slide_names, start=1):
            root = ET.fromstring(zf.read(sname))
            table_p_ids = {
                id(p)
                for tbl in root.iter(f"{ns_a}tbl")
                for p in tbl.iter(f"{ns_a}p")
            }
            parts: list[str] = []

            for elem in root.iter():
                if elem.tag == f"{ns_a}tbl":
                    matrix: list[list[str]] = []
                    for tr in elem.findall(f"./{ns_a}tr"):
                        row_cells = []
                        for tc in tr.findall(f"./{ns_a}tc"):
                            texts = [t.text or "" for t in tc.iter(f"{ns_a}t")]
                            row_cells.append(" ".join("".join(texts).split()))
                        matrix.append(row_cells)
                    md_tbl = _rows_to_markdown_table(matrix)
                    if md_tbl:
                        parts.append(md_tbl)
                elif elem.tag == f"{ns_a}p" and id(elem) not in table_p_ids:
                    texts = [t.text or "" for t in elem.iter(f"{ns_a}t")]
                    para = " ".join("".join(texts).split())
                    if para:
                        parts.append(para)

            slide_text = _normalize_text("\n\n".join(parts))
            if slide_text:
                slides_out.append({"page": idx, "text": slide_text, "ocr_used": False})

    if not slides_out:
        raise ValueError("PowerPoint presentation contains no extractable slide text or tables.")
    return slides_out


def parse_document(filename: str, file_bytes: bytes) -> list[dict]:
    """Parse .pdf, .docx, .pptx, or .jpg/.jpeg/.png bytes into structured [{page, text, ocr_used}] blocks."""
    ext = os.path.splitext(filename)[1].lower()
    if ext == ".pdf":
        return parse_pdf(file_bytes)
    if ext == ".docx":
        return parse_docx(file_bytes)
    if ext == ".pptx":
        return parse_pptx(file_bytes)
    if ext in IMAGE_EXTENSIONS:
        return parse_image(file_bytes)
    raise ValueError(
        f"Unsupported document extension '{ext}'. Expected .pdf, .docx, .pptx, .jpg, .jpeg, or .png."
    )
