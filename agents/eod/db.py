"""PostgREST RPC client. Uses a JWT for the agent_worker DB role, never the service-role key."""
import json, os, urllib.request

class Db:
    def __init__(self):
        self.url = os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/"
        self.key = os.environ["SUPABASE_ANON_KEY"]
        self.jwt = os.environ["AGENT_WORKER_JWT"]

    def rpc(self, fn, args=None):
        req = urllib.request.Request(self.url + fn, json.dumps(args or {}).encode(), {
            "Content-Type": "application/json", "apikey": self.key,
            "Authorization": "Bearer " + self.jwt})
        with urllib.request.urlopen(req, timeout=30) as r:
            body = r.read()
            return json.loads(body) if body else None
