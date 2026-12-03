"""Polls eod_processing via RPC. Extraction only: it cannot write reports, tasks, leave or revenue."""
import logging, os, time
from .exceptions import EodError
from .extractor import extract
from .llm_client import make_client

log = logging.getLogger("eod.worker")

def process_one(db, client=None) -> bool:
    jobs = db.rpc("eod_claim_pending")
    if not jobs:
        return False
    job = jobs[0] if isinstance(jobs, list) else jobs
    client = client or make_client()
    try:
        out = extract(job["original_text"], client)
        db.rpc("eod_post_extraction", {"p_id": job["id"], "p_status": "extracted",
               "p_ai": out.model_dump(), "p_error_code": None, "p_model": client.model})
    except EodError as e:   # log the code only, never employee text
        log.warning("job %s failed: %s", job["id"], e.code)
        db.rpc("eod_post_extraction", {"p_id": job["id"], "p_status": "failed",
               "p_ai": None, "p_error_code": e.code, "p_model": getattr(client, "model", None)})
    return True

def load_env_file(path=None):
    """Load agents/.env (KEY=VALUE lines) without extra packages. Real env vars win."""
    path = path or os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env")
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def run_forever():
    load_env_file()
    from .db import Db
    db, idle = Db(), float(os.environ.get("EOD_POLL_SECONDS", "5"))
    while True:
        try:
            if not process_one(db):
                time.sleep(idle)
        except Exception:
            log.exception("worker loop error")
            time.sleep(idle * 3)

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    run_forever()
