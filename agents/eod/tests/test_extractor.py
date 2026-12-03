import json, pytest
from agents.eod.extractor import extract
from agents.eod.exceptions import InvalidModelOutput, OllamaUnavailable

class Fake:
    def __init__(self, *outs): self.outs = list(outs)
    def chat(self, m, s):
        o = self.outs.pop(0)
        if isinstance(o, Exception): raise o
        return o

OK = json.dumps({"tasks": [{"task": "Myntra payout", "value": 12000, "source": "network export"}], "blockers": []})

def test_valid():
    r = extract("Myntra payout 12,000 from network export", Fake(OK))
    assert r.tasks[0].value == 12000 and r.tasks[0].baseline is None

def test_hallucinated_number_removed():
    r = extract("Worked on Myntra, no numbers", Fake(OK))
    assert r.tasks[0].value is None and r.missing_fields

def test_invalid_json_fails_after_retry():
    with pytest.raises(InvalidModelOutput): extract("x", Fake("not json", "{}"))

def test_unexpected_field_rejected():
    bad = json.dumps({"tasks": [{"task": "a", "revenue_confirmed": True}]})
    with pytest.raises(InvalidModelOutput): extract("a", Fake(bad, bad))

def test_confidence_must_be_0_to_1():
    bad = json.dumps({"tasks": [{"task": "a"}], "confidence": 1.7})
    with pytest.raises(InvalidModelOutput): extract("a", Fake(bad, bad))

def test_ollama_down_not_silent():
    with pytest.raises(OllamaUnavailable): extract("x", Fake(OllamaUnavailable("x")))


def test_code_fenced_json_is_accepted():
    fenced = "```json\n" + OK + "\n```"
    r = extract("Myntra payout 12,000 from network export", Fake(fenced))
    assert r.tasks[0].value == 12000


def test_prose_around_json_is_accepted():
    r = extract("Myntra payout 12,000 from network export", Fake("Here you go: " + OK + " Thanks!"))
    assert r.tasks[0].task == "Myntra payout"
