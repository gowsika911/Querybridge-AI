
"""Zero-disk in-RAM PDF, Excel, and Word exporter."""

from __future__ import annotations

from io import BytesIO
from typing import Any
from xml.sax.saxutils import escape

from docx import Document
from openpyxl import Workbook
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import (
    Paragraph,
    SimpleDocTemplate,
    Spacer,
)


def export_excel_bytes(
    rows: list[dict[str, Any]],
    sheet_name: str = "QueryResults",
) -> bytes:
    """Generate an Excel report entirely in memory."""

    wb = Workbook()
    ws = wb.active
    ws.title = sheet_name[:31] or "QueryResults"

    if rows:
        headers = list(rows[0].keys())
        ws.append(headers)

        for row in rows:
            ws.append([row.get(header) for header in headers])

    buffer = BytesIO()
    wb.save(buffer)

    return buffer.getvalue()


def export_docx_bytes(
    question: str,
    answer: str,
    sql_used: str | None = None,
) -> bytes:
    """Generate a Word report entirely in memory."""

    doc = Document()

    doc.add_heading("QueryBridge AI Report", level=1)
    doc.add_paragraph(f"Question: {question}")
    doc.add_paragraph(answer)

    if sql_used:
        doc.add_heading("SQL Used", level=2)
        doc.add_paragraph(sql_used)

    buffer = BytesIO()
    doc.save(buffer)

    return buffer.getvalue()


def export_pdf_bytes(
    question: str,
    answer: str,
    sql_used: str | None = None,
) -> bytes:
    """Generate a PDF report entirely in memory."""

    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4)
    styles = getSampleStyleSheet()

    story = [
        Paragraph("QueryBridge AI Report", styles["Title"]),
        Spacer(1, 8),
        Paragraph(
            f"<b>Question:</b> {escape(question)}",
            styles["Normal"],
        ),
        Spacer(1, 6),
        Paragraph(
            escape(answer).replace("\n", "<br/>"),
            styles["Normal"],
        ),
    ]

    if sql_used:
        story.extend([
            Spacer(1, 8),
            Paragraph(
                f"<b>SQL:</b> {escape(sql_used)}",
                styles["Code"],
            ),
        ])

    doc.build(story)

    return buffer.getvalue()
