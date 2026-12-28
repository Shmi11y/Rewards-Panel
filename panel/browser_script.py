"""Keep browser-script settings and serialize starts from pages and the scheduler."""
from __future__ import annotations

import json
import re
import secrets
import sqlite3
import time
from contextlib import closing
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener

BRIDGE_PATH = "/api/browser-script/bridge"
BING_HOME = "https://www.bing.com/"
BROWSERS = ("msedge", "chrome", "chromium")
TICKET_SECONDS = 120
HEARTBEAT_SECONDS = 180
SCRIPT_VERSION = "1.2.5"
RUN_PROTOCOL_VERSIONS = ("1.2.0", "1.2.1", "1.2.2", "1.2.3", "1.2.4", SCRIPT_VERSION)
CHECK_SECONDS = 20
HOLD_REASONS = {
    "needs_login": "微软登录已失效或尚未登录",
    "verification_required": "微软要求完成验证",
    "earning_limited": "微软提示计分受限",
    "account_restricted": "微软提示账号异常或受限",
}


def _connect(data: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(data / "browser-script.sqlite3", timeout=5)
    conn.row_factory = sqlite3.Row
    with conn:
        conn.execute("""CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            token TEXT NOT NULL,
            open_page INTEGER NOT NULL DEFAULT 0,
            scheduled INTEGER NOT NULL DEFAULT 0,
            held TEXT,
            simulation INTEGER NOT NULL DEFAULT 0
        )""")
        if conn.execute("SELECT 1 FROM settings WHERE id = 1").fetchone() is None:
            conn.execute("INSERT OR IGNORE INTO settings (id, token) VALUES (1, ?)", (secrets.token_urlsafe(32),))
        conn.execute("""CREATE TABLE IF NOT EXISTS connections (
            browser TEXT PRIMARY KEY, version TEXT NOT NULL, page TEXT NOT NULL, seen REAL NOT NULL,
            manager TEXT NOT NULL DEFAULT ''
        )""")
        if not any(row["name"] == "manager" for row in conn.execute("PRAGMA table_info(connections)")):
            conn.execute("ALTER TABLE connections ADD COLUMN manager TEXT NOT NULL DEFAULT ''")
        if not any(row["name"] == "simulation" for row in conn.execute("PRAGMA table_info(settings)")):
            conn.execute("ALTER TABLE settings ADD COLUMN simulation INTEGER NOT NULL DEFAULT 0")
    return conn


def _settings(conn: sqlite3.Connection) -> sqlite3.Row:
    return conn.execute("SELECT * FROM settings WHERE id = 1").fetchone()


def _older_than_current(version: str) -> bool:
    if not re.fullmatch(r"[0-9]{1,4}(?:\.[0-9]{1,4}){2}", version):
        return False
    return tuple(map(int, version.split("."))) < tuple(map(int, SCRIPT_VERSION.split(".")))


def _public(conn: sqlite3.Connection, browser: str = "") -> dict:
    row = _settings(conn)
    now = time.time()
    connections = {
        item["browser"]: {"lastSeen": item["seen"], "connected": now - item["seen"] <= 150,
                          "scriptVersion": item["version"], "lastPage": item["page"], "manager": item["manager"],
                          "scriptVersionOk": item["version"] in RUN_PROTOCOL_VERSIONS,
                          "scriptUpdateAvailable": _older_than_current(item["version"])}
        for item in conn.execute("SELECT * FROM connections")
    }
    selected = connections.get(browser, {}) if browser else {}
    return {"openPage": bool(row["open_page"]), "scheduled": bool(row["scheduled"]),
            "hold": HOLD_REASONS.get(row["held"], ""), "expectedScriptVersion": SCRIPT_VERSION,
            "simulation": bool(row["simulation"]), "selectedBrowser": browser,
            "connections": connections, **selected}


def state(data: Path, browser: str = "") -> dict:
    with closing(_connect(data)) as conn:
        return _public(conn, browser)


def version_mismatch(data: Path, browser: str) -> bool:
    current = state(data, browser)
    return bool(current.get("connected") and not current.get("scriptVersionOk"))


def token(data: Path) -> str:
    with closing(_connect(data)) as conn:
        return _settings(conn)["token"]


def configure(data: Path, open_page: bool, scheduled: bool, simulation: bool, browser: str = "") -> dict:
    with closing(_connect(data)) as conn, conn:
        conn.execute("UPDATE settings SET open_page = ?, scheduled = ?, simulation = ? WHERE id = 1",
                     (open_page, scheduled, simulation))
        return _public(conn, browser)


def heartbeat(data: Path, version: str, page: str, browser: str, manager: str = "") -> None:
    if browser not in BROWSERS or page not in {"www.bing.com", "rewards.bing.com", "cn.bing.com", "bing.com"} or not version:
        return
    with closing(_connect(data)) as conn, conn:
        conn.execute("""INSERT INTO connections (browser, version, page, seen, manager) VALUES (?, ?, ?, ?, ?)
                        ON CONFLICT(browser) DO UPDATE SET version=excluded.version, page=excluded.page,
                        seen=excluded.seen, manager=excluded.manager""",
                     (browser, version[:32], page, time.time(), "Tampermonkey" if manager == "Tampermonkey" else ""))


def clean_progress(value: object) -> dict:
    if not isinstance(value, dict):
        return {}
    progress = {}
    for key, low, high in (("count", 0, 10000), ("target", 0, 10000), ("points", -10000000, 10000000)):
        number = value.get(key)
        if type(number) is int and low <= number <= high:
            progress[key] = number
    phase = value.get("phase")
    if phase in ("idle", "search", "activity", "done"):
        progress["phase"] = phase
    return progress


def hold(data: Path, reason: str) -> bool:
    with closing(_connect(data)) as conn, conn:
        return bool(conn.execute("""UPDATE settings SET held = ?
                                  WHERE id = 1 AND held IS NULL""", (reason,)).rowcount)


def resume(data: Path, browser: str = "") -> dict:
    with closing(_connect(data)) as conn, conn:
        conn.execute("UPDATE settings SET held = NULL WHERE id = 1")
        return _public(conn, browser)


def panel_online(data: Path, port: int) -> bool:
    # This capability only authenticates the browser-script endpoint.
    request = Request(f"http://127.0.0.1:{port}{BRIDGE_PATH}", data=b'{"action":"status"}',
                      headers={"Content-Type": "application/json", "X-Rewards-Script": token(data)})
    try:
        with build_opener(ProxyHandler({})).open(request, timeout=2) as response:
            result = json.loads(response.read(2048))
        return result.get("ok") is True and result.get("active") is True
    except (OSError, ValueError):
        return False
