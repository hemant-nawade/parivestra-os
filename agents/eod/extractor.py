import re
from pydantic import ValidationError
from .exceptions import InvalidModelOutput
from .llm_client import make_client
from .prompts import SYSTEM_PROMPT, user_prompt
from .schemas import EodExtraction, SCHEMA
from .validator import ground

_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def _json_part(raw: str) -> str:
    """Small models sometimes wrap JSON in code fences or a sentence. Keep the object only."""
    s = _FENCE.sub("", (raw or "").strip())
    start, end = s.find("{"), s.rfind("}")
    return s[start:end + 1] if start != -1 and end > start else s


def extract(text: str, client=None) -> EodExtraction:
    client = client or make_client()
    msgs = [{"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt(text)}]
    err = None
    for _ in range(2):  # one retry with the validation error count
        raw = client.chat(msgs, SCHEMA)
        try:
            return ground(EodExtraction.model_validate_json(_json_part(raw)), text)
        except ValidationError as e:
            err = e
            msgs.append({"role": "user", "content": f"Invalid output ({e.error_count()} schema errors). Return schema-compliant JSON only."})
    raise InvalidModelOutput(f"{err.error_count()} validation errors")
