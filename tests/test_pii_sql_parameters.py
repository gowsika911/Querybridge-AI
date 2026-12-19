from unittest.mock import MagicMock, patch

import pytest

from backend.ai.sql_agent import run_text_to_sql


SCHEMA = [
    {
        "table_name": "students",
        "columns": [
            {"name": "email", "type": "text"},
            {"name": "name", "type": "text"},
        ],
    }
]


def test_pii_is_passed_as_database_parameter_not_to_llm():
    fake_llm = MagicMock()
    fake_llm.generate.return_value = {
        "text": "SELECT * FROM students WHERE email = :pii_1",
        "tokens_used": 5,
    }

    original_email = "student@example.com"

    with patch(
        "backend.ai.sql_agent.execute_readonly_sql",
        return_value={"rows": [{"name": "Arun"}]},
    ) as mock_execute:

        result = run_text_to_sql(
            question="Find student with email [PII_1]",
            pruned_schemas=SCHEMA,
            db_uri="fake_database_uri",
            llm=fake_llm,
            pii_map={"[PII_1]": original_email},
        )

    llm_prompt = fake_llm.generate.call_args.args[1]

    assert "[PII_1]" in llm_prompt
    assert original_email not in llm_prompt

    mock_execute.assert_called_once_with(
        "fake_database_uri",
        result["sql"],
        params={"pii_1": original_email},
    )


def test_unknown_pii_parameter_is_rejected():
    fake_llm = MagicMock()
    fake_llm.generate.return_value = {
        "text": "SELECT * FROM students WHERE email = :pii_2",
        "tokens_used": 5,
    }

    with patch(
        "backend.ai.sql_agent.execute_readonly_sql"
    ) as mock_execute:

        with pytest.raises(ValueError):
            run_text_to_sql(
                question="Find student [PII_1]",
                pruned_schemas=SCHEMA,
                db_uri="fake_database_uri",
                llm=fake_llm,
                pii_map={"[PII_1]": "student@example.com"},
            )

    mock_execute.assert_not_called()


def test_pii_parameter_without_mapping_is_rejected():
    fake_llm = MagicMock()
    fake_llm.generate.return_value = {
        "text": "SELECT * FROM students WHERE email = :pii_1",
        "tokens_used": 5,
    }

    with patch(
        "backend.ai.sql_agent.execute_readonly_sql"
    ) as mock_execute:

        with pytest.raises(ValueError):
            run_text_to_sql(
                question="Find student",
                pruned_schemas=SCHEMA,
                db_uri="fake_database_uri",
                llm=fake_llm,
            )

    mock_execute.assert_not_called()
