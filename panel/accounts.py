#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
账号库 —— 登录一次记住，可切换，按账号统计，凭据可编辑

字段对齐上游 gui/env_store.py 的 FIELD_ORDER：
    EMAIL / PASSWORD / TOTP_SECRET / RECOVERY_EMAIL / GEO_LOCALE / LANG_CODE
    PROXY_HTTP / PROXY_URL / PROXY_PORT / PROXY_USERNAME / PROXY_PASSWORD
    SAVE_FINGERPRINT_MOBILE / SAVE_FINGERPRINT_DESKTOP

约定：
    * 密钥字段（password / totp / proxy_pass）只在内部用于生成 .env，
      列表接口只返回 has_* 布尔，不回传明文。
    * 写入 .env 前先备份 .env.bak。
    * 只跑某个账号时，用 child_env_for() 把其余 slot 的 EMAIL 置空，
      再把选中的 slot 重映射到 ACCOUNT_1_*（与上游 runner 的做法一致）。
"""
from __future__ import annotations

import base64
import ctypes
from collections import Counter
from functools import lru_cache
import json
import os
import re
import sqlite3
import subprocess
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory, TemporaryFile

import account_holds
import run_history
from panel import balance
from panel.task_log import ACTIVITY_RESPONSE, POINTS_RESULT

ROOT = Path(os.environ.get("REWARDS_APP_ROOT") or Path(__file__).resolve().parent.parent)
DATA_DIR = Path(os.environ.get("REWARDS_DATA_DIR") or ROOT / "data")
NODE = run_history.node_path(ROOT)
LOGIN_JS = ROOT / "login.js"
BROWSER_ROOT = ROOT / "browser"

ACC_FILE = DATA_DIR / "accounts.json"
ENV_FILE = DATA_DIR / ".env"
ENV_BAK = DATA_DIR / ".env.bak"
SESSION_DB = DATA_DIR / "sessions" / "sessions.db"

SECRET_KEYS = {"password", "totp", "proxy_pass"}


# ---------------------------------------------------------------- 密钥保护（DPAPI）

class _BLOB(ctypes.Structure):
    _fields_ = [("cbData", ctypes.c_ulong), ("pbData", ctypes.POINTER(ctypes.c_char))]


def _blob(data: bytes) -> "_BLOB":
    buf = ctypes.create_string_buffer(data, len(data))
    return _BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))


def protect(text: str) -> str:
    """用当前 Windows 用户的 DPAPI 密钥加密，换成别的账户/机器解不开"""
    if not text:
        return ""
    if text.startswith("enc:"):
        return text
    try:
        inb, outb = _blob(text.encode("utf-8")), _BLOB()
        ok = ctypes.windll.crypt32.CryptProtectData(
            ctypes.byref(inb), None, None, None, None, 0, ctypes.byref(outb))
        if not ok:
            return text
        try:
            raw = ctypes.string_at(outb.pbData, outb.cbData)
            return "enc:" + base64.b64encode(raw).decode("ascii")
        finally:
            ctypes.windll.kernel32.LocalFree(outb.pbData)
    except Exception:
        return text


def unprotect(token: str) -> str:
    if not token or not str(token).startswith("enc:"):
        return token or ""
    try:
        raw = base64.b64decode(token[4:])
        inb, outb = _blob(raw), _BLOB()
        ok = ctypes.windll.crypt32.CryptUnprotectData(
            ctypes.byref(inb), None, None, None, None, 0, ctypes.byref(outb))
        if not ok:
            return ""
        try:
            return ctypes.string_at(outb.pbData, outb.cbData).decode("utf-8")
        finally:
            ctypes.windll.kernel32.LocalFree(outb.pbData)
    except Exception:
        return ""


RE_LOG_ACCOUNT = re.compile(r"\[([A-Za-z0-9._%+-]{1,20}\*{2,8})\]")
RE_BALANCE = re.compile(r"\| (?:currentBalance|当前余额|现余额)=(\d+)(?=\s|$)")

_lock = threading.RLock()
_jobs: dict[str, dict] = {}
# 15 minutes to confirm, up to 15 more for Microsoft sign-in/verification, 3 for startup and cleanup.
LOGIN_TIMEOUT = 33 * 60


# ---------------------------------------------------------------- 存取

def _blank(email: str) -> dict:
    return {
        "email": email, "alias": "", "group": "默认", "enabled": True,
        "password": "", "totp": "", "recovery": "", "geo": "auto", "lang": "zh",
        "proxy_http": False, "proxy_url": "", "proxy_port": "",
        "proxy_user": "", "proxy_pass": "",
        "fp_mobile": True, "fp_desktop": True,
        "addedAt": int(time.time() * 1000), "lastLogin": None,
    }


class AccountStoreError(OSError):
    """Safe to display in the panel."""


_RECOVERY = ("无法读取账号配置。请先备份 data 目录，检查权限及 Windows 用户是否正确，"
             "确认 accounts.json.bak 有效后再用副本恢复 accounts.json。")


def _validate(data: dict) -> None:
    if not isinstance(data, dict) or not isinstance(data.get("accounts"), list):
        raise ValueError
    seen = set()
    for row in data["accounts"]:
        if not isinstance(row, dict) or not isinstance(row.get("email"), str):
            raise ValueError
        email = row["email"].strip().casefold()
        if not email or email in seen or not isinstance(row.get("enabled", True), bool):
            raise ValueError
        seen.add(email)
        if any(not isinstance(row.get(key, ""), str) for key in
               (*SECRET_KEYS, "alias", "group", "recovery", "geo", "lang", "proxy_url", "proxy_user")):
            raise ValueError
        if any(type(row.get(key, False)) is not bool for key in ("proxy_http", "fp_mobile", "fp_desktop")):
            raise ValueError
        if type(row.get("proxy_port", "")) not in (str, int):
            raise ValueError
    active = data.get("active")
    if active is not None and (not isinstance(active, str) or active.casefold() not in seen):
        raise ValueError


def _read_accounts(path: Path, read_only: bool):
    try:
        try:
            raw = path.read_bytes()
        except FileNotFoundError:
            # A lone backup is evidence of an existing store, not a first run.
            if path.is_symlink() or path.with_suffix(".json.bak").exists():
                raise ValueError
            return None, None, False
        data = json.loads(raw.decode("utf-8-sig"))
        _validate(data)
        plaintext = False
        for row in data["accounts"]:
            for key in SECRET_KEYS:
                value = row.get(key)
                if not value:
                    continue
                if value.startswith("enc:"):
                    secret = unprotect(value)
                    if not secret:
                        raise ValueError
                    if not read_only:
                        row[key] = secret
                else:
                    plaintext = True
        return raw, data, plaintext
    except (OSError, ValueError, RecursionError):
        raise AccountStoreError(_RECOVERY) from None


def load(data_dir: Path = DATA_DIR, *, read_only: bool = False) -> dict:
    with _lock:
        _, data, plaintext = _read_accounts(data_dir / ACC_FILE.name, read_only)
        if data is None:
            try:
                return _migrate_from_env(data_dir, persist=not read_only)
            except AccountStoreError:
                raise
            except (OSError, ValueError):
                raise AccountStoreError(_RECOVERY) from None
        for row in data["accounts"]:
            for key, value in _blank(row["email"]).items():
                row.setdefault(key, value)
        if plaintext and not read_only and os.name == "nt":
            save(data, data_dir)
        return data


def _migrate_from_env(data_dir: Path, *, persist: bool) -> dict:
    data = {"active": None, "accounts": []}
    env_file = data_dir / ENV_FILE.name
    try:
        lines = env_file.read_text(encoding="utf-8-sig").splitlines()
    except FileNotFoundError:
        lines = []
    if lines:
        found: dict[int, dict] = {}
        for line in lines:
            t = line.strip()
            if not t or t.startswith("#") or "=" not in t:
                continue
            k, _, v = t.partition("=")
            m = re.match(r"ACCOUNT_(\d+)_(.+)$", k.strip())
            if not m:
                continue
            found.setdefault(int(m.group(1)), {})[m.group(2)] = v.strip()
        for idx in sorted(found):
            row = found[idx]
            email = row.get("EMAIL")
            if not email:
                continue
            item = _blank(email)
            item["password"] = row.get("PASSWORD", "")
            item["totp"] = row.get("TOTP_SECRET", "")
            item["recovery"] = row.get("RECOVERY_EMAIL", "")
            item["geo"] = row.get("GEO_LOCALE") or "auto"
            item["lang"] = row.get("LANG_CODE") or "zh"
            item["alias"] = email.split("@")[0]
            data["accounts"].append(item)
        if data["accounts"]:
            data["active"] = data["accounts"][0]["email"]
    _validate(data)
    if persist:
        save(data, data_dir)
    return data


def _atomic_write(path: Path, content: bytes) -> None:
    stream = NamedTemporaryFile(dir=path.parent, delete=False)
    temporary = Path(stream.name)
    try:
        with stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def save(data: dict, data_dir: Path = DATA_DIR) -> None:
    """Validate the previous generation before rotating it into the backup."""
    with _lock:
        path = data_dir / ACC_FILE.name
        previous, _, _ = _read_accounts(path, True)
        try:
            _validate(data)
            out = {**data, "accounts": []}
            for acc in data["accounts"]:
                row = dict(acc)
                for key in SECRET_KEYS:
                    if row.get(key):
                        value = protect(row[key])
                        if os.name == "nt" and not value.startswith("enc:"):
                            raise ValueError
                        if value.startswith("enc:") and not unprotect(value):
                            raise ValueError
                        row[key] = value
                out["accounts"].append(row)
            content = json.dumps(out, ensure_ascii=False, indent=2).encode("utf-8")
            data_dir.mkdir(parents=True, exist_ok=True)
            if previous is not None:
                _atomic_write(path.with_suffix(".json.bak"), previous)
            _atomic_write(path, content)
        except (OSError, ValueError, TypeError):
            raise AccountStoreError("无法保存 accounts.json，请检查数据目录权限、磁盘空间及 Windows 用户。") from None


def _find(data: dict, email: str) -> dict | None:
    for item in data["accounts"]:
        if item["email"].lower() == email.strip().lower():
            return item
    return None


def add(email: str, alias: str = "") -> dict:
    email = email.strip()
    with _lock:
        data = load()
        item = _find(data, email)
        if item:
            if alias:
                item["alias"] = alias
            save(data)
            return item
        item = _blank(email)
        item["alias"] = alias or email.split("@")[0]
        data["accounts"].append(item)
        if not data.get("active"):
            data["active"] = email
        save(data)
        return item


def update(email: str, fields: dict) -> dict:
    """只更新传入的键；空字符串表示清空；密钥字段传 None 表示不改"""
    allowed = {"alias", "group", "enabled", "password", "totp", "recovery", "geo", "lang",
               "proxy_http", "proxy_url", "proxy_port", "proxy_user", "proxy_pass",
               "fp_mobile", "fp_desktop"}
    if "group" in fields and (not isinstance(fields["group"], str) or
                              len(fields["group"]) > 32 or not fields["group"].isprintable()):
        return {"ok": False, "msg": "分组名须为 1 至 32 个可显示字符"}
    with _lock:
        data = load()
        item = _find(data, email)
        if not item:
            return {"ok": False, "msg": "账号不存在"}
        for k, v in (fields or {}).items():
            if k not in allowed:
                continue
            if k in SECRET_KEYS and v is None:
                continue
            if k in ("proxy_http", "fp_mobile", "fp_desktop", "enabled"):
                item[k] = bool(v)
            else:
                item[k] = "" if v is None else str(v)
        save(data)
    return {"ok": True}


def remove(email: str) -> bool:
    return bulk("remove_selected", [email])["ok"]


def bulk(action: str, emails: list[str] | None = None) -> dict:
    selected_action = action in ("enable_selected", "disable_selected", "remove_selected")
    if selected_action:
        if not isinstance(emails, list) or not emails or any(
                not isinstance(email, str) or not email.strip() for email in emails):
            return {"ok": False, "msg": "请选择要操作的账号"}
        selected = {email.strip().lower() for email in emails}
    else:
        if emails is not None or action not in ("enable_all", "disable_all", "remove_disabled"):
            return {"ok": False, "msg": "未知操作"}
        selected = set()
    with _lock:
        data = load()
        targets = [a for a in data["accounts"] if not selected_action or a["email"].lower() in selected]
        if selected_action and selected != {a["email"].lower() for a in targets}:
            return {"ok": False, "msg": "所选账号已变更，请刷新后重新选择"}
        if action in ("remove_selected", "remove_disabled"):
            removed = selected if selected_action else {a["email"].lower() for a in targets if not a.get("enabled", True)}
            # A pending login can still write its result. Check the whole
            # selection under the same lock used to start login before saving.
            if any(job["state"] == "running" and job["email"].lower() in removed for job in _jobs.values()):
                return {"ok": False, "msg": "所选账号正在登录，请先完成登录或关闭登录窗口"}
            data["accounts"] = [a for a in data["accounts"] if a["email"].lower() not in removed]
            changed = len(removed)
            if data.get("active") and not any(
                    a["email"].lower() == data["active"].lower() for a in data["accounts"]):
                data["active"] = data["accounts"][0]["email"] if data["accounts"] else None
        else:
            enabled = action in ("enable_all", "enable_selected")
            changed = 0
            for a in targets:
                if a.get("enabled", True) != enabled:
                    a["enabled"] = enabled
                    changed += 1
        save(data)
    return {"ok": True, "changed": changed}


def switch(email: str, *, sync_env: bool = False) -> bool:
    with _lock:
        data = load()
        item = _find(data, email)
        if not item:
            return False
        if data.get("active") != item["email"]:
            data["active"] = item["email"]
            save(data)
        if sync_env:
            try:
                _write_env_locked(data)
            except (OSError, ValueError):
                raise AccountStoreError("账号已选中，但任务配置未同步。请检查磁盘空间和权限后重新切换。") from None
        return True


def toggle(email: str, enabled: bool) -> bool:
    return update(email, {"enabled": enabled}).get("ok", False)


def mark_login(email: str) -> None:
    with _lock:
        data = load()
        item = _find(data, email)
        if item:
            item["lastLogin"] = int(time.time() * 1000)
            save(data)


# ---------------------------------------------------------------- 生成 .env

def _bool(v) -> str:
    return "true" if v else "false"


def _slot_lines(slot: int, acc: dict) -> list[str]:
    return [
        f"ACCOUNT_{slot}_EMAIL={acc.get('email', '')}",
        f"ACCOUNT_{slot}_PASSWORD={acc.get('password', '')}",
        f"ACCOUNT_{slot}_TOTP_SECRET={acc.get('totp', '')}",
        f"ACCOUNT_{slot}_RECOVERY_EMAIL={acc.get('recovery', '')}",
        f"ACCOUNT_{slot}_GEO_LOCALE={acc.get('geo') or 'auto'}",
        f"ACCOUNT_{slot}_LANG_CODE={acc.get('lang') or 'zh'}",
        f"ACCOUNT_{slot}_PROXY_HTTP={_bool(acc.get('proxy_http'))}",
        f"ACCOUNT_{slot}_PROXY_URL={acc.get('proxy_url', '')}",
        f"ACCOUNT_{slot}_PROXY_PORT={acc.get('proxy_port', '')}",
        f"ACCOUNT_{slot}_PROXY_USERNAME={acc.get('proxy_user', '')}",
        f"ACCOUNT_{slot}_PROXY_PASSWORD={acc.get('proxy_pass', '')}",
        f"ACCOUNT_{slot}_SAVE_FINGERPRINT_MOBILE={_bool(acc.get('fp_mobile'))}",
        f"ACCOUNT_{slot}_SAVE_FINGERPRINT_DESKTOP={_bool(acc.get('fp_desktop'))}",
    ]


def _write_env_text(lines: list[str]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    content = "\r\n".join(lines + [""]).encode("utf-8")
    try:
        previous = ENV_FILE.read_bytes()
    except FileNotFoundError:
        previous = None
    if previous == content:
        return
    if previous is not None:
        _atomic_write(ENV_BAK, previous)
    _atomic_write(ENV_FILE, content)


def write_env() -> dict:
    with _lock:
        return _write_env_locked(load())


def _write_env_locked(data: dict) -> dict:
    rows = [a for a in data["accounts"] if a.get("enabled", True)]
    active = (data.get("active") or "").lower()
    rows.sort(key=lambda a: (a["email"].lower() != active, a["email"]))

    lines = ["# 本文件由 Rewards 面板生成，手动改动会被覆盖",
             "# 账号请通过面板「账号」页管理", ""]
    for i, acc in enumerate(rows, start=1):
        lines += _slot_lines(i, acc) + [""]
    _write_env_text(lines)
    return {"accounts": len(rows), "active": data.get("active")}


def child_env_for(email: str) -> dict | None:
    return child_env_for_accounts([email])


def child_env_for_accounts(emails: list[str]) -> dict | None:
    """映射选中的账号并屏蔽环境和 .env 中的其余账号。"""
    with _lock:
        data = load()
        targets = [_find(data, email) for email in emails]
        if not targets or any(target is None or not target.get("enabled", True) for target in targets):
            return None
        env = {key: "" for key in os.environ if re.fullmatch(r"ACCOUNT_[1-9][0-9]*_EMAIL", key, re.IGNORECASE)}
        for path in (ENV_FILE, ROOT / "app/.env", ROOT / "app/dist/.env", ROOT / "app/src/.env"):
            if path.is_file():
                for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
                    key = line.partition("=")[0].strip()
                    if re.fullmatch(r"ACCOUNT_[1-9][0-9]*_EMAIL", key, re.IGNORECASE):
                        env[key] = ""
                break
        for slot, target in enumerate(targets, start=1):
            env.update(line.split("=", 1) for line in _slot_lines(slot, target))
        return env


def group_emails(group: str) -> list[str]:
    return [a["email"] for a in load()["accounts"]
            if a.get("enabled", True) and (a.get("group") or "默认") == group]


# ---------------------------------------------------------------- 会话与积分

def _session_rows() -> dict:
    out: dict[str, dict] = {}
    if not SESSION_DB.exists():
        return out
    try:
        con = sqlite3.connect(f"file:{SESSION_DB}?mode=ro", uri=True, timeout=2)
        for email, platform, upd in con.execute(
                "SELECT email, platform, updated_at FROM sessions"):
            row = out.setdefault(email.casefold(), {})
            row[platform] = max(row.get(platform, 0), upd or 0)
        con.close()
    except Exception:
        pass
    return out


def _points_by_mask() -> tuple[dict, int | None]:
    log = ROOT / "app" / "logs" / f"{datetime.now():%Y-%m-%d}.log"
    out: dict[str, int] = {}
    balance = None
    if not log.exists():
        return out, balance
    with open(log, "r", encoding="utf-8", errors="ignore") as fh:
        for line in fh:
            if ACTIVITY_RESPONSE.search(line):
                continue
            m = RE_LOG_ACCOUNT.search(line)
            g = POINTS_RESULT.search(line)
            if g:
                balance = int(g.group(2))
                if m:
                    key = m.group(1).casefold()
                    out[key] = out.get(key, 0) + int(g.group(1))
    return out, balance


def mask_of(email: str) -> str:
    local = email.split("@")[0]
    # Match the engine logger, which keeps one character for short names.
    return (local[:3] if len(local) > 3 else local[:1]) + "****"


@lru_cache(maxsize=32)
def _logged_balances(path: Path, size: int, modified: int) -> dict:
    rows = {}
    try:
        stream = run_history.open_daily_log(path.with_suffix("")) if path.suffix == ".gz" else (
            path.open(encoding="utf-8", errors="replace")
        )
        with stream:
            for line in stream:
                if "[RUN-END]" in line:
                    continue
                who, points = RE_LOG_ACCOUNT.search(line), RE_BALANCE.search(line)
                if who and points:
                    try:
                        observed = datetime.fromisoformat(line[:23]).timestamp()
                    except ValueError:
                        observed = modified / 1_000_000_000
                    rows[who[1].casefold()] = (int(points[1]), observed)
    except (OSError, EOFError):
        pass
    return rows


def account_balances(emails: list[str], history: list[dict] | None = None) -> dict:
    try:
        recorded = balance.recent(DATA_DIR)
    except sqlite3.Error:
        recorded = {}
    if history is None:
        try:
            history = run_history.read(DATA_DIR)
        except sqlite3.Error:
            history = []
    # Use the recorded account balance, never the points gained in a run.
    selected = {email.casefold() for email in emails}
    for run in history:
        at = run.get("finishedAt")
        if not at:
            continue
        for result in run.get("accounts", []):
            email = result.get("email", "").casefold()
            points = result.get("balance")
            if (email in selected and type(points) is int and 0 <= points <= 2**53 - 1
                    and at > recorded.get(email, {}).get("at", 0)):
                recorded[email] = {"balance": points, "at": at, "source": "history"}
    counts = Counter(mask_of(email).casefold() for email in emails)
    pending = {mask_of(email).casefold(): email.casefold() for email in emails if counts[mask_of(email).casefold()] == 1}
    logs = ROOT / "app" / "logs"
    for path in sorted(logs.glob("????-??-??.log*"), reverse=True):
        if not pending:
            break
        if path.suffix not in (".log", ".gz"):
            continue
        try:
            info = path.stat()
        except OSError:
            continue
        for mask, (points, observed) in _logged_balances(path, info.st_size, info.st_mtime_ns).items():
            email = pending.pop(mask, None)
            if email and observed > recorded.get(email, {}).get("at", 0):
                recorded[email] = {"balance": points, "at": observed, "source": "log"}
    return recorded


def balance_trend(items: list[dict], history: list[dict]) -> list[dict]:
    """Last observed balance per local day for the selected account, oldest first."""
    if not items:
        return []
    current = next((item for item in items if item.get("active")), items[0])
    email = current["email"].casefold()
    mask = mask_of(email).casefold()
    today = datetime.now().date()
    start = today - timedelta(days=29)
    days = {}

    def observe(at, value):
        if not at or type(value) is not int or not 0 <= value <= 2**53 - 1:
            return
        try:
            day = datetime.fromtimestamp(at).date()
        except (ValueError, TypeError, OverflowError, OSError):
            return
        if start <= day <= today and (day not in days or days[day][0] <= at):
            days[day] = (at, value)

    # A masked log name can belong to multiple accounts. Never guess in that case.
    if sum(mask_of(item["email"]).casefold() == mask for item in items) == 1:
        for path in (ROOT / "app" / "logs").glob("????-??-??.log*"):
            if path.name[:10] < start.isoformat() or path.suffix not in (".log", ".gz"):
                continue
            try:
                info = path.stat()
            except OSError:
                continue
            sample = _logged_balances(path, info.st_size, info.st_mtime_ns).get(mask)
            if sample:
                observe(sample[1], sample[0])
    for run in history:
        for row in run.get("accounts", []):
            if row.get("email", "").casefold() == email:
                observe(run.get("finishedAt"), row.get("balance"))
    observe(current.get("balanceAt"), current.get("balance"))
    return [{"date": day.isoformat(), "balance": days[day][1]} for day in sorted(days)]


def summary(history: list[dict] | None = None) -> dict:
    # POSIX readers see the complete old or new file across os.replace.
    # Never wait for a writer's fsync just to display the committed selection.
    data = None
    if os.name != "nt":
        _, data, _ = _read_accounts(ACC_FILE, read_only=True)
    if data is None:
        data = load()
    sessions = _session_rows()
    login_failures = run_history.account_login_failures(DATA_DIR)
    rejected = balance.rejected_sessions(DATA_DIR)
    points, current_balance = _points_by_mask()
    # A shared log abbreviation only identifies the group. Count it once in
    # the overall total and avoid attributing it to each member individually.
    masks = Counter(mask_of(acc["email"]).casefold() for acc in data["accounts"])
    total_points = sum(points.get(mask, 0) for mask in masks)
    balances = account_balances([acc["email"] for acc in data["accounts"]], history)
    now = time.time() * 1000
    items = []
    for acc in data["accounts"]:
        row = sessions.get(acc["email"].casefold(), {})
        upd = max(row.get("desktop", 0), row.get("mobile", 0))
        last_login = acc.get("lastLogin")
        last_verified = last_login if type(last_login) is int else 0
        key = acc["email"].casefold()
        mask = mask_of(key)
        added = acc.get("addedAt")
        needs_login = (login_failures.get(key, 0) > last_verified or
                       rejected.get(key, 0) > max(last_verified, upd, added if type(added) is int else 0))
        latest = balances.get(acc["email"].casefold(), {})
        hold = account_holds.get(DATA_DIR, acc["email"])
        items.append({
            "email": acc["email"],
            "alias": acc.get("alias") or acc["email"].split("@")[0],
            "group": acc.get("group") or "默认",
            "enabled": acc.get("enabled", True),
            "active": (data.get("active") or "").lower() == acc["email"].lower(),
            "loggedIn": bool(upd) and not needs_login,
            "needsLogin": needs_login,
            "taskHold": hold["reason"] if hold else None,
            "taskHoldRun": hold.get("runId") if hold and type(hold.get("runId")) is int else None,
            "sessionHours": round((now - upd) / 3600000, 1) if upd else None,
            "points": None if masks[mask] > 1 and points.get(mask) else points.get(mask, 0),
            "balance": latest.get("balance"),
            "balanceSource": latest.get("source"),
            "balanceAt": latest.get("at"),
            "hasTotp": bool(acc.get("totp")),
            "hasPassword": bool(acc.get("password")),
            "hasRecovery": bool(acc.get("recovery")),
            "hasProxy": bool(acc.get("proxy_url")),
            "proxyUrl": acc.get("proxy_url", ""),
            "proxyPort": acc.get("proxy_port", ""),
            "hasProxyPass": bool(acc.get("proxy_pass")),
            "geo": acc.get("geo") or "auto",
            "lang": acc.get("lang") or "zh",
            "fpMobile": acc.get("fp_mobile", True),
            "fpDesktop": acc.get("fp_desktop", True),
            "lastLogin": acc.get("lastLogin"),
        })
    items.sort(key=lambda x: (not x["active"], not x["enabled"], x["email"]))
    return {"active": data.get("active"), "items": items,
            "totalPoints": total_points, "balance": current_balance}


# ---------------------------------------------------------------- 登录任务

def resume_task_account(email: str) -> dict:
    with _lock:
        if not _find(load(), email):
            return {"ok": False, "msg": "找不到该账号"}
        try:
            account_holds.resume(DATA_DIR, email)
        except OSError:
            return {"ok": False, "msg": "无法清除账号暂停状态，请检查数据目录权限"}
        return {"ok": True}


def login_in_progress() -> bool:
    with _lock:
        return any(job["state"] == "running" for job in _jobs.values())


_LOGIN_STAGES = {"launch": "启动登录浏览器", "rewards": "打开 Rewards 首页", "signin": "打开微软登录页",
                 "confirm": "确认登录状态", "save": "保存登录结果"}
_LOGIN_BROWSERS = {"msedge": "Edge", "chrome": "Chrome", "chromium": "Chromium"}
_LOGIN_STEPS = {**balance.STAGES, "rewards": "Rewards 首页", "signin": "微软登录页", "bing": "必应首页"}
_LOGIN_CODES = balance.NETWORK_CODES | {
    "ERR_FAILED", "ERR_ABORTED", "ERR_NETWORK_CHANGED", "ERR_ADDRESS_UNREACHABLE", "ERR_EMPTY_RESPONSE",
    "ERR_HTTP2_PROTOCOL_ERROR", "ERR_QUIC_PROTOCOL_ERROR", "ERR_NAME_RESOLUTION_FAILED",
    "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED",
}
_LOGIN_REASONS = {
    "network": "网络请求失败", "timeout": "连接超时", "unconfirmed": "状态未确认", "verification": "需要验证",
    "proxy_auth": "代理要求身份验证", "proxy_connection": "代理连接失败", "certificate": "证书验证失败",
    "tls": "TLS 握手中断", "rate_limited": "请求频率受限", "forbidden": "访问被拒绝",
}
_LOGIN_ERRORS = {
    "无法启动登录浏览器，请检查所选浏览器，或在「参与模式」下载备用 Chromium",
    "登录窗口已关闭", "登录浏览器已断开", "登录等待超时，请重试", "登录页面加载超时，请重试",
    "无法保存登录会话，请检查数据目录权限或数据库占用。",
    "登录窗口意外关闭或页面加载失败，请重试。",
}
_LOGIN_END_REASONS = {
    "pages_closed": "登录窗口已关闭", "browser_disconnected": "登录浏览器已断开",
    "wait_timeout": "登录等待超时", "confirmation_failed": "登录确认失败",
    "page_load_timeout": "登录页面加载超时", "browser_error": "浏览器异常",
}


def _login_network_hint(code: str | None, status: int | None) -> str:
    if code in {"ERR_NAME_NOT_RESOLVED", "ERR_NAME_RESOLUTION_FAILED", "ENOTFOUND", "EAI_AGAIN"}:
        return "域名解析失败，请检查网络和 DNS 设置"
    if code in {"ERR_CONNECTION_RESET", "ECONNRESET", "ERR_CONNECTION_CLOSED", "ERR_NETWORK_CHANGED"}:
        return "网络连接中断，请检查网络后重试"
    if code in {"ERR_CONNECTION_REFUSED", "ECONNREFUSED"}:
        return "连接被拒绝，请检查网络或代理设置"
    if code in {"ERR_INTERNET_DISCONNECTED", "ERR_ADDRESS_UNREACHABLE"}:
        return "网络不可达，请检查网络连接"
    if status and status >= 500:
        return f"服务返回 HTTP {status}，请稍后重试"
    return ""


def _login_failure(payload: dict) -> tuple[str, str]:
    """Render the local message and shareable summary from known values only."""
    data = payload.get("diagnostic")
    if not isinstance(data, dict):
        data = {}
    stage = data.get("stage")
    browser = data.get("browser")
    label = _LOGIN_STAGES.get(stage) if isinstance(stage, str) else None
    channel = _LOGIN_BROWSERS.get(browser) if isinstance(browser, str) else None
    reason = payload.get("reason")
    if not isinstance(reason, str) or reason not in _LOGIN_REASONS:
        reason = None
    error = payload.get("error")
    if not isinstance(error, str) or error not in _LOGIN_ERRORS:
        error = "登录未完成，请重试"

    steps = []
    hint = ""
    trace = data.get("trace")
    for step in trace if isinstance(trace, list) else ():
        if not isinstance(step, dict):
            continue
        name, status, code, cause = (step.get(key) for key in ("stage", "status", "code", "reason"))
        if not isinstance(name, str) or name not in _LOGIN_STEPS:
            continue
        if type(status) is not int or not 100 <= status <= 599:
            status = None
        if not isinstance(code, str) or code not in _LOGIN_CODES:
            code = None
        if not isinstance(cause, str) or cause not in _LOGIN_REASONS:
            cause = None
        if not (status or code or cause):
            continue
        detail = [_LOGIN_STEPS[name], f"HTTP {status}" if status else "", code]
        if cause and (cause != reason or not (status or code)):
            detail.append(_LOGIN_REASONS[cause])
        text = " ".join(filter(None, detail))
        if text not in steps:
            steps.append(text)
        # An earlier navigation failure may have recovered before confirmation.
        if name == stage or (stage == "confirm" and name in ("primary", "bing", "flyout", "dashboard")):
            if cause in (None, "network") and (code or cause or (status and status >= 500)):
                hint = _login_network_hint(code, status)

    if reason == "network":
        message = hint or "请求失败，请稍后重试或查看诊断报告"
    elif reason == "timeout":
        message = "连接超时，请检查网络后重试"
    elif reason == "forbidden":
        message = "访问被拒绝（403），请检查网页是否能正常打开"
    elif reason == "unconfirmed":
        message = "暂时无法确认 Rewards 登录状态，请检查网页是否加载完成及是否需要验证"
    else:
        message = balance.MESSAGES.get(reason, error)
    if label and reason and reason != "unconfirmed":
        message = f"{label}时，{message}"
    detail = _LOGIN_REASONS.get(reason, error)
    parts = [label, f"浏览器 {channel}" if channel else "", detail]
    end = data.get("endReason")
    outcome = _LOGIN_END_REASONS.get(end) if isinstance(end, str) else None
    if outcome and not detail.startswith(outcome):
        parts.append(outcome)
    elapsed, pages = data.get("elapsedSeconds"), data.get("openPages")
    if type(elapsed) is int and 0 <= elapsed <= LOGIN_TIMEOUT:
        parts.append(f"耗时 {elapsed} 秒")
    if type(pages) is int and 0 <= pages <= 100:
        parts.append(f"剩余登录页 {pages} 个")
    if type(data.get("originalClosed")) is bool:
        parts.append("原登录页已关闭" if data["originalClosed"] else "原登录页仍打开")
    if type(data.get("inputPending")) is bool:
        parts.append("仍有输入或验证提示" if data["inputPending"] else "未检测到输入或验证提示")
    parts.extend(steps[-6:])
    return message, " · ".join(filter(None, parts))


def last_login_diagnostic() -> str:
    with _lock:
        return next((job["_diagnostic"] for job in _jobs.values() if "_diagnostic" in job), "")


def start_login(email: str, *, existing_only: bool = False) -> dict:
    email = email.strip()
    if not email or "@" not in email:
        return {"ok": False, "msg": "邮箱格式不对"}
    if NODE is None or not NODE.is_file() or not LOGIN_JS.is_file():
        return {"ok": False, "msg": "缺少 Node.js 或 login.js"}
    if os.name != "nt" and not os.environ.get("DISPLAY"):
        return {"ok": False, "msg": "没有可用的图形会话。请在 Linux 桌面启动面板，或按 Docker 登录说明连接 VNC。"}
    with _lock:
        if account_holds.get(DATA_DIR, email):
            return {"ok": False, "msg": "账号已暂停，请到微软官网确认后手动恢复"}
        account = _find(load(), email)
        if existing_only and account is None:
            return {"ok": False, "msg": "此账号已移除"}
        if account:
            email = account["email"]
        for job in _jobs.values():
            if job.get("state") == "running":
                return {"ok": False, "msg": "已有登录窗口在跑，先完成或关掉它"}
        while len(_jobs) >= 32:
            _jobs.pop(next(iter(_jobs)))
        job_id = str(time.time_ns())
        _jobs[job_id] = {"state": "running", "email": email,
                         "since": time.time(), "cookies": 0, "msg": "等待登录"}
    if not account:
        try:
            add(email)
        except (OSError, ValueError):
            _jobs.pop(job_id, None)
            return {"ok": False, "msg": "无法保存账号，请检查数据目录权限"}

    def finish(state: str, msg: str, *, diagnostic: str = "", **details) -> None:
        if state == "failed":
            # Native worker failures have only a fixed local message, never exception text.
            details["_diagnostic"] = f"最近一次登录异常 · {datetime.now():%Y-%m-%d %H:%M:%S} · {diagnostic or msg}"
        with _lock:
            for job in _jobs.values():
                job.pop("_diagnostic", None)
            _jobs[job_id].update(state=state, msg=msg, **details)

    def worker() -> None:
        try:
            env = balance.browser_env(DATA_DIR, BROWSER_ROOT, {
                "url": account.get("proxy_url", ""), "port": account.get("proxy_port", 0),
                "username": account.get("proxy_user", ""), "password": account.get("proxy_pass", "")
            } if account else None)
            env["REWARDS_APP_ROOT"] = str(ROOT)
            env["REWARDS_DATA_DIR"] = str(DATA_DIR)
            env["REWARDS_LOGIN_BROWSER"] = run_history.engine_browser_channel(DATA_DIR)
            with TemporaryDirectory(prefix="login-profile.", dir=DATA_DIR, ignore_cleanup_errors=True) as profile:
                capture_login(env, profile)
        except subprocess.TimeoutExpired:
            finish("failed", "登录等待超时，请关闭残留登录窗口后重试",
                   diagnostic=f"登录进程等待超时 · 已达到 {LOGIN_TIMEOUT} 秒上限")
        except OSError:
            finish("failed", "无法准备登录窗口")
        finally:
            if _jobs[job_id]["state"] == "running":
                finish("failed", "登录窗口意外结束，请重新登录")

    def capture_login(env: dict, profile: str) -> None:
        # Browser children may inherit a pipe. A bounded wait on the login process
        # must not depend on every child closing its copy of stdout.
        with TemporaryFile(mode="w+b") as output:
            subprocess.run(
                [str(NODE), str(LOGIN_JS), "--email", email, "--profile", profile],
                cwd=str(ROOT), env=env,
                stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.DEVNULL,
                timeout=LOGIN_TIMEOUT, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            output.seek(max(0, output.tell() - 16384))
            lines = output.read().decode("utf-8", errors="replace").splitlines()
        saved_cookies = None
        cached = False
        defer_sync = False
        for line in lines:
            line = line.strip()
            if not line.startswith("{"):
                continue
            try:
                payload = json.loads(line)
            except Exception:
                continue
            if not isinstance(payload, dict):
                continue
            if payload.get("ok") is True and payload.get("stage") == "saved":
                try:
                    mark_login(email)
                except OSError:
                    finish("failed", "已保存会话，但无法更新账号登录状态")
                    continue
                saved_cookies = payload.get("cookies", 0)
                defer_sync = payload.get("balanceReason") in (
                    "rate_limited", "forbidden", "proxy_auth", "proxy_connection", "certificate", "tls", "verification")
                points = payload.get("points")
                if type(points) is int and 0 <= points <= 2**53 - 1:
                    try:
                        balance.save(DATA_DIR, email, points, time.time(), "online")
                        cached = True
                    except (OSError, sqlite3.Error):
                        pass  # A cache write failure does not invalidate a confirmed login.
            elif payload.get("ok") is False:
                msg, summary = _login_failure(payload)
                diagnostic = payload.get("diagnostic")
                unconfirmed = (isinstance(diagnostic, dict) and diagnostic.get("stage") == "confirm"
                               and payload.get("reason") in ("network", "timeout", "unconfirmed"))
                finish("failed", msg, diagnostic=summary, confirmationPending=unconfirmed)
        if saved_cookies is not None:
            finish("saved", "登录成功" if cached else "登录成功，余额待确认", cookies=saved_cookies,
                   balanceSaved=cached, deferSync=defer_sync)
        elif _jobs[job_id]["state"] == "running":
            finish("failed", "窗口已关闭或超时")

    try:
        threading.Thread(target=worker, daemon=True).start()
    except RuntimeError:
        _jobs.pop(job_id, None)
        return {"ok": False, "msg": "无法启动登录，请稍后重试"}
    return {"ok": True, "job": job_id, "timeout": LOGIN_TIMEOUT}


def job_status(job_id: str) -> dict:
    with _lock:
        job = _jobs.get(job_id)
        if not job:
            return {"state": "unknown"}
        return {k: (round(time.time() - v) if k == "since" else v) for k, v in job.items() if k != "_diagnostic"}
