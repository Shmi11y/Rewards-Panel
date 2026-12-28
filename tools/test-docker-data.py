"""Run in a disposable image with no mounted volumes or network.

docker run --rm -i --network none --entrypoint python3 rewards-panel:local -B - < tools/test-docker-data.py
"""
import http.client
import json
import os
import sqlite3
import subprocess
import tempfile
import time
from contextlib import closing
from datetime import datetime
from pathlib import Path


def check(data: Path) -> None:
    # Start just before midnight in this process and its children only.
    offset = (int(time.time()) + 100) % 86400
    os.environ["TZ"] = f"QAT{offset // 3600}:{offset // 60 % 60:02}:{offset % 60:02}"
    time.tzset()
    env = dict(os.environ, REWARDS_DATA_DIR=str(data), REWARDS_PORT="24876",
               REWARDS_DISABLE_NATIVE_NOTIFICATIONS="1", PYTHONDONTWRITEBYTECODE="1")
    # Simulate a cold start beyond the old four-second cutoff while still using real Xvfb.
    display = data / "test-bin" / "Xvfb"
    display.parent.mkdir()
    display.write_text('#!/bin/sh\nsleep 5\nexec /usr/bin/Xvfb "$@"\n', encoding="utf-8")
    display.chmod(0o700)
    env["PATH"] = str(display.parent) + os.pathsep + env["PATH"]
    default = Path("data")
    before = set(default.iterdir())
    assert not before - {default / ".keep"}, "Expected a fresh container"
    process = subprocess.Popen(["bash", "launch-linux.sh"], env=env)
    token = data / ".api-token"

    def api(path, body=None):
        with closing(http.client.HTTPConnection("127.0.0.1", 24876, timeout=8)) as client:
            client.request("POST" if body else "GET", "/api/" + path, json.dumps(body) if body else None,
                           {"Cookie": "rw_token=" + token.read_text().strip(), "Content-Type": "application/json"})
            response = client.getresponse()
            payload = json.loads(response.read())
            assert response.status == 200, (path, response.status, payload.get("msg"))
            return payload

    try:
        for _ in range(200):
            assert process.poll() is None, "Panel exited at startup"
            try:
                if token.is_file() and api("status")["schedule"]["mode"] == "manual":
                    break
            except OSError:
                pass
            time.sleep(.1)
        else:
            raise TimeoutError("Panel did not become ready")

        for link, folder in (("logs", "panel-logs"), ("app/logs", "engine-logs"), ("app/diagnostics", "diagnostics")):
            assert Path(link).is_dir() and Path(link).samefile(data / folder), link
        assert api("participation", {"mode": "reminder"})["ok"]
        # A writer must not block panel polling or leak an uncommitted reminder.
        with closing(sqlite3.connect(data / "runs.sqlite3")) as writer:
            writer.execute("BEGIN EXCLUSIVE")
            writer.execute("INSERT INTO runs (source, started_at, status, runner_pid) "
                           "VALUES ('manual', ?, 'reminded', 0)", (time.time(),))
            assert api("runs")["runs"] == []
            assert api("status")["schedule"]["mode"] == "manual"
            writer.rollback()
        slots = ["23:59", "00:00"]
        assert api("schedule", {"mode": "daily", "times": slots})["daemonAlive"]
        assert api("schedule")["participation"] == "reminder"
        deadline = time.monotonic() + 145
        while time.monotonic() < deadline:
            runs = api("runs")["runs"]
            assert len(runs) <= 2 and all(r["status"] in ("running", "reminded") for r in runs)
            if len(runs) == 2 and all(r["status"] == "reminded" for r in runs):
                break
            time.sleep(1)
        else:
            raise TimeoutError("Missing scheduled reminder")
        with closing(sqlite3.connect(data / "runs.sqlite3")) as db:
            rows = db.execute("SELECT scheduled_at,status,schedule_kind,engine_pid FROM runs ORDER BY id").fetchall()
        assert [datetime.fromtimestamp(row[0]).strftime("%H:%M") for row in rows] == slots
        assert all(row[1:] == ("reminded", "on_time", None) for row in rows)
        assert (data / "panel-logs/scheduler.log").stat().st_size > 0
        assert len(list((data / "panel-logs").glob("task-*.out"))) == 2
        assert set(default.iterdir()) == before, "Custom paths wrote into the default data directory"
        assert api("schedule", {"mode": "manual"})["ok"]
        print("PASS delayed Xvfb, concurrent reads, custom paths, two on-time reminders across midnight, no engine, default data untouched")
    finally:
        process.terminate()
        process.wait(timeout=10)


if __name__ == "__main__":
    if os.environ.get("REWARDS_CONTAINER") != "1" or os.getuid() == 0 or not Path("/.dockerenv").exists():
        raise SystemExit("Use a disposable non-root Docker container")
    with tempfile.TemporaryDirectory(prefix="rewards custom ") as folder:
        check(Path(folder))
