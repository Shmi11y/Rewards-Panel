"""Check a real Windows release upgrade and recovery using isolated data."""
from __future__ import annotations

import hashlib
import http.client
import json
import os
import shutil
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

    updates.check = lambda current: ({"ok": True, "current": current, "latest": tag.removeprefix("v"), "updateAvailable": True,
                                      "tag": tag, "canDownload": True}, asset)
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


def check_upgrade(previous: Path, candidate: Path) -> None:
    previous, candidate = previous.resolve(), candidate.resolve()
    with ZipFile(candidate) as release:
        new_version = release.read("RewardsPanel/VERSION").decode().strip()
        new_server = release.read("RewardsPanel/panel/server.py")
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
        assert tuple(map(int, old_version.split("."))) < tuple(map(int, new_version.split(".")))
        data = root / "data"
        sessions = data / "sessions"
        sessions.mkdir(parents=True)
        with closing(sqlite3.connect(sessions / "sessions.db")) as db, db:
            db.execute("CREATE TABLE sessions (email TEXT, platform TEXT, updated_at INTEGER, storage_state TEXT)")
            db.execute("INSERT INTO sessions VALUES (?, ?, ?, ?)",
                       ("upgrade@example.invalid", "desktop", int(time.time() * 1000), '{"cookies":[],"origins":[]}'))
        (data / "accounts.json").write_text('{"accounts":[{"email":"upgrade@example.invalid"}]}', encoding="utf-8")
        (data / "prefs.json").write_text('{"theme":"dark","keepInTray":false}', encoding="utf-8")
        shutil.copyfile(root / "app/config.example.json", data / "config.json")
        (data / "schedule.json").write_text(json.dumps({"mode": "daily", "times": ["07:17"], "paused": True,
                                                       "pausedUntil": int(time.time() + 86400)}), encoding="utf-8")
        originals = {path: path.read_bytes() for path in (
            data / "accounts.json", data / "config.json", sessions / "sessions.db", data / "schedule.json"
        )}
        with socket.socket() as held:
            held.bind(("127.0.0.1", 0))
            port = held.getsockname()[1]
        env = dict(os.environ, REWARDS_DISABLE_NATIVE_NOTIFICATIONS="1",
                   REWARDS_PORT=str(port), REWARDS_DATA_DIR=str(data), REWARDS_APP_ROOT=str(root),
                   APPDATA=str(sandbox / "appdata"), LOCALAPPDATA=str(sandbox / "localappdata"))
        for key in ("APPDATA", "LOCALAPPDATA"):
            Path(env[key]).mkdir()

        def api(path, body=None):
            connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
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

        def verify_data():
            for path, original in originals.items():
                assert path.read_bytes() == original, path.relative_to(data)
            assert api("/api/prefs")["theme"] == "dark"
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
            assert api("/api/update/check")["canDownload"]
            assert api("/api/update/download", {"tag": "v" + new_version})["ok"]
            def ready():
                status = api("/api/update/status")
                assert status["state"] != "failed", status
                return status if status["state"] == "ready" else None

            assert wait_for(ready, "Update download never became ready")["rollback"]
            assert api("/api/update/install", {})["ok"]
            host.wait(timeout=15)
            receipt = root / "updates" / "install-result.json"
            result = wait_for(lambda: json.loads(receipt.read_bytes()) if receipt.exists() else None,
                              "Installer did not write a result")
            assert result["ok"], result
            wait_for(lambda: version_is(new_version), "New Rewards.exe did not reopen the panel")
            assert (root / "panel/server.py").read_bytes() == new_server
            verify_data()
            print(f"Updated {old_version} to {new_version}; data and paused schedule survived restart.", flush=True)

            shutdown()
            (root / "desktop.py").write_text('print("Simulated desktop startup failure", flush=True)\nraise SystemExit(91)\n',
                                             encoding="utf-8")
            launcher = root / "Rewards.exe"
            subprocess.run([str(launcher)], cwd=root, env=env, timeout=90, check=True)
            startup_log = root / "logs" / "desktop-startup.log"
            wait_for(lambda: startup_log.exists() and b"Simulated desktop startup failure" in startup_log.read_bytes(),
                     "Failed-start fixture did not run", 20)
            assert not version_is(new_version)
            shutdown()
            subprocess.run([str(root / "Restore-Previous.exe")], cwd=root, env=env,
                           input=b"YES\n", timeout=90, check=True)
            assert (root / "VERSION").read_text().strip() == old_version
            assert (root / "panel/server.py").read_bytes() == old_server
            subprocess.Popen([str(launcher)], cwd=root, env=env)
            wait_for(lambda: version_is(old_version), "Restored Rewards.exe did not reopen the previous panel")
            verify_data()
            print(f"Restored {old_version} after the simulated failure; previous panel and schedule reopened.")
        except Exception:
            for path in (log, root / "logs/launcher.log", root / "logs/desktop-startup.log"):
                if path.is_file():
                    print(f"{path.name}:\n{path.read_bytes()[-4000:].decode('utf-8', errors='replace')}", file=sys.stderr)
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
