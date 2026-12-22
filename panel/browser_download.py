"""On-demand Patchright installation. Do not persist proxy URLs or raw child output."""
from __future__ import annotations

import json
import os
import re
import stat
import subprocess
import threading
from pathlib import Path
from urllib.parse import urlsplit


def _paths(app_root: Path) -> tuple[Path | None, Path | None]:
    manifest = app_root / "app/node_modules/patchright-core/browsers.json"
    try:
        rows = json.loads(manifest.read_bytes())["browsers"]
        revisions = {row["name"]: row["revision"] for row in rows}
    except (OSError, ValueError, KeyError, TypeError):
        return None, None

    def path(name: str, binary: str) -> Path | None:
        revision = revisions.get(name)
        if not isinstance(revision, str) or not revision.isdecimal():
            return None
        folder = app_root / "browser" / f"{name.replace('-', '_')}-{revision}"
        platform = "win64" if os.name == "nt" else "linux64"
        return folder / f"{binary}-{platform}" / (binary + (".exe" if os.name == "nt" else ""))

    return path("chromium", "chrome"), path("chromium-headless-shell", "chrome-headless-shell")


def _has_binary(exe: Path) -> bool:
    try:
        info = exe.stat()
    except FileNotFoundError:
        return False
    return (stat.S_ISREG(info.st_mode) and info.st_size > 0
            and (os.name == "nt" or os.access(exe, os.X_OK)))


def _installed(exe: Path | None) -> Path | None:
    try:
        if exe and (exe.parents[1] / "INSTALLATION_COMPLETE").is_file() and _has_binary(exe):
            return exe
    except OSError:
        pass
    return None


def installed_browser(app_root: Path, *, headless: bool) -> Path | None:
    full, shell = _paths(app_root)
    return _installed(shell if headless else full)


def complete_browser(app_root: Path) -> Path | None:
    full, shell = _paths(app_root)
    return _installed(full) if _installed(shell) else None


def repair_markers(app_root: Path) -> None:
    # Patchright skips a marked installation even if its executable disappeared.
    for exe in _paths(app_root):
        if exe is None:
            continue
        marker = exe.parents[1] / "INSTALLATION_COMPLETE"
        if marker.is_file() and not _has_binary(exe):
            marker.unlink(missing_ok=True)


def download_env(root: Path, proxy: str) -> dict:
    env = dict(os.environ, PLAYWRIGHT_BROWSERS_PATH=str(root), FORCE_COLOR="0")
    if env.get("NODE_TLS_REJECT_UNAUTHORIZED") == "0":
        env.pop("NODE_TLS_REJECT_UNAUTHORIZED")
    if not proxy:
        return env
    if not isinstance(proxy, str) or len(proxy) > 2048 or re.search(r"[\s\\\x00-\x1f\x7f]", proxy):
        raise ValueError
    url = urlsplit(proxy)
    if (url.scheme != "http" or not url.hostname or not url.port or url.query or url.fragment
            or url.path not in ("", "/") or not re.fullmatch(r"[a-zA-Z0-9.:-]+", url.hostname)):
        raise ValueError
    # proxy-from-env gives npm_config_* and lower-case keys precedence.
    for name in list(env):
        if name.lower() in ("no_proxy", "npm_config_no_proxy", "npm_config_proxy",
                            "npm_config_https_proxy", "npm_config_http_proxy", "https_proxy", "http_proxy", "all_proxy"):
            del env[name]
    env.update(HTTP_PROXY=proxy, HTTPS_PROXY=proxy)
    return env


FAILURES = (
    (r"\b(?:ENOTFOUND|EAI_AGAIN)\b", "DNS 解析失败，请检查网络或使用下载代理"),
    (r"certificate|cert_|self.signed|unable_to_verify", "证书校验失败，请检查系统时间和代理的 HTTPS 设置"),
    (r"\b407\b|proxy authentication", "代理认证失败，请检查代理账号和密码"),
    (r"ECONNREFUSED", "连接被拒绝，请检查下载代理是否已启动及端口是否正确"),
    (r"ECONNRESET|TLS handshake|secure TLS", "连接中断，请检查网络和代理线路"),
    (r"timed out|timeout|ETIMEDOUT", "下载超时，请检查网络或更换下载代理"),
    (r"ENOSPC|not enough space", "磁盘空间不足"),
    (r"EACCES|EPERM", "没有权限写入浏览器目录"),
)


class BrowserDownload:
    def __init__(self):
        self.lock = threading.Lock()
        self.state = {"state": "idle"}
        self._app_root = None

    def status(self):
        with self.lock:
            state, root = self.state.copy(), self._app_root
        # The files can be moved or removed after a successful download.
        if state["state"] == "ready" and root and not complete_browser(root):
            state.update(state="failed", message="浏览器内核不完整或无法执行，请检查权限后重试下载", percent=None)
        return state

    def start(self, node: Path, home: Path, root: Path, proxy: str):
        try:
            env = download_env(root, proxy)
        except ValueError:
            return {"ok": False, "msg": "请填写有效的 HTTP 代理，例如 http://127.0.0.1:7890"}
        with self.lock:
            if self.state["state"] == "running":
                return {"ok": False, "msg": "已有内核下载正在进行"}
            self.state = {"state": "running", "mode": "手动 HTTP 代理" if proxy else "沿用进程环境",
                          "message": "正在准备下载", "percent": None}
            try:
                threading.Thread(target=self._run, args=(node, home, root, env), daemon=True).start()
            except RuntimeError:
                self.state.update(state="failed", message="无法启动下载线程")
                return {"ok": False, "msg": self.state["message"]}
            return {"ok": True, **self.state}

    def _run(self, node, home, root, env):
        log = home.parent / "logs" / "browser-install.log"

        def update(message, percent=None, state="running"):
            with self.lock:
                self.state.update(message=message, percent=percent, state=state)
                mode = self.state["mode"]
            try:
                log.parent.mkdir(exist_ok=True)
                with log.open("a", encoding="utf-8") as out:
                    print(mode, message, "" if percent is None else f"{percent}%", file=out)
            except OSError:
                pass

        error = "安装失败，请检查网络和浏览器目录"
        component = "Chromium"
        try:
            with self.lock:
                self._app_root = home.parent
            repair_markers(home.parent)
            cmd = [str(node), str(home / "node_modules/patchright/cli.js"), "install", "chromium"]
            with subprocess.Popen(cmd, cwd=home, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  encoding="utf-8", errors="replace",
                                  creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)) as proc:
                for line in proc.stdout:
                    if line.startswith("Downloading "):
                        component = next((item for item in ("Headless Shell", "FFmpeg", "Winldd")
                                          if item.lower() in line.lower()), "Chromium")
                        update("正在下载 " + component)
                    elif match := re.search(r"\|\s*(\d{1,3})%\s+of\b", line):
                        update("正在下载 " + component, min(100, int(match[1])))
                    elif " downloaded to " in line:
                        update(component + " 已下载", 100)
                    else:
                        for pattern, reason in FAILURES:
                            if re.search(pattern, line, re.I):
                                error = reason
                                break
            if proc.returncode:
                update(error, state="failed")
            elif not complete_browser(home.parent):
                update("下载结束，未找到完整的浏览器内核，请重试", state="failed")
            else:
                update("备用 Chromium 已安装", 100, "ready")
        except (OSError, ValueError, subprocess.SubprocessError):
            update("无法启动或读取下载进程，请检查 Node 和程序目录", state="failed")
