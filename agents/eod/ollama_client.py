import json, os, socket, time, urllib.error, urllib.request
from .exceptions import OllamaUnavailable, OllamaTimeout

class OllamaClient:
    def __init__(self):
        self.base = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
        self.model = os.environ.get("OLLAMA_MODEL", "qwen2.5:7b")
        self.timeout = float(os.environ.get("OLLAMA_TIMEOUT_SECONDS", "60"))
        self.retries = int(os.environ.get("OLLAMA_MAX_RETRIES", "2"))

    def chat(self, messages, schema) -> str:
        body = json.dumps({"model": self.model, "messages": messages, "format": schema,
                           "stream": False, "options": {"temperature": 0}}).encode()
        last = None
        for i in range(self.retries + 1):
            try:
                req = urllib.request.Request(self.base + "/api/chat", body,
                                             {"Content-Type": "application/json"})
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    return json.loads(r.read())["message"]["content"]
            except (socket.timeout, TimeoutError):
                last = OllamaTimeout("timeout")
            except urllib.error.URLError as e:
                last = OllamaTimeout("timeout") if isinstance(e.reason, socket.timeout) else OllamaUnavailable("unreachable")
            except (KeyError, ValueError):
                last = OllamaUnavailable("bad response")
            if i < self.retries:
                time.sleep(min(2 ** i, 8))
        raise last
