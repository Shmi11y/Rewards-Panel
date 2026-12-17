import http.client
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import urlencode, urlsplit


def request(path, *, headers=None, body=None):
    connection = http.client.HTTPConnection("127.0.0.1", int(os.environ.get("REWARDS_PORT", "8765")), timeout=5)
    try:
        method = "POST" if body is not None else "GET"
        connection.request(method, path, json.dumps(body) if body is not None else None, headers or {})
        response = connection.getresponse()
        return response.status, response.getheaders(), response.read()
    finally:
        connection.close()


def windows_task_smoke(api, data, fixture, fetched):
    assert api("/api/risk/acknowledge", {"confirmed": True})["ok"]
    assert api("/api/participation", {"mode": "automatic"})["ok"]
    settings = api("/api/config/batch", {"items": {"browserChannel": "chromium", "headless": True}})
    assert settings["ok"], settings
    email = "package-smoke@example.invalid"
    result = api("/api/run", {"only": email})
    assert not result["ok"] and result["help"]["page"] == "accounts", result
    assert api("/api/runs")["runs"] == []
    (data / "accounts.json").write_text(json.dumps({"active": email, "accounts": [{"email": email}]}), encoding="utf-8")

    for previous, expected in enumerate((0, 23)):
        # The browser visits the fixture server, then exits at login.
        fixture.write_text(f"/?failure={previous}" if expected else "/", encoding="utf-8")
        fetched.clear()
        if previous:
            endpoint = f"/api/runs/{run['id']}"
            assert not api(endpoint + "/retry-all", {})["ok"]
            assert not api(endpoint + "/retry", {"email": "other@example.invalid"})["ok"]
            result = api(endpoint + "/retry", {"email": email})
        else:
            result = api("/api/run", {"only": email})
        assert result["ok"], result
        deadline = time.monotonic() + 50
        while time.monotonic() < deadline:
            runs = api("/api/runs")["runs"]
            if len(runs) == previous + 1 and runs[0]["finishedAt"] is not None:
                run = runs[0]
                break
            time.sleep(.2)
        else:
            raise RuntimeError(f"Packaged task did not finish: {runs}")
        log = api(f"/api/runs/{run['id']}/log")
        assert fetched.is_set() and run["exitCode"] == expected, (run, log)
        assert run["engineBrowser"] == {"selected": "chromium", "resolved": "chromium", "reason": None,
                                       "actual": ["chromium"], "failures": []}, run
        assert [account["email"] for account in run["accounts"]] == [email], run
        feedback = api(f"/api/feedback?run={run['id']}")
        assert feedback["run"]["engineBrowser"] == run["engineBrowser"], feedback
        assert email not in json.dumps(feedback), feedback
        assert log["exitCode"] == expected, log
        assert "[GET-APP-TOKEN]" not in log["text"], log
        if expected:
            assert log["firstError"] == "Error: package smoke first error", log
            assert "package smoke" not in log["errorSummary"] and email not in log["errorSummary"]
            assert str(expected) in log["errorSummary"]
            assert "Error: package smoke later error" in log["text"], log
        else:
            assert "Packaged browser opened the smoke page" in log["text"], log
            assert run["status"] == run["accounts"][0]["status"] == "partial" and run["points"] == 5
            assert "TLS" in log["errorSummary"] and email not in log["errorSummary"]
    print("Windows ZIP: authenticated task start, bundled Chromium, local navigation, exit code, browser history and error summary passed")


def main():
    platform, token_path = sys.argv[1:3]
    check_persistence = "--check-persistence" in sys.argv
    for _ in range(60):
        try:
            token = Path(token_path).read_text().strip()
            if token and request("/")[0] == 403:
                break
        except OSError:
            pass
        time.sleep(.25)
    else:
        raise RuntimeError("Panel or token did not become ready")

    assert request("/api/status")[0] == 403
    assert request("/api/status", headers={"Cookie": f"rw_token={token}suffix"})[0] == 403
    if platform != "windows":
        assert request("/api/status", headers={"Cookie": f"rw_token={token}", "Host": "invalid.example"})[0] == 403
    code, headers, html = request("/?" + urlencode({"k": token}))
    assert code == 200 and b"Rewards" in html
    cookie = next(value for name, value in headers if name.lower() == "set-cookie").split(";")[0]

    def api(path, body=None):
        code, _, data = request(path, headers={"Cookie": cookie, "Content-Type": "application/json"}, body=body)
        assert code == 200, (path, code, data)
        return json.loads(data)

    status = api("/api/status")
    assert status["app"]["platform"] == platform
    assert status["app"]["nodeOk"] and status["app"]["entryOk"]
    if platform != "windows":
        assert status["app"]["browser"] != "未安装"
    expected_version = (Path(__file__).resolve().parents[1] / "VERSION").read_text().strip()
    assert api("/api/selftest")["portableVersion"] == expected_version
    assert request("/api/browser/install")[0] == 403
    assert api("/api/browser/install")["state"] == "idle"
    invalid = api("/api/browser/install", {"mode": "manual", "proxy": "bad-proxy-secret"})
    assert not invalid["ok"] and "bad-proxy-secret" not in str(invalid)
    assert api("/api/browser/install")["state"] == "idle"
    if check_persistence:
        assert status["schedule"]["paused"] and status["schedule"]["mode"] == "daily"
        assert api("/api/prefs")["theme"] == "dark"
        for _ in range(44):
            if api("/api/schedule")["daemonAlive"]:
                break
            time.sleep(.25)
        else:
            raise RuntimeError("Restart did not recover the scheduler")
        return

    assert api("/api/prefs")["taskDirect"] is False
    assert not api("/api/network/direct", {"enabled": "false"})["ok"]
    for enabled in (True, False):
        assert api("/api/network/direct", {"enabled": enabled})["ok"]
        assert api("/api/prefs")["taskDirect"] is enabled
    assert status["schedule"]["participation"] == "reminder"
    if platform == "windows":
        preferences = api("/api/browser/preferences")
        assert preferences["ok"] and preferences["browser"] == "default"
        assert preferences["scriptUrl"].endswith(".user.js")
        script_path = urlsplit(preferences["scriptUrl"]).path
        assert request(script_path, headers={"Host": "invalid.example"})[0] == 403
        code, _, script = request(script_path)
        assert code == 200 and b"// @version" in script
        if "--check-windows-task" in sys.argv:
            data = Path(token_path).parent
            fixture = data / "smoke-target.txt"
            fetched = threading.Event()

            class TestPage(BaseHTTPRequestHandler):
                def do_GET(self):
                    if self.path != fixture.read_text(encoding="utf-8"):
                        self.send_error(404)
                        return
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=utf-8")
                    self.end_headers()
                    self.wfile.write(b"<!doctype html><title>Rewards package smoke</title>")
                    fetched.set()

            with HTTPServer(("127.0.0.1", 0), TestPage) as listener:
                worker = threading.Thread(target=listener.serve_forever, daemon=True)
                worker.start()
                try:
                    (data / "smoke-port.txt").write_text(str(listener.server_port), encoding="utf-8")
                    windows_task_smoke(api, data, fixture, fetched)
                finally:
                    listener.shutdown()
                    worker.join()
        return
    assert api("/api/config")["items"]["headless"] is True
    assert api("/api/prefs", {"theme": "dark"})["ok"]
    assert api("/api/participation", {"mode": "reminder"})["ok"]
    assert not api("/api/schedule", {"mode": "boot"})["ok"]
    assert api("/api/schedule", {"mode": "daily", "times": ["23:59"]})["daemonAlive"]
    assert api("/api/schedule/pause", {"paused": True})["paused"]
    assert api("/api/settings/backup")["backup"]["schedule"]["mode"] == "daily"


if __name__ == "__main__":
    main()
