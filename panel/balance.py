"""Read Rewards balances without starting the task engine."""
from __future__ import annotations

import json
import os
import sqlite3
import subprocess
import time
from contextlib import closing
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryFile

import run_history

QUERY_TIMEOUT = 75
TIMEOUT_MESSAGE = "微软余额查询超时，请稍后重试"


MESSAGES = {
    "needs_login": "微软要求重新登录，请在账号页重新登录后再同步",
    "unconfirmed": "余额接口暂时无法确认登录状态，请稍后再同步",
    "missing": "请先登录此账号",
    "component": "缺少余额同步运行组件，请检查程序文件",
    "worker": "余额同步未完成，请稍后重试",
    "start": "无法启动余额同步，请稍后重试",
    "unknown": "余额查询未完成，请稍后重试",
    "timeout": TIMEOUT_MESSAGE,
    "network": "网络或微软服务暂不可用，若使用 TUN 请检查分流和 DNS 后重试",
    "forbidden": "访问被拒绝（403），请检查 Rewards 网页及代理或 TUN 分流设置",
    "rate_limited": "请求过于频繁（429），请稍后再试",
    "proxy_auth": "代理要求身份验证，请检查代理设置后重试",
    "proxy_connection": "无法通过代理连接微软，请检查系统代理或代理客户端",
    "tls": "TLS 握手中断，请检查网络或代理线路后重试",
    "certificate": "无法验证连接的证书，请检查系统时间或联系网络管理员",
    "browser": "无法启动余额查询浏览器，请检查浏览器设置或安装备用 Chromium",
    "session": "无法读取登录会话，请重新登录",
    "storage": "余额同步结果无法保存，请检查数据目录",
    "verification": "微软要求完成验证，请在微软 Rewards 页面检查",
    "balance_pending": "登录已确认，网页积分尚未核实。已保留原记录，请稍后再同步",
    "no_balance": "微软未返回可确认的余额，请在微软 Rewards 页面检查",
}

STAGES = {"dashboard": "打开总览", "primary": "Rewards 主接口", "flyout": "必应备用接口"}
NETWORK_CODES = {
    "ERR_PROXY_CONNECTION_FAILED", "ERR_TUNNEL_CONNECTION_FAILED", "ERR_CONNECTION_RESET",
    "ERR_CONNECTION_TIMED_OUT", "ERR_TIMED_OUT", "ERR_NAME_NOT_RESOLVED", "ERR_INTERNET_DISCONNECTED",
    "ERR_CONNECTION_CLOSED", "ERR_CONNECTION_REFUSED", "ERR_SSL_PROTOCOL_ERROR",
    "ERR_CERT_AUTHORITY_INVALID", "ERR_CERT_DATE_INVALID", "ECONNRESET", "ETIMEDOUT",
    "ERR_PROXY_AUTH_REQUESTED", "ERR_PROXY_AUTH_UNSUPPORTED", "ERR_NO_SUPPORTED_PROXIES",
    "ERR_SOCKS_CONNECTION_FAILED", "ERR_SOCKS_CONNECTION_HOST_UNREACHABLE",
    "ERR_PROXY_CERTIFICATE_INVALID", "ERR_CERT_COMMON_NAME_INVALID", "ERR_SSL_VERSION_OR_CIPHER_MISMATCH",
    "ERR_PROXY_UNABLE_TO_CONNECT_TO_DESTINATION", "ERR_INVALID_AUTH_CREDENTIALS", "TLS_HANDSHAKE_EOF",
}


class SyncError(ValueError):
    def __init__(self, reason, trace=None):
        self.reason = reason if isinstance(reason, str) and reason in MESSAGES else "unknown"
        super().__init__(MESSAGES[self.reason])
        self.trace = []
        for step in trace[:14] if isinstance(trace, list) else []:
            if not isinstance(step, dict):
                continue
            stage, status, code = step.get("stage"), step.get("status"), step.get("code")
            if not isinstance(stage, str) or stage not in STAGES:
                continue
            item = {"stage": stage}
            if step.get("alternate") is True:
                item["alternate"] = True
            if type(status) is int and 100 <= status <= 599:
                item["status"] = status
            if isinstance(code, str) and code in NETWORK_CODES:
                item["code"] = code
            if step.get("redirect") is True:
                item["redirect"] = True
            self.trace.append(item)

    def summary(self, at: int) -> str:
        parts = [f"{datetime.fromtimestamp(at):%Y-%m-%d %H:%M:%S} 余额同步失败", str(self)]
        if self.trace:
            parts.append("已载入保存的会话")
        for item in self.trace:
            text = ("备用会话 " if item.get("alternate") else "") + STAGES[item["stage"]]
            if "status" in item:
                text += f" HTTP {item['status']}"
            if item.get("redirect"):
                text += " 登录跳转"
            if "code" in item:
                text += " " + item["code"]
            parts.append(text)
        return " · ".join(parts)


def record_failure(data: Path, error: SyncError) -> str:
    # Store only categorized events, without URLs, account names or response bodies.
    at = int(time.time())
    try:
        with closing(sqlite3.connect(data / "balances.sqlite3", timeout=.3)) as conn, conn:
            conn.execute("CREATE TABLE IF NOT EXISTS sync_errors (at INTEGER, reason TEXT, trace TEXT)")
            conn.execute("INSERT INTO sync_errors VALUES (?, ?, ?)", (at, error.reason, json.dumps(error.trace)))
            conn.execute("DELETE FROM sync_errors WHERE rowid NOT IN "
                         "(SELECT rowid FROM sync_errors ORDER BY rowid DESC LIMIT 10)")
    except sqlite3.Error:
        pass
    return error.summary(at)


def last_failure(data: Path) -> str | None:
    db = data / "balances.sqlite3"
    if not db.is_file():
        return None
    try:
        with closing(sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True, timeout=.5)) as conn:
            row = conn.execute("SELECT at, reason, trace FROM sync_errors ORDER BY rowid DESC LIMIT 1").fetchone()
        if row:
            return SyncError(row[1], json.loads(row[2])).summary(row[0])
    except (sqlite3.Error, ValueError, TypeError, OverflowError, OSError):
        pass
    return None


def mark_rejected(data: Path, email: str, started: float) -> None:
    # A newer sign-in must supersede any in-flight rejection.
    with closing(sqlite3.connect(data / "balances.sqlite3", timeout=.3)) as conn, conn:
        conn.execute("CREATE TABLE IF NOT EXISTS rejected_sessions (email TEXT PRIMARY KEY, started REAL)")
        conn.execute("INSERT OR REPLACE INTO rejected_sessions VALUES (?, ?)", (email.casefold(), started))


def rejected_sessions(data: Path) -> dict:
    db = data / "balances.sqlite3"
    if not db.is_file():
        return {}
    try:
        with closing(sqlite3.connect(db, timeout=.3)) as conn:
            return {email: started * 1000 for email, started in conn.execute(
                "SELECT email, started FROM rejected_sessions") if isinstance(started, (float, int))}
    except sqlite3.Error:
        return {}  # Older databases have no rejection records.


def recent(data: Path) -> dict:
    database = data / "balances.sqlite3"
    if not database.is_file():
        return {}
    with closing(sqlite3.connect(database, timeout=2)) as conn:
        try:
            rows = conn.execute("SELECT email, points, at, source FROM balances").fetchall()
        except sqlite3.OperationalError:
            return {}
    return {email: {"balance": points, "at": at, "source": source}
            for email, points, at, source in rows}


def save(data: Path, email: str, points: int, at: float, source: str) -> None:
    with closing(sqlite3.connect(data / "balances.sqlite3", timeout=5)) as conn, conn:
        conn.execute("""CREATE TABLE IF NOT EXISTS balances (
            email TEXT PRIMARY KEY, points INTEGER NOT NULL, at REAL NOT NULL, source TEXT NOT NULL
        )""")
        if source == "online" and conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='rejected_sessions'").fetchone():
            conn.execute("DELETE FROM rejected_sessions WHERE email=? AND started<=?", (email.casefold(), at))
        conn.execute("""INSERT INTO balances VALUES (?, ?, ?, ?)
            ON CONFLICT(email) DO UPDATE SET points=excluded.points, at=excluded.at, source=excluded.source
            WHERE excluded.at >= balances.at""", (email.casefold(), points, at, source))


def browser_env(data: Path, browser_root: Path, proxy: dict | None = None) -> dict:
    """Use the explicit browser preference only for the isolated child process."""
    env = dict(os.environ, PLAYWRIGHT_BROWSERS_PATH=str(browser_root), REWARDS_BROWSER_DIRECT="0")
    if isinstance(proxy, dict) and proxy.get("url"):
        env["REWARDS_BROWSER_PROXY"] = json.dumps({
            "url": str(proxy.get("url") or ""), "port": proxy.get("port") or 0,
            "username": str(proxy.get("username") or ""), "password": str(proxy.get("password") or "")
        }, ensure_ascii=True)
    if os.name == "nt":
        try:
            prefs = json.loads((data / "prefs.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            prefs = {}
        if isinstance(prefs, dict) and prefs.get("browserDirect") is True:
            env["REWARDS_BROWSER_DIRECT"] = "1"
            env.pop("REWARDS_BROWSER_PROXY", None)
            for key in list(env):
                if key.lower() in {"http_proxy", "https_proxy", "all_proxy"}:
                    del env[key]
    return env


def read(db: Path, email: str, *, root: Path, data: Path, browser_root: Path,
         proxy: dict | None = None) -> int:
    if not db.is_file():
        raise SyncError("missing")
    with closing(sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True, timeout=2)) as conn:
        states = conn.execute(
            "SELECT storage_state FROM sessions WHERE email = ? COLLATE NOCASE AND storage_state IS NOT NULL "
            "AND platform IN ('desktop', 'mobile') "
            "ORDER BY updated_at DESC, CASE platform WHEN 'desktop' THEN 0 ELSE 1 END", (email,),
        ).fetchall()
    if not states:
        raise SyncError("missing")
    # Interactive login initially saves the same state for both platforms.
    sessions = list(dict.fromkeys(state for (state,) in states if isinstance(state, str)))[:2]
    if not sessions:
        raise SyncError("session")
    node = run_history.node_path(root)
    helper = root / "panel" / "balance-browser.cjs"
    if node is None or not node.is_file() or not helper.is_file():
        raise SyncError("component")
    paths = run_history.windows_browser_paths() if os.name == "nt" else {}
    channel = run_history.engine_browser_channel(data, paths)
    env = browser_env(data, browser_root, proxy)
    try:
        # On Windows, a child keeping an output pipe open can block timeout cleanup.
        with TemporaryFile(mode="w+b") as output:
            result = subprocess.run([str(node), str(helper), paths.get(channel, "")], cwd=root, env=env,
                                    input=json.dumps({"sessions": sessions}), stdout=output, stderr=subprocess.DEVNULL,
                                    encoding="utf-8", errors="replace", timeout=QUERY_TIMEOUT,
                                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            output.seek(0)
            raw = output.read(4096) if result.returncode == 0 else b""
    except subprocess.TimeoutExpired:
        raise SyncError("timeout") from None
    except OSError:
        raise SyncError("start") from None
    try:
        reply = json.loads(raw.decode("utf-8"))
    except ValueError:
        reply = {}
    if not isinstance(reply, dict):
        reply = {}
    points = reply.get("points")
    if type(points) is int and 0 <= points <= 2**53 - 1:
        return points
    raise SyncError(reply.get("error"), reply.get("trace"))
