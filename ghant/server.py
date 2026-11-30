"""Tiny localhost-only web server that hosts the Ghant UI.

* Binds to 127.0.0.1 only - nothing on your network can reach it.
* Every API call needs a per-launch secret token, and the Host header is
  checked, so other web pages in your browser can't read or write charts.
* If Ghant is already running, launching again just re-opens the window.
* Shuts itself down shortly after the last Ghant browser tab is closed.
"""

from __future__ import annotations

import json
import os
import secrets
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from .storage import Workspace

WEB_DIR = Path(__file__).resolve().parent.parent / "web"
HOST = "127.0.0.1"
IDLE_EXIT_SECONDS = 60       # no heartbeat for this long -> quit
CLOSE_GRACE_SECONDS = 8      # tab closed -> quit unless it comes back (reload)
MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
        ".ico": "image/x-icon", ".json": "application/json",
        ".webmanifest": "application/manifest+json"}


class State:
    def __init__(self, ws: Workspace, auto_exit: bool):
        self.ws = ws
        self.token = secrets.token_urlsafe(24)
        self.auto_exit = auto_exit
        self.last_beat = time.time()
        self.seen_beat = False
        self.closing_at: float | None = None
        self.lock = threading.Lock()


def make_handler(state: State, port_ref: list):
    class Handler(BaseHTTPRequestHandler):
        server_version = "Ghant"

        def log_message(self, fmt, *args):  # keep console quiet
            if os.environ.get("GHANT_DEBUG"):
                sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

        # ----- helpers -----
        def _host_ok(self) -> bool:
            host = (self.headers.get("Host") or "").lower()
            return host in (f"127.0.0.1:{port_ref[0]}", f"localhost:{port_ref[0]}")

        def _send(self, code: int, body: bytes, ctype: str) -> None:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, obj, code: int = 200) -> None:
            self._send(code, json.dumps(obj).encode(), "application/json")

        def _err(self, code: int, msg: str) -> None:
            self._json({"error": msg}, code)

        def _authed(self, query: dict | None = None) -> bool:
            tok = self.headers.get("X-Ghant-Token") or (query or {}).get("token", [""])[0]
            return secrets.compare_digest(tok or "", state.token)

        def _body(self) -> dict:
            n = int(self.headers.get("Content-Length") or 0)
            if n > 20 * 1024 * 1024:
                raise ValueError("request too large")
            raw = self.rfile.read(n) if n else b"{}"
            return json.loads(raw.decode("utf-8") or "{}")

        # ----- routes -----
        def do_GET(self):
            if not self._host_ok():
                return self._err(403, "bad host")
            url = urlparse(self.path)
            q = parse_qs(url.query)
            if url.path.startswith("/api/"):
                if url.path == "/api/ping":           # used by the single-instance check
                    return self._json({"app": "Ghant", "ok": True})
                if not self._authed(q):
                    return self._err(401, "unauthorized")
                return self._api_get(url.path, q)
            return self._static(url.path)

        def do_POST(self):
            if not self._host_ok():
                return self._err(403, "bad host")
            url = urlparse(self.path)
            q = parse_qs(url.query)
            if not self._authed(q):
                return self._err(401, "unauthorized")
            try:
                body = self._body() if url.path != "/api/bye" else {}
                return self._api_post(url.path, body)
            except FileNotFoundError:
                return self._err(404, "not found")
            except FileExistsError as e:
                return self._err(409, str(e))
            except (ValueError, json.JSONDecodeError) as e:
                return self._err(400, str(e))
            except OSError as e:
                return self._err(500, f"could not write file: {e}")

        def _api_get(self, path: str, q: dict):
            ws = state.ws
            try:
                if path == "/api/info":
                    return self._json(ws.info())
                if path == "/api/projects":
                    return self._json({"projects": ws.list_projects(), "templates": ws.list_templates()})
                if path == "/api/project":
                    return self._json(ws.load_project(q.get("name", [""])[0], touch=q.get("peek", [""])[0] != "1"))
                if path == "/api/templates":
                    return self._json({"templates": ws.list_user_templates()})
                if path == "/api/template":
                    return self._json(ws.load_template(q.get("name", [""])[0]))
            except FileNotFoundError:
                return self._err(404, "not found")
            except (ValueError, json.JSONDecodeError) as e:
                return self._err(400, str(e))
            return self._err(404, "unknown endpoint")

        def _api_post(self, path: str, body: dict):
            ws = state.ws
            if path == "/api/heartbeat":
                with state.lock:
                    state.last_beat, state.seen_beat, state.closing_at = time.time(), True, None
                return self._json({"ok": True})
            if path == "/api/bye":
                with state.lock:
                    state.closing_at = time.time() + CLOSE_GRACE_SECONDS
                return self._json({"ok": True})
            if path == "/api/save":
                return self._json(ws.save_project(body.get("name", ""), body.get("data")))
            if path == "/api/template/save":
                return self._json(ws.save_template(body.get("name", ""), body.get("data")))
            if path == "/api/template/delete":
                ws.delete_template(body.get("name", ""))
                return self._json({"ok": True})
            if path == "/api/delete":
                ws.delete_project(body.get("name", ""))
                return self._json({"ok": True})
            if path == "/api/rename":
                return self._json({"name": ws.rename_project(body.get("old", ""), body.get("new", ""))})
            if path == "/api/export":
                return self._json({"path": ws.export(body.get("name", ""), body.get("format", ""),
                                                     body.get("content", ""))})
            if path == "/api/preferences":
                return self._json(ws.set_preferences(body.get("preferences", {})))
            if path == "/api/open-folder":
                open_folder(Path(ws.paths.get(body.get("which", ""), ws.data_dir)))
                return self._json({"ok": True})
            if path == "/api/quit":
                threading.Thread(target=lambda: (time.sleep(0.3), os._exit(0)), daemon=True).start()
                return self._json({"ok": True})
            return self._err(404, "unknown endpoint")

        def _static(self, path: str):
            path = unquote(path)
            if path in ("", "/"):
                path = "/index.html"
            f = (WEB_DIR / path.lstrip("/")).resolve()
            if WEB_DIR not in f.parents or not f.is_file():
                return self._err(404, "not found")
            data = f.read_bytes()
            if f.name == "index.html":
                data = data.replace(b"__GHANT_TOKEN__", state.token.encode())
                theme = state.ws.settings.get("preferences", {}).get("theme", "system")
                if theme not in ("light", "dark"):
                    theme = "system"
                data = data.replace(b"__GHANT_THEME__", theme.encode())
            self._send(200, data, MIME.get(f.suffix, "application/octet-stream"))

    return Handler


def open_folder(p: Path) -> None:
    p.mkdir(parents=True, exist_ok=True)
    import subprocess
    if sys.platform.startswith("win"):
        os.startfile(str(p))  # type: ignore[attr-defined]
    elif sys.platform == "darwin":
        subprocess.Popen(["open", str(p)])
    else:
        subprocess.Popen(["xdg-open", str(p)])


def _free_port(preferred: int) -> int:
    for port in (preferred, 0):
        s = socket.socket()
        try:
            s.bind((HOST, port))
            return s.getsockname()[1]
        except OSError:
            continue
        finally:
            s.close()
    raise RuntimeError("no free port")


def _existing_instance(lock: Path) -> int | None:
    try:
        port = json.loads(lock.read_text())["port"]
        with urllib.request.urlopen(f"http://{HOST}:{port}/api/ping", timeout=1.5) as r:
            if json.loads(r.read()).get("app") == "Ghant":
                return port
    except Exception:
        pass
    return None


def _watchdog(state: State, httpd) -> None:
    while True:
        time.sleep(2)
        now = time.time()
        with state.lock:
            closing = state.closing_at is not None and now >= state.closing_at
            idle = state.seen_beat and now - state.last_beat > IDLE_EXIT_SECONDS
        if closing or idle:
            httpd.shutdown()
            return


def run(open_browser: bool = True, port: int = 8765, auto_exit: bool = True) -> None:
    ws = Workspace().ensure()          # <- creates all local folders on every startup
    lock = ws.home / ".ghant-running.json"

    running = _existing_instance(lock)
    if running:
        print(f"Ghant is already running - opening http://{HOST}:{running}/")
        if open_browser:
            webbrowser.open(f"http://{HOST}:{running}/")
        return

    state = State(ws, auto_exit)
    port = _free_port(port)
    port_ref = [port]
    httpd = ThreadingHTTPServer((HOST, port), make_handler(state, port_ref))
    lock.write_text(json.dumps({"port": port, "pid": os.getpid()}))

    url = f"http://{HOST}:{port}/"
    print(f"Ghant running at {url}")
    print(f"Charts are saved in: {ws.data_dir}")
    if auto_exit:
        threading.Thread(target=_watchdog, args=(state, httpd), daemon=True).start()
    if open_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        try:
            if json.loads(lock.read_text()).get("pid") == os.getpid():
                lock.unlink()
        except Exception:
            pass
