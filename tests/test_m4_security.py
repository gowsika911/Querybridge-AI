import pytest
from fastapi.testclient import TestClient
from backend.main import app

from backend.security.sql_validator import SQLValidator
from backend.security.pii_masker import PIIMasker


# SQL Validator Tests

@pytest.fixture
def validator():
    return SQLValidator()


def test_allow_safe_select_query(validator):
    result = validator.validate_query("SELECT name FROM students")

    assert result["valid"] is True
    assert "LIMIT 50" in result["query"]


def test_reject_empty_query(validator):
    result = validator.validate_query("")

    assert result["valid"] is False


def test_reject_drop_query(validator):
    result = validator.validate_query("DROP TABLE students")

    assert result["valid"] is False


def test_reject_insert_query(validator):
    result = validator.validate_query(
        "INSERT INTO students (name) VALUES ('Arun')"
    )

    assert result["valid"] is False


def test_reject_multiple_statements(validator):
    result = validator.validate_query(
        "SELECT name FROM students; SELECT age FROM students"
    )

    assert result["valid"] is False


def test_reject_sensitive_email_column(validator):
    result = validator.validate_query("SELECT email FROM students")

    assert result["valid"] is False


def test_reject_protected_schema(validator):
    result = validator.validate_query(
        "SELECT * FROM information_schema.tables"
    )

    assert result["valid"] is False


def test_preserve_existing_limit(validator):
    result = validator.validate_query(
        "SELECT name FROM students LIMIT 10"
    )

    assert result["valid"] is True
    assert "LIMIT 10" in result["query"]


# PII Masker Tests

@pytest.fixture
def masker():
    return PIIMasker()


def test_mask_email(masker):
    result = masker.mask("Contact: arun@gmail.com")

    assert "[EMAIL_MASKED]" in result
    assert "arun@gmail.com" not in result


def test_mask_phone(masker):
    result = masker.mask("Phone: 9876543210")

    assert "[PHONE_MASKED]" in result
    assert "9876543210" not in result


def test_mask_aadhaar(masker):
    result = masker.mask("Aadhaar: 1234 5678 9012")

    assert "[AADHAAR_MASKED]" in result
    assert "1234 5678 9012" not in result


def test_mask_pan(masker):
    result = masker.mask("PAN: ABCDE1234F")

    assert "[PAN_MASKED]" in result
    assert "ABCDE1234F" not in result


def test_preserve_normal_text(masker):
    text = "Hello QueryBridge AI"

    assert masker.mask(text) == text


def test_handle_non_string_input(masker):
    assert masker.mask(None) is None
    assert masker.mask(12345) == 12345

def test_public_registration_cannot_assign_admin_role():
    client = TestClient(app)

    response = client.post(
        "/api/auth/register",
        json={
            "email": "security_test_2026@example.com",
            "password": "StrongPass123!",
            "company_id": "security_test",
            "role": "admin",
        },
    )

    assert response.status_code == 200
    assert response.json()["user"]["role"] == "viewer"

def test_reject_select_into_query(validator):
    result = validator.validate_query(
        "SELECT name INTO new_students FROM students"
    )

    assert result["valid"] is False
    assert "SELECT INTO" in result["message"]


def test_reject_select_for_update_query(validator):
    result = validator.validate_query(
        "SELECT * FROM students FOR UPDATE"
    )

    assert result["valid"] is False
    assert "Locking" in result["message"]
def test_reject_nested_select_for_update_query(validator):
    result = validator.validate_query(
        "SELECT * FROM (SELECT name FROM students FOR UPDATE) AS s"
    )

    assert result["valid"] is False
    assert "Locking" in result["message"]


def test_reject_nested_select_into_query(validator):
    result = validator.validate_query(
        "SELECT * FROM (SELECT name INTO new_students FROM students) AS s"
    )

    assert result["valid"] is False
    assert "SELECT INTO" in result["message"]


def test_mask_phone_with_country_code(masker):
    result = masker.mask("Phone: +91 9876543210")
    assert "[PHONE_MASKED]" in result
    assert "+91" not in result
    assert "9876543210" not in result


def test_mask_phone_with_country_code_hyphen(masker):
    result = masker.mask("Phone: +91-9876543210")
    assert "[PHONE_MASKED]" in result
    assert "9876543210" not in result
