
from unittest.mock import MagicMock, patch

from backend.llm.ollama_client import OllamaClient
from backend.llm.openai_client import build_llm_client


def test_build_ollama_client_without_api_key():
    client = build_llm_client("ollama", None)
    assert isinstance(client, OllamaClient)


@patch("backend.llm.ollama_client.OpenAI")
def test_ollama_generate(mock_openai):
    mock_client = MagicMock()
    mock_openai.return_value = mock_client

    mock_client.chat.completions.create.return_value = MagicMock(
        choices=[
            MagicMock(
                message=MagicMock(content="QueryBridge working")
            )
        ],
        usage=MagicMock(total_tokens=10),
    )

    client = OllamaClient(model="phi3:mini")
    result = client.generate("System prompt", "User prompt")

    assert result["text"] == "QueryBridge working"
    assert result["tokens_used"] == 10

    mock_client.chat.completions.create.assert_called_once()


def test_ollama_client_uses_phi3_model():
    with patch("backend.llm.ollama_client.OpenAI"):
        client = OllamaClient(model="phi3:mini")
        assert client._model == "phi3:mini"
