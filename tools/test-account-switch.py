"""Linux/Docker regression for switching accounts on slow storage. No live logins."""
import http.client
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from contextlib import closing
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch


@unittest.skipIf(os.name == "nt", "Windows uses synchronous account switching")
class SwitchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory(prefix="rp-switch-")
        cls.addClassCleanup(temp.cleanup)
        cls.data = Path(temp.name) / "data"
        os.environ.update(REWARDS_APP_ROOT=temp.name, REWARDS_DATA_DIR=str(cls.data),
                          REWARDS_PORT="0", REWARDS_DISABLE_NATIVE_NOTIFICATIONS="1")
        import server
        cls.server = server
        cls.store = server.acct
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.addClassCleanup(cls.httpd.server_close)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.addClassCleanup(cls.httpd.shutdown)

    def setUp(self):
        self.first = "first@example.invalid"
        self.second = "second@example.invalid"
        for email in (self.first, self.second):
            self.store.add(email)
        self.store.switch(self.first, sync_env=True)
        self.original = self.store.ACC_FILE.read_bytes()
        self.env = self.store.ENV_FILE.read_bytes()

    def api(self, path, body=None, expected=200, authenticated=True):
        with closing(http.client.HTTPConnection("127.0.0.1", self.httpd.server_port, timeout=8)) as conn:
            headers = {"Content-Type": "application/json"}
            if authenticated:
                headers["Cookie"] = "rw_token=" + self.server.TOKEN
            conn.request("POST" if body is not None else "GET", "/api/" + path,
                         json.dumps(body) if body is not None else None, headers)
            res = conn.getresponse()
            self.assertIn(res.status, expected if isinstance(expected, tuple) else (expected,))
            return json.loads(res.read()) if expected != 403 else None

    def switch(self, email, expected=None):
        if expected is not None:
            return self.api("accounts/switch", {"email": email}, expected)
        result = self.api("accounts/switch", {"email": email}, (200, 202))
        deadline = time.monotonic() + 30
        while result.get("pending"):
            self.assertLess(time.monotonic(), deadline)
            time.sleep(.05)
            result = self.api("accounts/switch-status?job=" + result["job"])
        return result

    def test_slow_commit(self):
        started = threading.Event()
        release = threading.Event()
        fsync = os.fsync

        def slow(fd):
            if not started.is_set():
                started.set()
                release.wait(20)
            fsync(fd)

        with patch.object(os, "fsync", slow), patch.object(self.store, "save", wraps=self.store.save) as saves:
            begin = time.monotonic()
            try:
                response = self.switch(self.second, 202)
                ack = time.monotonic() - begin
                self.assertTrue(started.is_set())
                self.assertTrue(response["pending"])
                self.assertFalse(response.get("ok"))
                path = "accounts/switch-status?job=" + response["job"]
                self.api(path, expected=403, authenticated=False)
                self.assertEqual(self.api(path), response)
                self.assertEqual(self.switch(self.second.upper(), 202), response)
                self.assertFalse(self.switch(self.first)["ok"])
                self.assertFalse(self.api("accounts/switch-status?job=missing")["ok"])
                self.assertEqual(self.api("status")["accounts"]["active"], self.first)
                self.assertEqual(self.api("accounts")["active"], self.first)
                self.assertEqual(self.store.ACC_FILE.read_bytes(), self.original)
                self.assertEqual(self.store.ENV_FILE.read_bytes(), self.env)
                time.sleep(max(0, 10 - (time.monotonic() - begin)))
                self.assertTrue(self.api(path)["pending"])
            finally:
                release.set()
            deadline = time.monotonic() + 20
            while (result := self.api(path)).get("pending"):
                self.assertLess(time.monotonic(), deadline)
                time.sleep(.05)
            self.assertTrue(result["ok"])
            self.assertEqual(saves.call_count, 1)
            print(f"ack={ack:.3f}s committed={time.monotonic() - begin:.3f}s", flush=True)
        self.assertEqual(self.api("status")["accounts"]["active"], self.second)
        self.assertEqual((self.data / "accounts.json.bak").read_bytes(), self.original)
        self.assertEqual(self.store.ENV_BAK.read_bytes(), self.env)
        self.assertIn("ACCOUNT_1_EMAIL=" + self.second, self.store.ENV_FILE.read_text())
        self.assertEqual(self.api("runs")["runs"], [])

    def test_repeat_and_unknown_account_are_read_only(self):
        with patch.object(os, "fsync") as flush:
            self.assertTrue(self.switch(self.first)["ok"])
            self.assertFalse(self.switch("missing@example.invalid")["ok"])
            flush.assert_not_called()

    def test_partial_failure_and_retry(self):
        write = self.store._atomic_write

        def reject_env(path, content):
            if path == self.store.ENV_FILE:
                raise PermissionError("fixture-secret")
            write(path, content)

        with patch.object(self.store, "_atomic_write", reject_env):
            result = self.switch(self.second)
        self.assertFalse(result["ok"])
        self.assertIn("未同步", result["msg"])
        self.assertNotIn("fixture-secret", result["msg"])
        self.assertEqual(self.store.ENV_FILE.read_bytes(), self.env)
        self.assertEqual(self.api("status")["accounts"]["active"], self.second)
        self.assertTrue(self.switch(self.second)["ok"])
        self.assertIn("ACCOUNT_1_EMAIL=" + self.second, self.store.ENV_FILE.read_text())
        self.assertEqual((self.data / "accounts.json.bak").read_bytes(), self.original)

    def test_pending_failure_stays_failed_and_can_retry(self):
        gate = threading.Event()

        def reject(fd):
            gate.wait(10)
            raise PermissionError("fixture-secret")

        with patch.object(os, "fsync", reject):
            try:
                job = self.switch(self.second, 202)["job"]
            finally:
                gate.set()
            for _ in range(100):
                result = self.api("accounts/switch-status?job=" + job)
                if not result.get("pending"):
                    break
                time.sleep(.05)
            self.assertFalse(result["ok"])
            self.assertNotIn("fixture-secret", result["msg"])
        self.assertEqual(self.store.ACC_FILE.read_bytes(), self.original)
        self.assertTrue(self.switch(self.second)["ok"])
        self.assertEqual(self.api("accounts/switch-status?job=" + job), result)

    def test_write_failure_protects_primary(self):
        with patch.object(os, "fsync", side_effect=PermissionError("fixture-secret")):
            result = self.switch(self.second)
        self.assertFalse(result["ok"])
        self.assertNotIn("fixture-secret", result["msg"])
        self.assertEqual(self.store.ACC_FILE.read_bytes(), self.original)
        self.assertEqual(self.store.ENV_FILE.read_bytes(), self.env)
        self.assertTrue(self.switch(self.second)["ok"])


@unittest.skipIf(os.name == "nt", "Requires POSIX execute permissions")
class BrowserFilesTests(unittest.TestCase):
    def test_incomplete_browser_can_be_reinstalled(self):
        from panel.browser_download import complete_browser, repair_markers

        with tempfile.TemporaryDirectory(prefix="rp-browser-") as temp:
            base = Path(temp)
            manifest = base / "app/node_modules/patchright-core/browsers.json"
            manifest.parent.mkdir(parents=True)
            rows = []
            for name, binary in (("chromium", "chrome"), ("chromium-headless-shell", "chrome-headless-shell")):
                rows.append({"name": name, "revision": "42"})
                folder = base / "browser" / (name.replace("-", "_") + "-42")
                exe = folder / (binary + "-linux64") / binary
                exe.parent.mkdir(parents=True)
                exe.write_bytes(b"fixture")
                exe.chmod(0o700)
                (folder / "INSTALLATION_COMPLETE").touch()
            manifest.write_text(json.dumps({"browsers": rows}))
            full = base / "browser/chromium-42"
            shell = base / "browser/chromium_headless_shell-42"
            chrome = full / "chrome-linux64/chrome"
            headless = shell / "chrome-headless-shell-linux64/chrome-headless-shell"
            self.assertEqual(complete_browser(base), chrome)
            for file, keep in ((chrome, shell), (headless, full)):
                for problem in ("permission", "empty", "missing"):
                    with self.subTest(file=file.name, problem=problem):
                        if problem == "permission":
                            file.chmod(0o600)
                        elif problem == "empty":
                            file.write_bytes(b"")
                        else:
                            file.unlink()
                        self.assertIsNone(complete_browser(base))
                        repair_markers(base)
                        marker = file.parents[1] / "INSTALLATION_COMPLETE"
                        self.assertFalse(marker.exists())
                        self.assertTrue((keep / "INSTALLATION_COMPLETE").exists())
                        file.write_bytes(b"fixture")
                        file.chmod(0o700)
                        self.assertIsNone(complete_browser(base))
                        marker.touch()
                        self.assertEqual(complete_browser(base), chrome)


if __name__ == "__main__":
    root = Path(sys.argv.pop(1)).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[1]
    sys.path[:0] = [str(root / "panel"), str(root)]
    unittest.main(verbosity=2)
