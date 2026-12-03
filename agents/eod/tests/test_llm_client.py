import json, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
import pytest
from agents.eod.llm_client import UnslothClient, make_client
from agents.eod.exceptions import LlmUnavailable
from agents.eod.extractor import extract


class _Handler(BaseHTTPRequestHandler):
    seen = {}

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        _Handler.seen = {"path": self.path, "auth": self.headers.get("Authorization"), "body": body}
        content = json.dumps({"tasks": [{"task": "Swiggy coupons", "value": 450, "source": "Hyzzo dashboard"}],
                              "blockers": [], "missing_fields": [], "confidence": 0.8})
        out = json.dumps({"choices": [{"message": {"content": content}}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *a):
        pass


@pytest.fixture()
def server(monkeypatch):
    srv = HTTPServer(("127.0.0.1", 0), _Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    monkeypatch.setenv("UNSLOTH_BASE_URL", f"http://127.0.0.1:{srv.server_port}/v1")
    monkeypatch.setenv("UNSLOTH_API_KEY", "k123")
    monkeypatch.setenv("UNSLOTH_MODEL", "gemma-4-E2B-it-GGUF")
    yield srv
    srv.shutdown()


def test_unsloth_end_to_end(server):
    r = extract("Swiggy coupons 450 orders from Hyzzo dashboard", UnslothClient())
    assert r.tasks[0].value == 450 and r.confidence == 0.8
    assert _Handler.seen["path"] == "/v1/chat/completions"
    assert _Handler.seen["auth"] == "Bearer k123"
    assert _Handler.seen["body"]["model"] == "gemma-4-E2B-it-GGUF"


def test_default_provider_is_unsloth(monkeypatch):
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    assert isinstance(make_client(), UnslothClient)


def test_unreachable_server_raises(monkeypatch):
    monkeypatch.setenv("UNSLOTH_BASE_URL", "http://127.0.0.1:9/v1")
    monkeypatch.setenv("LLM_MAX_RETRIES", "0")
    with pytest.raises(LlmUnavailable):
        UnslothClient().chat([{"role": "user", "content": "x"}], {})
