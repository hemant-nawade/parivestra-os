"""Make the JWT the EOD worker uses (role = agent_worker). Standard library only.

    SUPABASE_JWT_SECRET=<Project Settings → API → JWT Secret (legacy)> python -m agents.make_worker_jwt

Paste the output into agents/.env as AGENT_WORKER_JWT. Valid for 180 days.
The agent_worker role can only call eod_claim_pending() and eod_post_extraction().
"""
import base64, hashlib, hmac, json, os, sys, time


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def make(secret: str, days: int = 180) -> str:
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {"role": "agent_worker", "iss": "supabase", "iat": now, "exp": now + days * 86400}
    signing = _b64(json.dumps(header, separators=(",", ":")).encode()) + "." + \
        _b64(json.dumps(payload, separators=(",", ":")).encode())
    sig = hmac.new(secret.encode(), signing.encode(), hashlib.sha256).digest()
    return signing + "." + _b64(sig)


if __name__ == "__main__":
    secret = os.environ.get("SUPABASE_JWT_SECRET")
    if not secret:
        sys.exit("Set SUPABASE_JWT_SECRET first (Project Settings → API → JWT Secret).")
    print(make(secret))
