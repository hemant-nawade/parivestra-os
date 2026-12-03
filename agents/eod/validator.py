import re
from .schemas import EodExtraction

def _num_in_text(v: float, text: str) -> bool:
    nums = [n.replace(",", "") for n in re.findall(r"\d[\d,]*\.?\d*", text)]
    out = []
    for n in nums:
        try:
            out.append(float(n.rstrip(".")))
        except ValueError:
            pass
    return any(abs(x - v) < 1e-9 for x in out)

def ground(result: EodExtraction, text: str) -> EodExtraction:
    """Null any number the employee never wrote; record it in missing_fields."""
    for i, t in enumerate(result.tasks):
        for f in ("value", "baseline", "expected", "actual"):
            v = getattr(t, f)
            if v is not None and not _num_in_text(v, text):
                setattr(t, f, None)
                result.missing_fields.append(f"tasks[{i}].{f}: not found in report, removed")
    return result
