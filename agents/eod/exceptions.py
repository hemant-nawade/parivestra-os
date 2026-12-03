class EodError(Exception):
    code = "eod_error"
class LlmUnavailable(EodError):
    code = "llm_unavailable"
class LlmTimeout(EodError):
    code = "llm_timeout"
class InvalidModelOutput(EodError):
    code = "invalid_model_output"

# Backwards-compatible names (Ollama path and existing tests)
OllamaUnavailable = LlmUnavailable
OllamaTimeout = LlmTimeout
