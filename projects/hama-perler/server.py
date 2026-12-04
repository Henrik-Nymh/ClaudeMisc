#!/usr/bin/env python3
"""Local-network server for the Hama bead pattern tool.

Serves the web app and stores uploaded pictures with their pattern settings in a folder on
this PC, so phones and tablets on the same Wi-Fi can open them. Standard library only.

    python3 server.py [--port 8080] [--data DIR] [--host 0.0.0.0] [--no-browser]
"""
import argparse
import base64
import binascii
import json
import os
import re
import secrets
import shutil
import socket
import sys
import threading
import time
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

APP_DIR = Path(__file__).resolve().parent
VERSION = 1
STATIC_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
}
IMAGE_TYPES = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/bmp": ".bmp"}
EXT_TYPES = {v: k for k, v in IMAGE_TYPES.items()}
ID_RE = re.compile(r"^[A-Za-z0-9_-]{6,32}$")
MAX_BODY = 60 * 1024 * 1024
MAX_SETTINGS = 100_000
MAX_THUMB = 2 * 1024 * 1024


def now_ms():
    return int(time.time() * 1000)


def lan_ips():
    """IPv4 addresses other devices on the network can use to reach this PC."""
    ips = set()
    primary = None
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("192.168.255.255", 1))  # no packet is sent; this only picks the outgoing interface
        primary = s.getsockname()[0]
        ips.add(primary)
        s.close()
    except OSError:
        pass
    try:
        ips.update(socket.gethostbyname_ex(socket.gethostname())[2])
    except OSError:
        pass

    # Addresses phones on the wifi can never reach: loopback, link-local, VPN
    # tunnels (198.18/15) and VirtualBox's default host-only network.
    skip = ("127.", "169.254.", "0.", "198.18.", "198.19.", "192.168.56.")

    def rank(ip):
        lan = 0 if ip.startswith("192.168.") else 1 if ip.startswith("10.") else 2 if ip.startswith("172.") else 3
        return (ip != primary, lan, ip)

    return sorted((ip for ip in ips if not ip.startswith(skip)), key=rank)


class Store:
    """One folder per project: meta.json, image.<ext>, thumb.png. Deleted projects go to .trash."""

    def __init__(self, root: Path):
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()

    def _dir(self, pid):
        if not isinstance(pid, str) or not ID_RE.match(pid):
            return None
        d = self.root / pid
        return d if (d / "meta.json").is_file() else None

    @staticmethod
    def _write(path: Path, data: bytes):
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, path)

    def _read_meta(self, d: Path):
        try:
            return json.loads((d / "meta.json").read_text("utf-8"))
        except (OSError, ValueError):
            return None

    @staticmethod
    def public(meta, full=False):
        keys = ["id", "name", "created", "updated", "stats", "thumb", "mime"]
        if full:
            keys.append("settings")
        return {k: meta.get(k) for k in keys}

    def list(self):
        out = []
        for d in self.root.iterdir():
            if d.is_dir() and ID_RE.match(d.name):
                m = self._read_meta(d)
                if m:
                    out.append(self.public(m))
        out.sort(key=lambda m: m.get("updated") or 0, reverse=True)
        return out

    def get(self, pid):
        d = self._dir(pid)
        return self._read_meta(d) if d else None

    def image(self, pid):
        d = self._dir(pid)
        m = self._read_meta(d) if d else None
        if not m:
            return None, None
        p = d / m["image"]
        return (p, m.get("mime") or "application/octet-stream") if p.is_file() else (None, None)

    def thumb(self, pid):
        d = self._dir(pid)
        p = d / "thumb.png" if d else None
        return p if p and p.is_file() else None

    def create(self, name, mime, data: bytes, settings, stats, thumb):
        with self.lock:
            while True:
                pid = secrets.token_urlsafe(9)[:12]
                if ID_RE.match(pid) and not (self.root / pid).exists():
                    break
            d = self.root / pid
            d.mkdir()
            img = "image" + IMAGE_TYPES[mime]
            self._write(d / img, data)
            t = now_ms()
            meta = {"id": pid, "name": name, "created": t, "updated": t, "image": img, "mime": mime,
                    "settings": settings, "stats": stats, "thumb": False}
            if thumb:
                self._write(d / "thumb.png", thumb)
                meta["thumb"] = True
            self._write(d / "meta.json", json.dumps(meta, ensure_ascii=False).encode("utf-8"))
            return meta

    def update(self, pid, patch):
        with self.lock:
            d = self._dir(pid)
            meta = self._read_meta(d) if d else None
            if not meta:
                return None
            for k in ("name", "settings", "stats"):
                if k in patch:
                    meta[k] = patch[k]
            if patch.get("thumb"):
                self._write(d / "thumb.png", patch["thumb"])
                meta["thumb"] = True
            meta["updated"] = max(now_ms(), (meta.get("updated") or 0) + 1)
            self._write(d / "meta.json", json.dumps(meta, ensure_ascii=False).encode("utf-8"))
            return meta

    def delete(self, pid):
        with self.lock:
            d = self._dir(pid)
            if not d:
                return False
            trash = self.root / ".trash"
            trash.mkdir(exist_ok=True)
            shutil.move(str(d), str(trash / f"{pid}-{now_ms()}"))
            return True


class BadRequest(Exception):
    pass


def clean_name(v):
    s = str(v or "").strip()
    s = re.sub(r"[\x00-\x1f\x7f]", "", s)[:120]
    return s or "Uten navn"


def decode_png_data_url(v):
    if not v:
        return None
    if not isinstance(v, str) or not v.startswith("data:image/png;base64,"):
        raise BadRequest("thumb must be a PNG data URL")
    try:
        data = base64.b64decode(v.split(",", 1)[1], validate=True)
    except (binascii.Error, ValueError):
        raise BadRequest("bad thumb data")
    if len(data) > MAX_THUMB or not data.startswith(b"\x89PNG"):
        raise BadRequest("bad thumb")
    return data


def check_json_field(v, limit):
    if v is not None and len(json.dumps(v)) > limit:
        raise BadRequest("field too large")
    return v


def make_handler(store: Store, port: int):
    class Handler(BaseHTTPRequestHandler):
        server_version = "HamaPerler/1"
        protocol_version = "HTTP/1.1"

        # quiet log: skip the frequent successful reads (devices poll every few seconds)
        def log_request(self, code="-", size="-"):
            try:
                c = int(code)
            except (TypeError, ValueError):
                c = 0
            if self.command == "GET" and c < 400:
                return
            super().log_request(code, size)

        # ---- helpers ----
        def send_bytes(self, status, body: bytes, ctype, cache="no-store"):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", cache)
            self.send_header("X-Content-Type-Options", "nosniff")
            if status >= 400:
                # an error may leave an unread request body behind; don't reuse the connection
                self.send_header("Connection", "close")
                self.close_connection = True
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def send_json(self, obj, status=HTTPStatus.OK):
            self.send_bytes(status, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

        def error_json(self, status, msg):
            self.send_json({"error": msg}, status)

        def read_json(self):
            n = int(self.headers.get("Content-Length") or 0)
            if n > MAX_BODY:
                raise BadRequest("too large")
            raw = self.rfile.read(n) if n else b""
            try:
                obj = json.loads(raw.decode("utf-8") or "{}")
            except (UnicodeDecodeError, ValueError):
                raise BadRequest("invalid JSON")
            if not isinstance(obj, dict):
                raise BadRequest("expected an object")
            return obj

        def route(self):
            path = urlsplit(self.path).path
            parts = [p for p in path.split("/") if p]
            return path, parts

        # ---- methods ----
        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            path, parts = self.route()
            if parts[:1] == ["api"]:
                return self.api_get(parts[1:])
            return self.static(path)

        def do_POST(self):
            _, parts = self.route()
            try:
                if parts == ["api", "projects"]:
                    return self.create()
                return self.error_json(HTTPStatus.NOT_FOUND, "not found")
            except BadRequest as e:
                return self.error_json(HTTPStatus.BAD_REQUEST, str(e))

        def do_PUT(self):
            _, parts = self.route()
            try:
                if len(parts) == 3 and parts[:2] == ["api", "projects"]:
                    body = self.read_json()
                    patch = {}
                    if "name" in body:
                        patch["name"] = clean_name(body["name"])
                    if "settings" in body:
                        patch["settings"] = check_json_field(body["settings"], MAX_SETTINGS)
                    if "stats" in body:
                        patch["stats"] = check_json_field(body["stats"], 2000)
                    if body.get("thumb"):
                        patch["thumb"] = decode_png_data_url(body["thumb"])
                    meta = store.update(parts[2], patch)
                    if not meta:
                        return self.error_json(HTTPStatus.NOT_FOUND, "no such project")
                    return self.send_json(Store.public(meta, full=True))
                return self.error_json(HTTPStatus.NOT_FOUND, "not found")
            except BadRequest as e:
                return self.error_json(HTTPStatus.BAD_REQUEST, str(e))

        def do_DELETE(self):
            _, parts = self.route()
            if len(parts) == 3 and parts[:2] == ["api", "projects"]:
                if store.delete(parts[2]):
                    return self.send_json({"ok": True})
                return self.error_json(HTTPStatus.NOT_FOUND, "no such project")
            return self.error_json(HTTPStatus.NOT_FOUND, "not found")

        # ---- API ----
        def api_get(self, parts):
            if parts == ["info"]:
                urls = [f"http://{ip}:{port}/" for ip in lan_ips()]
                return self.send_json({"app": "hama-perler", "version": VERSION, "urls": urls, "port": port})
            if parts == ["projects"]:
                return self.send_json(store.list())
            if len(parts) >= 2 and parts[0] == "projects":
                pid = parts[1]
                if len(parts) == 2:
                    meta = store.get(pid)
                    return self.send_json(Store.public(meta, full=True)) if meta else self.error_json(HTTPStatus.NOT_FOUND, "no such project")
                if len(parts) == 3 and parts[2] == "image":
                    p, mime = store.image(pid)
                    if not p:
                        return self.error_json(HTTPStatus.NOT_FOUND, "no image")
                    return self.send_bytes(HTTPStatus.OK, p.read_bytes(), mime, "private, max-age=86400")
                if len(parts) == 3 and parts[2] == "thumb":
                    p = store.thumb(pid)
                    if not p:
                        return self.error_json(HTTPStatus.NOT_FOUND, "no thumbnail")
                    return self.send_bytes(HTTPStatus.OK, p.read_bytes(), "image/png", "no-cache")
            return self.error_json(HTTPStatus.NOT_FOUND, "not found")

        def create(self):
            body = self.read_json()
            mime = body.get("mime")
            if mime not in IMAGE_TYPES:
                raise BadRequest("unsupported image type")
            try:
                data = base64.b64decode(body.get("image") or "", validate=True)
            except (binascii.Error, ValueError):
                raise BadRequest("bad image data")
            if not data:
                raise BadRequest("empty image")
            meta = store.create(clean_name(body.get("name")), mime, data,
                                check_json_field(body.get("settings"), MAX_SETTINGS),
                                check_json_field(body.get("stats"), 2000),
                                decode_png_data_url(body.get("thumb")))
            return self.send_json(Store.public(meta, full=True), HTTPStatus.CREATED)

        # ---- static files: only the app's own web files ----
        def static(self, path):
            rel = "index.html" if path in ("", "/") else path.lstrip("/")
            target = (APP_DIR / rel).resolve()
            ok = (target.is_file() and target.suffix in STATIC_TYPES and APP_DIR in target.parents
                  and store.root not in target.parents and "test" not in target.relative_to(APP_DIR).parts)
            if not ok:
                return self.error_json(HTTPStatus.NOT_FOUND, "not found")
            return self.send_bytes(HTTPStatus.OK, target.read_bytes(), STATIC_TYPES[target.suffix], "no-cache")

    return Handler


def serve(host, port, data_dir, open_browser=True, tries=10):
    store = Store(data_dir)
    last = None
    for p in range(port, port + tries):
        try:
            httpd = ThreadingHTTPServer((host, p), make_handler(store, p))
            break
        except OSError as e:
            last = e
    else:
        raise SystemExit(f"Fant ingen ledig port fra {port} til {port + tries - 1}: {last}")
    httpd.daemon_threads = True
    port = httpd.server_address[1]
    local = f"http://localhost:{port}/"
    print("Hama perlemønster kjører.")
    print(f"  På denne PC-en:           {local}")
    ips = lan_ips()
    if host in ("0.0.0.0", "") and ips:
        for ip in ips:
            print(f"  På mobil og nettbrett:    http://{ip}:{port}/   (samme wifi)")
    elif host in ("0.0.0.0", ""):
        print("  Fant ingen nettverksadresse. Er PC-en koblet til et nettverk?")
    print(f"Bildene lagres i: {store.root}")
    print("Stopp med Ctrl+C (eller lukk vinduet).")
    sys.stdout.flush()
    if open_browser:
        threading.Timer(0.6, lambda: webbrowser.open(local)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStoppet.")
    finally:
        httpd.server_close()


def main():
    try:
        sys.stdout.reconfigure(errors="replace")
    except (AttributeError, ValueError):
        pass
    ap = argparse.ArgumentParser(description="Hama perlemønster: server for lokalnettet")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--host", default="0.0.0.0", help="0.0.0.0 = hele lokalnettet, 127.0.0.1 = bare denne PC-en")
    ap.add_argument("--data", default=str(APP_DIR / "data"), help="mappe for bilder og prosjekter")
    ap.add_argument("--no-browser", action="store_true", help="ikke åpne nettleseren ved oppstart")
    a = ap.parse_args()
    serve(a.host, a.port, Path(a.data).resolve(), open_browser=not a.no_browser)


if __name__ == "__main__":
    main()
