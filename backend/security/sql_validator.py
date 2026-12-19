
"""AST-based read-only SQL validation for QueryBridge AI."""

from __future__ import annotations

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
    exp.Merge,
    exp.Command,
)

# Functions that can execute external commands or change database state.
FORBIDDEN_FUNCTIONS = {
    "PG_READ_FILE",
    "PG_READ_BINARY_FILE",
    "PG_LS_DIR",
    "PG_SLEEP",
    "PG_TERMINATE_BACKEND",
    "PG_CANCEL_BACKEND",
    "SET_CONFIG",
    "LO_IMPORT",
    "LO_EXPORT",
}


def validate_sql(sql: str) -> str:
    """Allow only one safe, read-only PostgreSQL SELECT query."""

    if not isinstance(sql, str) or not sql.strip():
        raise ValueError("SQL query cannot be empty.")

    query = sql.strip()

    try:
        statements = sqlglot.parse(query, read="postgres")
    except sqlglot.errors.ParseError as exc:
        raise ValueError("Invalid PostgreSQL SQL syntax.") from exc

    # Exactly one SQL statement is allowed.
    if len(statements) != 1 or statements[0] is None:
        raise ValueError("Multiple SQL statements are not allowed.")

    tree = statements[0]

    # The outer statement must be SELECT.
    if not isinstance(tree, exp.Select):
        raise ValueError("Only SELECT queries are allowed.")

    # Reject modifying statements anywhere in the AST,
    # including inside WITH/CTE expressions.
    for node in tree.walk():
        if isinstance(node, FORBIDDEN_EXPRESSIONS):
            raise ValueError("Unsafe SQL operation is forbidden.")

        if isinstance(node, exp.Into):
            raise ValueError("SELECT INTO is forbidden.")

        # Prevent access to QueryBridge internal tables.
        if isinstance(node, exp.Table):
            table_name = node.name

            if table_name.lower().startswith("qb_"):
                raise ValueError(
                    "Access to QueryBridge system tables is forbidden."
                )

        # Block known dangerous PostgreSQL functions.
        if isinstance(node, (exp.Func, exp.Anonymous)):
            if isinstance(node, exp.Anonymous):
                function_name = node.name.upper()
            else:
                function_name = node.sql_name().upper()

            if function_name in FORBIDDEN_FUNCTIONS:
                raise ValueError(
                    f"Forbidden SQL function: {function_name}"
                )

        # PostgreSQL functions such as pg_sleep may be Anonymous.
        if isinstance(node, exp.Anonymous):
            function_name = node.name.upper()

            if function_name in FORBIDDEN_FUNCTIONS:
                raise ValueError(
                    f"Forbidden SQL function: {function_name}"
                )

    # Return normalized SQL with one trailing semicolon.
    return tree.sql(dialect="postgres") + ";"
