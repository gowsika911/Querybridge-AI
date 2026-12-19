import sqlglot
from sqlglot import exp


class SQLValidator:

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
            return {
                "valid": False,
                "message": "Query cannot be empty."
            }

        try:
            parsed_queries = sqlglot.parse(query, read="postgres")

            if len(parsed_queries) != 1 or parsed_queries[0] is None:
                return {
                    "valid": False,
                    "message": "Only one SQL statement is allowed."
                }

            parsed = parsed_queries[0]

            if not isinstance(parsed, exp.Select):
                return {
                    "valid": False,
                    "message": "Only SELECT queries are allowed."
                }
                          # Check every SELECT, including nested SELECT queries
            for select in parsed.find_all(exp.Select):
                # Block SELECT INTO queries
                if select.args.get("into"):
                    return {
                        "valid": False,
                        "message": "SELECT INTO queries are not allowed."
                    }

                # Block row-locking queries
                if select.args.get("locks"):
                    return {
                        "valid": False,
                        "message": "Locking queries are not allowed."
                    }
            for table in parsed.find_all(exp.Table):
                if table.db and table.db.lower() in self.BLOCKED_SCHEMAS:
                    return {
                        "valid": False,
                        "message": "Access to protected schemas is blocked."
                    }

            for column in parsed.find_all(exp.Column):
                if column.name.lower() in self.BLOCKED_COLUMNS:
                    return {
                        "valid": False,
                        "message": "Access to sensitive PII columns is blocked."
                    }

            if not parsed.args.get("limit"):
                parsed = parsed.limit(50)

            return {
                "valid": True,
                "message": "Query is safe.",
                "query": parsed.sql(dialect="postgres")
            }

        except Exception:
            return {
                "valid": False,
                "message": "Invalid SQL query."
            }


sql_validator = SQLValidator()