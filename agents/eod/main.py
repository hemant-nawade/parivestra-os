import json, sys
from .exceptions import EodError
from .extractor import extract

if __name__ == "__main__":
    try:
        print(extract(sys.stdin.read()).model_dump_json(indent=2))
    except EodError as e:  # safe metadata only; employee text is never logged
        print(json.dumps({"status": "failed", "error_code": e.code}))
        sys.exit(1)
