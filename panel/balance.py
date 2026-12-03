"""Read Rewards balances without starting the task engine."""
from __future__ import annotations

import json
import os
import sqlite3
import subprocess
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryFile

import run_history

QUERY_TIMEOUT = 75
TIMEOUT_MESSAGE = "微软余额查询超时，请稍后重试"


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
        conn.execute("""INSERT INTO balances VALUES (?, ?, ?, ?)
            ON CONFLICT(email) DO UPDATE SET points=excluded.points, at=excluded.at, source=excluded.source
            WHERE excluded.at >= balances.at""", (email.casefold(), points, at, source))


def read(db: Path, email: str, *, root: Path, data: Path, browser_root: Path) -> int:
    if not db.is_file():
        raise ValueError("请先登录此账号")
    with closing(sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True, timeout=2)) as conn:
        states = conn.execute(
            "SELECT storage_state FROM sessions WHERE email = ? COLLATE NOCASE AND storage_state IS NOT NULL "
            "ORDER BY updated_at DESC, CASE platform WHEN 'desktop' THEN 0 ELSE 1 END LIMIT 1", (email,),
        ).fetchall()
    if not states:
        raise ValueError("请先登录此账号")
    node = run_history.node_path(root)
    helper = root / "panel" / "balance-browser.cjs"
    if node is None or not node.is_file() or not helper.is_file():
        raise ValueError("缺少余额同步运行组件，请检查程序文件")
    paths = run_history.windows_browser_paths() if os.name == "nt" else {}
    channel = run_history.engine_browser_channel(data, paths)
    env = {**os.environ, "PLAYWRIGHT_BROWSERS_PATH": str(browser_root)}
    try:
        # On Windows, a child keeping an output pipe open can block timeout cleanup.
        with TemporaryFile(mode="w+b") as output:
            result = subprocess.run([str(node), str(helper), paths.get(channel, "")], cwd=root, env=env,
                                    input=states[0][0], stdout=output, stderr=subprocess.DEVNULL,
                                    encoding="utf-8", errors="replace", timeout=QUERY_TIMEOUT,
                                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            output.seek(0)
            raw = output.read(4096) if result.returncode == 0 else b""
    except subprocess.TimeoutExpired:
        raise ValueError(TIMEOUT_MESSAGE) from None
    try:
        reply = json.loads(raw.decode("utf-8"))
    except ValueError:
        reply = {}
    if not isinstance(reply, dict):
        reply = {}
    points = reply.get("points")
    if type(points) is int and 0 <= points <= 2**53 - 1:
        return points
    messages = {
        "needs_login": "微软要求重新登录，请在账号页重新登录后再同步",
        "timeout": TIMEOUT_MESSAGE,
        "network": "网络或微软服务暂不可用，请稍后重试",
        "proxy_auth": "代理要求身份验证，请检查代理设置后重试",
        "proxy_connection": "无法通过代理连接微软，请检查系统代理或代理客户端",
        "certificate": "无法验证连接的证书，请检查系统时间或联系网络管理员",
        "browser": "无法启动余额查询浏览器，请检查浏览器设置或安装备用 Chromium",
        "session": "无法读取登录会话，请重新登录",
        "verification": "微软要求完成验证，请在微软 Rewards 页面检查",
        "no_balance": "微软未返回可确认的余额，请在微软 Rewards 页面检查",
    }
    error = reply.get("error")
    raise ValueError(messages.get(error if isinstance(error, str) else "", "余额查询未完成，请稍后重试"))
