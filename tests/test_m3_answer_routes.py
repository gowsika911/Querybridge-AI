from unittest.mock import MagicMock, patch

from backend.ai.answer_engine import answer_question


FAKE_SCHEMA = [
    {
        "table_name": "students",
        "columns": [
            {"name": "name", "type": "text"},
            {"name": "marks", "type": "integer"},
        ],
    }
]

FAKE_CHUNK = {
    "filename": "student_policy.pdf",
    "page_number": 2,
    "content": "Students must maintain the required attendance.",
}


def create_fake_llm():
    llm = MagicMock()
    llm.generate.return_value = {
        "text": "Here is the requested information.",
        "tokens_used": 3,
    }
    return llm


@patch("backend.ai.answer_engine.discover_schema")
@patch("backend.ai.answer_engine.list_documents")
@patch("backend.ai.answer_engine.choose_route")
@patch("backend.ai.answer_engine.build_llm_client")
@patch("backend.ai.answer_engine.prune_tables")
@patch("backend.ai.answer_engine.run_text_to_sql")
def test_answer_engine_sql_route(
    mock_sql,
    mock_prune,
    mock_llm_builder,
    mock_route,
    mock_documents,
    mock_schema,
):
    fake_llm = create_fake_llm()

    mock_schema.return_value = FAKE_SCHEMA
    mock_documents.return_value = []
    mock_route.return_value = "SQL"
    mock_llm_builder.return_value = fake_llm
    mock_prune.return_value = FAKE_SCHEMA

    mock_sql.return_value = {
        "sql": "SELECT * FROM students;",
        "result": {
            "rows": [{"name": "Arun", "marks": 90}]
        },
        "tokens_used": 5,
    }

    result = answer_question(
        question="Show student records",
        db_uri="fake_database_uri",
        api_key="fake_api_key",
    )

    assert result["route"] == "SQL"
    assert result["sql_used"] == "SELECT * FROM students;"
    assert result["rows"][0]["name"] == "Arun"
    assert result["answer"] == "Here is the requested information."
    assert result["tokens_used"] == 8

    mock_sql.assert_called_once()
    fake_llm.generate.assert_called_once()


@patch("backend.ai.answer_engine.discover_schema")
@patch("backend.ai.answer_engine.list_documents")
@patch("backend.ai.answer_engine.choose_route")
@patch("backend.ai.answer_engine.build_llm_client")
@patch("backend.ai.answer_engine.prune_tables")
@patch("backend.ai.answer_engine.run_text_to_sql")
@patch("backend.ai.answer_engine.search_documents")
def test_answer_engine_hybrid_route(
    mock_search,
    mock_sql,
    mock_prune,
    mock_llm_builder,
    mock_route,
    mock_documents,
    mock_schema,
):
    fake_llm = create_fake_llm()

    mock_schema.return_value = FAKE_SCHEMA
    mock_documents.return_value = [{"filename": "student_policy.pdf"}]
    mock_route.return_value = "HYBRID"
    mock_llm_builder.return_value = fake_llm
    mock_prune.return_value = FAKE_SCHEMA

    mock_sql.return_value = {
        "sql": "SELECT * FROM students;",
        "result": {
            "rows": [{"name": "Arun", "marks": 90}]
        },
        "tokens_used": 5,
    }

    mock_search.return_value = [FAKE_CHUNK]

    result = answer_question(
        question="Show student marks and attendance policy",
        db_uri="fake_database_uri",
        api_key="fake_api_key",
    )

    assert result["route"] == "HYBRID"
    assert result["sql_used"] == "SELECT * FROM students;"
    assert result["rows"][0]["name"] == "Arun"

    assert len(result["chunks"]) == 1
    assert result["citations"] == [
        {
            "filename": "student_policy.pdf",
            "page_number": 2,
        }
    ]

    assert result["answer"] == "Here is the requested information."
    assert result["tokens_used"] == 8

    mock_sql.assert_called_once()
    mock_search.assert_called_once()
    fake_llm.generate.assert_called_once()