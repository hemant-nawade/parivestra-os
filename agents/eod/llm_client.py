"""Model client for the EOD standardiser.

Default provider is the team's Unsloth Studio server (same one the Agent Factory
uses), reached over its OpenAI-compatible API:

    LLM_PROVIDER=unsloth
    UNSLOTH_BASE_URL=http://<laptop-ip>:<port>/v1
    UNSLOTH_API_KEY=...
    UNSLOTH_MODEL=gemma-4-E2B-it-GGUF

LLM_PROVIDER=ollama keeps the original Ollama path working.
"""
import json, os, socket, time, urllib.error, urllib.request
from .exceptions import LlmUnavailable, LlmTimeout


def _schema_hint(schema: dict) -> str:
    # Small models follow an explicit schema in the prompt far better than a bare "return JSON".
    return ("Return ONE JSON object only (no prose, no code fences) matching this JSON Schema:\n"
            + json.dumps(schema, separators=(",", ":")))


class UnslothClient:
    """OpenAI-compatible /chat/completions client (Unsloth Studio, vLLM, llama.cpp server...)."""

    def __init__(self):
        self.base = os.environ.get("UNSLOTH_BASE_URL", "http://localhost:8001/v1").rstrip("/")
        self.key = os.environ.get("UNSLOTH_API_KEY", "")
        self.model = os.environ.get("UNSLOTH_MODEL", "gemma-4-E2B-it-GGUF")
        self.timeout = float(os.environ.get("LLM_TIMEOUT_SECONDS", "90"))
        self.retries = int(os.environ.get("LLM_MAX_RETRIES", "2"))

    def chat(self, messages, schema) -> str:
        msgs = list(messages)
        msgs.insert(1, {"role": "system", "content": _schema_hint(schema)})
        body = json.dumps({"model": self.model, "messages": msgs, "temperature": 0,
                           "max_tokens": 1500, "stream": False}).encode()
        headers = {"Content-Type": "application/json"}
        if self.key:
            headers["Authorization"] = "Bearer " + self.key
        last = None
        for i in range(self.retries + 1):
            try:
                req = urllib.request.Request(self.base + "/chat/completions", body, headers)
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    return json.loads(r.read())["choices"][0]["message"]["content"]
            except (socket.timeout, TimeoutError):
                last = LlmTimeout("timeout")
            except urllib.error.HTTPError as e:
                last = LlmUnavailable(f"http {e.code}")
            except urllib.error.URLError as e:
                last = LlmTimeout("timeout") if isinstance(e.reason, socket.timeout) else LlmUnavailable("unreachable")
            except (KeyError, IndexError, ValueError):
                last = LlmUnavailable("bad response")
            if i < self.retries:
                time.sleep(min(2 ** i, 8))
        raise last


def make_client():
    provider = os.environ.get("LLM_PROVIDER", "unsloth").lower()
    if provider == "ollama":
        from .ollama_client import OllamaClient
        return OllamaClient()
    return UnslothClient()
