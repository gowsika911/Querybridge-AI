
"""Automated security tests for QueryBridge AI SQL validator."""

import pytest

from backend.security.sql_validator import validate_sql


def test_safe_select():
    result = validate_sql("SELECT name FROM students LIMIT 10")
    assert result.endswith(";")


def test_safe_with_query():
    result = validate_sql(
        "WITH s AS (SELECT name FROM students) SELECT * FROM s"
    )
    assert result.endswith(";")


@pytest.mark.parametrize(
    "sql",
    [
        "DELETE FROM students",
        "UPDATE students SET name = 'Test'",
        "DROP TABLE students",
        "INSERT INTO students VALUES (1)",
        "ALTER TABLE students ADD COLUMN age INT",
        "TRUNCATE TABLE students",
    ],
)
def test_rejects_modifying_statements(sql):
    with pytest.raises(ValueError):
        validate_sql(sql)


def test_rejects_modifying_cte():
    sql = (
        "WITH d AS (DELETE FROM students RETURNING *) "
        "SELECT * FROM d"
    )

    with pytest.raises(ValueError):
        validate_sql(sql)


def test_rejects_multiple_statements():
    with pytest.raises(ValueError):
        validate_sql("SELECT 1; SELECT 2")


def test_rejects_select_into():
    with pytest.raises(ValueError):
        validate_sql("SELECT * INTO new_table FROM students")


def test_rejects_system_tables():
    with pytest.raises(ValueError):
        validate_sql("SELECT * FROM qb_users")


def test_rejects_dangerous_function():
    with pytest.raises(ValueError):
        validate_sql("SELECT pg_sleep(5)")


def test_rejects_empty_query():
    with pytest.raises(ValueError):
        validate_sql("")


def test_rejects_invalid_sql():
    with pytest.raises(ValueError):
        validate_sql("SELECT FROM WHERE")
