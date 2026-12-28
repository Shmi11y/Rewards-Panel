"""Check a real Windows release upgrade and recovery using isolated data."""
from __future__ import annotations

import hashlib
import http.client
import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from contextlib import closing
from pathlib import Path
from zipfile import ZipFile


def serve_update(archive: Path, tag: str, digest: str) -> None:
    sys.path.insert(0, "panel")
    import server
    import updates

    asset = updates.Asset(tag, digest, archive.stat().st_size)
    # Only substitute the release metadata and transport. The old panel downloads,
    # verifies, creates its recovery point and launches the normal installer.
    class ArchiveResponse:
        headers = {}

        def __enter__(self):
            self.stream = archive.open("rb")
            return self

        def __exit__(self, *_):
            self.stream.close()

        def read(self, size):
            return self.stream.read(size)

        def geturl(self):
            return asset.url

    def get(url, *args, **kwargs):
        if url != asset.url:
            raise AssertionError(f"Unexpected update URL: {url}")
        return ArchiveResponse()

    # Leave the old version parser and comparison in place for the 0.x -> 1.x jump.
    def metadata(url, accept):
        if url != updates.RELEASE_API:
            raise AssertionError(f"Unexpected metadata URL: {url}")
        return json.dumps({"tag_name": tag, "assets": [
            {"name": updates.ARCHIVE, "digest": "sha256:" + digest, "size": archive.stat().st_size}
        ]})

    updates._metadata = metadata
    updates._get = get
    server._local_exit = lambda: os._exit(0)
    server.main()


def wait_for(check, message, timeout=100):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if result := check():
            return result
        time.sleep(.4)
    raise RuntimeError(message)


def check_legacy_window(root: Path, env: dict) -> None:
    # Reproduce a different installation with the same title without touching
    # any real windows. Run the restored code with its own bundled interpreter.
    script = """
import os, sys
from unittest.mock import patch
sys.path.insert(0, os.getcwd())
import desktop as d
import win32gui, win32process

with (patch.object(d.ctypes.windll.user32, 'FindWindowW', return_value=42),
      patch.object(d, 'foreground') as focus, patch.object(d, 'api') as api,
      patch.object(d, 'port_open', return_value=False) as port,
      patch.object(d, 'start_backend', side_effect=SystemExit(77)) as start):
    try:
        d.run_desktop(False)
    except SystemExit as exc:
        assert exc.code == 77
    start.assert_called_once()
    focus.assert_not_called()
    port.return_value = True
    assert d.run_desktop(False) != 0
    api.assert_not_called()
    api.return_value = {'ok': True}
    assert d.run_desktop(True) == 0
    api.assert_called_once()
    start.assert_called_once()
    focus.assert_not_called()

with (patch.object(win32gui, 'EnumWindows', lambda cb, arg: [cb(h, arg) for h in (42, 43)]),
      patch.object(win32gui, 'GetWindowText', return_value=d.TITLE),
      patch.object(win32process, 'GetWindowThreadProcessId', side_effect=[(0, 0), (0, os.getpid())])):
    assert d._own_window() == 43
"""
    subprocess.run([str(root / "runtime/python/python.exe"), "-B", "-X", "utf8", "-c", script],
                   cwd=root, env=env, check=True, timeout=15, creationflags=subprocess.CREATE_NO_WINDOW)


def check_upgrade(previous: Path, candidate: Path) -> None:
    previous, candidate = previous.resolve(), candidate.resolve()
    with ZipFile(candidate) as release:
        new_version = release.read("RewardsPanel/VERSION").decode().strip()
        new_server = release.read("RewardsPanel/panel/server.py")
        new_ui = {name.removeprefix("RewardsPanel/"): release.read(name) for name in release.namelist()
                  if name.startswith("RewardsPanel/assets/ui/") and not name.endswith("/")}
        assert "assets/ui/appearance.js" in new_ui and "assets/ui/panel.css" in new_ui
    with candidate.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()

    with tempfile.TemporaryDirectory(prefix="rewards-update-") as temporary:
        # Hosted Windows runners can expose TEMP as an 8.3 path, while WMI
        # returns the corresponding long path for installed processes.
        sandbox = Path(temporary).resolve()
        with ZipFile(previous) as archive:
            archive.extractall(sandbox)
        root = (sandbox / "RewardsPanel").resolve()
        old_version = (root / "VERSION").read_text().strip()
        old_server = (root / "panel/server.py").read_bytes()
        old_desktop = (root / "desktop.py").read_bytes()
        assert tuple(map(int, old_version.split("."))) < tuple(map(int, new_version.split(".")))
        data = root / "data"
        sessions = data / "sessions"
        sessions.mkdir(parents=True)
        emails = ["upgrade@example.invalid", "second@example.invalid"]
        now = time.time()
        with closing(sqlite3.connect(sessions / "sessions.db")) as db, db:
            db.execute("CREATE TABLE sessions (email TEXT, platform TEXT, updated_at INTEGER, storage_state TEXT)")
            db.executemany("INSERT INTO sessions VALUES (?, ?, ?, ?)",
                           [(email, "desktop", int(now * 1000), '{"cookies":[],"origins":[]}') for email in emails])
        accounts = [{"email": emails[0], "proxy_url": "http://127.0.0.1", "proxy_port": "9"},
                    {"email": emails[1], "alias": "second"}]
        (data / "accounts.json").write_text(json.dumps({"active": emails[1], "accounts": accounts}), encoding="utf-8")
        (data / "prefs.json").write_text(json.dumps({"theme": "dark", "onlyActive": True, "keepInTray": False,
                                                   "autoCheckUpdates": False, "systemNotifications": False}))
        with closing(sqlite3.connect(data / "balances.sqlite3")) as db, db:
            db.execute("CREATE TABLE balances(email TEXT PRIMARY KEY, points INTEGER, at REAL, source TEXT)")
            db.executemany("INSERT INTO balances VALUES(?,?,?,?)",
                           [(email, 4100 + i, now, "online") for i, email in enumerate(emails)])
        with closing(sqlite3.connect(data / "runs.sqlite3")) as db, db:
            db.execute("""CREATE TABLE runs(id INTEGER PRIMARY KEY, source TEXT, started_at REAL, finished_at REAL,
                       status TEXT, runner_pid INTEGER, engine_pid INTEGER, stop_requested INTEGER, exit_code INTEGER,
                       accounts TEXT, points INTEGER, reason TEXT, scheduled_at INTEGER, schedule_kind TEXT)""")
            events = [{"email": email, "status": "success", "points": i + 2, "balance": 1097 if i == 0 else 4098}
                      for i, email in enumerate(emails)]
            db.execute("INSERT INTO runs VALUES(1,'manual',?,?,'success',0,NULL,0,0,?,5,NULL,NULL,NULL)",
                       (now - 86460, now - 86400, json.dumps(events)))
        config = json.loads((root / "app/config.example.json").read_bytes())
        config["headless"] = True
        (data / "config.json").write_text(json.dumps(config))
        (data / "schedule.json").write_text(json.dumps({"mode": "daily", "times": ["07:17"], "paused": True,
                                                       "pausedUntil": int(time.time() + 86400)}), encoding="utf-8")
        originals = {path: path.read_bytes() for path in (
            data / "accounts.json", data / "config.json", sessions / "sessions.db", data / "schedule.json",
            data / "balances.sqlite3"
        )}
        with socket.socket() as held:
            held.bind(("127.0.0.1", 0))
            port = held.getsockname()[1]
        env = dict(os.environ, REWARDS_DISABLE_NATIVE_NOTIFICATIONS="1",
                   REWARDS_PORT=str(port), REWARDS_DATA_DIR=str(data), REWARDS_APP_ROOT=str(root),
                   WEBVIEW2_USER_DATA_FOLDER=str(sandbox / "ui-profile"),
                   USERPROFILE=str(sandbox), HOME=str(sandbox), APPDATA=str(sandbox / "appdata"), LOCALAPPDATA=str(sandbox / "localappdata"))
        # Force the packaged server to create its own token and load its own modules.
        for key in ("REWARDS_TOKEN", "NODE_OPTIONS", "NODE_PATH", "PYTHONPATH", "PYTHONHOME",
                    "REWARDS_USE_CHROMIUM_UI", "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"):
            env.pop(key, None)
        env["PLAYWRIGHT_BROWSERS_PATH"] = str(root / "browser")
        for key in ("APPDATA", "LOCALAPPDATA"):
            Path(env[key]).mkdir()

        def api(path, body=None):
            # Checking an update also writes a notice (SQLite busy timeout is 5s).
            timeout = 10 if path == "/api/update/check" else 3
            connection = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
            try:
                token = (data / ".api-token").read_text().strip()
                connection.request("GET" if body is None else "POST", path,
                                   None if body is None else json.dumps(body),
                                   {"Cookie": f"rw_token={token}", "Content-Type": "application/json"})
                response = connection.getresponse()
                assert response.status == 200, (path, response.status)
                return json.loads(response.read())
            finally:
                connection.close()

        def version_is(version):
            try:
                return api("/api/selftest")["portableVersion"] == version
            except (OSError, http.client.HTTPException):
                return False

        def verify_data(*, upgraded=False):
            for path, original in originals.items():
                assert path.read_bytes() == original, path.relative_to(data)
            prefs = api("/api/prefs")
            assert prefs["theme"] == "dark" and prefs["onlyActive"] and prefs["keepInTray"] is False
            status = api("/api/status")
            assert not status["running"] and status["accounts"]["active"] == emails[1]
            rows = {row["email"]: row for row in status["accounts"]["items"]}
            assert set(rows) == set(emails)
            for i, email in enumerate(emails):
                assert rows[email]["loggedIn"] and rows[email]["balance"] == 4100 + i
            assert rows[emails[0]]["hasProxy"] and rows[emails[0]]["proxyPort"] == "9"
            if upgraded:
                assert [sample["balance"] for sample in status["balanceTrend"]] == [4098, 4101]
                assert prefs["finish"] == "minimal"  # The legacy fixture has no saved finish.
            assert api("/api/config")["items"]["headless"] is True
            runs = api("/api/runs")["runs"]
            assert len(runs) == 1 and runs[0]["points"] == 5 and runs[0]["accounts"] == events
            plan = api("/api/schedule")
            assert plan["paused"] and plan["times"] == ["07:17"], plan
            wait_for(lambda: api("/api/schedule")["daemonAlive"], "Scheduler did not start", 25)

        def processes():
            # Use the candidate's same directory-scoped process discovery as the installer.
            return install.processes(root)

        def shutdown():
            for _ in range(6):
                rows = processes()
                if not rows:
                    return
                rows.sort(key=lambda row: install.scheduler_role(row, root) or 3)
                for row in rows:
                    try:
                        os.kill(row["ProcessId"], 15)
                    except ProcessLookupError:
                        pass
                    except OSError as exc:
                        # Closing the parent may have already stopped a child.
                        # Only tolerate ERROR_INVALID_PARAMETER for a vanished PID.
                        if getattr(exc, "winerror", None) != 87 or any(
                            item["ProcessId"] == row["ProcessId"] for item in processes()
                        ):
                            raise
                time.sleep(.3)
            raise RuntimeError("Isolated application processes did not exit")

        # Load process discovery from the checkout so this test never locks the
        # extracted runtime or any of the application files being updated.
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "panel"))
        import update_install as install

        log = sandbox / "panel.log"
        with log.open("wb") as output:
            host = subprocess.Popen([str(root / "runtime/python/python.exe"), "-B", "-X", "utf8", __file__,
                                     "--serve", str(candidate), "v" + new_version, digest], cwd=root, env=env,
                                    stdout=output, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
        try:
            wait_for(lambda: version_is(old_version), "Previous panel did not start")
            verify_data()
            started = time.monotonic()
            check = api("/api/update/check")
            print(f"Local update check took {time.monotonic() - started:.3f}s", flush=True)
            assert check["canDownload"] and check["updateAvailable"] and check["tag"] == "v" + new_version, check
            assert api("/api/update/download", {"tag": "v" + new_version})["ok"]
            def ready():
                status = api("/api/update/status")
                assert status["state"] != "failed", status
                return status if status["state"] == "ready" else None

            assert wait_for(ready, "Update download never became ready")["rollback"]
            assert api("/api/update/install", {})["ok"]
            host.wait(timeout=15)
            receipt = root / "updates" / "install-result.json"
            def completed_install():
                # The legacy Windows installer can still hold the receipt open
                # when it first becomes visible. Retry within wait_for's deadline.
                try:
                    status = json.loads(receipt.read_bytes())
                except (FileNotFoundError, PermissionError, json.JSONDecodeError):
                    return None
                return status if "ok" in status else None

            result = wait_for(completed_install, "Installer did not write a result")
            assert result["ok"], result
            wait_for(lambda: version_is(new_version), "New Rewards.exe did not reopen the panel")
            assert (root / "panel/server.py").read_bytes() == new_server
            for relative, expected in new_ui.items():
                assert (root / relative).read_bytes() == expected, relative
            verify_data(upgraded=True)
            print(f"Updated {old_version} to {new_version}; data and paused schedule survived restart.", flush=True)

            launcher = root / "Rewards.exe"
            wait_for(lambda: api("/api/window/close", {})["ok"], "Desktop did not become ready", 40)
            wait_for(lambda: not version_is(new_version), "Normal desktop exit failed", 30)
            wait_for(lambda: all(install.scheduler_role(row, root) for row in processes()),
                     "Desktop processes did not exit", 30)
            subprocess.Popen([str(launcher)], cwd=root, env=env)
            wait_for(lambda: version_is(new_version), "Second start failed")
            verify_data(upgraded=True)
            print("Second start preserved accounts, sessions, balances, history, config and preferences.", flush=True)
            shutdown()
            (root / "desktop.py").write_text('print("Simulated desktop startup failure", flush=True)\nraise SystemExit(91)\n',
                                             encoding="utf-8")
            # A failed desktop now leaves the launcher open with recovery actions.
            failed_launcher = subprocess.Popen([str(launcher)], cwd=root, env=env)
            startup_log = root / "logs" / "desktop-startup.log"
            wait_for(lambda: startup_log.exists() and b"Simulated desktop startup failure" in startup_log.read_bytes(),
                     "Failed-start fixture did not run", 90)
            wait_for(lambda: "桌面进程提前退出（91）" in (root / "logs/launcher.log").read_text(encoding="utf-8"),
                     "Launcher did not detect the failed desktop", 10)
            assert failed_launcher.poll() is None
            assert not version_is(new_version)
            shutdown()
            recovery = root / "updates/rollback.zip"
            original_recovery = hashlib.sha256(recovery.read_bytes()).digest()
            subprocess.run([str(root / "Restore-Previous.exe")], cwd=root, env=env,
                           input=b"YES\n", timeout=90, check=True)
            assert (root / "VERSION").read_text().strip() == old_version
            assert (root / "panel/server.py").read_bytes() == old_server
            assert hashlib.sha256(recovery.read_bytes()).digest() == original_recovery
            with ZipFile(recovery) as backup:
                assert backup.read("RewardsPanel/desktop.py") == old_desktop
            if old_version in ("0.1.38", "0.1.41"):
                check_legacy_window(root, env)
                print("Foreign title, busy port, own instance and original recovery point checked.", flush=True)
            subprocess.Popen([str(launcher)], cwd=root, env=env)
            wait_for(lambda: version_is(old_version), "Restored Rewards.exe did not reopen the previous panel")
            wait_for(lambda: api("/api/window/open", {})["ok"], "Restored desktop not ready", 40)
            verify_data()
            print(f"Restored {old_version} after the simulated failure; previous panel and schedule reopened.")
        except Exception:
            for path in (log, root / "logs/launcher.log", root / "logs/desktop-startup.log", root / "logs/desktop.log"):
                if path.is_file():
                    print(f"{path.name}: {path.stat().st_size} bytes", file=sys.stderr)
            raise
        finally:
            if host.poll() is None:
                host.kill()
                host.wait()
            shutdown()


if __name__ == "__main__":
    if sys.argv[1] == "--serve":
        serve_update(Path(sys.argv[2]), sys.argv[3], sys.argv[4])
    else:
        check_upgrade(Path(sys.argv[1]), Path(sys.argv[2]))
