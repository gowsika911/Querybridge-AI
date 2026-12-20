"""AST-based read-only SQL validation combining M3 parameter checks and M4 firewall rules."""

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


_STRICT_SECRET_COLS = {
    "password",
    "password_hash",
    "aadhaar",
    "aadhar",
    "pan",
    "ssn",
    "api_key",
    "token",
    "secret",
    "credit_card",
    "cvv",
}


def validate_sql(sql: str) -> str:
    """Allow exactly one safe, read-only SELECT statement (supports :pii_N params)."""
    if not isinstance(sql, str) or not sql.strip():
        raise ValueError("SQL query cannot be empty.")

    try:
        statements = sqlglot.parse(sql, read="postgres")
    except Exception as exc:
        raise ValueError("Invalid SQL syntax.") from exc

    statements = [statement for statement in statements if statement is not None]
    if len(statements) != 1:
        raise ValueError("Only one SQL statement is allowed.")

    tree = statements[0]
    if not isinstance(tree, exp.Select):
        raise ValueError("Only SELECT queries are allowed.")

    for node in tree.find_all(exp.Placeholder):
        placeholder_name = node.name
        if not re.fullmatch(r"pii_[1-9]\d*", placeholder_name):
            raise ValueError("Unauthorized SQL parameter placeholder.")

    for node in tree.walk():
        if isinstance(node, FORBIDDEN_EXPRESSIONS):
            raise ValueError("Unsafe SQL operation detected.")
        if isinstance(node, exp.Into):
            raise ValueError("SELECT INTO is not allowed.")
        if isinstance(node, exp.Table):
            schema_name = (node.db or "").lower()
            table_name = (node.name or "").lower()
            if schema_name in {"pg_catalog", "information_schema"}:
                raise ValueError("Access to protected schemas is not allowed.")
            if table_name.startswith("qb_"):
                raise ValueError("Access to system tables is not allowed.")
        if isinstance(node, exp.Column):
            if (node.name or "").lower() in _STRICT_SECRET_COLS:
                raise ValueError("Access to sensitive credential/PII columns is not allowed.")
        if isinstance(node, exp.Func):
            function_name = (
                node.name.upper() if isinstance(node, exp.Anonymous) else node.sql_name().upper()
            )
            if function_name in FORBIDDEN_FUNCTIONS:
                raise ValueError("Unsafe SQL function detected.")

    return tree.sql(dialect="postgres") + ";"


class SQLValidator:
    """Strict AST firewall enforcing schema, PII-column, locking, and LIMIT 50 rules."""

    BLOCKED_SCHEMAS = {
        "information_schema",
        "pg_catalog",
    }

    BLOCKED_COLUMNS = {
        "password",
        "email",
        "phone",
        "aadhaar",
        "pan",
        "mobile",
    }

    def validate_query(self, query: str) -> dict:
        if not query or not query.strip():
            return {"valid": False, "message": "Query cannot be empty."}

        try:
            parsed_queries = sqlglot.parse(query, read="postgres")
            if len(parsed_queries) != 1 or parsed_queries[0] is None:
                return {"valid": False, "message": "Only one SQL statement is allowed."}

            parsed = parsed_queries[0]
            if not isinstance(parsed, exp.Select):
                return {"valid": False, "message": "Only SELECT queries are allowed."}

            for node in parsed.walk():
                if isinstance(node, FORBIDDEN_EXPRESSIONS):
                    return {"valid": False, "message": "Unsafe SQL operation detected."}
                if isinstance(node, exp.Func):
                    fn = (
                        node.name.upper()
                        if isinstance(node, exp.Anonymous)
                        else node.sql_name().upper()
                    )
                    if fn in FORBIDDEN_FUNCTIONS:
                        return {"valid": False, "message": "Unsafe SQL function detected."}

            for select in parsed.find_all(exp.Select):
                if select.args.get("into"):
                    return {"valid": False, "message": "SELECT INTO queries are not allowed."}
                if select.args.get("locks"):
                    return {"valid": False, "message": "Locking queries are not allowed."}

            for table in parsed.find_all(exp.Table):
                if table.db and table.db.lower() in self.BLOCKED_SCHEMAS:
                    return {"valid": False, "message": "Access to protected schemas is blocked."}
                if table.name and table.name.lower().startswith("qb_"):
                    return {"valid": False, "message": "Access to system tables is blocked."}

            for column in parsed.find_all(exp.Column):
                if column.name.lower() in self.BLOCKED_COLUMNS:
                    return {
                        "valid": False,
                        "message": "Access to sensitive PII columns is blocked.",
                    }

            if not parsed.args.get("limit"):
                parsed = parsed.limit(50)

            return {
                "valid": True,
                "message": "Query is safe.",
                "query": parsed.sql(dialect="postgres"),
            }
        except Exception:
            return {"valid": False, "message": "Invalid SQL query."}


sql_validator = SQLValidator()
