
from unittest.mock import MagicMock, patch

import pytest

from backend.ai.sql_agent import (
    _validate_sql_safe,
    run_text_to_sql,
)


def test_valid_select_query():
    result = _validate_sql_safe("SELECT * FROM students")
    assert result == "SELECT * FROM students;"


@pytest.mark.parametrize(
    "query",
    [
        "DELETE FROM students",
        "DROP TABLE students",
        "UPDATE students SET marks = 0",
        "INSERT INTO students VALUES (1)",
    ],
)
def test_unsafe_queries_are_rejected(query):
    with pytest.raises(ValueError):
        _validate_sql_safe(query)


def test_text_to_sql_success():
    fake_llm = MagicMock()
    fake_llm.generate.return_value = {
        "text": "SELECT * FROM students",
        "tokens_used": 10,
    }

    fake_result = {
        "rows": [{"name": "Arun"}],
    }

    with patch(
        "backend.ai.sql_agent.execute_readonly_sql",
        return_value=fake_result,
    ) as mock_execute:

        result = run_text_to_sql(
            question="Show students",
            pruned_schemas=[
                {
                    "table_name": "students",
                    "columns": [
                        {"name": "name", "type": "text"}
                    ],
                }
            ],
            db_uri="fake_database_uri",
            llm=fake_llm,
        )

def test_text_to_sql_retry_does_not_expose_database_error():
    fake_llm = MagicMock()
    fake_llm.generate.side_effect = [
        {
            "text": "SELECT * FROM students",
            "tokens_used": 5,
        },
        {
            "text": "SELECT name FROM students",
            "tokens_used": 5,
        },
    ]

    with patch(
        "backend.ai.sql_agent.execute_readonly_sql",
        side_effect=[
            Exception("SECRET_DATABASE_PASSWORD"),
            {"rows": [{"name": "Arun"}]},
        ],
    ):
        result = run_text_to_sql(
            question="Show students",
            pruned_schemas=[
                {
                    "table_name": "students",
                    "columns": [
                        {"name": "name", "type": "text"}
                    ],
                }
            ],
            db_uri="fake_database_uri",
            llm=fake_llm,
        )

    assert result["result"]["rows"][0]["name"] == "Arun"

    retry_prompt = fake_llm.generate.call_args_list[1].args[1]

    assert "SECRET_DATABASE_PASSWORD" not in retry_prompt
    assert "previous query failed" in retry_prompt.lower()


def test_text_to_sql_does_not_return_raw_database_error():
    fake_llm = MagicMock()
    fake_llm.generate.return_value = {
        "text": "SELECT * FROM students",
        "tokens_used": 5,
    }

    with patch(
        "backend.ai.sql_agent.execute_readonly_sql",
        side_effect=Exception("SECRET_DATABASE_PASSWORD"),
    ):
        with pytest.raises(ValueError) as exc_info:
            run_text_to_sql(
                question="Show students",
                pruned_schemas=[
                    {
                        "table_name": "students",
                        "columns": [
                            {"name": "name", "type": "text"}
                        ],
                    }
                ],
                db_uri="fake_database_uri",
                llm=fake_llm,
            )

    assert "SECRET_DATABASE_PASSWORD" not in str(exc_info.value)
