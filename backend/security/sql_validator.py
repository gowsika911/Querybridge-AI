"""Unified AST-based read-only SQL firewall for QueryBridge AI."""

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

BLOCKED_SCHEMAS = frozenset({"information_schema", "pg_catalog"})

_STRICT_SECRET_COLS = frozenset({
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
})

_PII_PROJECTION_COLS = frozenset({
    "email",
    "phone",
    "mobile",
})

BLOCKED_SENSITIVE_COLUMNS = _STRICT_SECRET_COLS | _PII_PROJECTION_COLS


def _is_pii_param_equality(col_node: exp.Column) -> bool:
    """Allow PII filter columns ONLY in `WHERE col = :pii_N` bound parameter equality."""
    parent = col_node.parent
    if not isinstance(parent, exp.EQ):
        return False
    other = parent.expression if parent.this is col_node else parent.this
    if not isinstance(other, exp.Placeholder):
        return False
    if not re.fullmatch(r"pii_[1-9]\d*", other.name or ""):
        return False
    return col_node.find_ancestor(exp.Where) is not None


def _validate_ast(sql: str, enforce_limit: bool = False) -> tuple[exp.Expression, str]:
    """Validate one read-only SELECT/UNION AST and return (tree, reason_or_empty)."""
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
    if not isinstance(tree, (exp.Select, exp.Union)):
        raise ValueError("Only SELECT queries are allowed.")

    for node in tree.find_all(exp.Placeholder):
        placeholder_name = node.name
        if not re.fullmatch(r"pii_[1-9]\d*", placeholder_name):
            raise ValueError("Unauthorized SQL parameter placeholder.")

    for node in tree.walk():
        if isinstance(node, FORBIDDEN_EXPRESSIONS):
            raise ValueError("Unsafe SQL operation detected.")
        if isinstance(node, exp.Into):
            raise ValueError("SELECT INTO queries are not allowed.")
        if isinstance(node, exp.Select):
            if node.args.get("into"):
                raise ValueError("SELECT INTO queries are not allowed.")
            if node.args.get("locks"):
                raise ValueError("Locking queries are not allowed.")
        if isinstance(node, exp.Table):
            schema_name = (node.db or "").lower()
            table_name = (node.name or "").lower()
            if schema_name in BLOCKED_SCHEMAS:
                raise ValueError("Access to protected schemas is blocked.")
            if table_name.startswith("qb_"):
                raise ValueError("Access to system tables is blocked.")
        if isinstance(node, exp.Column):
            col_lower = (node.name or "").lower()
            if col_lower in _STRICT_SECRET_COLS:
                raise ValueError("Access to sensitive credential/PII columns is blocked.")
            if col_lower in _PII_PROJECTION_COLS and not _is_pii_param_equality(node):
                raise ValueError("Access to sensitive PII columns is blocked.")
        if isinstance(node, exp.Func):
            function_name = (
                node.name.upper() if isinstance(node, exp.Anonymous) else node.sql_name().upper()
            )
            if function_name in FORBIDDEN_FUNCTIONS:
                raise ValueError("Unsafe SQL function detected.")

    if enforce_limit and isinstance(tree, exp.Select) and not tree.args.get("limit"):
        tree = tree.limit(50)

    return tree, ""


def validate_sql(sql: str) -> str:
    """Allow exactly one safe, read-only SELECT/UNION statement (supports :pii_N params)."""
    tree, _ = _validate_ast(sql, enforce_limit=False)
    return tree.sql(dialect="postgres") + ";"


class SQLValidator:
    """Strict AST firewall enforcing schema, PII-column, locking, and LIMIT 50 rules."""

    BLOCKED_SCHEMAS = BLOCKED_SCHEMAS
    BLOCKED_COLUMNS = BLOCKED_SENSITIVE_COLUMNS

    def validate_query(self, query: str) -> dict:
        if not query or not query.strip():
            return {"valid": False, "message": "Query cannot be empty."}
        try:
            tree, _ = _validate_ast(query, enforce_limit=True)
            return {
                "valid": True,
                "query": tree.sql(dialect="postgres") + ";",
            }
        except ValueError as exc:
            return {"valid": False, "message": str(exc)}


sql_validator = SQLValidator()
