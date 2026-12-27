from http.server import ThreadingHTTPServer
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

from songapp4.dedup import DedupIndex
from songapp4.downloader import DownloadManager
from songapp4.library import LibraryManager
from songapp4.server import make_handler


class TestServerSecurity(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.music = os.path.join(self.tmp.name, "Music")
        os.makedirs(self.music, exist_ok=True)
        self.dedup = DedupIndex(
            db_path=os.path.join(self.tmp.name, "idx.db"),
            root_dir=self.music,
            enable_spotlight=False,
        )
        self.lib = LibraryManager(self.music)
        self.dm = DownloadManager(self.dedup, self.lib, root_dir=self.music, workers=1)
        self.csrf = "test-csrf-token"
        handler = make_handler(self.dm, self.lib, self.dedup, csrf_token=self.csrf, lan_mode=False)
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.dedup.close()
        self.tmp.cleanup()

    def _req(self, path, method="GET", body=None, headers=None):
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{path}",
            data=body,
            method=method,
            headers=headers or {},
        )
        return urllib.request.urlopen(req, timeout=5)

    def test_ping_and_security_headers(self):
        with self._req("/ping") as r:
            self.assertEqual(r.status, 200)
            self.assertEqual(r.read().decode(), "SHRIZZ ok")
            self.assertEqual(r.headers.get("X-Content-Type-Options"), "nosniff")
            self.assertEqual(r.headers.get("X-Frame-Options"), "SAMEORIGIN")

    def test_post_requires_csrf_token(self):
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            self._req("/refresh", method="POST", body=b"{}", headers={"Content-Type": "application/json"})
        self.assertEqual(ctx.exception.code, 403)

        with self._req(
            "/refresh",
            method="POST",
            body=b"{}",
            headers={"Content-Type": "application/json", "X-CSRF-Token": self.csrf},
        ) as r:
            self.assertEqual(r.status, 200)
            self.assertTrue(json.loads(r.read().decode())["ok"])

    def test_post_rejects_oversized_payload(self):
        big = b"{" + b"a" * (300 * 1024) + b"}"
        try:
            self._req(
                "/start",
                method="POST",
                body=big,
                headers={"Content-Type": "application/json", "X-CSRF-Token": self.csrf},
            )
            self.fail("Expected 413 or connection reset for oversized payload")
        except urllib.error.HTTPError as ctx:
            self.assertEqual(ctx.code, 413)
        except (urllib.error.URLError, ConnectionResetError):
            pass

    def test_post_rejects_mismatched_origin(self):
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            self._req(
                "/refresh",
                method="POST",
                body=b"{}",
                headers={
                    "Content-Type": "application/json",
                    "X-CSRF-Token": self.csrf,
                    "Origin": "https://evil.example.com",
                },
            )
        self.assertEqual(ctx.exception.code, 403)

    def test_proxied_request_cannot_delete_files(self):
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            self._req(
                "/delete",
                method="POST",
                body=json.dumps({"folder": "Mix", "file": "Song.mp3"}).encode(),
                headers={
                    "Content-Type": "application/json",
                    "X-CSRF-Token": self.csrf,
                    "X-Forwarded-For": "203.0.113.5",
                },
            )
        self.assertEqual(ctx.exception.code, 403)


if __name__ == "__main__":
    unittest.main()
