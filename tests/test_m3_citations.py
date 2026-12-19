import pytest

from backend.ai.citation_validator import validate_citations


def test_valid_citation():
    chunks = [
        {"filename": "policy.pdf", "page_number": 2}
    ]

    result = validate_citations(chunks)

    assert result == [
        {"filename": "policy.pdf", "page_number": 2}
    ]


def test_duplicate_citations_removed():
    chunks = [
        {"filename": "policy.pdf", "page_number": 2},
        {"filename": "policy.pdf", "page_number": 2},
        {"filename": "policy.pdf", "page_number": 3},
    ]

    result = validate_citations(chunks)

    assert len(result) == 2


@pytest.mark.parametrize(
    "chunk",
    [
        {"filename": "", "page_number": 1},
        {"filename": "policy.pdf", "page_number": 0},
        {"filename": "policy.pdf", "page_number": -1},
        {"filename": "policy.pdf", "page_number": "two"},
        {"filename": None, "page_number": 1},
    ],
)
def test_invalid_citations_rejected(chunk):
    assert validate_citations([chunk]) == []


def test_filename_path_is_removed():
    chunks = [
        {
            "filename": "documents/policy.pdf",
            "page_number": 4,
        }
    ]

    result = validate_citations(chunks)

    assert result[0]["filename"] == "policy.pdf"


def test_empty_chunks():
    assert validate_citations([]) == []