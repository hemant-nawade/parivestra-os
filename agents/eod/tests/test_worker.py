import json
from agents.eod.worker import process_one
from agents.eod.exceptions import OllamaUnavailable

class Db:
    def __init__(self, job): self.job, self.calls = job, []
    def rpc(self, fn, args=None):
        self.calls.append((fn, args))
        return [self.job] if fn == "eod_claim_pending" and self.job else None

class C:
    model = "m"
    def __init__(self, out): self.out = out
    def chat(self, m, s):
        if isinstance(self.out, Exception): raise self.out
        return self.out

JOB = {"id": "1", "original_text": "Myntra revenue 500 source: csv"}

def test_posts_extraction():
    db = Db(JOB)
    ok = json.dumps({"tasks": [{"task": "Myntra", "value": 500}], "confidence": 0.8})
    assert process_one(db, C(ok)) is True
    assert db.calls[-1][1]["p_status"] == "extracted"

def test_failure_posts_safe_code_only():
    db = Db(JOB)
    process_one(db, C(OllamaUnavailable("x")))
    a = db.calls[-1][1]
    assert a["p_status"] == "failed" and a["p_error_code"] == "llm_unavailable"
    assert "Myntra" not in json.dumps(a)

def test_empty_queue():
    assert process_one(Db(None), C("{}")) is False
