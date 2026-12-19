
"""AST-based read-only SQL validation for QueryBridge AI."""

from __future__ import annotations

import re

import sqlglot
from sqlglot import exp


FORBIDDEN_EXPRESSIONS = (
    exp.Insert,
    exp.Update,
    exp.Delete,
    exp.Drop,
    exp.Create,
    exp.Alter,
    exp.TruncateTable,
    exp.Command,
)

FORBIDDEN_FUNCTIONS = {
    "PG_SLEEP",
    "PG_READ_FILE",
    "PG_READ_BINARY_FILE",
    "PG_LS_DIR",
    "LO_IMPORT",
    "LO_EXPORT",
    "DBLINK",
    "DBLINK_EXEC",
    "SET_CONFIG",
}


def validate_sql(sql: str) -> str:
    """Allow exactly one safe, read-only SELECT statement."""

    if not isinstance(sql, str) or not sql.strip():
        raise ValueError("SQL query cannot be empty.")

    try:
        statements = sqlglot.parse(sql, read="postgres")
    except Exception as exc:
        raise ValueError("Invalid SQL syntax.") from exc

    statements = [
        statement
        for statement in statements
        if statement is not None
    ]

    if len(statements) != 1:
        raise ValueError("Only one SQL statement is allowed.")

    tree = statements[0]

    if not isinstance(tree, exp.Select):
        raise ValueError("Only SELECT queries are allowed.")

    # Allow only named PII parameters such as :pii_1.
    # SQLGlot stores the parameter name without the colon.
    for node in tree.find_all(exp.Placeholder):
        placeholder_name = node.name

        if not re.fullmatch(r"pii_[1-9]\d*", placeholder_name):
            raise ValueError(
                "Unauthorized SQL parameter placeholder."
            )

    for node in tree.walk():

        if isinstance(node, FORBIDDEN_EXPRESSIONS):
            raise ValueError(
                "Unsafe SQL operation detected."
            )

        if isinstance(node, exp.Into):
            raise ValueError(
                "SELECT INTO is not allowed."
            )

        if isinstance(node, exp.Table):
            table_name = node.name.lower()

            if table_name.startswith("qb_"):
                raise ValueError(
                    "Access to system tables is not allowed."
                )

        # SQLGlot represents unknown functions like pg_sleep
        # as exp.Anonymous, so inspect node.name for those.
        if isinstance(node, exp.Func):

            if isinstance(node, exp.Anonymous):
                function_name = node.name.upper()
            else:
                function_name = node.sql_name().upper()

            if function_name in FORBIDDEN_FUNCTIONS:
                raise ValueError(
                    "Unsafe SQL function detected."
                )

    return tree.sql(dialect="postgres") + ";"
