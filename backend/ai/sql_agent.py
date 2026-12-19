
"""Metadata-only Text-to-SQL generator with schema validation,
PII-safe parameterized execution, and one retry.
"""

from __future__ import annotations

import re
from typing import Any

import sqlglot
from sqlglot import exp
from sqlglot.optimizer.qualify import qualify

from backend.connectors.postgres_connector import execute_readonly_sql
from backend.llm.base import BaseLLMClient


def _clean_sql(raw: str) -> str:
    """Remove Markdown SQL fences and normalize the query."""
    cleaned = re.sub(
        r"^```(?:sql)?\s*|\s*```$",
        "",
        (raw or "").strip(),
        flags=re.IGNORECASE,
    )
    return cleaned.strip().rstrip(";") + ";"


def _validate_sql_safe(sql: str) -> str:
    """Require the project's SQL security validator."""
    try:
        from backend.security.sql_validator import validate_sql
    except ImportError as exc:
        raise RuntimeError(
            "SQL security validator is unavailable. "
            "SQL execution has been blocked."
        ) from exc

    return validate_sql(sql)


def _validate_schema_references(
    sql: str,
    pruned_schemas: list[dict[str, Any]],
) -> None:
    """Reject references to tables or columns outside supplied schemas."""

    schema: dict[str, dict[str, str]] = {}

    for table in pruned_schemas:
        table_name = str(table["table_name"])

        schema[table_name] = {
            str(column["name"]): str(column["type"])
            for column in table.get("columns", [])
        }

    if not schema:
        raise ValueError("No database schema is available.")

    try:
        tree = sqlglot.parse_one(sql, read="postgres")

        allowed_tables = {
            name.lower() for name in schema
        }

        cte_names = {
            cte.alias_or_name.lower()
            for cte in tree.find_all(exp.CTE)
        }

        for table in tree.find_all(exp.Table):
            table_name = table.name.lower()

            if (
                table_name not in allowed_tables
                and table_name not in cte_names
            ):
                raise ValueError(
                    "SQL references a table outside the supplied schema."
                )

        qualify(
            tree,
            dialect="postgres",
            schema=schema,
            validate_qualify_columns=True,
        )

    except Exception as exc:
        raise ValueError(
            "SQL references an invalid table or column."
        ) from exc


def _schema_prompt_text(
    pruned_schemas: list[dict[str, Any]],
) -> str:
    """Convert selected table metadata into prompt text."""

    lines = []

    for table in pruned_schemas:
        columns = ", ".join(
            f"{column['name']} {column['type']}"
            for column in table.get("columns", [])
        )

        lines.append(
            f"- {table['table_name']} "
            f"(rows={table.get('row_count', 0)}): {columns}"
        )

    return "\n".join(lines)


def _build_pii_params(
    pii_map: dict[str, str] | None,
) -> dict[str, str]:
    """Convert masked PII tokens into safe SQL bind parameters."""

    params: dict[str, str] = {}

    for token, original in (pii_map or {}).items():
        match = re.fullmatch(
            r"\[PII_([1-9]\d*)\]",
            token,
        )

        if not match or not isinstance(original, str):
            raise ValueError("Invalid PII mapping.")

        parameter_name = f"pii_{match.group(1)}"

        if parameter_name in params:
            raise ValueError("Duplicate PII parameter.")

        params[parameter_name] = original

    return params


def run_text_to_sql(
    question: str,
    pruned_schemas: list[dict[str, Any]],
    db_uri: str,
    llm: BaseLLMClient,
    pii_map: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Generate and execute a read-only, parameterized SQL query."""

    schema_text = _schema_prompt_text(pruned_schemas)

    # Original PII values are kept in backend memory only.
    pii_params = _build_pii_params(pii_map)

    system_prompt = (
        "You are a PostgreSQL Text-to-SQL generator. "
        "Output ONLY one valid read-only SELECT query using exact "
        "table and column names from the supplied schema. "
        "Always add LIMIT 50 for non-aggregate queries. "
        "Never query qb_* system tables or write mutations. "
        "If the question contains PII placeholders such as [PII_1], "
        "use the corresponding named SQL bind parameter :pii_1. "
        "Never reproduce original sensitive values. "
        "Never put PII placeholder text inside SQL string literals. "
        "Never invent parameter names."
    )

    user_prompt = (
        f"Schema Metadata:\n{schema_text}\n\n"
        f"Question: {question}"
    )

    total_tokens = 0

    for attempt in range(2):
        prompt = user_prompt

        if attempt == 1:
            prompt += (
                "\n\nThe previous query failed validation or execution. "
                "Revise the SQL using only the supplied schema. "
                "Use the correct named bind parameters for PII tokens. "
                "Output ONLY SQL."
            )

        llm_result = llm.generate(system_prompt, prompt)

        total_tokens += int(
            llm_result.get("tokens_used", 0) or 0
        )

        candidate_sql = _clean_sql(
            llm_result.get("text", "")
        )

        try:
            # Step 1: Validate SQL safety.
            safe_sql = _validate_sql_safe(candidate_sql)

            # Step 2: Validate tables and columns.
            _validate_schema_references(
                safe_sql,
                pruned_schemas,
            )

            # Step 3: Extract named SQL bind parameters.
            tree = sqlglot.parse_one(
                safe_sql,
                read="postgres",
            )

            placeholders = {
                node.name
                for node in tree.find_all(exp.Placeholder)
            }

            # Only parameters backed by the server-side PII map
            # are allowed to reach database execution.
            if not placeholders.issubset(pii_params):
                raise ValueError(
                    "SQL contains an unknown PII parameter."
                )

            # Step 4: Execute with bound parameters.
            # Never insert original PII into the SQL string.
            db_result = execute_readonly_sql(
                db_uri,
                safe_sql,
                params={
                    name: pii_params[name]
                    for name in placeholders
                },
            )

            return {
                "sql": safe_sql,
                "result": db_result,
                "tokens_used": total_tokens,
            }

        except Exception:
            # Do not expose database errors or sensitive values
            # to the LLM or the user.
            continue

    raise ValueError(
        "Text-to-SQL failed after retry. "
        "Please check the question and database schema."
    ) from None
