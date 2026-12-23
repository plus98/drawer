#!/usr/bin/env python3
"""Local server for the wardrobe app. Standard library only.

  python3 app/server.py            # then open http://localhost:8765
  python3 app/server.py --port 9000

The page itself is the React app in web/, built into web/dist (npm run build).
While developing, run `npm run dev` in web/ instead: Vite proxies /api and
/processed here.

Data:
  processed/items.json   the catalogue written by the image pipeline (read-only here)
  data/wardrobe.db       everything the person does: item edits, saved outfits,
                         what they wore, likes/dislikes. Reprocessing images never
                         touches it.
  data/settings.json     the GapGPT key for catalogue images (never sent back out)
"""

import argparse
import ipaddress
import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
from datetime import date, datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "web" / "dist"  # the built React app
# Overridable so tests can run against a copy of the data.
PROCESSED = Path(os.environ.get("WARDROBE_PROCESSED", ROOT / "processed"))
DB_PATH = Path(os.environ.get("WARDROBE_DB", ROOT / "data" / "wardrobe.db"))
SLOTS = ("outer", "top", "bottom", "dress")
# The Python that has the image pipeline's packages: the dev .venv (Linux/macOS or
# Windows layout) if present; otherwise this same Python, as in the Windows bundle.
PIPELINE_PYTHON = next(
    (p for p in (ROOT / ".venv" / "bin" / "python", ROOT / ".venv" / "Scripts" / "python.exe") if p.exists()),
    Path(sys.executable),
)
REMBG_HOME = ROOT / "rembg"  # bundled cut-out models, if any (else rembg uses ~/.rembg)
MAX_UPLOAD = 40 * 1024 * 1024
PIPELINE_LOCK = threading.Lock()  # one photo at a time: the models need most of the RAM

SETTINGS_PATH = DB_PATH.parent / "settings.json"
GAPGPT_MODELS_URL = "https://api.gapgpt.ir/v1/models"

# Item fields a person may change from the app. Anything else comes from the pipeline.
# photo_pref: "real" shows the real photo instead of the catalogue image.
EDITABLE = {
    "name", "category", "slot", "layer", "colors", "pattern", "formality", "warmth",
    "seasons", "occasions", "tags", "favorite", "archived", "user_notes", "needs_tagging",
    "photo_pref", "length_cm", "set_with",
}
PICTURE_FIELDS = ("image", "thumb", "size_cm", "canvas_cm")

SCHEMA = """
CREATE TABLE IF NOT EXISTS item_edits (
  item_id TEXT PRIMARY KEY,
  data    TEXT NOT NULL,          -- JSON object of overridden fields
  updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS outfits (
  id      TEXT PRIMARY KEY,
  name    TEXT NOT NULL,
  slots   TEXT NOT NULL,          -- JSON {outer, top, bottom, dress}
  score   REAL,
  created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS wears (
  id      TEXT PRIMARY KEY,
  day     TEXT NOT NULL,          -- YYYY-MM-DD
  slots   TEXT NOT NULL,
  created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback (
  slots_key TEXT PRIMARY KEY,     -- canonical outfit key, see outfit_key()
  verdict   INTEGER NOT NULL,     -- +1 like, -1 not for me
  updated   TEXT NOT NULL
);
"""

DB_LOCK = threading.Lock()


def lan_addresses():
    """This computer's addresses on the home network, most likely first: the one
    on the default route, then any other private IPv4 (VPN and virtual adapters
    can add extra ones)."""
    found = []
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))  # no packet is sent; this only picks the route
            found.append(s.getsockname()[0])
    except OSError:
        pass
    try:
        found += socket.gethostbyname_ex(socket.gethostname())[2]
    except OSError:
        pass
    out = []
    for ip in found:
        a = ipaddress.ip_address(ip)
        if a.is_private and not a.is_loopback and not a.is_link_local and ip not in out:
            out.append(ip)
    return out


def read_settings():
    try:
        return json.loads(SETTINGS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def write_settings(settings):
    SETTINGS_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = SETTINGS_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(settings, indent=2), encoding="utf-8")
    os.replace(tmp, SETTINGS_PATH)


def gapgpt_key():
    """From the app's settings, else the developer's .env."""
    key = (read_settings().get("gapgpt_api_key") or "").strip()
    env = ROOT / ".env"
    if not key and env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("GAPGPT_API_KEY="):
                key = line.split("=", 1)[1].strip().strip('"').strip("'")
    return key


def check_gapgpt_key(key):
    """True if GapGPT accepts the key, False if it refuses it, None if it can't be reached."""
    req = urllib.request.Request(GAPGPT_MODELS_URL, headers={"Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=20):
            return True
    except urllib.error.HTTPError as e:
        return False if e.code in (401, 403) else None
    except (urllib.error.URLError, OSError):
        return None


def pipeline_env():
    env = {**os.environ, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8"}  # Persian names on Windows too
    if REMBG_HOME.is_dir():
        env["REMBG_HOME"] = str(REMBG_HOME)
    return env


def rebuild_catalog():
    """items.json again, from the pipeline's files. Waits for any photo being processed."""
    with PIPELINE_LOCK:
        subprocess.run([str(PIPELINE_PYTHON), str(ROOT / "tools" / "build_catalog.py"), str(PROCESSED)],
                       capture_output=True, timeout=600, cwd=ROOT, env=pipeline_env())


class CatalogJobs:
    """Catalogue images (tools/catalog_image.py), one run at a time in the background.
    Requests that come in during a run wait for the next one."""

    def __init__(self):
        self.lock = threading.Lock()
        self.running = False
        self.queue = []          # ids of the current run not finished yet
        self.done = self.failed = self.total = 0
        self.error = None        # why the last run stopped, if it did
        self.next = {"ids": set(), "redo": set(), "missing": False}

    def status(self):
        with self.lock:
            waiting = self.next["ids"] | self.next["redo"]
            return {"running": self.running, "total": self.total, "done": self.done, "failed": self.failed,
                    "queue": self.queue + sorted(waiting - set(self.queue)), "missing_queued": self.next["missing"],
                    "error": self.error}

    def request(self, ids=(), redo=(), missing=False):
        with self.lock:
            self.next["ids"] |= set(ids)
            self.next["redo"] |= set(redo)
            self.next["missing"] |= bool(missing)
            if self.running:
                return
            self.running = True
        threading.Thread(target=self._loop, daemon=True).start()

    def _loop(self):
        while True:
            with self.lock:
                job = self.next
                self.next = {"ids": set(), "redo": set(), "missing": False}
                if not (job["ids"] or job["redo"] or job["missing"]):
                    self.running = False
                    return
                self.done = self.failed = self.total = 0
                self.queue = sorted(job["ids"] | job["redo"])
                self.error = None
            try:
                self._run(job)
            except Exception as e:  # never leave the job marked as running
                with self.lock:
                    self.error = str(e)[:200]

    def _run(self, job):
        key = gapgpt_key()
        if not key:
            with self.lock:
                self.error = "no_key"
            return
        args = [str(PIPELINE_PYTHON), str(ROOT / "tools" / "catalog_image.py"), "--no-build"]
        if job["ids"]:
            args += ["--ids", *sorted(job["ids"])]
        if job["redo"]:
            args += ["--redo", *sorted(job["redo"])]
        if job["missing"]:
            args.append("--missing")
        env = {**pipeline_env(), "GAPGPT_API_KEY": key, "WARDROBE_PROCESSED": str(PROCESSED)}
        proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",
                                errors="replace", cwd=ROOT, env=env)
        last_build, unbuilt = time.monotonic(), 0
        for line in proc.stdout:
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            with self.lock:
                if "total" in msg:
                    self.total, self.queue = msg["total"], msg.get("ids", [])
                elif "id" in msg:
                    self.queue = [i for i in self.queue if i != msg["id"]]
                    if msg.get("ok"):
                        self.done += 1
                        unbuilt += 1
                    else:
                        self.failed += 1
                        if "refused" in msg.get("error", ""):
                            self.error = "key_refused"
            if unbuilt and time.monotonic() - last_build > 5:  # show finished items while the rest are made
                rebuild_catalog()
                last_build, unbuilt = time.monotonic(), 0
        err = proc.stderr.read()
        proc.wait()
        if unbuilt:
            rebuild_catalog()
        with self.lock:
            self.queue = []
            if proc.returncode != 0 and not self.error:
                self.error = (err.strip().splitlines() or ["failed"])[-1][:200]


CATALOG = CatalogJobs()


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    return conn


def clean_slots(raw):
    raw = raw or {}
    slots = {k: (raw.get(k) or None) for k in SLOTS}
    return slots if any(slots.values()) else None


def outfit_key(slots):
    return "|".join(f"{k}={slots.get(k) or ''}" for k in SLOTS)


def migrate_old_outfits(conn):
    """Bring over outfits saved by the first version (data/outfits.json)."""
    old = ROOT / "data" / "outfits.json"
    if not old.exists():
        return
    for o in json.loads(old.read_text(encoding="utf-8") or "[]"):
        slots = clean_slots(o.get("slots"))
        if slots:
            conn.execute(
                "INSERT OR IGNORE INTO outfits VALUES (?,?,?,?,?)",
                (o["id"], o.get("name", "Outfit"), json.dumps(slots), o.get("score"), o.get("created", now())),
            )
    old.rename(old.with_suffix(".json.migrated"))


def load_items(conn):
    catalog = json.loads((PROCESSED / "items.json").read_text(encoding="utf-8"))
    edits = {r["item_id"]: json.loads(r["data"]) for r in conn.execute("SELECT * FROM item_edits")}
    worn = {}
    for r in conn.execute("SELECT day, slots FROM wears ORDER BY day"):
        for item_id in json.loads(r["slots"]).values():
            if item_id:
                n, _ = worn.get(item_id, (0, None))
                worn[item_id] = (n + 1, r["day"])
    out = []
    for item in catalog:
        e = edits.get(item["id"], {})
        merged = {**item, **{k: v for k, v in e.items() if k != "colors"}}
        if "colors" in e:
            merged["colors"] = {**item.get("colors", {}), **e["colors"]}
        # The catalogue image, if there is one, is what the app shows; the real photo
        # stays under "real". photo_pref "real" turns that around.
        merged["real"] = {k: merged.get(k) for k in PICTURE_FIELDS}
        ai = merged.get("ai")
        merged["showing"] = "ai" if ai and merged.get("photo_pref") != "real" else "real"
        if merged["showing"] == "ai":
            merged.update({k: ai.get(k) for k in PICTURE_FIELDS})
        # A length the person typed wins over any measurement: every picture is rescaled to it.
        if isinstance(merged.get("length_cm"), (int, float)) and merged["length_cm"] > 0:
            for pic in (merged, merged["real"], ai or {}):
                if pic.get("size_cm"):
                    f = merged["length_cm"] / pic["size_cm"]["h"]
                    pic["size_cm"] = {"w": round(pic["size_cm"]["w"] * f, 1), "h": merged["length_cm"]}
                    pic["canvas_cm"] = round(pic["canvas_cm"] * f, 1) if pic.get("canvas_cm") else None
        merged.setdefault("tags", [])
        merged.setdefault("favorite", False)
        merged.setdefault("archived", False)
        n, last = worn.get(item["id"], (0, None))
        merged["wear_count"], merged["last_worn"] = n, last
        out.append(merged)
    # Pieces of one set (a suit's jacket and trousers): a link saved on either side shows on both.
    known = {i["id"] for i in out}
    links = {}
    for i in out:
        for j in i.get("set_with") or []:
            if j in known and j != i["id"]:
                links.setdefault(i["id"], set()).add(j)
                links.setdefault(j, set()).add(i["id"])
    for i in out:
        i["set_with"] = sorted(links.get(i["id"], ()))
    return out


class Handler(SimpleHTTPRequestHandler):
    # Fixed types: Windows takes them from the registry, where .js is sometimes
    # text/plain, and browsers then refuse to run the app.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff", ".ico": "image/x-icon",
        ".webmanifest": "application/manifest+json",
    }

    def log_request(self, code="-", size="-"):
        pass  # one line per request is noise in the console; errors are still printed

    # ---------- static files: only web/dist/ and processed/ are reachable ----------
    def translate_path(self, path):
        path = path.split("?", 1)[0].split("#", 1)[0]
        if path.startswith("/processed/"):
            base, rel = PROCESSED, path[len("/processed/") :]
        else:
            base, rel = APP, path.lstrip("/")
        target = (base / rel).resolve()
        return str(target) if target.is_relative_to(base) else str(APP / "404")

    def end_headers(self):
        if not self.path.startswith("/processed/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    # ---------- helpers ----------
    def send_json(self, data, status=200):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        try:
            return json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            return None

    def route(self, method):
        parts = [p for p in self.path.split("?", 1)[0].split("/") if p]
        if len(parts) < 2 or parts[0] != "api":
            return False
        handler = getattr(self, f"api_{method}_{parts[1]}", None)
        if handler is None:
            self.send_json({"error": "not found"}, 404)
            return True
        body = self.read_json() if method in ("post", "patch") else None
        if method in ("post", "patch") and body is None:
            self.send_json({"error": "invalid JSON"}, 400)
            return True
        with DB_LOCK:
            conn = db()
            try:
                result = handler(conn, parts[2] if len(parts) > 2 else None, body)
                conn.commit()
            finally:
                conn.close()
        status, data = result if isinstance(result, tuple) else (200, result)
        self.send_json(data, status)
        return True

    def do_GET(self):
        if not self.route("get"):
            super().do_GET()

    def do_POST(self):
        if self.path.startswith("/api/photos"):
            return self.upload_photo()
        if self.path.split("?")[0] == "/api/settings":
            return self.save_settings()
        if self.path.split("?")[0] == "/api/catalog-pack":
            return self.import_catalog_pack()
        self.route("post") or self.send_json({"error": "not found"}, 404)

    def do_PATCH(self):
        self.route("patch") or self.send_json({"error": "not found"}, 404)

    def do_DELETE(self):
        if self.path.startswith("/api/photos/"):
            return self.run_pipeline(["--remove", self.path.split("?")[0].rsplit("/", 1)[1]], catalog=True)
        self.route("delete") or self.send_json({"error": "not found"}, 404)

    # ---------- photos: tools/add_photo.py does the work ----------
    def upload_photo(self):
        """POST /api/photos?action=new|view|replace&... with the image file as the body."""
        q = {k: v[0] for k, v in parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "").items()}
        length = int(self.headers.get("Content-Length", 0))
        if not 0 < length <= MAX_UPLOAD:
            self.rfile.read(length)
            return self.send_json({"error": "the photo must be 1 byte to 40 MB"}, 413)
        action, target = q.get("action"), q.get("target", "")
        args = ["--mode", "asis" if q.get("mode") == "asis" else "process"]
        if action == "new":
            args += ["--new", "--slot", q.get("slot", "top"), "--name", q.get("name", ""), "--category", q.get("category", "")]
            if q.get("layer"):
                args += ["--layer", q["layer"]]
        elif action == "view" and target:
            args += ["--view-of", target, "--view", q.get("view", "back")]
        elif action == "replace" and target:
            args += ["--replace", target]
        else:
            self.rfile.read(length)
            return self.send_json({"error": "action must be new, view or replace (with a target)"}, 400)
        if q.get("length_cm"):
            args += ["--length-cm", q["length_cm"]]
        suffix = Path(q.get("filename", "photo.jpg")).suffix.lower()[:6] or ".jpg"
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as f:
            f.write(self.rfile.read(length))
        try:
            # An image the person prepared themselves (as-is) is not redrawn by the model.
            self.run_pipeline([f.name, *args], catalog=q.get("mode") != "asis")
        finally:
            Path(f.name).unlink(missing_ok=True)

    def run_pipeline(self, args, catalog=False):
        env = pipeline_env()
        with PIPELINE_LOCK:
            run = subprocess.run([str(PIPELINE_PYTHON), str(ROOT / "tools" / "add_photo.py"), *args],
                                 capture_output=True, text=True, encoding="utf-8", errors="replace",
                                 timeout=900, cwd=ROOT, env=env)
        if run.returncode != 0:
            lines = (run.stderr or run.stdout).strip().splitlines()
            return self.send_json({"error": lines[-1] if lines else "failed"}, 422)
        result = json.loads(run.stdout.strip().splitlines()[-1])
        if catalog and result.get("item") and gapgpt_key():
            CATALOG.request(ids=[result["item"]])  # only if its main photo changed
        with DB_LOCK:
            conn = db()
            try:
                result["items"] = load_items(conn)
            finally:
                conn.close()
        self.send_json(result, 201)

    # ---------- items ----------
    def api_get_health(self, _conn, _id, _body):
        """Lets the launcher tell this app apart from anything else on the port."""
        return {"app": "wardrobe"}

    def api_get_network(self, _conn, _id, _body):
        """Where a phone on the same Wi-Fi can open the app (empty if this server
        only listens on this computer)."""
        host, port = self.server.server_address[:2]
        local_only = host not in ("0.0.0.0", "")
        urls = [] if local_only else [f"http://{ip}:{port}/" for ip in lan_addresses()]
        return {"urls": urls, "local_only": local_only}

    # ---------- catalogue images (tools/catalog_image.py) ----------
    def api_get_settings(self, _conn, _id, _body):
        key = gapgpt_key()
        return {"gapgpt_key": bool(key), "key_hint": key[-4:] if key else None}

    def save_settings(self):
        """POST /api/settings {"gapgpt_api_key": "..."}; "" removes it. The key is
        checked with GapGPT first and is never sent back to the browser."""
        body = self.read_json()
        if not isinstance(body, dict) or not isinstance(body.get("gapgpt_api_key"), str):
            return self.send_json({"error": "gapgpt_api_key missing"}, 400)
        key = body["gapgpt_api_key"].strip()
        checked = None
        if key:
            checked = check_gapgpt_key(key)
            if checked is False:
                return self.send_json({"error": "key_refused"}, 422)
        settings = read_settings()
        settings["gapgpt_api_key"] = key
        write_settings(settings)
        self.send_json({"gapgpt_key": bool(gapgpt_key()), "key_hint": key[-4:] if key else None, "checked": checked})

    def import_catalog_pack(self):
        """POST /api/catalog-pack with a pack from tools/catalog_pack.py as the body:
        catalogue images made on another copy of this wardrobe."""
        length = int(self.headers.get("Content-Length", 0))
        if not 0 < length <= 300 * 1024 * 1024:
            self.rfile.read(length)
            return self.send_json({"error": "the pack must be 1 byte to 300 MB"}, 413)
        with tempfile.NamedTemporaryFile(suffix=".zip", delete=False) as f:
            f.write(self.rfile.read(length))
        try:
            with PIPELINE_LOCK:
                run = subprocess.run([str(PIPELINE_PYTHON), str(ROOT / "tools" / "catalog_pack.py"), "import", f.name],
                                     capture_output=True, text=True, encoding="utf-8", errors="replace",
                                     timeout=900, cwd=ROOT, env={**pipeline_env(), "WARDROBE_PROCESSED": str(PROCESSED)})
        finally:
            Path(f.name).unlink(missing_ok=True)
        if run.returncode != 0:
            lines = (run.stderr or run.stdout).strip().splitlines()
            return self.send_json({"error": lines[-1] if lines else "failed"}, 422)
        result = json.loads(run.stdout.strip().splitlines()[-1])
        with DB_LOCK:
            conn = db()
            try:
                result["items"] = load_items(conn)
            finally:
                conn.close()
        self.send_json(result)

    def api_get_catalog(self, conn, _id, _body):
        items = [i for i in load_items(conn) if not i["archived"]]
        return {**CATALOG.status(), "has_key": bool(gapgpt_key()),
                "with_ai": sum(1 for i in items if i.get("ai")), "items": len(items)}

    def api_post_catalog(self, _conn, _id, body):
        """{"missing": true} for every item without one, {"redo": [ids]} for a new try."""
        if not gapgpt_key():
            return 409, {"error": "no_key"}
        redo = [i for i in body.get("redo", []) if isinstance(i, str)]
        if not (redo or body.get("missing")):
            return 400, {"error": "missing or redo"}
        CATALOG.request(redo=redo, missing=bool(body.get("missing")))
        return 202, CATALOG.status()

    def api_get_items(self, conn, _id, _body):
        return load_items(conn)

    def api_patch_items(self, conn, item_id, body):
        known = {i["id"] for i in json.loads((PROCESSED / "items.json").read_text(encoding="utf-8"))}
        if item_id not in known:
            return 404, {"error": "no such item"}
        changes = {k: v for k, v in body.items() if k in EDITABLE}
        if not changes:
            return 400, {"error": "nothing editable in request"}
        row = conn.execute("SELECT data FROM item_edits WHERE item_id=?", (item_id,)).fetchone()
        data = json.loads(row["data"]) if row else {}
        if "colors" in changes:
            changes["colors"] = {**data.get("colors", {}), **changes["colors"]}
        data.update(changes)
        conn.execute(
            "INSERT INTO item_edits VALUES (?,?,?) ON CONFLICT(item_id) DO UPDATE SET data=excluded.data, updated=excluded.updated",
            (item_id, json.dumps(data), now()),
        )
        return next(i for i in load_items(conn) if i["id"] == item_id)

    # ---------- saved outfits ----------
    def api_get_outfits(self, conn, _id, _body):
        return [
            {**dict(r), "slots": json.loads(r["slots"])}
            for r in conn.execute("SELECT * FROM outfits ORDER BY created DESC")
        ]

    def api_post_outfits(self, conn, _id, body):
        slots = clean_slots(body.get("slots"))
        if not slots:
            return 400, {"error": "empty outfit"}
        o = {
            "id": uuid.uuid4().hex[:12],
            "name": (body.get("name") or "Untitled outfit").strip()[:80],
            "slots": slots,
            "score": body.get("score"),
            "created": now(),
        }
        conn.execute("INSERT INTO outfits VALUES (?,?,?,?,?)",
                     (o["id"], o["name"], json.dumps(slots), o["score"], o["created"]))
        return 201, o

    def api_delete_outfits(self, conn, oid, _body):
        cur = conn.execute("DELETE FROM outfits WHERE id=?", (oid,))
        return (200, {"deleted": oid}) if cur.rowcount else (404, {"error": "not found"})

    # ---------- what was worn ----------
    def api_get_wears(self, conn, _id, _body):
        return [
            {**dict(r), "slots": json.loads(r["slots"])}
            for r in conn.execute("SELECT * FROM wears ORDER BY day DESC, created DESC LIMIT 200")
        ]

    def api_post_wears(self, conn, _id, body):
        slots = clean_slots(body.get("slots"))
        if not slots:
            return 400, {"error": "empty outfit"}
        day = body.get("day") or date.today().isoformat()
        try:
            date.fromisoformat(day)
        except ValueError:
            return 400, {"error": "day must be YYYY-MM-DD"}
        w = {"id": uuid.uuid4().hex[:12], "day": day, "slots": slots, "created": now()}
        conn.execute("INSERT INTO wears VALUES (?,?,?,?)", (w["id"], day, json.dumps(slots), w["created"]))
        return 201, w

    def api_delete_wears(self, conn, wid, _body):
        cur = conn.execute("DELETE FROM wears WHERE id=?", (wid,))
        return (200, {"deleted": wid}) if cur.rowcount else (404, {"error": "not found"})

    # ---------- likes / "not for me" ----------
    def api_get_feedback(self, conn, _id, _body):
        return {r["slots_key"]: r["verdict"] for r in conn.execute("SELECT * FROM feedback")}

    def api_post_feedback(self, conn, _id, body):
        slots = clean_slots(body.get("slots"))
        verdict = body.get("verdict")
        if not slots or verdict not in (-1, 0, 1):
            return 400, {"error": "need slots and verdict -1, 0 or 1"}
        key = outfit_key(slots)
        if verdict == 0:
            conn.execute("DELETE FROM feedback WHERE slots_key=?", (key,))
        else:
            conn.execute(
                "INSERT INTO feedback VALUES (?,?,?) ON CONFLICT(slots_key) DO UPDATE SET verdict=excluded.verdict, updated=excluded.updated",
                (key, verdict, now()),
            )
        return {"key": key, "verdict": verdict}


class Server(ThreadingHTTPServer):
    # On Windows SO_REUSEADDR lets a second program bind a port that is in use;
    # without it, a busy port fails cleanly and the launcher tries the next one.
    allow_reuse_address = os.name != "nt"
    daemon_threads = True


def make_server(host="127.0.0.1", port=8765):
    with DB_LOCK:
        conn = db()
        migrate_old_outfits(conn)
        conn.commit()
        conn.close()
    return Server((host, port), Handler)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--host", default="127.0.0.1")
    args = ap.parse_args()
    server = make_server(args.host, args.port)
    print(f"Wardrobe on http://localhost:{args.port}  (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
