"""Persist each task invocation and supervise the engine independently of the panel."""
from __future__ import annotations

import argparse
import ctypes
import errno
import gzip
import hashlib
import json
import os
import signal
import re
import shutil
import secrets
import sqlite3
import subprocess
import sys
import threading
import time
from collections import deque
from collections.abc import Callable
from contextlib import closing
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import NamedTemporaryFile

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
import account_holds
import windows_notifications
from panel import browser_download, browser_script

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY,
    source TEXT NOT NULL,
    started_at REAL NOT NULL,
    finished_at REAL,
    status TEXT NOT NULL,
    runner_pid INTEGER NOT NULL,
    engine_pid INTEGER,
    stop_requested INTEGER NOT NULL DEFAULT 0,
    exit_code INTEGER,
    accounts TEXT NOT NULL DEFAULT '[]',
    points INTEGER,
    reason TEXT,
    scheduled_at INTEGER,
    schedule_kind TEXT,
    participation_mode TEXT,
    script TEXT,
    script_ticket TEXT,
    script_deadline REAL,
    engine_browser TEXT
)
"""
SOURCES = ("manual", "daily", "boot")
LOGIN_FAILURES_SCHEMA = """
CREATE TABLE account_login_failures (
    email TEXT PRIMARY KEY,
    required_at REAL NOT NULL
)
"""
ACCOUNT_FAILURES = {"failed", "needs_login", "skipped", "restricted"}
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
BUSY_EXIT = 75
PREFLIGHT_EXIT = 78
RUN_LOG_LIMIT = 512 * 1024
FAILURE_OUTPUT_LIMIT = 32 * 1024
NOTIFICATION_LIMIT = 200
NOTICE_GROUP_WINDOW = 7 * 24 * 60 * 60
MAX_PAUSE_TIMESTAMP = 32_503_680_000
BROWSER_CHANNELS = ("msedge", "chrome", "chromium")
TASK_ENGINE_FILES = ("app/dist/index.js", "task-data.cjs", "task-network.cjs", "app/dist/browser/Browser.js",
                     "app/dist/util/Load.js", "app/dist/util/SessionStore.js",
                     "app/node_modules/patchright/package.json")
START_NETWORK_ERROR = "启动阶段网络连接异常"
INTERRUPTED_REASON = "任务进程已异常退出"
START_FAILURE_HELP = {
    **{f"缺少 {path}": ("请重新完整解压对应平台的发布包。", "about") for path in TASK_ENGINE_FILES},
    "缺少 Node.js": ("在「关于」运行自检。Windows 可重新完整解压便携包，Linux 请检查 Node.js 是否已安装。", "about"),
    "缺少 app/node.exe": ("在「关于」运行自检，并重新完整解压便携包。", "about"),
    "任务引擎依赖缺失": ("重新完整解压发布包。若从源码运行，请按 README 安装和构建依赖。", "about"),
    "任务配置文件缺失": ("检查数据目录中的 config.json。可重新打开面板初始化配置，再到「任务设置」核对。", "settings"),
    "任务配置文件格式无效": ("检查 config.json 是否为有效的 JSON，或从面板导入一份有效的设置备份。", "settings"),
    "没有可供引擎读取的账号": ("在「账号」检查是否已添加并启用至少一个账号。", "accounts"),
    "没有已启用的任务账号": ("请添加或启用账号。按分组运行时，请检查该分组是否有启用的账号。", "accounts"),
    "任务账号需要重新登录": ("请重新登录后再次运行。", "accounts"),
    "任务账号均已暂停": ("请到微软官网确认账号状态后手动恢复。", "accounts"),
    "无法读取账号配置": ("请在「账号」检查账号配置或数据目录权限。", "accounts"),
    "未找到 Google Chrome": ("安装 Google Chrome，或选择已安装的浏览器后再试。", "participation"),
    "未找到 Microsoft Edge": ("安装 Microsoft Edge，或选择已安装的浏览器后再试。", "participation"),
    "浏览器内核未安装或不完整": ("Windows 可在「参与模式」下载备用 Chromium。Linux 或 Docker 请按 README 核对安装步骤。", "participation"),
    "浏览器缺少系统依赖": ("在 Linux 上按 README 补装 Chromium 系统依赖。若使用 Docker，请检查镜像是否完整。", "about"),
    "系统拒绝启动 Node.js": ("检查程序目录的执行权限，以及系统安全软件是否拦截了 Node.js。", "about"),
    "Node.js 无法在此系统上启动": ("确认安装包与系统架构匹配，并重新完整解压程序。", "about"),
    "任务运行时 Node.js 无法启动": ("请检查运行时安装和执行权限。", "about"),
}


def windows_browser_paths() -> dict[str, str]:
    pf = Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
    pf86 = Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"))
    local = os.environ.get("LOCALAPPDATA")
    locations = {"msedge": ("Microsoft/Edge/Application/msedge.exe", pf86, pf),
                 "chrome": ("Google/Chrome/Application/chrome.exe", pf, pf86)}
    paths = {}
    for channel, (relative, *roots) in locations.items():
        candidates = [root / relative for root in roots]
        if local:
            candidates.append(Path(local) / relative)
        paths[channel] = next((str(path) for path in candidates if path.is_file()), "")
    return paths


def windows_default_browser_channel() -> str:
    if os.name != "nt":
        return ""
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                            r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice") as key:
            progid = str(winreg.QueryValueEx(key, "ProgId")[0]).lower()
    except OSError:
        return ""
    return {"msedgehtm": "msedge", "chromehtml": "chrome"}.get(progid, "")


def configured_browser_channel(data: Path) -> str:
    try:
        value = json.loads((data / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ""
    channel = value.get("browserChannel") if isinstance(value, dict) else None
    return channel if channel in BROWSER_CHANNELS else ""


def engine_browser_channel(data: Path, paths: dict[str, str] | None = None) -> str:
    return engine_browser_choice(data, paths)["resolved"]


def engine_browser_choice(data: Path, paths: dict[str, str] | None = None) -> dict:
    channel = configured_browser_channel(data)
    selected = channel or "default"
    if os.name != "nt" or channel == "chromium":
        return {"selected": selected, "resolved": "chromium",
                "reason": "platform" if channel in {"msedge", "chrome"} else None}
    if paths is None:
        paths = windows_browser_paths()
    if paths.get(channel):
        return {"selected": selected, "resolved": channel, "reason": None}
    default = windows_default_browser_channel()
    resolved = default if paths.get(default) else next((name for name, path in paths.items() if path), "chromium")
    reason = "selected_missing" if channel else "default_unavailable" if resolved != default else None
    return {"selected": selected, "resolved": resolved, "reason": reason}


def bundled_browser_available(root: Path, *, headless: bool) -> bool:
    return browser_download.installed_browser(root, headless=headless) is not None


def _log_file(data: Path, run_id: int) -> Path:
    return data / "run-logs" / f"{run_id}.log"


NOTICE_TYPES = {"success", "failed", "login", "update", "scheduler", "restriction", "reminder"}
PARTICIPATION_MODES = {"reminder", "browser", "automatic"}


def _notices(data: Path) -> sqlite3.Connection:
    data.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(data / "notices.sqlite3", timeout=5)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("""CREATE TABLE IF NOT EXISTS notices (
        id INTEGER PRIMARY KEY, event TEXT UNIQUE, category TEXT NOT NULL, runId INTEGER,
        title TEXT NOT NULL, message TEXT NOT NULL, createdAt REAL NOT NULL, read INTEGER NOT NULL DEFAULT 0,
        fingerprint TEXT, count INTEGER NOT NULL DEFAULT 1
    )""")
    additions = {"fingerprint": "TEXT", "count": "INTEGER NOT NULL DEFAULT 1"}
    if additions.keys() - {row["name"] for row in conn.execute("PRAGMA table_info(notices)")}:
        with conn:
            conn.execute("BEGIN IMMEDIATE")
            columns = {row["name"] for row in conn.execute("PRAGMA table_info(notices)")}
            for name, definition in additions.items():
                if name not in columns:
                    conn.execute(f"ALTER TABLE notices ADD COLUMN {name} {definition}")
    conn.execute("CREATE TABLE IF NOT EXISTS muted (category TEXT PRIMARY KEY)")
    conn.execute("""CREATE TABLE IF NOT EXISTS merged_notice_events (
        event TEXT PRIMARY KEY, noticeId INTEGER NOT NULL REFERENCES notices(id) ON DELETE CASCADE
    )""")
    conn.execute("CREATE INDEX IF NOT EXISTS merged_notice_id ON merged_notice_events(noticeId)")
    return conn


def record_notice(data: Path, category: str, title: str, message: str, *,
                  run_id: int | None = None, event: str | None = None, fingerprint: str | None = None) -> bool:
    """Record a notice and suppress repeated actionable failures in the banner."""
    try:
        with closing(_notices(data)) as conn, conn:
            conn.execute("BEGIN IMMEDIATE")
            now = time.time()
            if event and conn.execute("SELECT 1 FROM notices WHERE event = ? UNION ALL "
                                      "SELECT 1 FROM merged_notice_events WHERE event = ?", (event, event)).fetchone():
                return False
            if fingerprint and run_id is not None and event:
                existing = conn.execute(
                    "SELECT id FROM notices WHERE category = ? AND fingerprint = ? AND createdAt >= ? "
                    "ORDER BY createdAt DESC, id DESC LIMIT 1", (category, fingerprint, now - NOTICE_GROUP_WINDOW),
                ).fetchone()
                if existing:
                    conn.execute(
                        "UPDATE notices SET runId = ?, message = ?, createdAt = ?, count = count + 1, read = 0 WHERE id = ?",
                        (run_id, message, now, existing["id"]),
                    )
                    conn.execute("INSERT INTO merged_notice_events VALUES (?, ?)", (event, existing["id"]))
                    return False
            result = conn.execute(
                "INSERT INTO notices(event, category, runId, title, message, createdAt, fingerprint) VALUES(?,?,?,?,?,?,?)",
                (event, category, run_id, title, message, now, fingerprint),
            )
            conn.execute("DELETE FROM notices WHERE id NOT IN (SELECT id FROM notices ORDER BY createdAt DESC, id DESC LIMIT ?)",
                         (NOTIFICATION_LIMIT,))
            return bool(result.rowcount) and conn.execute(
                "SELECT 1 FROM muted WHERE category = ?", (category,),
            ).fetchone() is None
    except (OSError, sqlite3.Error):
        return True


def read_notifications(data: Path) -> dict:
    if not (data / "notices.sqlite3").is_file():
        return {"notifications": [], "muted": [], "unread": 0}
    with closing(_notices(data)) as conn:
        rows = [dict(row) for row in conn.execute(
            "SELECT id, category, runId, title, message, createdAt, read, count FROM notices ORDER BY createdAt DESC, id DESC")]
        muted = [row[0] for row in conn.execute("SELECT category FROM muted")]
    return {"notifications": rows, "muted": muted,
            "unread": sum(not row["read"] and row["category"] not in muted for row in rows)}


def change_notifications(data: Path, action: str, muted=None) -> dict:
    with closing(_notices(data)) as conn, conn:
        if action == "clear":
            conn.execute("DELETE FROM notices")
        elif action == "read":
            conn.execute("UPDATE notices SET read=1")
        elif action == "preferences":
            if not isinstance(muted, list) or any(not isinstance(key, str) or key not in NOTICE_TYPES for key in muted):
                return {"ok": False, "msg": "通知类型不合法"}
            conn.execute("DELETE FROM muted")
            conn.executemany("INSERT OR IGNORE INTO muted VALUES (?)", [(key,) for key in muted])
        else:
            return {"ok": False, "msg": "未知通知操作"}
    return {"ok": True, **read_notifications(data)}


def progress(data: Path, run: dict, history: list[dict]) -> dict:
    rows, _, _, _, _ = _read_events(data / "run-events" / str(run["id"]))
    accounts = list(rows.values())
    elapsed = max(0, round(time.time() - run["startedAt"]))
    completed = sum(row["status"] not in {"started", "pending"} for row in accounts)
    previous = next((item for item in history if item["id"] != run["id"]
                     and item["status"] == "success" and item["source"] == run["source"]
                     and {row["email"].casefold() for row in item["accounts"]} == set(rows)), None)
    estimate = None
    if previous and previous["finishedAt"]:
        remaining = round(previous["finishedAt"] - previous["startedAt"]) - elapsed
        if remaining > 0:
            estimate = remaining
    return {"runId": run["id"], "accounts": accounts, "completed": completed, "total": len(accounts),
            "elapsedSeconds": elapsed, "remainingSeconds": estimate}


def task_direct(data: Path) -> bool:
    try:
        prefs = json.loads((data / "prefs.json").read_text(encoding="utf-8"))
        return isinstance(prefs, dict) and prefs.get("taskDirect") is True
    except (OSError, ValueError):
        return False


def task_network_env(data: Path, env: dict) -> dict:
    direct = task_direct(data)
    result = dict(env, REWARDS_TASK_DIRECT="1" if direct else "0")
    if direct:
        for key in list(result):
            if key.lower() in {"http_proxy", "https_proxy", "all_proxy"}:
                del result[key]
        result["NO_PROXY"] = result["no_proxy"] = "*"
    return result


def node_path(root: Path) -> Path | None:
    if os.name == "nt":
        return root / "app" / "node.exe"
    node = shutil.which("node")
    return Path(node) if node else None


def node_version(node: Path | None) -> tuple[bool, str]:
    if node is None or not node.is_file():
        return False, "缺少 Node.js"
    try:
        result = subprocess.run([str(node), "-v"], capture_output=True, timeout=10, creationflags=NO_WINDOW)
    except (OSError, subprocess.SubprocessError) as error:
        return False, str(error)[:80]
    detail = (result.stdout or result.stderr).decode("utf-8", errors="replace").strip()
    return result.returncode == 0, detail or "无输出"


def task_preflight(root: Path, data: Path, only: list[str] | None,
                   load_accounts: Callable[[], dict]) -> tuple[str, list[dict]] | None:
    node = node_path(root)
    if node is None or not node.is_file():
        return "缺少 Node.js", []
    if not node_version(node)[0]:
        return "任务运行时 Node.js 无法启动", []
    if missing := next((path for path in TASK_ENGINE_FILES if not (root / path).is_file()), None):
        return f"缺少 {missing}", []
    try:
        config = json.loads((data / "config.json").read_text(encoding="utf-8"))
        if not isinstance(config, dict):
            raise ValueError("Invalid config")
    except FileNotFoundError:
        return "任务配置文件缺失", []
    except (OSError, ValueError):
        return "任务配置文件格式无效", []
    if engine_browser_choice(data)["resolved"] == "chromium" and not bundled_browser_available(
        root, headless=config.get("headless") is True
    ):
        return "浏览器内核未安装或不完整", []

    selected = {email.casefold() for email in only} if only is not None else None
    try:
        targets = [row for row in load_accounts()["accounts"] if row.get("enabled", True)
                   and isinstance(row.get("email"), str) and row["email"]
                   and (selected is None or row["email"].casefold() in selected)]
        if not targets:
            return "没有已启用的任务账号", []
        available = []
        held = []
        for row in targets:
            email = row["email"]
            if hold := account_holds.get(data, email):
                held.append({"email": email, "status": "held", "restriction": hold["reason"], "points": None})
            else:
                available.append(row)
        if not available:
            return "任务账号均已暂停", held
        failures = account_login_failures(data)
        needs_login = []
        for row in available:
            last_login = row.get("lastLogin")
            failed_at = failures.get(row["email"].casefold(), 0)
            if failed_at > (last_login if type(last_login) is int else 0):
                needs_login.append({"email": row["email"], "status": "needs_login", "points": None,
                                    "loginRequiredAt": failed_at})
        if len(needs_login) == len(available):
            return "任务账号需要重新登录", needs_login
    except OSError:
        return "无法读取账号配置", []
    return None


def process_alive(pid: int) -> bool:
    if not pid or pid < 0:
        return False
    if os.name != "nt":
        try:
            os.kill(pid, 0)
            return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0] != "Z"
        except PermissionError:
            return True
        except ProcessLookupError:
            return False
        except FileNotFoundError:
            return False
    kernel = ctypes.windll.kernel32
    open_process = kernel.OpenProcess
    open_process.restype = ctypes.c_void_p
    handle = open_process(0x1000, False, pid)
    if not handle:
        return False
    code = ctypes.c_ulong()
    try:
        return bool(kernel.GetExitCodeProcess(ctypes.c_void_p(handle), ctypes.byref(code))) and code.value == 259
    finally:
        kernel.CloseHandle(ctypes.c_void_p(handle))


def _connect(data: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(data / "runs.sqlite3", timeout=5)
    conn.row_factory = sqlite3.Row
    return conn


def _run_pid(row: sqlite3.Row) -> int:
    return next((pid for pid in (row["runner_pid"], row["engine_pid"]) if process_alive(pid)), 0)


def _active_run(conn: sqlite3.Connection) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM runs WHERE status = 'running'").fetchone()


def _settle_interrupted(conn: sqlite3.Connection, row: sqlite3.Row, now: float) -> None:
    stopped = bool(row["stop_requested"])
    conn.execute("UPDATE runs SET status = ?, finished_at = ?, reason = ? WHERE id = ? AND status = 'running'",
                 ("stopped" if stopped else "interrupted", now, None if stopped else INTERRUPTED_REASON, row["id"]))


def active_task_pid(data: Path, *, legacy_only: bool = False) -> int:
    try:
        pid = int((data / "task.pid").read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        pid = 0
    if (data / "runs.sqlite3").is_file():
        with closing(_connect(data)) as conn:
            if conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'runs'").fetchone():
                if not legacy_only and (row := _active_run(conn)) and (active_pid := _run_pid(row)):
                    return active_pid
                if pid and conn.execute("SELECT 1 FROM runs WHERE runner_pid = ? OR engine_pid = ?", (pid, pid)).fetchone():
                    return 0
    # Older runners may write task.pid without creating a history record.
    return pid if process_alive(pid) else 0


def participation(data: Path) -> str:
    """Return the saved mode, defaulting to reminders until automation is explicitly selected."""
    data.mkdir(parents=True, exist_ok=True)
    with closing(_connect(data)) as conn, conn:
        if conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'participation'").fetchone():
            return conn.execute("SELECT mode FROM participation WHERE id = 1").fetchone()[0]
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("CREATE TABLE IF NOT EXISTS participation (id INTEGER PRIMARY KEY, mode TEXT NOT NULL)")
        legacy = any((data / name).is_file() for name in ("accounts.json", ".env", "schedule.json"))
        if not legacy and conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'runs'").fetchone():
            legacy = conn.execute("SELECT 1 FROM runs LIMIT 1").fetchone() is not None
        conn.execute("INSERT OR IGNORE INTO participation VALUES (1, ?)", ("pending" if legacy else "reminder",))
        conn.execute(SCHEMA)
        return conn.execute("SELECT mode FROM participation WHERE id = 1").fetchone()[0]


def set_participation(data: Path, mode) -> dict:
    if not isinstance(mode, str) or mode not in PARTICIPATION_MODES:
        return {"ok": False, "msg": "参与模式不合法"}
    participation(data)
    with closing(_connect(data)) as conn, conn:
        _begin_write(conn)
        current = conn.execute("SELECT mode FROM participation WHERE id = 1").fetchone()[0]
        if current == mode:
            return {"ok": True, "participation": mode}
        _expire_browser_runs(conn, time.time())
        if conn.execute("SELECT 1 FROM runs WHERE status = 'script_running'").fetchone():
            return {"ok": False, "msg": "请先在 Rewards 助手中暂停或停止当前任务"}
        active = _active_run(conn)
        if active and _run_pid(active):
            return {"ok": False, "msg": "请等待当前任务结束，或先停止任务"}
        conn.execute("UPDATE participation SET mode = ? WHERE id = 1", (mode,))
    return {"ok": True, "participation": mode}


def _begin_write(conn: sqlite3.Connection) -> None:
    conn.execute("BEGIN IMMEDIATE")
    conn.execute(SCHEMA)
    columns = {row["name"] for row in conn.execute("PRAGMA table_info(runs)")}
    if "scheduled_at" not in columns:
        conn.execute("ALTER TABLE runs ADD COLUMN scheduled_at INTEGER")
    if "schedule_kind" not in columns:
        conn.execute("ALTER TABLE runs ADD COLUMN schedule_kind TEXT")
    for name, definition in {"participation_mode": "TEXT", "script": "TEXT",
                             "script_ticket": "TEXT", "script_deadline": "REAL", "engine_browser": "TEXT"}.items():
        if name not in columns:
            conn.execute(f"ALTER TABLE runs ADD COLUMN {name} {definition}")
    conn.execute("""CREATE UNIQUE INDEX IF NOT EXISTS runs_scheduled_slot
                    ON runs(scheduled_at) WHERE schedule_kind != 'retry'""")
    if not _has_login_failures_table(conn):
        conn.execute(LOGIN_FAILURES_SCHEMA)
        _store_login_failures(conn, _historical_login_failures(conn))


def _has_login_failures_table(conn: sqlite3.Connection) -> bool:
    return conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'account_login_failures'").fetchone() is not None


def _login_failures(accounts: list[dict], finished_at: float) -> dict[str, float]:
    return {row["email"].casefold(): row.get("loginRequiredAt", finished_at * 1000)
            for row in accounts if row["status"] == "needs_login"}


def _historical_login_failures(conn: sqlite3.Connection) -> dict[str, float]:
    failures: dict[str, float] = {}
    rows = conn.execute("""SELECT accounts, finished_at FROM runs
                           WHERE finished_at IS NOT NULL AND accounts LIKE '%"needs_login"%'""")
    for row in rows:
        try:
            accounts = json.loads(row["accounts"])
            for email, required_at in _login_failures(accounts, row["finished_at"]).items():
                failures[email] = max(required_at, failures.get(email, 0))
        except (TypeError, ValueError, KeyError):
            continue
    return failures


def _store_login_failures(conn: sqlite3.Connection, failures: dict[str, float]) -> None:
    conn.executemany(
        """INSERT INTO account_login_failures(email, required_at) VALUES (?, ?)
           ON CONFLICT(email) DO UPDATE SET required_at = MAX(required_at, excluded.required_at)""",
        failures.items(),
    )


def account_login_failures(data: Path) -> dict[str, float]:
    if not (data / "runs.sqlite3").is_file():
        return {}
    try:
        with closing(_connect(data)) as conn:
            conn.execute("BEGIN")
            if _has_login_failures_table(conn):
                return dict(conn.execute("SELECT email, required_at FROM account_login_failures"))
            if conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'runs'").fetchone():
                return _historical_login_failures(conn)
    except sqlite3.Error:
        pass
    return {}


def processed_slots(data: Path, since: int) -> set[int]:
    if not (data / "runs.sqlite3").is_file():
        return set()
    with closing(_connect(data)) as conn:
        if not any(row["name"] == "scheduled_at" for row in conn.execute("PRAGMA table_info(runs)")):
            return set()
        rows = conn.execute(
            "SELECT scheduled_at FROM runs WHERE scheduled_at >= ? AND schedule_kind != 'retry'", (since,)
        )
        return {row[0] for row in rows}


def scheduled_retry_state(data: Path, slot: int) -> str:
    if not (data / "runs.sqlite3").is_file():
        return "retry"
    with closing(_connect(data)) as conn:
        if not any(row["name"] == "scheduled_at" for row in conn.execute("PRAGMA table_info(runs)")):
            return "retry"
        row = conn.execute("SELECT * FROM runs WHERE scheduled_at = ? ORDER BY id DESC LIMIT 1", (slot,)).fetchone()
    if not row:
        return "retry"
    if row["status"] == "running" and _run_pid(row):
        return "running"
    if row["stop_requested"] or row["exit_code"] == PREFLIGHT_EXIT:
        return "done"
    if row["status"] == "failed" and row["reason"] == START_NETWORK_ERROR:
        return "retry"
    if (row["status"] in {"running", "interrupted", "failed"} and not row["engine_pid"]
            and row["reason"] not in START_FAILURE_HELP):
        return "retry"
    return "done"


def _expire_browser_runs(conn: sqlite3.Connection, now: float) -> None:
    conn.execute("""UPDATE runs SET
        reason = CASE status WHEN 'script_waiting' THEN '未收到 Rewards 助手响应，请检查脚本版本和权限。'
                             ELSE '已 180 秒未收到助手的任务进度或结束原因，请检查原标签页和助手连接。' END,
        status = CASE status WHEN 'script_waiting' THEN 'script_unclaimed' ELSE 'interrupted' END,
        finished_at = script_deadline, script_ticket = NULL, script_deadline = NULL
        WHERE script_deadline <= ? AND status IN ('script_waiting', 'script_running')""", (now,))


def prepare_browser_open(data: Path, browser: str, *, trigger: str, run_id: int | None = None) -> tuple[int | None, str]:
    """Write the record before navigation so even an immediate script claim can find it."""
    state = browser_script.state(data)
    now = time.time()
    waiting = state["scheduled" if trigger == "schedule" else "openPage"] and not state["hold"]
    if trigger == "schedule" and not waiting:
        return None, ""
    status = "script_waiting" if waiting else "assisted"
    metadata = json.dumps({"browser": browser, "trigger": trigger, "lastSeen": None})
    ticket = secrets.token_urlsafe(18) if waiting else ""
    deadline = now + browser_script.TICKET_SECONDS if waiting else None
    note = "已打开浏览器，等待 Rewards 助手接手" if waiting else "已打开 Rewards，等待用户在网页中操作"
    with closing(_connect(data)) as conn, conn:
        _begin_write(conn)
        _expire_browser_runs(conn, now)
        conn.execute("""DELETE FROM runs WHERE script IS NOT NULL AND started_at < ?
                        AND id != (SELECT MAX(id) FROM runs)
                        AND status NOT IN ('script_waiting', 'script_running')""", (_history_start(),))
        if waiting and _browser_start_blocked(conn, now, automatic=True, simulation=state["simulation"]):
            return None, ""
        if run_id is None:
            run_id = conn.execute("""INSERT INTO runs(source, started_at, runner_pid, status,
                schedule_kind, participation_mode, reason, finished_at, script, script_ticket, script_deadline)
                VALUES ('manual', ?, 0, ?, 'browser_assist', 'browser', ?, ?, ?, ?, ?)""",
                (now, status, note, None if waiting else now, metadata, ticket or None, deadline)).lastrowid
        else:
            conn.execute("""UPDATE runs SET status = ?, reason = ?, finished_at = ?, script = ?,
                            script_ticket = ?, script_deadline = ? WHERE id = ?""",
                         (status, note, None if waiting else now, metadata, ticket or None, deadline, run_id))
    return run_id, ticket


def _browser_start_blocked(conn: sqlite3.Connection, now: float, *, automatic: bool,
                           simulation: bool, exclude: int | None = None) -> bool:
    if conn.execute("""SELECT 1 FROM runs WHERE status IN ('script_waiting', 'script_running')
                       AND id IS NOT ?""", (exclude,)).fetchone():
        return True
    if automatic:
        return any(
            (meta := json.loads(row[0])).get("automatic") and meta.get("simulated", False) == simulation
            for row in conn.execute("SELECT script FROM runs WHERE script IS NOT NULL AND MAX(started_at, COALESCE(finished_at, 0)) >= ?",
                                    (now - browser_script.TICKET_SECONDS,))
        )
    return False


def pending_browser_schedule(data: Path, ticket: str) -> bool:
    if not (data / "runs.sqlite3").is_file():
        return False
    with closing(_connect(data)) as conn:
        if not any(row["name"] == "script_ticket" for row in conn.execute("PRAGMA table_info(runs)")):
            return False
        return conn.execute("""SELECT 1 FROM runs WHERE script_ticket = ? AND status = 'script_waiting'
                               AND source IN ('daily', 'boot')""", (ticket,)).fetchone() is not None


def claim_browser_run(data: Path, *, browser: str, trigger: str, ticket: str | None,
                      resume_id: int | None, progress: dict, simulation: dict | None,
                      settings: dict) -> tuple[int, str] | None:
    now = time.time()
    with closing(_connect(data)) as conn, conn:
        _begin_write(conn)
        _expire_browser_runs(conn, now)
        pending = None
        if ticket:
            pending = conn.execute("SELECT * FROM runs WHERE status = 'script_waiting' AND script_ticket = ?",
                                   (ticket,)).fetchone()
            if not pending or not settings["scheduled" if pending["source"] in SOURCES[1:] else "openPage"]:
                return None
        elif resume_id is not None:
            pending = conn.execute("""SELECT * FROM runs WHERE id = ? AND started_at >= ? AND
                status = 'script_paused' AND script IS NOT NULL""", (resume_id, _history_start())).fetchone()
            if not pending:
                return None
        conn.execute("""DELETE FROM runs WHERE script IS NOT NULL AND started_at < ?
                        AND id != (SELECT MAX(id) FROM runs)
                        AND status NOT IN ('script_waiting', 'script_running')""", (_history_start(),))
        run_id = pending["id"] if pending else None
        metadata = json.loads(pending["script"]) if pending else {}
        if metadata.get("browser") and browser and metadata["browser"] != browser:
            return None
        origin = metadata.get("trigger", trigger)
        automatic = bool(ticket) or trigger == "page" or metadata.get("automatic", False)
        if _browser_start_blocked(conn, now, automatic=automatic and resume_id is None,
                                  simulation=bool(simulation), exclude=run_id):
            return None
        metadata.update(progress, browser=browser or metadata.get("browser", ""), trigger=origin,
                        automatic=automatic, lastSeen=max(now, metadata.get("lastSeen") or 0))
        lease = secrets.token_urlsafe(18)
        metadata["lease"] = lease
        if simulation is not None:
            metadata.update(simulated=True, report=simulation, phase="simulation", count=0, points=0)
        status = "script_simulated" if simulation is not None else "script_running"
        reason = "模拟完成，已生成流程报告" if simulation is not None else None
        finished = now if simulation is not None else None
        deadline = None if simulation is not None else now + browser_script.HEARTBEAT_SECONDS
        values = (status, finished, reason, json.dumps(metadata, ensure_ascii=False), deadline, metadata.get("points"))
        if pending and (resume_id is None or simulation is None):
            conn.execute("""UPDATE runs SET status = ?, finished_at = ?, reason = ?, script = ?,
                            script_deadline = ?, points = ?, script_ticket = NULL WHERE id = ?""", (*values, run_id))
        else:
            run_id = conn.execute("""INSERT INTO runs(source, started_at, runner_pid, schedule_kind,
                    participation_mode, status, finished_at, reason, script, script_deadline, points)
                    VALUES ('manual', ?, 0, 'browser_assist', 'browser', ?, ?, ?, ?, ?, ?)""", (now, *values)).lastrowid
        return run_id, lease


def update_browser_run(data: Path, run_id: int, status: str, progress: dict,
                       *, reason: str | None = None, browser: str = "", lease: str | None = None) -> bool:
    now = time.time()
    with closing(_connect(data)) as conn, conn:
        _begin_write(conn)
        _expire_browser_runs(conn, now)
        row = conn.execute("SELECT status, script, source FROM runs WHERE id = ?", (run_id,)).fetchone()
        if not row or not row["script"] or row["status"] not in {"assisted", "script_waiting", "script_running", "script_paused"}:
            return False
        metadata = json.loads(row["script"])
        if (lease is not None and metadata.get("lease") != lease
                or metadata.get("browser") and browser and metadata["browser"] != browser):
            return False
        if row["status"] == "assisted" and status != "failed":
            return False
        if row["status"] == "script_waiting" and status not in {"failed", "script_risk_paused"}:
            return False
        if row["status"] == "script_paused" and status not in {"stopped", "script_risk_paused"}:
            return False
        metadata.update(progress)
        if status != "failed" or row["status"] not in {"assisted", "script_waiting"}:
            metadata["lastSeen"] = max(now, metadata.get("lastSeen") or 0)
        live = status == "script_running"
        conn.execute("""UPDATE runs SET status = ?, finished_at = ?, reason = ?, script = ?, points = ?,
                        script_deadline = ?, script_ticket = NULL WHERE id = ?""",
                     (status, None if live else now, reason, json.dumps(metadata, ensure_ascii=False),
                      metadata.get("points"), now + browser_script.HEARTBEAT_SECONDS if live else None, run_id))
    if status in {"success", "failed"} and row["status"] not in {"assisted", "script_waiting"}:
        threading.Thread(target=_notify, args=(data, run_id, row["source"], status, [], metadata.get("points")),
                         daemon=True).start()
    return True


def record_skips(data: Path, skips: list[tuple[int, str]]) -> None:
    if not skips:
        return
    data.mkdir(parents=True, exist_ok=True)
    now = time.time()
    mode = participation(data)
    with closing(_connect(data)) as conn, conn:
        _begin_write(conn)
        conn.executemany(
            """INSERT OR IGNORE INTO runs(source, started_at, finished_at, status, runner_pid,
                   reason, scheduled_at, schedule_kind, participation_mode)
               VALUES ('daily', ?, ?, 'skipped', 0, ?, ?, 'skipped', ?)""",
            [(now, now, reason, slot, mode) for slot, reason in skips],
        )


def _claim(data: Path, source: str, scheduled_at: int | None, schedule_kind: str | None,
           *, mode: str | None = None) -> int | None:
    data.mkdir(parents=True, exist_ok=True)
    now = time.time()
    oldest = _history_start()
    with closing(_connect(data)) as conn, conn:
        _begin_write(conn)
        if scheduled_at is not None and schedule_kind != "retry" and conn.execute(
            "SELECT 1 FROM runs WHERE scheduled_at = ? AND schedule_kind != 'retry'", (scheduled_at,)
        ).fetchone():
            return None
        active = _active_run(conn)
        if active:
            if _run_pid(active):
                return None
            _settle_interrupted(conn, active, now)
        expired = conn.execute(
            "DELETE FROM runs WHERE started_at < ? AND id != (SELECT MAX(id) FROM runs) RETURNING id", (oldest,)
        ).fetchall()
        cursor = conn.execute(
            """INSERT INTO runs(source, started_at, status, runner_pid, scheduled_at, schedule_kind, participation_mode)
               VALUES (?, ?, 'running', ?, ?, ?, ?)""",
            (source, now, os.getpid(), scheduled_at, schedule_kind, mode),
        )
        run_id = cursor.lastrowid
    for row in expired:
        try:
            _log_file(data, row["id"]).unlink(missing_ok=True)
        except OSError:
            pass
    return run_id


def _points_outcome(status: str, points: int | None, accounts: list[dict]) -> str | None:
    if points is not None and points != 0:
        return "increased" if points > 0 else "decreased"
    if points == 0 and any(account.get("points") not in (None, 0) for account in accounts):
        return "net_zero"
    if status != "success":
        return None
    if points is None or any(account["status"] == "success" and account.get("points") is None for account in accounts):
        return "unavailable"
    return "unchanged"


def _view(row: sqlite3.Row) -> dict:
    status = row["status"]
    if status == "running" and not _run_pid(row):
        status = "stopped" if row["stop_requested"] else "interrupted"
    fields = row.keys()
    accounts = json.loads(row["accounts"])
    points = row["points"]
    script = json.loads(row["script"]) if "script" in fields and row["script"] else None
    if script:
        script.pop("lease", None)
    mode = row["participation_mode"] if "participation_mode" in fields else None
    if not mode:
        if script or status == "assisted" or ("schedule_kind" in fields and row["schedule_kind"] == "browser_assist"):
            mode = "browser"
        elif status == "reminded":
            mode = "reminder"
        elif accounts or row["engine_pid"]:
            mode = "automatic"
    help_entry = START_FAILURE_HELP.get(row["reason"]) if status == "failed" else None
    return {
        "id": row["id"], "source": row["source"], "startedAt": row["started_at"],
        "finishedAt": row["finished_at"], "status": status, "exitCode": row["exit_code"],
        "accounts": accounts, "points": points, "pointsOutcome": _points_outcome(status, points, accounts),
        "reason": row["reason"],
        "startupHelp": {"text": help_entry[0], "page": help_entry[1]} if help_entry else None,
        "scheduledAt": row["scheduled_at"] if "scheduled_at" in fields else None,
        "scheduleKind": row["schedule_kind"] if "schedule_kind" in fields else None,
        "script": script, "mode": mode,
        "engineBrowser": json.loads(row["engine_browser"]) if "engine_browser" in fields and row["engine_browser"] else None,
    }


def _history_start() -> float:
    return datetime.combine(datetime.now().date() - timedelta(days=6), datetime.min.time()).timestamp()


def read(data: Path, *, latest: bool = False, run_id: int | None = None) -> list[dict]:
    if not (data / "runs.sqlite3").is_file():
        return []
    with closing(_connect(data)) as conn:
        if not conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'runs'").fetchone():
            return []
        columns = {row["name"] for row in conn.execute("PRAGMA table_info(runs)")}
        now = time.time()
        active = _active_run(conn)
        if active and not _run_pid(active):
            with conn:
                _settle_interrupted(conn, active, now)
        if "script_deadline" in columns and conn.execute(
            "SELECT 1 FROM runs WHERE script_deadline <= ? AND status IN ('script_waiting','script_running')", (now,)
        ).fetchone():
            with conn:
                conn.execute("BEGIN IMMEDIATE")
                _expire_browser_runs(conn, now)
        if run_id is not None:
            rows = conn.execute("SELECT * FROM runs WHERE id = ? AND started_at >= ?", (run_id, _history_start()))
        elif latest:
            rows = conn.execute("SELECT * FROM runs ORDER BY id DESC LIMIT 1")
        else:
            rows = conn.execute("SELECT * FROM runs WHERE started_at >= ? ORDER BY id DESC", (_history_start(),))
        return [_view(row) for row in rows]


LOG_ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
LOG_ERROR = re.compile(r"^(?:\[[^\]\n]+\]\s+){2}(?:\[ERROR\]|ERROR\b)"
                       r"|^(?:(?:[A-Za-z]*Error|Error \[ERR_[A-Z_]+\]):\s|browserType\.launch:)", re.I)
NETWORK_ERROR_HINTS = (
    (re.compile(r"tls handshake (?:unexpected )?eof|unexpected\s*eof.*tls|socket disconnected before secure TLS|\bERR_SSL_[A-Z_]+\b", re.I),
     "TLS 握手时连接中断。请在「关于 → 诊断与反馈」检查网络，核对代理线路或分流规则。已获得的积分无需重跑。"),
    (re.compile(r"\b(?:ERR_PROXY_AUTH_(?:REQUESTED|UNSUPPORTED)|ERR_INVALID_AUTH_CREDENTIALS)\b"
                r"|\b407\s+Proxy Authentication Required\b", re.I),
     "代理要求身份验证。请核对代理客户端或账号代理设置中的认证信息。"),
    (re.compile(r"\bERR_(?:PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|NO_SUPPORTED_PROXIES|"
                r"PROXY_UNABLE_TO_CONNECT_TO_DESTINATION|SOCKS_CONNECTION_(?:FAILED|HOST_UNREACHABLE))\b", re.I),
     "浏览器无法通过代理建立连接。请检查代理客户端是否在线，以及账号设置中的代理地址和端口是否正确。"),
    (re.compile(r"\b(?:ERR_CERT_[A-Z_]+|ERR_PROXY_CERTIFICATE_INVALID|SELF_SIGNED_CERT_IN_CHAIN|"
                r"DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT_LOCALLY|"
                r"CERT_HAS_EXPIRED|ERR_TLS_CERT_ALTNAME_INVALID)\b", re.I),
     "浏览器无法验证连接的证书。请检查系统时间；若代理正在检查 HTTPS，请联系代理服务或网络管理员。"),
)


def _log_error(line: str) -> str | None:
    text = LOG_ANSI.sub("", line).strip("\r\n")
    return text[:4096] if LOG_ERROR.match(text) else None


def network_error_hint(error: str | None) -> str | None:
    return next((hint for pattern, hint in NETWORK_ERROR_HINTS if pattern.search(error or "")), None)


def read_log(data: Path, run: dict, daily_logs: Path) -> dict:
    if run["exitCode"] == PREFLIGHT_EXIT and run["reason"] in START_FAILURE_HELP:
        return {"text": "", "truncated": False, "legacy": False, "firstError": None}
    path = _log_file(data, run["id"])
    scan_error = run["status"] in {"failed", "partial", "unknown", "interrupted"}
    first_error = None
    try:
        with path.open("rb") as stream:
            if scan_error:
                while chunk := stream.readline(8192):
                    if first_error := _log_error(chunk.decode("utf-8", errors="replace")):
                        break
                    while chunk and not chunk.endswith(b"\n"):
                        chunk = stream.readline(8192)
            size = stream.seek(0, os.SEEK_END)
            stream.seek(max(0, size - RUN_LOG_LIMIT))
            raw = stream.read(RUN_LOG_LIMIT)
        truncated = size > RUN_LOG_LIMIT
        if truncated and b"\n" in raw:
            raw = raw.split(b"\n", 1)[1]
        return {"text": raw.decode("utf-8", errors="replace"), "truncated": truncated, "legacy": False,
                "firstError": first_error}
    except FileNotFoundError:
        pass

    result = {"text": "", "truncated": False, "legacy": True, "firstError": None}
    if run["scheduleKind"] == "skipped" or run["finishedAt"] is None:
        return result
    start = datetime.fromtimestamp(run["startedAt"])
    end = datetime.fromtimestamp(run["finishedAt"])
    first = start.isoformat(sep=" ", timespec="milliseconds")
    last = end.isoformat(sep=" ", timespec="milliseconds")
    day = start.date()
    lines = deque(maxlen=800)
    while day <= end.date():
        try:
            with open_daily_log(daily_logs / f"{day.isoformat()}.log") as stream:
                for line in stream:
                    if first <= line[:23] <= last:
                        if scan_error and not result["firstError"]:
                            # Daily logs can prefix the original console line with a timestamp.
                            result["firstError"] = _log_error(line[:8192]) or _log_error(line[23:8192].lstrip())
                        if len(lines) == lines.maxlen or len(line) > 4096:
                            result["truncated"] = True
                        lines.append(line[:4096].rstrip("\r\n"))
        except (OSError, EOFError):
            pass
        day += timedelta(days=1)
    result["text"] = "\n".join(lines)
    return result


def open_daily_log(path: Path):
    try:
        return path.open(encoding="utf-8", errors="replace")
    except FileNotFoundError:
        return gzip.open(path.with_suffix(".log.gz"), "rt", encoding="utf-8", errors="replace")


def maintain_daily_logs(folder: Path, keep_days: int = 30) -> dict:
    today = datetime.now().date()
    cutoff = today - timedelta(days=keep_days)
    removed = freed = compressed = 0
    for path in folder.iterdir() if folder.is_dir() else []:
        match = re.fullmatch(r"(\d{4}-\d{2}-\d{2})\.log(?:\.gz)?", path.name)
        if match is None:
            continue
        temporary = None
        try:
            day = datetime.strptime(match[1], "%Y-%m-%d").date()
            info = path.stat()
            size = info.st_size
            if day < cutoff:
                path.unlink()
                removed += 1
                freed += size
            elif day < today and path.suffix == ".log":
                archive = path.with_suffix(".log.gz")
                if archive.exists():
                    continue
                with NamedTemporaryFile(dir=folder, delete=False) as target:
                    temporary = Path(target.name)
                    with path.open("rb") as stream, gzip.GzipFile(fileobj=target, mode="wb") as output:
                        shutil.copyfileobj(stream, output)
                os.utime(temporary, ns=(info.st_atime_ns, info.st_mtime_ns))
                temporary.replace(archive)
                path.unlink()
                compressed += 1
                freed += max(0, size - archive.stat().st_size)
        except (OSError, ValueError):
            pass
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
    return {"removed": removed, "freed": freed, "compressed": compressed}


def launch(source: str, *, env: dict, output=subprocess.DEVNULL,
           scheduled_at: int | None = None, schedule_kind: str | None = None) -> subprocess.Popen | None:
    requested_at = time.time()
    data = Path(env["REWARDS_DATA_DIR"])
    command = [sys.executable, str(Path(__file__).resolve()), source]
    if scheduled_at is not None and schedule_kind is not None:
        command += ["--scheduled-at", str(scheduled_at), "--schedule-kind", schedule_kind]
    proc = subprocess.Popen(
        command,
        cwd=ROOT, env=env, stdout=output, stderr=subprocess.STDOUT,
        creationflags=NO_WINDOW | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0),
    )
    deadline = time.monotonic() + 8
    while True:
        if (data / "runs.sqlite3").is_file():
            try:
                with closing(_connect(data)) as conn:
                    row = conn.execute(
                        "SELECT 1 FROM runs WHERE runner_pid = ? AND started_at >= ?",
                        (proc.pid, requested_at),
                    ).fetchone()
                if row:
                    return proc
            except sqlite3.OperationalError:
                pass  # The runner may be creating the database.
        if proc.poll() is not None:
            if proc.returncode == BUSY_EXIT:
                return None
            raise OSError("任务进程未能初始化运行记录")
        if time.monotonic() >= deadline:
            raise OSError("等待任务进程初始化超时")
        time.sleep(0.05)


def stop_engine(pid: int) -> bool:
    if os.name != "nt":
        try:
            os.killpg(pid, signal.SIGKILL)
            return True
        except ProcessLookupError:
            return not process_alive(pid)
        except OSError:
            return False
    try:
        killed = subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(pid)],
            capture_output=True, timeout=8, creationflags=NO_WINDOW,
        )
        return killed.returncode == 0 or not process_alive(pid)
    except (OSError, subprocess.SubprocessError):
        return False


def request_stop(data: Path) -> dict | None:
    if not (data / "runs.sqlite3").is_file():
        return None
    with closing(_connect(data)) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        if not conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'runs'").fetchone():
            return None
        row = _active_run(conn)
        if not row or not _run_pid(row):
            return None
        conn.execute("UPDATE runs SET stop_requested = 1 WHERE id = ?", (row["id"],))
    if row["engine_pid"] and not stop_engine(row["engine_pid"]):
        with closing(_connect(data)) as conn, conn:
            conn.execute("UPDATE runs SET stop_requested = 0 WHERE id = ? AND status = 'running'", (row["id"],))
        return {"ok": False, "msg": "结束进程失败"}
    return {"ok": True, "stopped": row["engine_pid"] or row["runner_pid"]}


MOBILE_ERRORS = {
    "tls": "移动端授权时 TLS 握手中断，请检查 login.microsoftonline.com 的网络连接",
    "proxy": "移动端授权代理要求身份验证",
    "certificate": "移动端授权证书验证失败",
    "authorization": "微软拒绝移动端授权",
    "network": "移动端授权服务连接异常",
    "unconfirmed": "未能确认移动端授权",
}
MOBILE_TASKS = {"doDailyCheckIn": "每日签到", "doAppPromotions": "应用推广",
                "doReadToEarn": "阅读赚积分", "edgeBrowsing": "Edge 浏览"}


def mobile_notice(row: dict) -> str:
    code = row.get("mobileError")
    reason = MOBILE_ERRORS.get(code) if isinstance(code, str) else None
    if not reason:
        return ""
    enabled = row.get("mobileTasks")
    tasks = [title for key, title in MOBILE_TASKS.items() if isinstance(enabled, list) and key in enabled]
    return reason + ("。受影响任务：" + "、".join(tasks) if tasks else "")


def _read_events(events: Path) -> tuple[dict, dict, tuple[bool, bool], bool, bool]:
    accounts: dict[str, dict] = {}
    login: dict[str, int | None] = {}
    ended = failed = skipped = work_started = False

    def account(email: str) -> dict:
        return accounts.setdefault(email.casefold(), {"email": email, "status": "pending", "points": None})

    for path in events.glob("*.jsonl"):
        try:
            stream = path.open(encoding="utf-8", errors="replace")
        except FileNotFoundError:
            continue
        with stream:
            for line in stream:
                try:
                    event = json.loads(line)
                except json.JSONDecodeError:
                    continue
                kind = event["type"]
                if kind == "accounts":
                    for email in event["emails"]:
                        account(email)
                elif kind == "run_ended":
                    ended, failed = True, event["failed"]
                elif kind == "run_skipped":
                    skipped = True
                elif kind == "browser":
                    continue
                else:
                    row = account(event["email"])
                    if kind == "restricted":
                        row["status"] = "restricted"
                        row["restriction"] = event["reason"]
                        row.pop("phase", None)
                    elif row["status"] in {"restricted", "held"}:
                        continue
                    elif kind == "mobile_unavailable":
                        row["mobileError"] = event["reason"]
                        row["mobileTasks"] = event["tasks"]
                        row["mobileNotice"] = mobile_notice(row)
                    elif kind == "login":
                        login[row["email"].casefold()] = event.get("at")
                    elif kind == "login_ok":
                        login.pop(row["email"].casefold(), None)
                    elif kind == "started":
                        row["status"] = "started"
                    elif kind == "phase":
                        row["phase"] = event["phase"]
                        work_started |= event["phase"] != "验证登录"
                    else:
                        row["status"] = "failed" if kind == "partial" else kind
                        work_started |= kind in {"success", "partial"}
                        if event.get("points") is not None:
                            row["points"] = event["points"]
                        if type(event.get("balance")) is int:
                            row["balance"] = event["balance"]

    return accounts, login, (ended, failed), skipped, work_started


def _browser_results(events: Path, choice: dict) -> dict:
    actual = set()
    failures = set()
    for path in events.glob("*.jsonl"):
        with path.open(encoding="utf-8", errors="replace") as stream:
            for line in stream:
                try:
                    event = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if event.get("type") != "browser" or event.get("channel") not in BROWSER_CHANNELS:
                    continue
                if event.get("launched") is True:
                    actual.add(event["channel"])
                elif event.get("reason") in {"missing", "dependencies", "launch_failed"}:
                    failures.add((event["channel"], event["reason"]))
    return {**choice, "actual": sorted(actual),
            "failures": [{"browser": channel, "reason": reason} for channel, reason in sorted(failures)]}


def _results(events: Path, code: int) -> tuple[str, list[dict], int | None, bool]:
    accounts, login, (ended, failed), skipped, work_started = _read_events(events)
    for key, row in accounts.items():
        row.pop("phase", None)
        if row["status"] in {"restricted", "held"}:
            continue
        if skipped:
            row["status"] = "not_run"
        elif key in login and row["status"] in {"failed", "started"}:
            row["status"] = "needs_login"
            if login[key] is not None:
                row["loginRequiredAt"] = login[key]
        elif row["status"] == "success" and row.get("mobileError"):
            row["status"] = "partial"
        elif row["status"] == "pending":
            row["status"] = "not_run"
        elif row["status"] == "started":
            row["status"] = "interrupted" if code else "unknown"

    rows = list(accounts.values())
    statuses = {row["status"] for row in rows}
    points = [row["points"] for row in rows if row["points"] is not None]
    if skipped:
        status = "skipped"
    elif code != 0 or failed or statuses & ACCOUNT_FAILURES:
        credited = any(row["status"] == "failed" and (row["points"] or 0) > 0 for row in rows)
        status = "partial" if credited or "partial" in statuses or ("success" in statuses and len(statuses) > 1) else "failed"
    elif "partial" in statuses:
        status = "partial"
    elif ended and "success" in statuses and statuses <= {"success", "held"}:
        status = "success"
    else:
        status = "unknown"
    return status, rows, sum(points) if points else None, work_started


def _finish(data: Path, run_id: int, status: str, accounts: list[dict], points: int | None,
            code: int, reason: str | None, browser: dict | None = None) -> str:
    with closing(_connect(data)) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT stop_requested FROM runs WHERE id = ?", (run_id,)).fetchone()
        if row["stop_requested"]:
            status, reason = "stopped", None
            for account in accounts:
                if account["status"] in {"unknown", "interrupted", "not_run"}:
                    account["status"] = "stopped"
        finished_at = time.time()
        _store_login_failures(conn, _login_failures(accounts, finished_at))
        for account in accounts:
            account.pop("loginRequiredAt", None)
        conn.execute(
            """UPDATE runs SET status = ?, finished_at = ?, accounts = ?, points = ?, exit_code = ?,
               reason = ?, engine_browser = COALESCE(?, engine_browser) WHERE id = ?""",
            (status, finished_at, json.dumps(accounts, ensure_ascii=False), points, code, reason,
             json.dumps(browser) if browser is not None else None, run_id),
        )
    return status


def _notify(data: Path, run_id: int, source: str, status: str, accounts: list[dict],
            points: int | None = None, *, reason: str | None = None, error_signature: str | None = None) -> None:
    if status not in {"success", "failed", "partial"}:
        return
    if any(row["status"] == "restricted" for row in accounts) and not any(
        row["status"] in {"failed", "needs_login"} for row in accounts
    ):
        return  # The restriction already has its own actionable notice.
    login_count = sum(account["status"] == "needs_login" for account in accounts)
    source_label = {"manual": "手动任务", "daily": "定时任务", "boot": "开机任务"}[source]
    if status == "success":
        title = "Rewards 任务完成"
        result = "任务已完成"
        outcome = _points_outcome(status, points, accounts)
        if outcome == "increased":
            result += f"，积分净增加 {points}"
        elif outcome == "decreased":
            result += f"，积分净减少 {abs(points)}"
        elif outcome == "net_zero":
            result += "，积分净变化为 0"
        elif outcome == "unchanged":
            result += "，本次未观察到积分增加"
        elif outcome == "unavailable":
            result += "，未取得完整计分结果"
    else:
        title = "Rewards 需要重新登录" if login_count else (
            "Rewards 部分完成" if status == "partial" else "Rewards 运行失败")
        result = reason if reason in START_FAILURE_HELP or reason == START_NETWORK_ERROR else None
        if not result:
            result = f"{login_count} 个账号需要重新登录" if login_count else ("部分任务未完成" if status == "partial" else "运行未完成")
    message = f"{source_label}：{result}。点击查看本次运行记录。"
    category = "login" if login_count else "success" if status == "success" else "failed"
    affected = sorted((row["email"].casefold(), row["status"], row.get("restriction") or "")
                      for row in accounts if row["status"] not in {"success", "skipped"})
    issue = reason if reason in START_FAILURE_HELP or reason == START_NETWORK_ERROR else error_signature
    if not issue and login_count and all(state == "needs_login" for _, state, _ in affected):
        issue = "needs_login"
    fingerprint = hashlib.sha256(json.dumps([issue, affected]).encode()).hexdigest() if issue else None
    _send_notice(data, run_id, category, title, message, f"run:{run_id}", fingerprint=fingerprint)


def _send_notice(data: Path, run_id: int | None, category: str, title: str, message: str, event: str,
                 *, fingerprint: str | None = None) -> None:
    if not record_notice(data, category, title, message, run_id=run_id, event=event, fingerprint=fingerprint):
        return
    if os.name != "nt":
        return
    try:
        if category == "reminder":
            windows_notifications.show(ROOT, data, None, title, message, reminder=True)
        else:
            windows_notifications.show(ROOT, data, run_id, title, message)
    except Exception as exc:  # The result is already committed, independently of Windows delivery.
        try:
            with (data / "notifications.log").open("a", encoding="utf-8") as stream:
                stream.write(f"{datetime.now():%Y-%m-%d %H:%M:%S} {exc}\n")
        except OSError:
            pass


def _watch_account_holds(data: Path, run_id: int, done: threading.Event) -> None:
    sent = set()
    while True:
        final_scan = done.is_set()
        for path in (data / "account-holds").glob("*.json"):
            if path in sent:
                continue
            hold = account_holds.read_file(path)
            if hold and hold.get("runId") == run_id and hold["reason"] in account_holds.REASONS:
                sent.add(path)
                message = account_holds.REASONS[hold["reason"]] + "。已暂停该账号，请到微软官网确认后手动恢复。点击查看运行记录。"
                _send_notice(data, run_id, "restriction", "Rewards 已暂停异常账号", message,
                             f"restriction:{run_id}:{path.stem}")
        if final_scan:
            return
        done.wait(0.4)


def _capture_output(source, destination) -> bytes:
    console = getattr(sys.stdout, "buffer", None)
    tail = bytearray()
    while chunk := source.read1(64 * 1024):
        tail.extend(chunk)
        del tail[:-FAILURE_OUTPUT_LIMIT]
        if destination is not None:
            try:
                destination.write(chunk)
            except OSError:
                destination = None
        if console is not None:
            try:
                console.write(chunk)
                console.flush()
            except OSError:
                console = None
    return bytes(tail)


def _engine_failure(output: bytes, *, before_accounts: bool, work_started: bool) -> str | None:
    text = output.decode("utf-8", errors="replace")
    text = re.sub(r"\x1b\[[0-9;?]*[ -/]*[@-~]", "", text)
    if match := re.search(r"\bbrowserType\.launch(?:PersistentContext)?: Chromium distribution '(chrome|msedge)' is not found\b", text):
        return "未找到 " + {"chrome": "Google Chrome", "msedge": "Microsoft Edge"}[match[1]]
    if re.search(r"\bbrowserType\.launch(?:PersistentContext)?: Executable doesn't exist at [^\r\n]*[\\/]chromium(?:_headless_shell)?-\d+[\\/]", text):
        return "浏览器内核未安装或不完整"
    if "Host system is missing dependencies to run browsers." in text:
        return "浏览器缺少系统依赖"
    if before_accounts:
        if ("Error: config.json not found - place it in the project root" in text
                or re.search(r"(?m)^Error: ENOENT: [^\n]+, open '[^\r\n]*[\\/]config\.json'\r?\n"
                             r"\s+at [^\n]+\n\s+at (?:Object\.)?loadConfig \(", text)):
            return "任务配置文件缺失"
        if re.search(r"(?m)^SyntaxError: [^\n]+\n\s+at JSON\.parse [^\n]+\n\s+at (?:Object\.)?loadConfig \(", text):
            return "任务配置文件格式无效"
        if ("Error: No accounts found in environment. Set at least one ACCOUNT_N_EMAIL" in text
                or re.search(r"(?m)^Error: ENOENT: [^\n]+, open '[^\r\n]*[\\/]\.env'\r?\n"
                             r"\s+at [^\n]+\n\s+at ensureEnvLoaded \(", text)):
            return "没有可供引擎读取的账号"
        if re.search(r"(?m)^Error: Cannot find module ['\"]", text):
            return "任务引擎依赖缺失"
    if not work_started and any(
        re.search(r"\b(?:ETIMEDOUT|ECONNRESET|EAI_AGAIN|ERR_(?:CONNECTION_RESET|CONNECTION_TIMED_OUT|INTERNET_DISCONNECTED|NAME_NOT_RESOLVED))\b"
                  r"|\bpage\.goto\b.*\b(?:Timeout|timed out)\b", line, re.I)
        for line in text.splitlines() if LOG_ERROR.match(line)
    ):
        return START_NETWORK_ERROR
    return None


def _engine_start_error(error: OSError) -> str:
    if isinstance(error, PermissionError):
        return "系统拒绝启动 Node.js"
    if getattr(error, "winerror", None) in (193, 216) or error.errno == errno.ENOEXEC:
        return "Node.js 无法在此系统上启动"
    return "无法启动引擎或读取运行结果"


def valid_pause_deadline(value) -> bool:
    return type(value) in (int, float) and 0 < value < MAX_PAUSE_TIMESTAMP


def schedule_skipped(settings: dict, now: datetime, slot: int | None) -> bool:
    """A skipped day blocks both launches that day and later replays of its slots."""
    day = settings.get("skipDate")
    return bool(day) and (day == now.date().isoformat() or (
        slot is not None and day == datetime.fromtimestamp(slot).date().isoformat()
    ))


def schedule_pause_state(settings: dict, now: float) -> tuple[bool, float | None]:
    if settings.get("paused") is not True:
        return False, None
    until = settings.get("pausedUntil")
    if valid_pause_deadline(until):
        return now < until, until
    return True, None


def notify_browser_script_hold(data: Path, reason: str, run_id: int | None = None) -> None:
    category = "login" if reason == "needs_login" else "restriction"
    _send_notice(data, run_id, category, "Rewards 助手已暂停",
                 browser_script.HOLD_REASONS[reason] + "。请在微软官网确认后恢复。", f"browser-hold:{time.time_ns()}")


def _run_browser_schedule(data: Path, run_id: int) -> None:
    state = browser_script.state(data)
    channel = configured_browser_channel(data) or windows_default_browser_channel()
    executable = windows_browser_paths().get(channel)
    if not state["scheduled"]:
        reason = "油猴定时启动已关闭"
    elif state["hold"]:
        reason = state["hold"] + "，油猴脚本已暂停"
    elif not executable:
        reason = "油猴定时需要在「参与模式」选择已安装 Tampermonkey 的 Edge 或 Chrome"
    elif not browser_script.panel_online(data, int(os.environ.get("REWARDS_PORT", "8765"))):
        reason = "桌面面板未运行，请保持打开或最小化到托盘"
    else:
        recorded, ticket = prepare_browser_open(data, channel, trigger="schedule", run_id=run_id)
        if recorded and ticket:
            try:
                subprocess.Popen([executable, f"{browser_script.BING_HOME}#rp-start={ticket}"], creationflags=NO_WINDOW)
            except OSError:
                reason = "无法打开所选浏览器"
                update_browser_run(data, run_id, "failed", {}, reason=reason)
            else:
                return
            _send_notice(data, run_id, "reminder", "油猴定时未启动", reason, f"browser-schedule:{run_id}")
            return
        reason = "启动方式已更改，或已有油猴任务正在等待或运行"
    _finish(data, run_id, "skipped", [], None, 0, reason)
    _send_notice(data, run_id, "reminder", "油猴定时未启动", reason, f"browser-schedule:{run_id}")


def run(data: Path, source: str, scheduled_at: int | None = None, schedule_kind: str | None = None) -> int:
    if source in ("daily", "boot"):
        settings = _saved_schedule(data)
        now = time.time()
        paused, deadline = schedule_pause_state(settings, now)
        active_after = settings.get("activeAfter")
        past_plan = scheduled_at is not None and (
            (type(active_after) in (int, float) and scheduled_at < active_after)
            or (deadline is not None and scheduled_at < deadline)
        )
        if paused or past_plan or (source == "daily" and schedule_skipped(settings, datetime.fromtimestamp(now), scheduled_at)):
            return 0 if source == "boot" else BUSY_EXIT
    mode = participation(data)
    run_id = _claim(data, source, scheduled_at, schedule_kind, mode=mode)
    if run_id is None:
        return BUSY_EXIT
    if (os.name == "nt" and mode == "browser" and source in ("daily", "boot")
            and schedule_kind != "retry" and browser_script.state(data)["scheduled"]):
        _run_browser_schedule(data, run_id)
        return 0
    if mode != "automatic":
        if mode == "pending" or schedule_kind == "retry":
            reason = "请在面板确认参与模式" if mode == "pending" else "仅查看与提醒模式已跳过任务重试"
            _finish(data, run_id, "skipped", [], None, 0, reason)
        else:
            label = {"manual": "手动提醒", "daily": "每日提醒", "boot": "开机提醒"}[source]
            if schedule_kind == "catch_up":
                label = "定时补提醒"
            _finish(data, run_id, "reminded", [], None, 0, None)
            _send_notice(data, run_id, "reminder", "Microsoft Rewards 提醒",
                         f"{label}。点击打开微软 Rewards。", f"reminder:{run_id}")
        return 0

    from panel import accounts as account_store
    try:
        only = json.loads(os.environ.get("REWARDS_SELECTED_ACCOUNTS", "null"))
        if only is not None and (not isinstance(only, list) or not all(isinstance(email, str) for email in only)):
            raise ValueError("Invalid account selection")
    except ValueError:
        problem = ("无法读取账号配置", [])
    else:
        def load_for_run():
            snapshot = account_store.load(data, read_only=True)
            if only is None:
                # An interrupted settings change can leave an older .env on disk.
                enabled.extend(row["email"].lower() for row in snapshot["accounts"] if row.get("enabled", True))
            return snapshot

        enabled = []
        problem = task_preflight(ROOT, data, only, load_for_run)
    if problem:
        reason, accounts = problem
        status = _finish(data, run_id, "failed", accounts, None, PREFLIGHT_EXIT, reason)
        _notify(data, run_id, source, status, accounts, reason=reason)
        return PREFLIGHT_EXIT

    code, reason = 1, None
    status, accounts, points = "failed", [], None
    browser = None
    error_signature = None
    try:
        (data / "task.pid").write_text(str(os.getpid()), encoding="utf-8")
        maintain_daily_logs(ROOT / "app" / "logs")
        events = data / "run-events" / str(run_id)
        events.mkdir(parents=True, exist_ok=True)
        try:
            env = dict(os.environ, REWARDS_DATA_DIR=str(data), REWARDS_APP_ROOT=str(ROOT),
                       PLAYWRIGHT_BROWSERS_PATH=str(ROOT / "browser"), REWARDS_RUN_EVENTS=str(events),
                       NODE_NO_WARNINGS="1", REWARDS_RUN_ID=str(run_id))
            if only is None:
                env["REWARDS_EXPECTED_ACCOUNTS"] = json.dumps(enabled)
            env = task_network_env(data, env)
            browser_paths = windows_browser_paths() if os.name == "nt" else None
            browser = engine_browser_choice(data, browser_paths)
            with closing(_connect(data)) as conn, conn:
                conn.execute("UPDATE runs SET engine_browser = ? WHERE id = ?", (json.dumps(browser), run_id))
            if browser_paths is not None:
                env["REWARDS_TASK_BROWSER"] = browser["resolved"]
                env["REWARDS_TASK_BROWSER_PATHS"] = json.dumps(browser_paths)
            node, entry, preload = node_path(ROOT), ROOT / "app/dist/index.js", ROOT / "task-data.cjs"
            missing = next((path for path in (entry, preload) if not path.is_file()), None)
            if node is None or not node.is_file():
                reason = "缺少 Node.js"
            elif missing:
                reason = f"缺少 {missing.relative_to(ROOT).as_posix()}"
            else:
                flags = 0 if sys.stdin is not None and sys.stdin.isatty() else NO_WINDOW
                path = _log_file(data, run_id)
                try:
                    path.parent.mkdir(exist_ok=True)
                    capture = path.open("wb", buffering=0)
                except OSError:
                    capture = None
                try:
                    try:
                        proc = subprocess.Popen([str(node), "--require", str(preload), str(entry)],
                                                cwd=ROOT / "app", env=env, creationflags=flags,
                                                start_new_session=os.name != "nt",
                                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
                    except OSError as error:
                        reason = _engine_start_error(error)
                        proc = None
                    if proc is not None:
                        with proc:
                            with closing(_connect(data)) as conn, conn:
                                conn.execute("UPDATE runs SET engine_pid = ? WHERE id = ?", (proc.pid, run_id))
                                stop = conn.execute("SELECT stop_requested FROM runs WHERE id = ?", (run_id,)).fetchone()[0]
                            if stop:
                                stop_engine(proc.pid)
                            assert proc.stdout is not None
                            done = threading.Event()
                            watcher = threading.Thread(target=_watch_account_holds, args=(data, run_id, done), daemon=True)
                            watcher.start()
                            try:
                                output = _capture_output(proc.stdout, capture)
                                code = proc.wait()
                            finally:
                                done.set()
                                watcher.join()
                        status, accounts, points, work_started = _results(events, code)
                        before_accounts = all(row["status"] == "not_run" for row in accounts)
                        if status == "failed" and not any(row["status"] in {"needs_login", "restricted"} for row in accounts):
                            reason = _engine_failure(output, before_accounts=before_accounts, work_started=work_started)
                        if status in {"failed", "partial"}:
                            first_error = next((error for line in output.decode("utf-8", errors="replace").splitlines()
                                                if (error := _log_error(line))), None)
                            if first_error:
                                error_signature = re.sub(r"^(?:\[[^\]\n]+\]\s+){2}", "", first_error)
                        if not reason and before_accounts and status in {"failed", "unknown"}:
                            reason = f"引擎退出，未返回账号结果（退出码 {code}）"
                finally:
                    if capture is not None:
                        capture.close()
        finally:
            try:
                if browser is not None:
                    browser = _browser_results(events, browser)
            finally:
                for event_file in events.glob("*.jsonl"):
                    event_file.unlink(missing_ok=True)
                events.rmdir()
    except OSError:
        reason = "无法启动引擎或读取运行结果"
    status = _finish(data, run_id, status, accounts, points, code, reason, browser)
    try:
        from panel import balance
        for account in accounts:
            if "balance" in account:
                balance.save(data, account["email"], account["balance"], time.time(), "log")
    except (OSError, sqlite3.Error):
        pass
    _notify(data, run_id, source, status, accounts, points, reason=reason, error_signature=error_signature)
    return code


def _saved_schedule(data: Path) -> dict:
    try:
        settings = json.loads((data / "schedule.json").read_text(encoding="utf-8"))
        return settings if isinstance(settings, dict) else {}
    except (OSError, ValueError):
        return {}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", choices=(*SOURCES, "auto"))
    parser.add_argument("--scheduled-at", type=int)
    parser.add_argument("--schedule-kind", choices=("on_time", "catch_up", "retry"))
    options = parser.parse_args()
    if (options.scheduled_at is None) != (options.schedule_kind is None):
        parser.error("--scheduled-at and --schedule-kind must be supplied together")
    data = Path(os.environ.get("REWARDS_DATA_DIR") or ROOT / "data").resolve()
    source = options.source
    if source == "auto":
        source = "boot" if _saved_schedule(data).get("mode") == "boot" else "manual"
    raise SystemExit(run(data, source, options.scheduled_at, options.schedule_kind))
