"""Server API tests. Run: python3 -m unittest discover -s test -p 'test_*.py' (from the project folder)."""
import base64
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402

PNG_1PX = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==")


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.store = server.Store(Path(cls.tmp.name).resolve())
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler(cls.store, 0))
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.tmp.cleanup()

    def req(self, method, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(self.base + path, data=data, method=method,
                                   headers={"Content-Type": "application/json"} if data else {})
        try:
            with urllib.request.urlopen(r) as resp:
                raw = resp.read()
                return resp.status, resp.headers.get("Content-Type"), raw
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("Content-Type"), e.read()

    def jreq(self, method, path, body=None):
        st, _, raw = self.req(method, path, body)
        return st, json.loads(raw)

    def test_static_and_info(self):
        st, ctype, raw = self.req("GET", "/")
        self.assertEqual(st, 200)
        self.assertIn("text/html", ctype)
        self.assertIn(b"Perlem", raw)
        self.assertEqual(self.req("GET", "/js/app.js")[0], 200)
        for bad in ("/server.py", "/README.md", "/test/test_server.py", "/../CLAUDE.md", "/%2e%2e/CLAUDE.md"):
            self.assertEqual(self.req("GET", bad)[0], 404, bad)
        st, info = self.jreq("GET", "/api/info")
        self.assertEqual(info["app"], "hama-perler")

    def test_project_lifecycle(self):
        img = base64.b64encode(PNG_1PX).decode()
        st, meta = self.jreq("POST", "/api/projects", {"name": "Sopp", "mime": "image/png", "image": img,
                                                        "settings": {"w": 58}, "stats": {"w": 58, "h": 58},
                                                        "thumb": "data:image/png;base64," + img})
        self.assertEqual(st, 201)
        pid = meta["id"]
        self.assertTrue(meta["thumb"])
        st, ctype, raw = self.req("GET", f"/api/projects/{pid}/image")
        self.assertEqual((st, ctype, raw), (200, "image/png", PNG_1PX))
        self.assertEqual(self.req("GET", f"/api/projects/{pid}/thumb")[0], 200)
        # image files under data/ are never served as static files
        self.assertEqual(self.req("GET", f"/{pid}/image.png")[0], 404)

        st, upd = self.jreq("PUT", f"/api/projects/{pid}", {"settings": {"w": 29}, "name": " Fluesopp\n"})
        self.assertEqual(st, 200)
        self.assertEqual(upd["settings"], {"w": 29})
        self.assertEqual(upd["name"], "Fluesopp")
        self.assertGreater(upd["updated"], meta["updated"])
        st, lst = self.jreq("GET", "/api/projects")
        self.assertIn(pid, [p["id"] for p in lst])
        self.assertNotIn("settings", lst[0])

        st, _ = self.jreq("DELETE", f"/api/projects/{pid}")
        self.assertEqual(st, 200)
        self.assertEqual(self.req("GET", f"/api/projects/{pid}")[0], 404)
        self.assertTrue(any((Path(self.tmp.name) / ".trash").iterdir()), "deleted project kept in .trash")

    def test_rejects_bad_input(self):
        self.assertEqual(self.req("POST", "/api/projects", {"mime": "text/html", "image": "AAAA"})[0], 400)
        self.assertEqual(self.req("POST", "/api/projects", {"mime": "image/png", "image": "not base64!"})[0], 400)
        self.assertEqual(self.req("PUT", "/api/projects/../../etc", {"name": "x"})[0], 404)
        self.assertEqual(self.req("GET", "/api/projects/..%2F..%2Fetc/image")[0], 404)
        self.assertEqual(self.req("PUT", "/api/projects/nosuchproject", {"name": "x"})[0], 404)


if __name__ == "__main__":
    unittest.main()
