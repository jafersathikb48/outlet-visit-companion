"""Start the app: python server.py   (Python 3.9 or newer, nothing to install)"""
import argparse
import json
import os
import sqlite3
import threading
import webbrowser
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import build

ROOT = Path(__file__).resolve().parent
MAX_BODY = 1_000_000
OUTCOMES = {"met", "absent", "closed", "one", "two"}


class Store:
    def __init__(self, path):
        self.lock = threading.Lock()
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute("CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, received TEXT NOT NULL, body TEXT NOT NULL)")
        self.db.commit()

    def add(self, records):
        """Phones resend after a lost signal, so the same id must never be stored twice."""
        now = datetime.now(timezone.utc).isoformat(timespec="seconds")
        with self.lock, self.db:
            self.db.executemany("INSERT OR IGNORE INTO records VALUES (?,?,?)",
                                [(r["id"], now, json.dumps(r, ensure_ascii=False)) for r in records])

    def all(self):
        with self.lock:
            rows = self.db.execute("SELECT received, body FROM records ORDER BY received, id").fetchall()
        return [{**json.loads(body), "received": received} for received, body in rows]


def check(records, bdms, outlets):
    """Return an error message, or None when every record is usable."""
    if not isinstance(records, list):
        return "expected a list"
    for r in records:
        if not isinstance(r, dict) or not isinstance(r.get("id"), str) or not 8 <= len(r["id"]) <= 64:
            return "bad id"
        if r.get("bdm") not in bdms or r.get("shop") not in outlets:
            return "unknown BDM or outlet"
        if r.get("outcome") not in OUTCOMES or not isinstance(r.get("end"), str):
            return "bad outcome or time"
        if r["outcome"] == "met" and not isinstance(r.get("answers"), dict):
            return "a completed visit needs its answers"
    return None


def make_handler(store, bdms, outlets):
    class Handler(SimpleHTTPRequestHandler):
        # Set here because Windows can report .js as text/plain, which browsers refuse.
        extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript",
                          ".json": "application/json", ".webmanifest": "application/manifest+json"}

        def __init__(self, *a, **k):
            super().__init__(*a, directory=str(ROOT / "docs"), **k)

        def end_headers(self):
            self.send_header("Cache-Control", "no-cache")
            super().end_headers()

        def log_message(self, *a):
            pass

        def reply(self, status, obj):
            body = json.dumps(obj, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/api/records":
                return self.reply(200, store.all())
            super().do_GET()

        def do_POST(self):
            if self.path != "/api/records":
                return self.reply(404, {"error": "not found"})
            try:
                size = int(self.headers.get("Content-Length", 0))
                if not 0 < size <= MAX_BODY:
                    return self.reply(413, {"error": "too large or empty"})
                records = json.loads(self.rfile.read(size))
            except ValueError:
                return self.reply(400, {"error": "not JSON"})
            error = check(records, bdms, outlets)
            if error:
                return self.reply(400, {"error": error})
            store.add(records)
            self.reply(200, {"ok": True})

    return Handler


class Server(ThreadingHTTPServer):
    # On Windows, address reuse lets two programs share a port silently.
    allow_reuse_address = os.name != "nt"


def start(host, port, db):
    app = build.write()
    handler = make_handler(Store(db), {b["code"] for b in app["bdms"]}, {o["code"] for o in app["outlets"]})
    for p in ([0] if port == 0 else range(port, port + 10)):
        try:
            return Server((host, p), handler)
        except OSError:
            continue
    raise SystemExit(f"Ports {port} to {port + 9} are all in use. Try: python server.py --port 9000")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--lan", action="store_true", help="let phones on the same Wi-Fi open it")
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--db", default=str(ROOT / "visits.db"))
    args = ap.parse_args()
    server = start("0.0.0.0" if args.lan else "127.0.0.1", args.port, args.db)
    url = f"http://localhost:{server.server_port}"
    print(f"Running at {url}   (Ctrl+C to stop)", flush=True)
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
