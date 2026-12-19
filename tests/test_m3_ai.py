
"""Member 3 tests: AI router, table pruning, exports and answer engine."""

from io import BytesIO
from unittest.mock import patch

from docx import Document
from openpyxl import load_workbook
from pypdf import PdfReader

from backend.ai.exporter import (
    export_docx_bytes,
    export_excel_bytes,
    export_pdf_bytes,
)
from backend.ai.router import choose_route, prune_tables


def test_router_selects_correct_routes():
    assert choose_route("Show total orders revenue", True, False) == "SQL"
    assert choose_route("Explain the board policy PDF", False, True) == "VECTOR"
    assert (
        choose_route(
            "Compare orders revenue with board policy PDF",
            True,
            True,
        )
        == "HYBRID"
    )
def test_router_handles_natural_language_questions():
    tests = [
        ("How many students are enrolled?", "SQL"),
        ("Find the highest student marks", "SQL"),
        ("What is the attendance percentage?", "SQL"),
        ("Explain the attendance policy", "VECTOR"),
        (
            "Compare student records with admission policy",
            "HYBRID",
        ),
        ("Show total orders revenue", "SQL"),
        ("Explain the board policy PDF", "VECTOR"),
    ]

    for question, expected in tests:
        assert choose_route(question, True, True) == expected

def test_pruner_returns_top_five_tables():
    schemas = [
        {
            "table_name": f"table_{i}",
            "columns": [{"name": "id", "type": "integer"}],
        }
        for i in range(10)
    ]

    schemas.append({
        "table_name": "orders",
        "columns": [{"name": "revenue", "type": "numeric"}],
    })

    with (
        patch(
            "backend.ai.router.embed_query",
            return_value=[1.0, 0.0],
        ),
        patch(
            "backend.ai.router.embed_texts",
            return_value=[[0.0, 1.0]] * 10 + [[1.0, 0.0]],
        ),
    ):
        result = prune_tables(
            "Show orders revenue",
            schemas,
            top_n=5,
        )

    assert len(result) == 5
    assert any(table["table_name"] == "orders" for table in result)


def test_pdf_export():
    pdf = export_pdf_bytes(
        "Student marks",
        "Two records found.",
    )

    assert len(PdfReader(BytesIO(pdf)).pages) == 1


def test_excel_export():
    rows = [
        {"name": "Arun", "marks": 90},
        {"name": "Priya", "marks": 95},
    ]

    excel = export_excel_bytes(rows)
    workbook = load_workbook(BytesIO(excel))

    assert workbook.active.max_row == 3
    assert workbook.active["A1"].value == "name"


def test_word_export():
    word = export_docx_bytes(
        "Student marks",
        "Two records found.",
        "SELECT * FROM students",
    )

    document = Document(BytesIO(word))

    assert len(document.paragraphs) >= 3
    assert "Student marks" in document.paragraphs[1].text


def test_answer_engine_vector_integration():
    from backend.ai.answer_engine import answer_question
    fake_chunks = [
        {
            "filename": "college_policy.pdf",
            "page_number": 1,
            "content": "College attendance policy.",
        }
    ]

    with (
        patch(
            "backend.ai.answer_engine.discover_schema",
            return_value=[],
        ),
        patch(
            "backend.ai.answer_engine.list_documents",
            return_value=[{"filename": "college_policy.pdf"}],
        ),
        patch(
            "backend.ai.answer_engine.search_documents",
            return_value=fake_chunks,
        ),
    ):
        result = answer_question(
            question="Explain college policy",
            db_uri="fake_database_uri",
            api_key=None,
        )

    assert result["route"] == "VECTOR"
    assert result["citations"][0]["filename"] == "college_policy.pdf"
    assert "answer" in result
    assert "tokens_used" in result
    assert "sql_used" in result


def test_answer_engine_masks_pii_before_llm_and_restores_answer():
    from backend.ai.answer_engine import answer_question

    fake_chunks = [
        {
            "filename": "student_records.pdf",
            "page_number": 1,
            "content": (
                "Student email: document@example.com, "
                "Phone: 9876543210"
            ),
        }
    ]

    class FakeLLM:
        received_prompt = ""

        def generate(self, system_prompt, user_prompt):
            self.received_prompt = user_prompt
            return {
                "text": (
                    "Found [PII_1], [PII_2], "
                    "[PII_3] and [PII_4]."
                ),
                "tokens_used": 10,
            }

    fake_llm = FakeLLM()

    with (
        patch(
            "backend.ai.answer_engine.discover_schema",
            return_value=[],
        ),
        patch(
            "backend.ai.answer_engine.list_documents",
            return_value=[{"filename": "student_records.pdf"}],
        ),
        patch(
            "backend.ai.answer_engine.search_documents",
            return_value=fake_chunks,
        ),
        patch(
            "backend.ai.answer_engine.build_llm_client",
            return_value=fake_llm,
        ),
    ):
        result = answer_question(
            question=(
                "Find contact for query@example.org "
                "with phone 9123456789"
            ),
            db_uri="fake_database_uri",
            api_key="fake_api_key",
        )

    assert "document@example.com" not in fake_llm.received_prompt
    assert "9876543210" not in fake_llm.received_prompt
    assert "query@example.org" not in fake_llm.received_prompt
    assert "9123456789" not in fake_llm.received_prompt

    assert "[PII_1]" in fake_llm.received_prompt
    assert "[PII_2]" in fake_llm.received_prompt
    assert "[PII_3]" in fake_llm.received_prompt
    assert "[PII_4]" in fake_llm.received_prompt

    assert "document@example.com" in result["answer"]
    assert "query@example.org" in result["answer"]
    assert "9876543210" in result["answer"]
    assert "9123456789" in result["answer"]


def test_answer_engine_masks_pii_before_sql_generation():
    from backend.ai.answer_engine import answer_question

    schemas = [
        {
            "table_name": "students",
            "columns": [
                {"name": "name", "type": "text"},
            ],
        }
    ]

    with (
        patch(
            "backend.ai.answer_engine.discover_schema",
            return_value=schemas,
        ),
        patch(
            "backend.ai.answer_engine.list_documents",
            return_value=[],
        ),
        patch(
            "backend.ai.answer_engine.prune_tables",
            return_value=schemas,
        ),
        patch(
            "backend.ai.answer_engine.build_llm_client",
            return_value=type("FakeLLM", (), {"generate": lambda self, system_prompt, user_prompt: {"text": "Student information processed.", "tokens_used": 5}})(),
        ),
        patch(
            "backend.ai.answer_engine.run_text_to_sql",
            return_value={
                "sql": "SELECT name FROM students;",
                "result": {"rows": [{"name": "Arun"}]},
                "tokens_used": 5,
            },
        ) as mock_sql,
    ):
        answer_question(
            question=(
                "Find student with email student@gmail.com "
                "and phone 9876543210"
            ),
            db_uri="fake_database_uri",
            api_key="fake_api_key",
        )

    # The SQL Agent must receive only the masked question.
    masked_question = mock_sql.call_args.args[0]

    assert "student@gmail.com" not in masked_question
    assert "9876543210" not in masked_question
    assert "[PII_1]" in masked_question
    assert "[PII_2]" in masked_question
