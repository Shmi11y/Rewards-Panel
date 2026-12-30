#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Rewards 面板后端（便携版）

目录约定（全部相对应用根，不依赖 %LOCALAPPDATA%）：
    <root>/app       node.exe + dist + node_modules
    <root>/browser   patchright 的 chromium（PLAYWRIGHT_BROWSERS_PATH 指向这里）
    <root>/data      .env / config.json / sessions
    <root>/panel     本文件与 index.html
"""
from __future__ import annotations

import hashlib
import json
import os
import secrets
import shutil
import re
import sqlite3
import subprocess
import sys
import threading
import time
from collections import deque
from contextlib import ExitStack
from datetime import datetime
from http.cookies import CookieError, SimpleCookie
from urllib.parse import parse_qs, urlsplit
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from tempfile import NamedTemporaryFile

ROOT = Path(os.environ.get("REWARDS_APP_ROOT") or Path(__file__).resolve().parent.parent)
HOME = ROOT / "app"
ENTRY = HOME / "dist" / "index.js"
LOG_DIR = HOME / "logs"
BROWSER_ROOT = ROOT / "browser"
USER_SCRIPT = ROOT / "browser-assistant" / "Rewards-Panel-userscript.user.js"
SCRIPT_INSTALL_PATH = f"/install/{secrets.token_urlsafe(24)}/Rewards-Panel.user.js"
TAMPERMONKEY_STORES = {
    "msedge": "https://microsoftedge.microsoft.com/addons/detail/tampermonkey/iikmkjmpaadaobahmlepeloendndfphd",
    "chrome": "https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo",
}
WINDOWS = os.name == "nt"
CONTAINER = not WINDOWS and os.environ.get("REWARDS_CONTAINER") == "1"
FEEDBACK_EMAIL = os.environ.get("REWARDS_FEEDBACK_EMAIL", "2605155846@qq.com").strip()
if not re.fullmatch(r"[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", FEEDBACK_EMAIL):
    FEEDBACK_EMAIL = ""


def _data_dir() -> Path:
    env = os.environ.get("REWARDS_DATA_DIR")
    if env:
        return Path(env).resolve()
    local = ROOT / "data"
    if local.exists() or not WINDOWS:
        return local
    return Path(os.environ.get("LOCALAPPDATA", "")) / "RewardsBot"


if not WINDOWS:
    os.umask(0o077)

DATA_DIR = _data_dir()
os.environ["REWARDS_DATA_DIR"] = str(DATA_DIR)

SOURCE_ROOT = str(Path(__file__).resolve().parent.parent)
if SOURCE_ROOT not in sys.path:
    sys.path.insert(0, SOURCE_ROOT)
import accounts as acct
import balance
import schedule as sched_mod
import account_holds
import run_history
import diagnostics
import updates
from panel import browser_script, browser_download, feedback_hub
from panel.task_log import ACTIVITY_RESPONSE, POINTS_RESULT
from windows_notifications import REWARDS_DASHBOARD, valid_run_id

NODE = run_history.node_path(ROOT)

SESSION_DB = DATA_DIR / "sessions" / "sessions.db"
CONFIG_FILE = DATA_DIR / "config.json"
PREFS_FILE = DATA_DIR / "prefs.json"
PREF_CHOICES = {"theme": ("light", "dark", "auto"), "finish": ("liquid", "minimal")}
PREFS_DEFAULT = {"theme": "light", "finish": "minimal", "onlyActive": False, "keepInTray": True,
                 "askOnClose": False, "systemNotifications": True}
_prefs_lock = threading.RLock()
_schedule_lock = threading.Lock()
_config_lock = threading.Lock()
_task_ip_lock = threading.Lock()
_task_ip_state = {"key": "", "checkedAt": 0.0, "result": None}
TOKEN_FILE = DATA_DIR / ".api-token"


def _load_token() -> str:
    """本机接口令牌：只有拿到它才能调 API（防止同机其它程序驱动脚本）"""
    env = os.environ.get("REWARDS_TOKEN")
    if env:
        return env
    try:
        tok = TOKEN_FILE.read_text(encoding="utf-8").strip()
        if tok:
            return tok
    except Exception:
        pass
    tok = secrets.token_hex(16)
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        TOKEN_FILE.write_text(tok, encoding="utf-8")
    except Exception:
        return ""
    return tok


TOKEN = _load_token()
HERE = Path(__file__).resolve().parent
PORT = int(os.environ.get("REWARDS_PORT", "8765"))

STR_KEYS = [
    "browserChannel",
    "searchSettings.searchDelay.min", "searchSettings.searchDelay.max",
    "searchSettings.readDelay.min", "searchSettings.readDelay.max",
    "searchSettings.searchResultVisitTime",
    "clusters",
]


CONFIG_KEYS = [
    # 运行
    "headless", "errorDiagnostics", "debugLogs", "compactLog",
    "ensureStreakProtection", "autoClaimPunchcardRewards",
    "skipNonPointTasks", "contintueOnBotWarning", "prewarmDesktopLogin",
    # 任务
    "workers.doDailySet", "workers.doClaimBonusPoints", "workers.doMorePromotions",
    "workers.doPunchCards", "workers.doAppPromotions", "workers.doDesktopSearch",
    "workers.doMobileSearch", "workers.doBonusSearches", "workers.doDailyCheckIn",
    "workers.doReadToEarn", "workers.doActivateSearchPerk", "workers.doVisualSearch",
    # 活动类型
    "activities.urlReward", "activities.searchOnBing",
    # 搜索
    "searchOnBingLocalQueries",
    "searchSettings.scrollRandomResults", "searchSettings.clickRandomResults",
    "searchSettings.runOnZeroPoints", "searchSettings.parallelSearching",
    "searchSettings.clusterSearch",
    # 实验
    "experimental.apiSearch", "experimental.apiSearchOnBing",
    "experimental.blockMedia", "experimental.edgeBrowsing",
    # 拟人化 / 代理
    "humanize.enabled", "humanize.skipWhenCompletedToday",
    "proxy.ignoreCertificateErrors",
]

ALL_KEYS = CONFIG_KEYS + STR_KEYS
BACKUP_FORMAT = 1
BACKUP_MAX_BYTES = 64 * 1024
SCHEDULE_BACKUP_KEYS = ("mode", "times", "retry", "weekdaysOnly", "catchUpMode",
                        "catchUpMinutes", "paused", "bootDelay")
UPDATE_DOWNLOADS = updates.UpdateDownloads(ROOT / "updates", ROOT)
_DURATION = re.compile(
    r"([0-9]+(?:\.[0-9]+)?|\.[0-9]+) *(milliseconds?|msecs?|ms|seconds?|secs?|s|"
    r"minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)?", re.IGNORECASE)
_DURATION_UNITS = {"s": 1000, "m": 60_000, "h": 3_600_000, "d": 86_400_000,
                   "w": 604_800_000, "y": 31_557_600_000}
_DURATION_LIMIT = 2_147_483_647


def prune_old_logs(keep_days: int = 30) -> dict:
    """删除 app/logs 下超过保留期的日志，并给调度日志封顶"""
    result = run_history.maintain_daily_logs(LOG_DIR, keep_days) if run_state() is None else {"removed": 0, "freed": 0, "compressed": 0}
    sl = ROOT / "logs" / "scheduler.log"
    try:
        if sl.exists() and sl.stat().st_size > 2 * 1024 * 1024:
            lines = sl.read_text(encoding="utf-8", errors="ignore").splitlines()[-800:]
            sl.write_text("\n".join(lines) + "\n", encoding="utf-8")
    except Exception:
        pass
    return result


def cache_size() -> int:
    total = 0
    for sub in (DATA_DIR / "login-profile", ROOT / "logs"):
        if sub.exists():
            for f in sub.rglob("*"):
                try:
                    if f.is_file():
                        total += f.stat().st_size
                except Exception:
                    pass
    return total


def clean_cache() -> dict:
    """清缓存：先把目录改名（改名不受删除限制），再尽力删除

    沙箱/安全软件可能拦截批量删除并抛出 BaseException，
    所以这里一律用 BaseException 兜住，删不掉就留到下次启动再试。
    """
    import shutil as _sh
    freed, removed, pending = 0, 0, 0
    lp = DATA_DIR / "login-profile"
    if lp.exists():
        try:
            size = sum(f.stat().st_size for f in lp.rglob("*") if f.is_file())
            target = DATA_DIR / f"login-profile.old-{int(time.time())}"
            lp.rename(target)
            freed += size
            removed += 1
            try:
                _sh.rmtree(target)
            except BaseException:
                pending += 1
        except BaseException as exc:  # noqa: BLE001
            return {"ok": False, "msg": f"清理失败: {exc}"}
    for pat in ("*.png", "*.jpg"):
        for f in (ROOT / "logs").glob(pat):
            try:
                freed += f.stat().st_size
                f.unlink()
                removed += 1
            except BaseException:
                pending += 1
    return {"ok": True, "removed": removed, "freed": freed, "pending": pending}


def purge_old_profiles() -> int:
    """启动时清掉上次没删干净的登录 profile"""
    import shutil as _sh
    n = 0
    for d in DATA_DIR.glob("login-profile.old-*"):
        try:
            _sh.rmtree(d)
            n += 1
        except BaseException:
            pass
    return n


def _read_prefs() -> dict:
    try:
        got = json.loads(PREFS_FILE.read_text(encoding="utf-8"))
        if isinstance(got, dict):
            return got
    except (OSError, ValueError):
        pass
    return {}


def get_prefs() -> dict:
    with _prefs_lock:
        stored = _read_prefs()
        prefs = {key: stored.get(key, default) for key, default in PREFS_DEFAULT.items()}
        if prefs["finish"] == "silver":
            prefs["finish"] = "liquid"
        for key, choices in PREF_CHOICES.items():
            if prefs[key] not in choices:
                prefs[key] = PREFS_DEFAULT[key]
        return prefs


def save_prefs(patch: dict) -> None:
    with _prefs_lock:
        stored = _read_prefs()
        stored.update(patch)
        if stored.get("finish") == "silver":
            stored["finish"] = "liquid"
        _write_settings(PREFS_FILE, stored)


def risk_acknowledged() -> bool:
    with _prefs_lock:
        return _read_prefs().get("riskAcknowledged") is True


def guidance_status() -> dict:
    with _prefs_lock:
        stored = _read_prefs()
    return {"modeSelected": stored.get("participationSelected") is True,
            "deferred": stored.get("setupDeferred") is True,
            "setupMode": stored.get("participationSetup"),
            "scriptUpdateDismissed": stored.get("scriptUpdateDismissed")}


def save_participation_choice(mode: str, onboarding: bool) -> dict:
    with _prefs_lock:
        previous = guidance_status()
        setup = previous["setupMode"]
        if onboarding and not previous["modeSelected"]:
            setup = mode
        elif setup != mode:
            setup = None
        save_prefs({"participationSelected": True, "participationSetup": setup, "setupDeferred": False})
        return guidance_status()


def update_guidance(body) -> dict:
    if not isinstance(body, dict):
        return {"ok": False, "msg": "引导设置无效"}
    with _prefs_lock:
        action = body.get("action")
        if action == "defer" and WINDOWS:
            if not guidance_status()["modeSelected"]:
                save_prefs({"setupDeferred": True})
        elif action == "complete":
            mode = body.get("mode")
            if not isinstance(mode, str) or mode not in run_history.PARTICIPATION_MODES:
                return {"ok": False, "msg": "参与模式无效"}
            if guidance_status()["setupMode"] == mode:
                save_prefs({"participationSetup": None})
        elif action == "dismiss-script-update" and body.get("version") == browser_script.SCRIPT_VERSION:
            save_prefs({"scriptUpdateDismissed": browser_script.SCRIPT_VERSION})
        else:
            return {"ok": False, "msg": "引导设置无效"}
        return {"ok": True, "guidance": guidance_status()}


def set_prefs(patch: dict) -> dict:
    if not isinstance(patch, dict):
        return {"ok": False, "msg": "参数不对"}
    if any(key in patch and patch[key] not in choices for key, choices in PREF_CHOICES.items()):
        return {"ok": False, "msg": "外观设置无效"}
    if any(type(patch[k]) is not bool for k in PREFS_DEFAULT if k not in PREF_CHOICES and k in patch):
        return {"ok": False, "msg": "开关设置须为布尔值"}
    changes = {key: patch[key] for key in PREFS_DEFAULT if key in patch}
    if WINDOWS and "autoCheckUpdates" in patch:
        if type(patch["autoCheckUpdates"]) is not bool:
            return {"ok": False, "msg": "更新开关设置无效"}
        changes["autoCheckUpdates"] = patch["autoCheckUpdates"]
    try:
        save_prefs(changes)
    except OSError as exc:
        return {"ok": False, "msg": str(exc)}
    return {"ok": True, "prefs": get_prefs()}


_update_check_lock = threading.Lock()


def check_updates(*, automatic=False) -> dict:
    if not _update_check_lock.acquire(blocking=False):
        return {"ok": False, "skipped": True, "msg": "正在检查更新，请稍后再试"}
    try:
        if automatic:
            with _prefs_lock:
                prefs = _read_prefs()
            previous = prefs.get("lastUpdateCheck")
            if (not WINDOWS or not _local_exit or prefs.get("autoCheckUpdates") is not True
                    or (type(previous) is int and 0 <= time.time() - previous < 86400)):
                return {"ok": True, "skipped": True}
        result = UPDATE_DOWNLOADS.check(portable_version())
        if not WINDOWS:
            result["canDownload"] = False
        elif result.get("ok"):
            try:
                save_prefs({"lastUpdateCheck": int(time.time())})
            except OSError:
                pass
        if result.get("updateAvailable"):
            run_history.record_notice(DATA_DIR, "update", "发现新版本",
                                      f"Rewards Panel v{result['latest']} 可下载",
                                      event=f"update:{result['latest']}")
        return result
    finally:
        _update_check_lock.release()


def all_actions(limit: int = 800) -> dict:
    full = parse_log()
    items = full.get("actions") or []
    n = max(1, min(int(limit or 800), 5000))
    return {"actions": items[-n:], "total": len(items),
            "balance": full.get("balance"), "startBalance": full.get("startBalance"),
            "gained": full.get("gained"), "quota": full.get("quota")}


def _dig(data: dict, path: str):
    node = data
    for part in path.split("."):
        if not isinstance(node, dict):
            return None
        node = node.get(part)
    return node


def get_config() -> dict:
    if not CONFIG_FILE.exists():
        return {"items": {}, "error": "config.json 不存在"}
    try:
        data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        return {"items": {}, "error": str(exc)}
    return {"items": {k: _dig(data, k) for k in ALL_KEYS}}


def set_config(path: str, value) -> dict:
    if path not in ALL_KEYS:
        return {"ok": False, "msg": "不允许修改该项"}
    return set_config_batch({path: value})


def set_config_batch(items: dict) -> dict:
    if not isinstance(items, dict) or not items:
        return {"ok": False, "msg": "没有改动"}
    bad = [k for k in items if k not in ALL_KEYS]
    if bad:
        return {"ok": False, "msg": "不允许修改: " + ", ".join(bad[:3])}
    if not CONFIG_FILE.exists():
        return {"ok": False, "msg": "config.json 不存在"}
    try:
        with _config_lock:
            data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
            _validate_task_values(items)
            _merge_task_settings(data, items)
            _validate_delay_ranges({key: _dig(data, key) for key in STR_KEYS})
            _write_settings(CONFIG_FILE, data, indent=4)
        return {"ok": True, "changed": len(items)}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "msg": str(exc)}


def _merge_task_settings(data: dict, items: dict) -> None:
    for path, value in items.items():
        node = data
        parts = path.split(".")
        for part in parts[:-1]:
            if not isinstance(node.get(part), dict):
                node[part] = {}
            node = node[part]
        node[parts[-1]] = value


def _replace_file(path: Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        staging = Path(stream.name)
        try:
            stream.write(content)
            stream.close()
            staging.replace(path)
        finally:
            stream.close()
            staging.unlink(missing_ok=True)


def _write_settings(path: Path, data: dict, indent: int = 2) -> None:
    _replace_file(path, json.dumps(data, ensure_ascii=False, indent=indent).encode("utf-8"))


def _duration_ms(value):
    if type(value) in (int, float):
        return value
    if isinstance(value, str) and len(value) <= 100 and (match := _DURATION.fullmatch(value)):
        number, unit = match.groups()
        unit = (unit or "ms").lower()
        multiplier = 1 if unit.startswith(("ms", "millisecond")) else _DURATION_UNITS[unit[0]]
        return float(number) * multiplier
    return -1


def _validate_delay_ranges(tasks: dict) -> None:
    for delay in ("searchDelay", "readDelay"):
        lo = tasks.get(f"searchSettings.{delay}.min")
        hi = tasks.get(f"searchSettings.{delay}.max")
        if lo is not None and hi is not None and _duration_ms(lo) > _duration_ms(hi):
            raise ValueError(f"最大间隔不能小于最小间隔（{delay}）")


def _validate_task_values(tasks: dict) -> None:
    for key, value in tasks.items():
        if key in CONFIG_KEYS:
            valid = type(value) is bool
        elif key == "clusters":
            valid = type(value) is int and 1 <= value <= 8
        elif key == "browserChannel":
            valid = value in ("", "chromium", "chrome", "msedge")
        else:
            valid = 0 <= _duration_ms(value) <= _DURATION_LIMIT
        if not valid:
            raise ValueError(f"任务设置格式或取值不合法（{key}）")


def _validate_backup(body: dict) -> None:
    if (not isinstance(body, dict) or set(body) != {"formatVersion", "tasks", "schedule", "interface"}
            or type(body["formatVersion"]) is not int or body["formatVersion"] != BACKUP_FORMAT):
        raise ValueError("无法识别的设置备份格式或版本")
    tasks, plan, prefs = body["tasks"], body["schedule"], body["interface"]
    if not WINDOWS and isinstance(plan, dict) and plan.get("mode") == "boot":
        raise ValueError("此备份使用 Windows 开机计划，请先在原应用改为每日定时或手动")
    if not isinstance(tasks, dict) or set(tasks).difference(ALL_KEYS):
        raise ValueError("备份包含不支持的任务设置")
    _validate_task_values(tasks)
    _validate_delay_ranges(tasks)

    if (not isinstance(plan, dict) or not set(SCHEDULE_BACKUP_KEYS) <= set(plan)
            or set(plan).difference(SCHEDULE_BACKUP_KEYS, ("pausedUntil", "groups"))
            or plan["mode"] not in ("manual", "daily", "boot")
            or not isinstance(plan["times"], list) or not 1 <= len(plan["times"]) <= sched_mod.MAX_TIMES
            or any(not isinstance(slot, str) or not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", slot)
                   for slot in plan["times"])
            or len(set(plan["times"])) != len(plan["times"])
            or type(plan["retry"]) is not int or not 0 <= plan["retry"] <= 2
            or type(plan["weekdaysOnly"]) is not bool or type(plan["paused"]) is not bool
            or plan["catchUpMode"] not in ("latest", "skip")
            or type(plan["catchUpMinutes"]) is not int
            or not 1 <= plan["catchUpMinutes"] <= sched_mod.MAX_CATCH_UP_MINUTES
            or type(plan["bootDelay"]) is not int or not 0 <= plan["bootDelay"] <= 86_400
            or ("pausedUntil" in plan and (not plan["paused"] or plan["mode"] == "manual"
                                           or not run_history.valid_pause_deadline(plan["pausedUntil"])))):
        raise ValueError("定时计划格式或取值不合法")
    groups = plan.get("groups", {})
    if not isinstance(groups, dict) or any(slot not in plan["times"] or not sched_mod.valid_group(group)
                                           for slot, group in groups.items()):
        raise ValueError("定时分组格式不合法")
    # Accept v0.1.41 backups without changing preferences that version did not export.
    if (not isinstance(prefs, dict) or not {"theme", "onlyActive", "keepInTray"} <= prefs.keys() <= PREFS_DEFAULT.keys()
            or any(key in prefs and prefs[key] not in choices for key, choices in PREF_CHOICES.items())
            or any(type(prefs[key]) is not bool for key in prefs if key not in PREF_CHOICES)):
        raise ValueError("界面偏好格式或取值不合法")


def export_settings() -> dict:
    with _config_lock, _prefs_lock, _schedule_lock:
        config = get_config()
        if "error" in config:
            return {"ok": False, "msg": "无法读取任务设置"}
        schedule = sched_mod.load()
        backup = {
            "formatVersion": BACKUP_FORMAT,
            "tasks": {key: value for key, value in config["items"].items() if value is not None},
            "schedule": {key: schedule[key] for key in SCHEDULE_BACKUP_KEYS},
            "interface": get_prefs(),
        }
        if "pausedUntil" in schedule:
            backup["schedule"]["pausedUntil"] = schedule["pausedUntil"]
        if schedule["groups"]:
            backup["schedule"]["groups"] = schedule["groups"]
        try:
            _validate_backup(backup)
        except ValueError as exc:
            return {"ok": False, "msg": str(exc)}
        return {"ok": True, "backup": backup}


def import_settings(backup: dict) -> dict:
    # Older previews exported the retired silver finish. Keep all other preferences.
    interface = backup.get("interface") if isinstance(backup, dict) else None
    if isinstance(interface, dict) and interface.get("finish") == "silver":
        backup = {**backup, "interface": {**interface, "finish": "liquid"}}
    try:
        _validate_backup(backup)
    except ValueError as exc:
        return {"ok": False, "msg": str(exc)}

    with _config_lock, _prefs_lock, _schedule_lock:
        saved_files = []
        try:
            original_config = CONFIG_FILE.read_bytes()
            config = json.loads(original_config)
            original_prefs = PREFS_FILE.read_bytes() if PREFS_FILE.exists() else None
            prefs = _read_prefs()
            plan = sched_mod.load()
            previous_plan = {key: plan[key] for key in SCHEDULE_BACKUP_KEYS}
            if "pausedUntil" in plan:
                previous_plan["pausedUntil"] = plan["pausedUntil"]
            previous_plan["groups"] = plan["groups"]
            imported_plan = {**backup["schedule"], "times": sorted(backup["schedule"]["times"]),
                             "groups": backup["schedule"].get("groups", {})}
            plan_changed = imported_plan != previous_plan

            if backup["tasks"]:
                _merge_task_settings(config, backup["tasks"])
                try:
                    _validate_delay_ranges({key: _dig(config, key) for key in STR_KEYS})
                except ValueError as exc:
                    return {"ok": False, "msg": str(exc)}
                _write_settings(CONFIG_FILE, config, indent=4)
                saved_files.append((CONFIG_FILE, original_config))
            if "askOnClose" not in backup["interface"]:
                prefs["askOnClose"] = False  # Legacy backups encode a specific tray / exit choice.
            prefs.update(backup["interface"])
            _write_settings(PREFS_FILE, prefs)
            saved_files.append((PREFS_FILE, original_prefs))
            if plan_changed:
                plan.pop("pausedUntil", None)
                plan.update(imported_plan)
                plan["activeAfter"] = time.time()
                sched_mod.save(plan)
        except (OSError, ValueError, TypeError, AttributeError):
            rollback_failed = False
            for path, original in reversed(saved_files):
                try:
                    if original is None:
                        path.unlink(missing_ok=True)
                    else:
                        _replace_file(path, original)
                except OSError:
                    rollback_failed = True
            msg = "导入中断，部分设置可能已改变" if rollback_failed else "无法保存设置，导入已取消"
            return {"ok": False, "msg": msg}

        warning = None
        if plan_changed:
            mode = plan["mode"]
            try:
                sched_mod.sync_automation(mode)
            except (OSError, subprocess.SubprocessError):
                warning = "设置已导入，自动运行未能重新配置。请在「自动运行」中检查。"
        status = sched_mod.status()
        if plan_changed and (status["boot"] != (mode == "boot") or status["daily"] != (mode == "daily")
                             or status["daemonAlive"] != (mode == "daily")):
            warning = "设置已导入，自动运行未能重新配置。请在「自动运行」中检查。"
        return {"ok": True, "prefs": get_prefs(), "schedule": status, "warning": warning}


BROWSER_DOWNLOAD = browser_download.BrowserDownload()


def install_browser(body: dict) -> dict:
    if CONTAINER:
        return {"ok": False, "msg": "Chromium 随 Docker 镜像提供，请重新构建或更新镜像"}
    node = NODE
    cli = HOME / "node_modules" / "patchright" / "cli.js"
    if node is None or not node.is_file() or not cli.is_file():
        return {"ok": False, "msg": "找不到 Node.js 或 patchright/cli.js"}
    if not isinstance(body, dict) or body.get("mode", "inherit") not in ("inherit", "manual"):
        return {"ok": False, "msg": "请选择下载方式"}
    proxy = body.get("proxy") if body.get("mode") == "manual" else ""
    if not isinstance(proxy, str) or (not proxy and body.get("mode") == "manual"):
        return {"ok": False, "msg": "请先填写下载代理地址"}
    return BROWSER_DOWNLOAD.start(node, HOME, BROWSER_ROOT, proxy)


RE_ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")


def read_logs(count: int = 300, source: str = "task") -> dict:
    paths = {
        "task": LOG_DIR / f"{datetime.now():%Y-%m-%d}.log",
        "startup": ROOT / "logs" / "launcher.log",
        "browser": ROOT / "logs" / "browser-install.log",
        "scheduler": ROOT / "logs" / "scheduler.log",
    }
    path = paths.get(source)
    if path is None:
        return {"lines": [], "error": "未知日志来源", "count": 0}
    if not path.exists():
        return {"lines": [], "path": str(path), "count": 0}
    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as fh:
            tail = deque(fh, maxlen=max(20, min(count, 2000)))
    except Exception as exc:  # noqa: BLE001
        return {"lines": [], "path": str(path), "error": str(exc), "count": 0}
    out = []
    for raw in tail:
        text = RE_ANSI.sub("", raw.rstrip("\r\n"))
        up = text.upper()
        if "[ERROR]" in up or "错误" in text:
            lvl = "error"
        elif "[WARN]" in up or "[WARNING]" in up or "警告" in text:
            lvl = "warn"
        elif "成功" in text or "POINTSGAINED" in up or "已完成" in text:
            lvl = "ok"
        else:
            lvl = "info"
        out.append({"lvl": lvl, "text": text})
    return {"lines": out, "path": str(path), "count": len(out)}


def _node_version() -> tuple[bool, str]:
    return run_history.node_version(NODE)


def system_browsers() -> dict:
    if not WINDOWS:
        return {"chrome": shutil.which("google-chrome") or "", "msedge": shutil.which("microsoft-edge") or "", "chromium": ""}
    chromium = browser_download.installed_browser(ROOT, headless=False)
    return {**run_history.windows_browser_paths(), "chromium": str(chromium) if chromium else ""}


def selected_browser_channel() -> str:
    return run_history.configured_browser_channel(DATA_DIR) or run_history.windows_default_browser_channel()


def script_simulation_report(settings: dict, trigger: str, intent: str, schedule: dict | None = None) -> dict:
    schedule = sched_mod.status() if schedule is None else schedule
    if not settings["scheduled"]:
        schedule_text = "油猴定时启动未开启"
    elif schedule["mode"] == "manual":
        schedule_text = "当前计划为手动，没有定时触发"
    elif schedule["paused"]:
        schedule_text = "定时已暂停" + ("，恢复时间 " + schedule["pauseUntil"] if schedule["pauseUntil"] else "")
    elif schedule["mode"] == "boot":
        schedule_text = f"Windows 登录后 {schedule['bootDelay']} 秒"
    else:
        schedule_text = ("工作日 " if schedule["weekdaysOnly"] else "每天 ") + "、".join(schedule["times"])
        schedule_text += (f"，错过后在 {schedule['catchUpMinutes']} 分钟内补最近一次"
                          if schedule["catchUpMode"] == "latest" else "，错过后跳过")
    pages = [browser_script.BING_HOME + "search"] if intent != "activity" else []
    if intent != "search":
        pages.append(REWARDS_DASHBOARD)
    return {"trigger": trigger, "pages": pages, "openPage": settings["openPage"], "schedule": schedule_text,
            "nextRun": schedule["nextRun"] if settings["scheduled"] else None}


def start_script_check() -> dict:
    if not WINDOWS or run_history.participation(DATA_DIR) != "browser":
        return {"ok": False, "msg": "请先切换到 Windows 的油猴脚本模式"}
    channel = selected_browser_channel()
    if channel not in ("msedge", "chrome"):
        return {"ok": False, "reason": "browser", "msg": "请在浏览器设置中选择 Edge 或 Chrome 后再测试"}
    with _lock:
        check = _script_checks.get(channel)
        if check and not check.get("version") and time.monotonic() < check["deadline"]:
            return {"ok": True, "id": check["id"], "browser": channel}
        check = {"id": secrets.token_urlsafe(18), "deadline": time.monotonic() + browser_script.CHECK_SECONDS}
        _script_checks[channel] = check
        # Keep the previous userscript's existing view-only marker on the test page.
        url = f"{REWARDS_DASHBOARD}?rp-check={check['id']}#rp-view"
        opened = open_selected_browser(url, browser=channel)
        if not opened["ok"]:
            del _script_checks[channel]
            return {**opened, "reason": "browser"}
        return {"ok": True, "id": check["id"], "browser": channel}


def script_check_status(check_id: str) -> dict:
    if not WINDOWS or run_history.participation(DATA_DIR) != "browser":
        return {"ok": False, "msg": "油猴脚本模式已关闭"}
    with _lock:
        for channel, check in _script_checks.items():
            if check["id"] != check_id:
                continue
            expected = browser_script.SCRIPT_VERSION
            version = check.get("version")
            if version:
                return {"ok": True, "status": "connected" if version == expected else "outdated",
                        "browser": channel, "version": version, "expected": expected}
            if time.monotonic() < check["deadline"]:
                return {"ok": True, "status": "waiting"}
            last = browser_script.state(DATA_DIR, channel)
            last_version = last.get("scriptVersion") if last.get("connected") else None
            return {"ok": True, "status": "timeout", "browser": channel,
                    "recentOldVersion": last_version if last_version != expected else None,
                    "expected": expected}
    return {"ok": False, "msg": "这次连接测试已失效，请重新打开并测试"}


def handle_script_event(body: dict) -> dict:
    action = body.get("action")
    active = run_history.participation(DATA_DIR) == "browser"
    result = {"ok": True, "active": active}
    if not active:
        return result
    channel = body.get("browser")
    channel = channel if channel in browser_script.BROWSERS else ""
    settings = browser_script.state(DATA_DIR, channel)
    if action == "status":
        return {**result, **settings}

    version, page = body.get("version"), body.get("page")
    run_id = body.get("runId")
    lease = body.get("lease")
    valid_lease = isinstance(lease, str) and re.fullmatch(r"[A-Za-z0-9_-]{24}", lease)
    progress = browser_script.clean_progress(body.get("progress"))
    if action == "check":
        check_id = body.get("id")
        if (not isinstance(check_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{24}", check_id)
                or not isinstance(version, str) or not re.fullmatch(r"[0-9]{1,4}(?:\.[0-9]{1,4}){2}", version)
                or page not in ("rewards.bing.com", "www.bing.com", "cn.bing.com", "bing.com")):
            return {"ok": False}
        check = _script_checks.get(channel)
        if check and check["id"] == check_id and not check.get("version") and time.monotonic() < check["deadline"]:
            check["version"] = version
            browser_script.heartbeat(DATA_DIR, version, page, channel, body.get("manager", ""))
            result["confirmed"] = True
        return result
    if action == "heartbeat":
        if not isinstance(version, str) or not isinstance(page, str):
            return {"ok": False}
        browser_script.heartbeat(DATA_DIR, version, page, channel, body.get("manager", ""))
        if version in browser_script.RUN_PROTOCOL_VERSIONS and valid_run_id(run_id) and valid_lease:
            result["updated"] = run_history.update_browser_run(
                DATA_DIR, run_id, "script_running", progress, browser=channel, lease=lease)
        return result
    if version not in browser_script.RUN_PROTOCOL_VERSIONS:
        return {**result, "msg": "请重新安装当前版本的 Rewards 助手"}

    if action == "claim":
        ticket = body.get("ticket")
        trigger = body.get("trigger")
        intent = body.get("intent")
        if (ticket is not None and (not isinstance(ticket, str) or not re.fullmatch(r"[A-Za-z0-9_-]{24}", ticket))
                or trigger not in ("manual", "page", "resume")
                or intent not in ("search", "search_activity", "activity")
                or (run_id is not None and (trigger != "resume" or not valid_run_id(run_id)))
                or (ticket is not None and trigger != "page")):
            return {"ok": False}
        if settings["hold"] or (trigger == "page" and not ticket and not settings["openPage"]):
            return result
        scheduled_run = run_history.pending_browser_schedule(DATA_DIR, ticket) if ticket else None
        if scheduled_run and sched_mod.load()["paused"]:
            return result
        simulation = None
        if settings["simulation"]:
            simulation = script_simulation_report(
                settings, "schedule" if scheduled_run else trigger, intent, sched_mod.status())
        claimed = run_history.claim_browser_run(
            DATA_DIR, browser=channel, trigger=trigger, ticket=ticket, resume_id=run_id,
            progress=progress, simulation=simulation, settings=settings)
        if claimed is None:
            return {**result, "started": False}
        claimed_id, new_lease = claimed
        return {**result, "started": True, "runId": claimed_id, "lease": new_lease, "simulation": simulation}

    if not valid_run_id(run_id) or not valid_lease:
        return {"ok": False}
    if action == "hold":
        reason = body.get("reason")
        if not isinstance(reason, str) or reason not in browser_script.HOLD_REASONS:
            return {"ok": False}
        updated = run_history.update_browser_run(DATA_DIR, run_id, "script_risk_paused", progress,
                                                 reason=browser_script.HOLD_REASONS[reason], browser=channel, lease=lease)
        if updated and browser_script.hold(DATA_DIR, reason):
            threading.Thread(target=run_history.notify_browser_script_hold,
                             args=(DATA_DIR, reason, run_id), daemon=True).start()
        return {**result, "updated": updated}
    if action == "finish":
        status = body.get("status")
        reason = body.get("reason")
        if status not in ("success", "failed", "stopped", "script_paused", "interrupted"):
            return {"ok": False}
        if not isinstance(reason, str) or len(reason) > 200:
            return {"ok": False}
        return {**result, "updated": run_history.update_browser_run(
            DATA_DIR, run_id, status, progress, reason=reason, browser=channel, lease=lease)}
    return {"ok": False}


def launch_browser_assist() -> dict:
    if not WINDOWS or run_history.participation(DATA_DIR) != "browser":
        return {"ok": False, "msg": "请先切换到 Windows 的油猴脚本模式"}
    configured = run_history.configured_browser_channel(DATA_DIR)
    run_id, ticket = run_history.prepare_browser_open(DATA_DIR, selected_browser_channel(), trigger="page")
    url = REWARDS_DASHBOARD + (f"#rp-start={ticket}" if ticket else "#rp-view")
    result = open_selected_browser(url, browser=configured)
    if run_id and not result["ok"]:
        run_history.update_browser_run(DATA_DIR, run_id, "failed", {}, reason=result["msg"])
    return {**result, "runId": run_id}


def browser_preferences() -> dict:
    browsers = system_browsers()
    channel = run_history.configured_browser_channel(DATA_DIR)
    return {"ok": True, "browser": channel or "default", "defaultChannel": run_history.windows_default_browser_channel(),
            "bundledComplete": browser_version() != "未安装",
            "available": {"default": True, **{name: bool(value) for name, value in browsers.items()}},
            "scriptUrl": f"http://127.0.0.1:{PORT}{SCRIPT_INSTALL_PATH}" if USER_SCRIPT.is_file() else "",
            "scriptAutomation": browser_script.state(DATA_DIR, selected_browser_channel())}


def open_tampermonkey_store() -> dict:
    if not WINDOWS or run_history.participation(DATA_DIR) != "browser":
        return {"ok": False, "msg": "请先切换到油猴脚本模式"}
    browser = run_history.configured_browser_channel(DATA_DIR) or run_history.windows_default_browser_channel()
    url = TAMPERMONKEY_STORES.get(browser)
    if not url:
        return {"ok": False, "msg": "请到「参与模式」选择 Edge 或 Chrome 后再打开官方商店。"}
    return open_selected_browser(url, browser=browser)


def open_selected_browser(url: str, *, browser: str | None = None) -> dict:
    name = browser if browser is not None else run_history.configured_browser_channel(DATA_DIR)
    if not name:
        try:
            os.startfile(url)
        except OSError:
            name = "chromium"
        else:
            return {"ok": True}
    program = system_browsers().get(name)
    if not program:
        return {"ok": False, "msg": "找不到所选浏览器，请在「参与模式」中选择已安装的浏览器。"}
    args = [program]
    if name == "chromium":
        args.append(f"--user-data-dir={ROOT / 'browser-profile'}")
    try:
        subprocess.Popen([*args, url], cwd=str(ROOT), creationflags=run_history.NO_WINDOW)
    except OSError:
        return {"ok": False, "msg": "无法打开所选浏览器，请确认浏览器可正常启动。"}
    return {"ok": True}


def set_browser_preference(value) -> dict:
    if not WINDOWS or not isinstance(value, str):
        return {"ok": False, "msg": "浏览器设置无效"}
    if value != "default" and not system_browsers().get(value):
        return {"ok": False, "msg": "请选择已安装的浏览器。"}
    return set_config("browserChannel", "" if value == "default" else value)


def check_task_network() -> dict:
    if not NODE or not NODE.is_file():
        return {"ok": False, "msg": "任务运行环境不可用"}
    try:
        process = subprocess.run(
            [str(NODE), str(ROOT / "task-network.cjs")], cwd=ROOT,
            env=run_history.task_network_env(DATA_DIR, os.environ),
            capture_output=True, timeout=10, check=True, creationflags=run_history.NO_WINDOW)
        return {"ok": True, "checks": json.loads(process.stdout)}
    except subprocess.TimeoutExpired:
        return {"ok": False, "msg": "网络检查超时，请检查网络和代理设置"}
    except (OSError, ValueError, subprocess.SubprocessError):
        return {"ok": False, "msg": "无法运行网络检查，请检查任务引擎是否完整"}


def _running_email(progress: dict | None) -> str:
    # The selected account can differ from a scheduled group or a single-account retry.
    return next((row["email"].casefold() for row in (progress or {}).get("accounts", [])
                 if row.get("status") == "started" and row.get("email")), "")


def _cached_task_ip(progress: dict | None) -> dict | None:
    email = _running_email(progress)
    if not email:
        return None
    with _task_ip_lock:
        result = _task_ip_state["result"]
        if result and _task_ip_state.get("email") == email and result.get("runId") == progress["runId"]:
            return dict(result)
    return None


def _task_ip_context() -> dict | None:
    """Return the route used by the currently active account, without exposing secrets."""
    try:
        history = run_history.read(DATA_DIR)
        active = next((run for run in history if run["status"] == "running"), None)
        if not active:
            return None
        progress = run_history.progress(DATA_DIR, active, history)
        email = _running_email(progress)
        if not email:
            return None
        accounts = acct.load(DATA_DIR)
        account = next((row for row in accounts.get("accounts", [])
                        if row.get("email", "").casefold() == email), None)
        if not account:
            return None
        proxy = {
            "url": str(account.get("proxy_url") or ""),
            "port": account.get("proxy_port") or 0,
            "username": str(account.get("proxy_user") or ""),
            "password": str(account.get("proxy_pass") or ""),
        }
        route = "direct" if run_history.task_direct(DATA_DIR) else "proxy" if proxy["url"] else "system"
        return {"runId": active["id"], "email": email,
                "alias": account.get("alias") or account.get("email", "").split("@", 1)[0],
                "route": route, "proxy": proxy if route == "proxy" else {}}
    except (acct.AccountStoreError, OSError, sqlite3.Error, ValueError, TypeError):
        return None


def check_task_ip(*, force: bool = False) -> dict:
    context = _task_ip_context()
    if not context:
        return {"ok": False, "state": "idle", "msg": "当前没有运行中的任务"}
    key = json.dumps({key: context[key] for key in ("runId", "email", "route")}, sort_keys=True)
    now = time.monotonic()
    with _task_ip_lock:
        if not force and _task_ip_state["key"] == key and now - _task_ip_state["checkedAt"] < 30:
            return dict(_task_ip_state["result"] or {"ok": False, "state": "checking"})
        _task_ip_state.update(key=key, checkedAt=now, email=context["email"], result={"ok": False, "state": "checking"})
    payload = json.dumps({"proxy": context["proxy"]}, ensure_ascii=False).encode("utf-8")
    try:
        process = subprocess.run(
            [str(NODE), str(ROOT / "task-ip.cjs")], cwd=ROOT, input=payload,
            env=run_history.task_network_env(DATA_DIR, os.environ),
            capture_output=True, timeout=12, check=False, creationflags=run_history.NO_WINDOW)
        result = json.loads(process.stdout.decode("utf-8", errors="replace") or "{}")
    except (OSError, ValueError, subprocess.SubprocessError):
        result = {"ok": False, "msg": "无法检查当前任务的公共出口 IP"}
    result.update({"runId": context["runId"], "state": "ready" if result.get("ok") else "error", "route": context["route"],
                   "account": context["alias"], "checkedAt": int(time.time())})
    with _task_ip_lock:
        if _task_ip_state["key"] == key and _task_ip_state["checkedAt"] == now:
            _task_ip_state["result"] = result
    return result


def selftest() -> dict:
    checks = []
    ok, detail = _node_version()
    checks.append({"name": "Node 运行时", "ok": ok, "detail": detail})

    checks.append({"name": "程序入口", "ok": ENTRY.exists(), "detail": str(ENTRY)})

    browser = browser_version()
    sysb = system_browsers()
    fallback = ""
    if WINDOWS and browser == "未安装":
        paths = {name: path for name, path in sysb.items() if name in ("chrome", "msedge")}
        channel = run_history.engine_browser_choice(DATA_DIR, paths)["resolved"]
        fallback = {"chrome": "Chrome", "msedge": "Edge"}.get(channel, "")
    checks.append({"name": "内置内核", "ok": bool(fallback) or browser != "未安装",
                   "info": bool(fallback),
                   "detail": f"未安装，可使用 {fallback}" if fallback else browser})

    try:
        data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
        workers = data.get("workers", {})
        on = sum(1 for v in workers.values() if v is True)
        checks.append({"name": "配置文件", "ok": True,
                       "detail": f"可解析，{len(workers)} 个任务项，已开 {on}"})
    except Exception as exc:  # noqa: BLE001
        checks.append({"name": "配置文件", "ok": False, "detail": str(exc)[:80]})

    # Use one snapshot so disabled sessions cannot mask a missing active login.
    items = acct.summary()["items"]
    enabled = [item for item in items if item["enabled"]]
    empty = "没有启用的账号" if items else "尚未添加账号"
    checks.append({"name": "可用账号", "ok": bool(enabled), "info": not enabled,
                   "detail": f"{len(enabled)} 个启用" if enabled else empty})

    logged = sum(1 for item in enabled if item["loggedIn"])
    expired = sum(1 for item in enabled if item.get("needsLogin"))
    if not enabled:
        detail = empty
    elif logged:
        detail = f"{logged} 个已登录"
    elif not expired:
        detail = "尚未登录"
    elif expired == len(enabled):
        detail = "全部需要重新登录"
    else:
        detail = f"{len(enabled) - expired} 个未登录，{expired} 个需重新登录"
    checks.append({"name": "登录会话", "ok": logged > 0, "info": not enabled, "detail": detail})

    pyw = sched_mod.find_pythonw()
    checks.append({"name": "定时守护依赖", "ok": bool(pyw), "detail": pyw or "未找到 Python 运行时"})

    checks.append({"name": "系统浏览器", "ok": True,
                   "detail": "Chrome " + ("有" if sysb["chrome"] else "无")
                             + " / Edge " + ("有" if sysb["msedge"] else "无")})

    return {"ok": all(c["ok"] for c in checks), "checks": checks,
            "version": _app_version(), "portableVersion": portable_version(), "dataDir": str(DATA_DIR),
            "appDir": str(HOME), "root": str(ROOT),
            "runtime": {"platform": "docker" if CONTAINER else "linux" if not WINDOWS else "windows",
                        "port": PORT, "dataDir": str(DATA_DIR), "browser": browser,
                        "volume": "rewards-data" if CONTAINER else "本地目录"}}


def portable_version() -> str | None:
    try:
        version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
        match = updates.RELEASE_VERSION.fullmatch(version)
        return ".".join(match.groups()) if match else None
    except (OSError, UnicodeError):
        return None


def _app_version() -> str:
    try:
        pkg = json.loads((HOME / "package.json").read_text(encoding="utf-8"))
        return str(pkg.get("version", ""))
    except Exception:
        return ""

_proc: subprocess.Popen | None = None
_lock = threading.RLock()
_script_checks: dict[str, dict] = {}
_cache = {"key": None, "data": None}
_ui_state: dict = {}
_local_close = None   # 由桌面外壳注入，用于关闭窗口
_local_open = None
_local_exit = None
_window_run_lock = threading.Lock()
_window_run: int | None = None
_balance_lock = threading.Lock()
_balance_jobs: dict[str, dict] = {}


def _balance_failure(job: dict, error: balance.SyncError) -> dict:
    return {**job, "state": "failed", "reason": error.reason, "message": str(error),
            "summary": balance.record_failure(DATA_DIR, error)}


def _expire_balance_syncs(accounts=None) -> None:
    now = time.monotonic()
    logins = {row["email"].casefold(): row.get("lastLogin") or 0 for row in accounts or ()}
    for email, job in list(_balance_jobs.items()):
        key = email.casefold()
        if accounts is not None and (key not in logins or logins[key] > job.get("loginAt", job["started"] * 1000)):
            _balance_jobs.pop(email)
            continue
        if job["state"] == "syncing" and now >= job["deadline"]:
            # The status poll may have read its account list before a login
            # completed. Recheck under the account lock before logging a timeout.
            with acct._lock:
                fresh = acct.load(read_only=True)["accounts"]
                if not any(row["email"].casefold() == key and (row.get("lastLogin") or 0) == job.get("loginAt", 0)
                           for row in fresh):
                    _balance_jobs.pop(email)
                    continue
                _balance_jobs[email] = _balance_failure(job, balance.SyncError("timeout"))


def start_balance_sync(expected_email=None) -> dict:
    with _balance_lock, acct._lock:
        accounts = acct.load()
        email = accounts.get("active")
        if not email:
            return {"ok": False, "msg": "请先选择账号"}
        if expected_email is not None and (not isinstance(expected_email, str)
                                           or expected_email.casefold() != email.casefold()):
            return {"ok": False, "msg": "当前账号已切换，请在总览重新同步余额"}
        if acct.login_in_progress():
            return {"ok": False, "msg": "正在登录，请在登录完成后再同步余额"}
        _expire_balance_syncs(accounts["accounts"])
        if any(job["state"] == "syncing" for job in _balance_jobs.values()):
            return {"ok": False, "msg": "已有余额同步正在进行"}
        account = next(row for row in accounts["accounts"] if row["email"].casefold() == email.casefold())
        proxy = {"url": account.get("proxy_url", ""), "port": account.get("proxy_port", 0),
                 "username": account.get("proxy_user", ""), "password": account.get("proxy_pass", "")}
        job = {"state": "syncing", "syncId": secrets.token_hex(12), "started": time.time(),
               "loginAt": account.get("lastLogin") or 0, "deadline": time.monotonic() + balance.QUERY_TIMEOUT + 10}
        _balance_jobs[email] = job

    def finish(points=None, failure=None) -> None:
        # A new login may finish while the browser is working. Check the
        # account before committing a balance, rejection or timeout diagnostic.
        with _balance_lock, acct._lock:
            if _balance_jobs.get(email) is not job:
                return
            try:
                rows = acct.load(read_only=True)["accounts"]
            except OSError:
                _balance_jobs[email] = _balance_failure(job, balance.SyncError("storage"))
                return
            _expire_balance_syncs(rows)
            if _balance_jobs.get(email) is not job:
                return
            if failure is None:
                try:
                    balance.save(DATA_DIR, email, points, time.time(), "online")
                    _balance_jobs[email] = {**job, "state": "ready", "balance": points}
                    return
                except (OSError, sqlite3.Error):
                    failure = balance.SyncError("storage")
            if failure.reason == "needs_login":
                try:
                    balance.mark_rejected(DATA_DIR, email, job["started"])
                except sqlite3.Error:
                    pass  # The live status still reports the rejection.
            _balance_jobs[email] = _balance_failure(job, failure)

    def worker() -> None:
        try:
            points = balance.read(SESSION_DB, email, root=ROOT, data=DATA_DIR,
                                 browser_root=BROWSER_ROOT, proxy=proxy)
        except balance.SyncError as error:
            finish(failure=error)
        except (OSError, sqlite3.Error):
            finish(failure=balance.SyncError("storage"))
        except Exception:
            finish(failure=balance.SyncError("worker"))
        else:
            finish(points=points)

    try:
        threading.Thread(target=worker, daemon=True).start()
    except RuntimeError:
        finish(failure=balance.SyncError("start"))
        return {"ok": False, "msg": "无法启动余额同步，请稍后重试"}
    return {"ok": True, "syncId": job["syncId"]}


def queue_window_run(run_id: int) -> None:
    global _window_run
    with _window_run_lock:
        _window_run = run_id


def take_window_run() -> int | None:
    global _window_run
    with _window_run_lock:
        run_id = _window_run
        _window_run = None
        return run_id


RE_TS = re.compile(r"^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\.\d+ ")
RE_TITLE = re.compile(r'标题="([^"]*)"')
RE_TASK_STREAM = re.compile(r"\[([^\[\]]+)\]\s+\[(?:DEBUG|INFO|WARN|ERROR)\]\s+(MOBILE|DESKTOP)\b")
RE_OFFER_ID = re.compile(r"\|\s*offerId=([^\s|]+)")
RE_UNCREDITED_URL = re.compile(
    r"\[WARN\]\s+(?:MOBILE|DESKTOP)\s+\[URL-REWARD\] UrlReward 未获得积分\b.*?\|\s*expected=(\d+)\b"
)
RE_BALANCE = re.compile(r"(?:currentBalance|当前余额|现余额|可用积分)\s*(?:=|:)\s*(\d+)")
RE_QUOTA = re.compile(r"今日可赚取 \| 移动端: (\d+) \| 浏览器: (\d+) \| App: (\d+)")
RE_PHASE = re.compile(r"\[(DAILY-SET|MORE-PROMOTIONS|SEARCH|LOGIN|BOOTSTRAP|PUNCH)[^\]]*\]\s*(.*)")
RE_ERROR = re.compile(r"\[ERROR\]")
RE_TAG = re.compile(r"\[(CLAIM-BONUS-POINTS|DAILY-CHECK-IN|READ-TO-EARN|DAILY-SET|MORE-PROMOTIONS|URL-REWARD|SEARCH)\]")
TAG_NAMES = {
    "CLAIM-BONUS-POINTS": "领取奖励积分",
    "DAILY-CHECK-IN": "每日签到",
    "READ-TO-EARN": "阅读赚积分",
    "DAILY-SET": "每日任务集",
    "MORE-PROMOTIONS": "更多推广",
    "URL-REWARD": "访问奖励",
    "SEARCH": "搜索",
}


def log_path() -> Path:
    return LOG_DIR / f"{datetime.now():%Y-%m-%d}.log"


def proc_alive() -> bool:
    with _lock:
        return _proc is not None and _proc.poll() is None


def run_state() -> str | None:
    pid = run_history.active_task_pid(DATA_DIR)
    if not pid:
        return None
    with _lock:
        return "process" if _proc is not None and _proc.pid == pid else "task"


def parse_log() -> dict:
    path = log_path()
    if not path.exists():
        return {"actions": [], "balance": _latest_logged_balance(), "startBalance": None, "gained": 0,
                "actionCount": 0, "quota": None, "phase": "未开始", "errors": [],
                "mtime": 0, "lines": 0}

    stat = path.stat()
    key = (str(path), stat.st_mtime, stat.st_size)
    if _cache["key"] == key and _cache["data"]:
        return _cache["data"]

    actions: list[dict] = []
    # The status endpoint trims action details to 40 rows. Accumulate the entire
    # day here so the small charts and the totals describe the same activities.
    by_time = [{"count": 0, "points": 0} for _ in range(12)]
    errors: list[str] = []
    balance = start_balance = quota = None
    phase = "运行中"
    pending_titles = {}
    offer_titles = {}
    count = 0

    with open(path, "r", encoding="utf-8", errors="ignore") as fh:
        for line in fh:
            count += 1
            line = RE_ANSI.sub("", line)
            ts = RE_TS.match(line)
            stamp = ts.group(1)[11:] if ts else ""

            stream_match = RE_TASK_STREAM.search(line)
            stream = stream_match.groups() if stream_match else None
            offer_match = RE_OFFER_ID.search(line)
            offer = offer_match.group(1) if offer_match else None
            title_match = RE_TITLE.search(line)
            if title_match:
                title = title_match.group(1)
                pending_titles[stream] = (offer, title)
                if offer:
                    offer_titles[stream, offer] = title

            m = POINTS_RESULT.search(line)
            if m and not ACTIVITY_RESPONSE.search(line):
                gained, bal = int(m.group(1)), int(m.group(2))
                if start_balance is None:
                    start_balance = bal - gained
                balance = bal
                tag_match = RE_TAG.search(line)
                tag = tag_match.group(1) if tag_match else None
                pending_offer, title = pending_titles.get(stream, (None, ""))
                if offer:
                    title = offer_titles.pop((stream, offer), "") or (title if pending_offer == offer else "")
                    if pending_offer == offer:
                        pending_titles.pop(stream, None)
                else:
                    pending_titles.pop(stream, None)
                title = title or TAG_NAMES.get(tag, "未命名活动")
                actions.append({"time": stamp, "title": title,
                                "points": gained, "balance": bal})
                if stamp and int(stamp[:2]) < 24:
                    bucket = by_time[int(stamp[:2]) // 2]
                    bucket["count"] += 1
                    bucket["points"] += gained
                uncredited = RE_UNCREDITED_URL.search(line)
                if uncredited and gained == 0 and (expected := int(uncredited.group(1))) > 0:
                    errors.append(f"{stamp} {title[:80]}：预期 +{expected} 分，实际 +0 分，积分未到账。".lstrip())

            m = RE_QUOTA.search(line)
            if m:
                quota = {"mobile": int(m.group(1)), "browser": int(m.group(2)),
                         "app": int(m.group(3))}

            m = RE_PHASE.search(line)
            if m and m.group(2).strip():
                phase = m.group(2).strip()[:40]

            if RE_ERROR.search(line):
                errors.append(line.strip()[:160])

    if balance is None:
        balance = _latest_logged_balance()

    data = {
        "actions": actions,
        "actionCount": len(actions),
        "activityByTime": by_time,
        "balance": balance,
        "startBalance": start_balance,
        "gained": sum(a["points"] for a in actions),
        "quota": quota,
        "phase": phase,
        "errors": errors[-5:],
        "mtime": int(stat.st_mtime),
        "lines": count,
    }
    _cache["key"] = key
    _cache["data"] = data
    return data


def session_info() -> dict:
    if not SESSION_DB.exists():
        return {"exists": False}
    info = {"exists": True, "size": SESSION_DB.stat().st_size,
            "mtime": int(SESSION_DB.stat().st_mtime), "rows": []}
    try:
        con = sqlite3.connect(f"file:{SESSION_DB}?mode=ro", uri=True, timeout=2)
        for platform, ln, upd in con.execute(
                "SELECT platform, length(storage_state), updated_at FROM sessions"):
            info["rows"].append({
                "platform": platform,
                "kb": round((ln or 0) / 1024, 1),
                "ageHours": round((time.time() * 1000 - (upd or 0)) / 3600000, 1),
            })
        con.close()
    except Exception as exc:  # noqa: BLE001
        info["error"] = str(exc)
    return info


def env_summary() -> dict:
    p = DATA_DIR / ".env"
    out = {"email": None, "hasPassword": False, "hasTotp": False}
    if not p.exists():
        return out
    for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
        t = line.strip()
        if not t or t.startswith("#") or "=" not in t:
            continue
        k, _, v = t.partition("=")
        k, v = k.strip(), v.strip()
        if k == "ACCOUNT_1_EMAIL":
            out["email"] = v or None
        elif k == "ACCOUNT_1_PASSWORD":
            out["hasPassword"] = bool(v)
        elif k == "ACCOUNT_1_TOTP_SECRET":
            out["hasTotp"] = bool(v)
    return out


def browser_version() -> str:
    full = browser_download.complete_browser(ROOT)
    return full.parents[1].name if full else "未安装"


def _slim_log() -> dict:
    """首页只回最近 40 条动作，全量走 /api/actions"""
    full = parse_log()
    out = dict(full)
    out["actions"] = list(full.get("actions") or [])[-40:]
    return out


def _latest_logged_balance() -> int | None:
    """从当前日志和最近运行日志中找最后一个已记录的余额。"""
    paths = list(LOG_DIR.glob("*.log")) + list(LOG_DIR.glob("*.log.gz"))
    run_logs = DATA_DIR / "run-logs"
    if run_logs.exists():
        paths.extend(run_logs.glob("*.log"))
    for path in sorted(paths, key=lambda item: item.stat().st_mtime, reverse=True):
        try:
            if path.suffix == ".gz":
                with run_history.open_daily_log(path.with_suffix("")) as stream:
                    lines = stream.read().splitlines()
            else:
                lines = path.read_text(encoding="utf-8", errors="ignore").splitlines()
        except (OSError, EOFError):
            continue
        for line in reversed(lines):
            match = RE_BALANCE.search(line)
            if match:
                return int(match.group(1))
    return None


def build_status() -> dict:
    state = run_state()
    schedule = sched_mod.status()
    script_automation = browser_script.state(DATA_DIR, selected_browser_channel()) if WINDOWS and schedule["participation"] == "browser" else None
    try:
        history = run_history.read(DATA_DIR)
        latest = history[0] if history else next(iter(run_history.read(DATA_DIR, latest=True)), None)
    except sqlite3.Error:
        latest, history = None, []
    active_run = next((run for run in history if run["status"] == "running"), None)
    accounts = acct.summary(history)
    failures = {}
    login_runs = {}
    restriction_runs = {}
    recent_results = {}
    visible_runs = {run["id"] for run in history}
    for run in history:
        for result in run["accounts"]:
            key, status = result["email"].casefold(), result["status"]
            if status in {"failed", "partial", "needs_login", "restricted", "interrupted"}:
                failures.setdefault(key, (run, result))
            if status == "needs_login":
                login_runs.setdefault(key, run["id"])
            if status == "restricted":
                restriction_runs.setdefault((key, result.get("restriction")), run["id"])
            if status in {"success", "partial", "failed", "interrupted"}:
                recent_results.setdefault(key, (run, result))
    for row in accounts["items"]:
        key = row["email"].casefold()
        failure = failures.get(key)
        row["lastFailure"] = failure[0]["finishedAt"] if failure else None
        if failure:
            run, result = failure
            row["lastFailureRun"] = run["id"]
            row["lastFailureStatus"] = result["status"]
            row["lastFailureReason"] = (account_holds.REASONS.get(result.get("restriction")) or
                                        result.get("mobileNotice") or result.get("phase") or run["reason"] or "")
        hold_run = row.pop("taskHoldRun", None)
        if row["taskHold"] and hold_run is None:
            hold_run = restriction_runs.get((key, row["taskHold"]))
        recent = recent_results.get(key)
        row["health"] = {"loginRun": login_runs.get(key) if row["needsLogin"] else None,
                         "riskRun": hold_run if hold_run in visible_runs else None, "failure": None}
        if recent and recent[1]["status"] != "success":
            run, result = recent
            row["health"]["failure"] = {"runId": run["id"], "at": run["finishedAt"] or run["startedAt"],
                                        "status": result["status"], "reason": result.get("mobileNotice") or result.get("phase") or run["reason"]}
    with _balance_lock:
        _expire_balance_syncs(accounts["items"])
        for row in accounts["items"]:
            if _balance_jobs.get(row["email"], {}).get("reason") == "needs_login":
                row.update(loggedIn=False, needsLogin=True)
        active = accounts.get("active")
        job = _balance_jobs.get(active, {})
        synced = {key: job[key] for key in ("state", "syncId", "balance", "reason", "message", "summary") if key in job}
        if synced.get("state") == "syncing":
            synced["remaining"] = max(1, int(job["deadline"] - time.monotonic()) + 1)
    progress = run_history.progress(DATA_DIR, active_run, history) if active_run else None
    try:
        notices = run_history.read_notifications(DATA_DIR)
    except (OSError, sqlite3.Error):
        notices = {"unread": 0, "muted": []}
    browser = browser_version()
    return {
        "running": state is not None,
        "runningBy": state,
        "orphan": state == "task",
        "pid": _proc.pid if state == "process" and _proc is not None else None,
        "now": datetime.now().strftime("%H:%M:%S"),
        "log": _slim_log(),
        "session": session_info(),
        "env": env_summary(),
        "accounts": accounts,
        "schedule": schedule,
        "scriptAutomation": script_automation,
        "guidance": guidance_status(),
        "scriptRunRevision": [[run["id"], run["status"], run["script"]["lastSeen"]]
                              for run in history if run["script"]],
        "riskAcknowledged": risk_acknowledged(),
        "ui": dict(_ui_state),
        "cacheBytes": cache_size(),
        "latestRun": active_run or latest,
        "recentRuns": [{
            **{key: run[key] for key in ("id", "source", "startedAt", "finishedAt", "mode",
                                         "scheduleKind", "status", "points", "pointsOutcome")},
            "script": {key: run["script"].get(key) for key in ("trigger", "automatic")} if run["script"] else None,
        } for run in history[:3]],
        "balanceTrend": acct.balance_trend(accounts["items"], history),
        "today": datetime.now().date().isoformat(),
        "progress": progress,
        "taskIp": _cached_task_ip(progress),
        "balanceSync": synced,
        "noticeCount": notices["unread"],
        "noticeMuted": notices["muted"],
        "app": {
            "home": str(HOME),
            "root": str(ROOT),
            "nodeOk": NODE is not None and NODE.is_file(),
            "platform": "windows" if WINDOWS else "docker" if CONTAINER else "linux",
            "entryOk": ENTRY.exists(),
            "browser": browser,
            "runtime": {"port": PORT, "dataDir": str(DATA_DIR), "container": CONTAINER,
                        "browserPath": browser},
        },
    }


def task_preflight(only: str | list[str] | None) -> dict | None:
    selected = [only] if isinstance(only, str) else only
    problem = run_history.task_preflight(ROOT, DATA_DIR, selected, lambda: acct.load(read_only=True))
    if problem is None:
        return None
    reason, accounts = problem
    text, page = run_history.START_FAILURE_HELP[reason]
    if page == "participation" and not WINDOWS:
        page = "about"
    email = accounts[0]["email"] if len(accounts) == 1 and accounts[0]["status"] == "needs_login" else None
    return {"ok": False, "msg": f"{reason}。{text}", "help": {"page": page, "email": email}}


def start_run(only: str | list[str] | None = None, *, retry_account: bool = False) -> dict:
    global _proc
    with _lock:
        if run_history.participation(DATA_DIR) != "automatic":
            return {"ok": False, "msg": "当前仅查看和提醒，请到微软 Rewards 完成活动"}
        # 定时守护可能已经拉起任务，避免同时跑两份抢同一个账号
        if run_state() is not None:
            return {"ok": False, "msg": "已有任务在运行（可能由定时任务启动）"}
        if acct.login_in_progress():
            return {"ok": False, "msg": "请等待登录完成后再启动任务"}
        if problem := task_preflight(only):
            return problem
        _cache["key"] = None
        env = dict(os.environ)
        env["REWARDS_DATA_DIR"] = str(DATA_DIR)
        if only:
            try:
                emails = [only] if isinstance(only, str) else only
                emails = [email for email in emails if not account_holds.get(DATA_DIR, email)]
                if not emails:
                    return {"ok": False, "msg": "所选账号已暂停，请到微软官网确认后手动恢复"}
                target_env = acct.child_env_for_accounts(emails)
            except OSError:
                return {"ok": False, "msg": "无法读取账号配置"}
            if target_env is None:
                return {"ok": False, "msg": "此账号已移除或停用"}
            env.update(target_env)
            env["REWARDS_SELECTED_ACCOUNTS"] = json.dumps([
                target_env[f"ACCOUNT_{slot}_EMAIL"].lower() for slot in range(1, len(emails) + 1)
            ], ensure_ascii=False)
            if retry_account:
                env["REWARDS_RETRY_ACCOUNT"] = "1"
        else:
            try:
                acct.write_env()
            except Exception as exc:  # noqa: BLE001
                return {"ok": False, "msg": f"生成 .env 失败: {exc}"}
        try:
            _proc = run_history.launch("manual", env=env)
        except OSError:
            return {"ok": False, "msg": "无法启动任务进程"}
        if _proc is None:
            return {"ok": False, "msg": "已有任务在运行（可能由定时任务启动）"}
        return {"ok": True, "pid": _proc.pid}


def run_record(run_id: str) -> dict | None:
    if not re.fullmatch(r"[1-9][0-9]{0,17}", run_id):
        return None
    records = run_history.read(DATA_DIR, run_id=int(run_id))
    return records[0] if records else None


def run_account_action(run_id: str, action: str, body) -> dict:
    email = body.get("email") if isinstance(body, dict) else None
    run = run_record(run_id)
    if not run:
        return {"ok": False, "msg": "找不到该运行记录"}
    if action == "retry-all":
        emails = [row["email"] for row in run["accounts"] if row["status"] == "failed"]
        if run["status"] == "running" or not emails:
            return {"ok": False, "msg": "本次运行没有可重试的失败账号"}
        enabled = {row["email"].casefold() for row in acct.load()["accounts"] if row.get("enabled", True)}
        targets = [email for email in emails if email.casefold() in enabled
                   and not account_holds.get(DATA_DIR, email)]
        return start_run(targets, retry_account=True) if targets else {"ok": False, "msg": "失败账号已移除、停用或暂停"}
    expected = {"needs_login"} if action == "login" else {"failed", "partial"}
    if run["status"] == "running" or not any(
        row["email"] == email and row["status"] in expected for row in run["accounts"]
    ):
        return {"ok": False, "msg": "该账号结果不支持此操作"}
    if action == "retry":
        return start_run(email, retry_account=True)
    with _lock:
        if run_state() is not None:
            return {"ok": False, "msg": "请等当前任务结束后再重新登录"}
        return acct.start_login(email, existing_only=True)


def stop_run() -> dict:
    with _lock:
        tracked = run_history.request_stop(DATA_DIR)
        if tracked is not None:
            return tracked
        if proc_alive():
            return {"ok": False, "msg": "任务正在准备或收尾，请稍后再试"}
        # Also stop a live engine started by an older scheduler.
        ext = run_history.active_task_pid(DATA_DIR, legacy_only=True)
        if not ext:
            return {"ok": False, "msg": "当前没有在跑"}
        try:
            if not WINDOWS or not run_history.stop_engine(ext):
                return {"ok": False, "msg": "结束进程失败"}
            (DATA_DIR / "task.pid").unlink(missing_ok=True)
        except (OSError, subprocess.SubprocessError):
            return {"ok": False, "msg": "结束进程失败"}
        return {"ok": True, "stopped": ext}


# Keep the small, final responses available for slow clients without retaining credentials.
_switch_lock = threading.Lock()
_switch_results: dict[str, dict] = {}
_pending_switch: tuple[str, str] | None = None


def _switch_status(job: str) -> dict:
    with _switch_lock:
        return _switch_results.get(job, {"ok": False, "msg": "切换记录已失效，请刷新确认当前账号。"})


def _switch_account(email: str) -> dict:
    global _pending_switch
    if not email or len(email) > 512:
        return {"ok": False, "msg": "账号不存在或已移除"}
    if WINDOWS:
        return {"ok": acct.switch(email, sync_env=True)}

    def commit():
        global _pending_switch
        result = {"ok": False, "msg": "切换未完成，请刷新确认当前账号。"}
        try:
            if acct.switch(email, sync_env=True):
                result = {"ok": True}
            else:
                result = {"ok": False, "msg": "账号不存在或已移除"}
        except acct.AccountStoreError as exc:
            result = {"ok": False, "msg": str(exc)}
        except Exception:
            pass  # Do not forward paths, account values or credentials.
        finally:
            with _switch_lock:
                _switch_results[job] = result
                _pending_switch = None
            done.set()

    key = email.strip().lower()
    with _switch_lock:
        if _pending_switch is not None:
            current, target = _pending_switch
            if key == target:
                return _switch_results[current]
            return {"ok": False, "msg": "正在保存上次切换，请稍后再试。"}
        job = secrets.token_hex(12)
        done = threading.Event()
        if len(_switch_results) >= 16:
            del _switch_results[next(iter(_switch_results))]
        _pending_switch = (job, key)
        _switch_results[job] = {"pending": True, "job": job}
        try:
            threading.Thread(target=commit, name="account-switch", daemon=False).start()
        except RuntimeError:
            del _switch_results[job]
            _pending_switch = None
            return {"ok": False, "msg": "暂时无法切换账号，请重试。"}
    # Preserve the existing synchronous response for normal disks.
    done.wait(1.0)
    return _switch_status(job)


FEEDBACK_TYPES = ("任务失败", "登录问题", "余额问题", "定时计划", "油猴模式", "界面问题", "功能建议", "其他")


def feedback_text(text: str) -> str:
    text = RE_ANSI.sub("", text)
    text = feedback_hub.TOKEN.sub("[已隐藏凭据]", text)
    # Remove the whole remainder of a credentials line, including quoted JSON values.
    text = re.sub(r"""(?i)(?:api[-_ ]?key|authorization|bearer|cookie|password|passwd|pwd|totp|secret|密码|密钥|令牌|"""
                  r"""session(?:[-_ ]?id)?|token|proxy(?:[-_]?(?:user(?:name)?|pass|url))?|代理地址)["']?[:=： \t][^\r\n]*""",
                  "[已隐藏凭据]", text)
    # Proxy addresses may be supplied with credentials but without a URL scheme.
    text = re.sub(r"(?i)(?:https?://|socks5h?://|(?<![a-z0-9])(?:sk-|gh[pousr]_|github_pat_))\S+", "[已隐藏]", text)
    text = re.sub(r"(?<![^\s:：])(?:[^\s@:]+:[^\s@]+@|[^\s:]+:\d{1,5}:[^\s:]+:)\S+", "[已隐藏]", text)
    # Four-part engine versions look like IPv4 addresses. Keep only our known version on generated lines.
    engine = _app_version() if "任务引擎" in text else ""
    text = re.sub(r"(?m)^(?:任务引擎版本：|任务引擎 )(v?(?:\d{1,9}\.){3}\d{1,9})$|(?:\d{1,3}\.){3}\d{1,3}",
                  lambda m: m[0] if m[1] and m[1] == engine else "[已隐藏]", text)
    text = re.sub(r"(?i)(?<![\w.+%-])[\w.+%-]+@[\w.-]+|(?<![\w.-])(?:[\w-]+\.)+[a-z]{2,}(?![\w.-])", "[已隐藏]", text)
    text = re.sub(r"(?i)(?<![\w:])(?=(?:[a-f0-9]*:){3}|[a-f0-9]*::)(?:[a-f0-9]{0,4}:){2,7}[a-f0-9]{0,4}(?![\w:])", "[已隐藏]", text)
    text = re.sub(r"(?i)\b[a-z0-9_-]{32,}\b", "[已隐藏]", text)
    return re.sub(r"(?i)(?:[a-z]:[\\/]|/(?:home|users)/)[^\r\n]*", "[已隐藏路径]", text).strip()


def feedback_log(run):
    try:
        log = run_history.read_log(DATA_DIR, run, LOG_DIR)
    except OSError:
        return ""
    # Legacy logs mix several runs. Never include them in a ticket.
    if log["legacy"]:
        return ""
    lines = log["text"].splitlines()

    def clean_line(line):
        line = feedback_text(line)
        line = re.sub(r"\[[^\[\]]+\](?=\s+\[(?:DEBUG|INFO|WARN|ERROR)\])", "[账号]", line)
        for account in run["accounts"]:
            alias = account["email"].split("@")[0]
            if len(alias) >= 3:
                line = re.sub(re.escape(alias), "[账号]", line, flags=re.I)
        return line[:800] + "…" if len(line) > 800 else line

    # Reserve space for the first error even if long recent lines fill the attachment.
    first_error = clean_line(log["firstError"] or "")
    result = []
    remaining = 15000 - len(first_error)
    for raw in reversed(lines[-100:]):
        line = clean_line(raw)
        if not line:
            continue
        if len(line) + 1 > remaining:
            break
        result.append(line)
        remaining -= len(line) + 1
    if first_error and first_error not in result:
        result.append(first_error)
    return "\n".join(reversed(result))


def _feedback_owner() -> str:
    # The selected Rewards account belongs to this panel, never to Echo.
    # Empty owner is the original OS-user store, also used before first login.
    active = acct.load(DATA_DIR, read_only=True).get("active")
    if not active:
        return ""
    return hashlib.sha256(("rewards:feedback:" + active.strip().casefold()).encode()).hexdigest()


def hub_feedback(body, *, preview=False):
    text = body.get("description") if isinstance(body, dict) else None
    if not isinstance(text, str) or not text.strip() or len(text) > 32000 or re.search(r"[\ud800-\udfff]", text):
        return {"ok": False, "msg": "请填写反馈正文，最多 32000 字。"}
    clean = feedback_text(text)
    if preview:
        return {"ok": True, "description": clean}
    if body.get("consent") is not True or body.get("type") not in FEEDBACK_TYPES:
        return {"ok": False, "msg": "请确认反馈类型并勾选同意发送。"}
    log = body.get("runLog", "")
    if not isinstance(log, str) or len(log) > 16000 or re.search(r"[\ud800-\udfff]", log):
        return {"ok": False, "msg": "日志附件无效或过长，请精简后重试。"}
    clean_log = feedback_text(log)
    if clean != text.strip() or clean_log != log.strip():
        return {"ok": False, "description": clean, "runLog": clean_log, "msg": "已隐藏疑似敏感信息，请重新检查正文并确认发送。"}
    if not clean or len(clean.encode("utf-16-le")) > 8000:
        return {"ok": False, "msg": "正文超过 4000 字，请精简后提交，或保存 TXT。"}
    platform = "Windows" if WINDOWS else "Docker" if CONTAINER else "Linux"
    actual = re.search(r"(?m)^实际结果[：:][ \t]*(.+)$", clean)
    heading = (actual[1] if actual else clean.splitlines()[0]).strip()
    summary = heading[:60] or "Rewards · " + body["type"]
    payload = {"appId": "rewards", "kind": "suggestion" if body["type"] == "功能建议" else "bug",
               "summary": summary, "description": clean,
               "source": platform.lower(), "platform": platform, "version": portable_version() or ""}
    if clean_log:
        # The hub caps individual diagnostic strings at 4000 UTF-16 units.
        payload["diagnostics"] = {"runLog": [clean_log[i:i+2000] for i in range(0, len(clean_log), 2000)]}
    try:
        owner = _feedback_owner()
    except acct.AccountStoreError:
        return {"ok": False, "msg": "无法确认当前账号，反馈未发送。请检查账号配置后重试。"}
    return feedback_hub.submit(DATA_DIR, payload, body["type"], owner=owner)


def hub_tickets(*, local=False):
    return feedback_hub.tickets(DATA_DIR, owner="" if local else _feedback_owner())


def hub_ticket(action, body):
    # A client can opt into the unassigned history, never select another account.
    local = isinstance(body, dict) and body.get("scope") == "local"
    if local:
        body = {key: value for key, value in body.items() if key != "scope"}
    return feedback_hub.ticket(DATA_DIR, action, body, feedback_text,
                               owner="" if local else _feedback_owner())


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send(self, code: int, body: bytes, ctype: str) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        if getattr(self, "_set_token", False) and TOKEN:
            self.send_header("Set-Cookie", f"rw_token={TOKEN}; Path=/; HttpOnly; SameSite=Strict")
            self._set_token = False
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self) -> bool:
        if not TOKEN:
            return WINDOWS
        try:
            if not WINDOWS and urlsplit("//" + self.headers.get("Host", "")).hostname not in (
                "127.0.0.1", "localhost", "::1",
            ):
                return False
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            if "rw_token" in cookie and secrets.compare_digest(cookie["rw_token"].value.encode(), TOKEN.encode()):
                return True
            if self.command == "GET" and parse_qs(urlsplit(self.path).query).get("k", [""])[0] == TOKEN:
                self._set_token = True
                return True
        except (CookieError, ValueError):
            pass
        return False

    def _strip_token_param(self) -> None:
        """把 ?k=令牌 从路径里去掉，后面路由照常匹配"""
        if "k=" not in self.path:
            return
        try:
            from urllib.parse import urlparse, parse_qs, urlencode, urlunparse
            u = urlparse(self.path)
            q = {k: v for k, v in parse_qs(u.query).items() if k != "k"}
            self.path = urlunparse(("", "", u.path or "/", "", urlencode(q, doseq=True), ""))
        except Exception:
            pass

    def _error_message(self, exc: Exception) -> str:
        if self.path.startswith("/api/feedback"):
            return "反馈服务暂时不可用，请稍后重试。"
        return str(exc)

    def do_GET(self) -> None:  # noqa: N802
        if self.path == SCRIPT_INSTALL_PATH:
            if not WINDOWS or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                self._send(403, b"forbidden", "text/plain; charset=utf-8")
                return
            try:
                source = USER_SCRIPT.read_text(encoding="utf-8")
                bridge = json.dumps({"url": f"http://127.0.0.1:{PORT}{browser_script.BRIDGE_PATH}",
                                     "token": browser_script.token(DATA_DIR)})
                content = source.replace("const PANEL_BRIDGE = null;", f"const PANEL_BRIDGE = {bridge};", 1).encode("utf-8")
            except OSError:
                self._send(404, b"not found", "text/plain; charset=utf-8")
            else:
                self._send(200, content, "text/plain; charset=utf-8")
            return
        if not self._authorized():
            self._send(403, b"forbidden", "text/plain; charset=utf-8")
            return
        self._strip_token_param()
        try:
            self._route_get()
        except acct.AccountStoreError as exc:
            self._send(503, json.dumps({"ok": False, "accountError": True, "msg": self._error_message(exc)},
                                       ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")
        except Exception as exc:  # noqa: BLE001
            try:
                self._send(500, json.dumps({"ok": False, "msg": self._error_message(exc)}, ensure_ascii=False).encode("utf-8"),
                           "application/json; charset=utf-8")
            except Exception:
                pass

    def _route_get(self) -> None:
        if match := re.fullmatch(r"/api/browser-script/check/([A-Za-z0-9_-]{24})", self.path):
            result = script_check_status(match[1])
            self._send(200, json.dumps(result, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path == "/api/browser/preferences":
            result = browser_preferences() if WINDOWS else {"ok": False, "msg": "浏览器设置适用于 Windows"}
            self._send(200, json.dumps(result, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path == "/api/about/licenses":
            documents = []
            for name in ("LICENSE", "THIRD-PARTY-NOTICES.md"):
                path = ROOT / name
                if path.is_file():
                    documents.append(path.read_text(encoding="utf-8"))
            self._send(200, "\n\n".join(documents).encode("utf-8"), "text/plain; charset=utf-8")
            return
        if self.path == "/api/diagnostics":
            report = diagnostics.make_report(ROOT, DATA_DIR, portable_version(), _app_version(),
                                             login_diagnostic=acct.last_login_diagnostic())
            self._send(200, json.dumps({"report": report, "fields": diagnostics.REPORT_FIELDS}, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path == "/api/network/ip":
            result = check_task_ip(force=True)
            self._send(200, json.dumps(result, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path in ("/api/update/check", "/api/update/auto", "/api/update/status", "/api/settings/backup"):
            if self.path in ("/api/update/check", "/api/update/auto"):
                result = check_updates(automatic=self.path == "/api/update/auto")
            elif self.path == "/api/update/status":
                result = UPDATE_DOWNLOADS.status()
            else:
                result = export_settings()
            self._send(200, json.dumps(result, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path in ("/api/feedback/tickets", "/api/feedback/tickets?scope=local"):
            result = hub_tickets(local=self.path.endswith("?scope=local"))
            self._send(200, json.dumps(result, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if urlsplit(self.path).path == "/api/feedback":
            query = parse_qs(urlsplit(self.path).query)
            run_id = query.get("run", [""])[0]
            run = run_record(run_id) if run_id else None
            version, engine = portable_version(), _app_version()
            result = {
                "email": FEEDBACK_EMAIL, "version": version, "engine": engine,
                "mode": run_history.participation(DATA_DIR),
                "browser": run_history.configured_browser_channel(DATA_DIR) if WINDOWS else "",
                "platform": "Windows" if WINDOWS else "Docker" if CONTAINER else "Linux",
                "runMissing": bool(run_id and not run),
                "loginDiagnostic": "" if run_id else acct.last_login_diagnostic(),
            }
            if run:
                result["run"] = {key: run[key] for key in
                                 ("id", "mode", "startedAt", "source", "status", "scheduleKind", "exitCode", "engineBrowser")}
                if query.get("log") == ["1"]:
                    result["runLog"] = feedback_log(run)
                if run["startupHelp"]:
                    result["run"]["startupFailure"] = run["reason"]
                if script := run["script"]:
                    result["run"]["script"] = {key: script.get(key) for key in ("browser", "trigger", "automatic")}
            if query.get("report") == ["1"] and not result["runMissing"]:
                result["report"] = diagnostics.make_report(ROOT, DATA_DIR, version, engine, run=run,
                                                           login_diagnostic=result["loginDiagnostic"])
            self._send(200, json.dumps(result, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path.startswith("/api/status"):
            status = build_status()
            if self.path == "/api/status?desktop=1":
                status["windowRun"] = take_window_run()
            self._send(200, json.dumps(status, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path == "/api/runs":
            self._send(200, json.dumps({"runs": run_history.read(DATA_DIR)}, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path == "/api/update/rollback":
            self._send(200, json.dumps(updates.rollback_status(ROOT), ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path == "/api/notifications":
            self._send(200, json.dumps(run_history.read_notifications(DATA_DIR), ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if match := re.fullmatch(r"/api/runs/([^/]+)/log", self.path):
            run = run_record(match[1])
            result = {"ok": False, "msg": "找不到该运行记录"}
            if run:
                try:
                    result = {"ok": True, **run_history.read_log(DATA_DIR, run, LOG_DIR)}
                    result["text"] = RE_ANSI.sub("", result["text"])
                    notices = {run_history.mobile_notice(row) for row in run["accounts"]}
                    reason = "；".join(filter(None, [run["reason"], *sorted(notices)]))
                    result.update(exitCode=run["exitCode"], reason=reason or None,
                                  errorSummary=diagnostics.run_error_summary(DATA_DIR, run, result["firstError"]),
                                  networkHelp=run_history.network_error_hint(result["firstError"]))
                except OSError:
                    result = {"ok": False, "msg": "无法读取本次日志"}
            self._send(200 if run else 404, json.dumps(result, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path == "/api/browser/install":
            self._send(200, json.dumps(BROWSER_DOWNLOAD.status(), ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path.startswith("/api/accounts/switch-status?"):
            job = parse_qs(urlsplit(self.path).query).get("job", [""])[0]
            self._send(200, json.dumps(_switch_status(job), ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path.startswith("/api/accounts"):
            self._send(200, json.dumps(acct.summary(), ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path.startswith("/api/config"):
            self._send(200, json.dumps(get_config(), ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path.startswith("/api/schedule"):
            self._send(200, json.dumps(sched_mod.status(), ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if urlsplit(self.path).path == "/api/logs":
            query = parse_qs(urlsplit(self.path).query)
            try:
                n = int(query.get("lines", ["300"])[0])
            except ValueError:
                n = 300
            source = query.get("source", ["task"])[0]
            self._send(200, json.dumps(read_logs(n, source), ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path.startswith("/api/prefs"):
            with _prefs_lock:
                stored = _read_prefs()
                settings = {**get_prefs(), "closeConfigured": "keepInTray" in stored}
                if WINDOWS:
                    settings["autoCheckUpdates"] = stored.get("autoCheckUpdates") is True
                    settings["browserDirect"] = stored.get("browserDirect") is True
                    settings["lastUpdateCheck"] = stored.get("lastUpdateCheck")
            self._send(200, json.dumps({**settings, "taskDirect": run_history.task_direct(DATA_DIR)}, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path.startswith("/api/actions"):
            n = 800
            if "limit=" in self.path:
                try:
                    n = int(self.path.split("limit=", 1)[1].split("&")[0])
                except Exception:
                    n = 800
            self._send(200, json.dumps(all_actions(n), ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path.startswith("/api/selftest"):
            self._send(200, json.dumps(selftest(), ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path.startswith("/api/login-status"):
            job = ""
            if "job=" in self.path:
                job = self.path.split("job=", 1)[1].split("&")[0]
            self._send(200, json.dumps(acct.job_status(job), ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        if self.path.startswith("/assets/"):
            rel = self.path[len("/assets/"):].split("?")[0]
            base = (ROOT / "assets").resolve()
            target = (base / rel).resolve()
            if target.is_file() and base in target.parents:
                ctype = {".png": "image/png", ".ico": "image/x-icon",
                         ".css": "text/css; charset=utf-8", ".webp": "image/webp",
                         ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml"}.get(target.suffix.lower(),
                                                      "application/octet-stream")
                self._send(200, target.read_bytes(), ctype)
                return
        if self.path in ("/", "/index.html", "/?desktop=1", "/?desktop=1&frame=browser"):
            self._send(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
            return
        self._send(404, b"not found", "text/plain")

    def do_POST(self) -> None:  # noqa: N802
        if self.path == browser_script.BRIDGE_PATH:
            self._route_script_bridge()
            return
        if not self._authorized():
            self._send(403, b'{"ok": false, "msg": "forbidden"}', "application/json; charset=utf-8")
            return
        self._strip_token_param()
        try:
            self._route_post()
        except Exception as exc:  # noqa: BLE001
            try:
                self._send(500, json.dumps({"ok": False, "msg": self._error_message(exc)}, ensure_ascii=False).encode("utf-8"),
                           "application/json; charset=utf-8")
            except Exception:
                pass

    def _route_script_bridge(self) -> None:
        def reply(code: int, result: dict) -> None:
            self._send(code, json.dumps(result, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")

        supplied = self.headers.get("X-Rewards-Script", "")
        if (not WINDOWS or self.headers.get("Host") != f"127.0.0.1:{PORT}"
                or not re.fullmatch(r"[A-Za-z0-9_-]{43}", supplied)
                or not secrets.compare_digest(supplied, browser_script.token(DATA_DIR))):
            reply(403, {"ok": False})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if self.headers.get_content_type() != "application/json" or not 0 < size <= 1024:
                raise ValueError()
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict):
                raise ValueError()
        except ValueError:
            reply(400, {"ok": False})
            return
        if body.get("action") == "heartbeat" and not body.get("browser"):
            ua, brands = self.headers.get("User-Agent", ""), self.headers.get("Sec-CH-UA", "")
            if " Edg/" in ua or '"Microsoft Edge"' in brands:
                body["browser"] = "msedge"
            elif '"Google Chrome"' in brands:
                body["browser"] = "chrome"
        with _lock:
            result = handle_script_event(body)
        reply(200 if result["ok"] else 400, result)

    def _route_post(self) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        if self.path.startswith("/api/feedback/") and (
                self.headers.get_content_type() != "application/json" or not 0 < length <= 200_000):
            self._send(400, b'{"ok":false}', "application/json")
            return
        if self.path == "/api/settings/backup" and not 0 < length <= BACKUP_MAX_BYTES:
            result = {"ok": False, "msg": "请选择不超过 64 KB 的 JSON 设置备份"}
            self._send(413, json.dumps(result, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")
            return
        raw = self.rfile.read(length) if length else b""
        try:
            body = json.loads(raw.decode("utf-8")) if raw else {}
        except Exception:
            body = {}

        if self.path != "/api/update/install" and UPDATE_DOWNLOADS.installing():
            result = {"ok": False, "msg": "正在安装更新，请等待面板重新打开"}
        elif self.path == "/api/settings/backup":
            result = import_settings(body)
        elif self.path == "/api/update/download":
            result = (UPDATE_DOWNLOADS.start(body.get("tag") if isinstance(body, dict) else None)
                      if WINDOWS else {"ok": False, "msg": "请按 Linux 或 Docker 的升级步骤更新"})
        elif self.path == "/api/update/install":
            if not _local_exit:
                result = {"ok": False, "msg": "请从便携版桌面窗口启动更新"}
            elif run_state() in {"process", "task"} or acct.login_in_progress():
                result = {"ok": False, "msg": "请等待任务或账号登录完成后再更新"}
            else:
                result = UPDATE_DOWNLOADS.install()
                if result["ok"]:
                    threading.Timer(0.4, _local_exit).start()
        elif self.path == "/api/update/open-folder":
            result = UPDATE_DOWNLOADS.open_folder() if WINDOWS else {"ok": False, "msg": "请在发布页查看新版"}
        elif self.path == "/api/browser/preferences":
            result = set_browser_preference(body.get("browser") if isinstance(body, dict) else None)
        elif self.path == "/api/tampermonkey/open":
            result = open_tampermonkey_store()
        elif self.path in {"/api/browser-script/settings", "/api/browser-script/resume"}:
            if not WINDOWS or run_history.participation(DATA_DIR) != "browser":
                result = {"ok": False, "msg": "请先切换到油猴脚本模式"}
            elif self.path.endswith("/resume"):
                if not isinstance(body, dict) or body.get("confirmed") is not True:
                    result = {"ok": False, "msg": "请先确认微软账号状态"}
                else:
                    result = {"ok": True, "scriptAutomation": browser_script.resume(DATA_DIR, selected_browser_channel())}
            elif (not isinstance(body, dict) or type(body.get("openPage")) is not bool
                  or type(body.get("scheduled")) is not bool
                  or type(body.get("simulation", False)) is not bool):
                result = {"ok": False, "msg": "启动方式无效"}
            elif (body["openPage"] or body["scheduled"]) and not risk_acknowledged():
                result = {"ok": False, "msg": "请先确认自动任务的使用风险"}
            elif ((body["openPage"] or body["scheduled"])
                  and browser_script.version_mismatch(DATA_DIR, selected_browser_channel())):
                result = {"ok": False, "msg": "当前油猴脚本版本不匹配，请先重新安装 Rewards 助手"}
            else:
                with _lock:
                    result = {"ok": True, "scriptAutomation": browser_script.configure(
                        DATA_DIR, body["openPage"], body["scheduled"], body.get("simulation", False), selected_browser_channel())}
        elif self.path == "/api/browser-script/check":
            result = start_script_check()
        elif self.path == "/api/browser-script/open":
            with _lock:
                result = launch_browser_assist()
        elif self.path == "/api/browser-script/simulation":
            if not WINDOWS or run_history.participation(DATA_DIR) != "browser":
                result = {"ok": False, "msg": "请先切换到油猴脚本模式"}
            else:
                result = {"ok": True, "report": script_simulation_report(
                    browser_script.state(DATA_DIR), "preview", "search_activity")}
        elif match := re.fullmatch(r"/api/runs/([^/]+)/reopen", self.path):
            run = run_record(match[1]) if WINDOWS else None
            metadata = run["script"] if run else None
            if not metadata or metadata.get("browser") not in browser_script.BROWSERS:
                result = {"ok": False, "msg": "这条记录没有已确认的浏览器"}
            else:
                result = open_selected_browser(REWARDS_DASHBOARD + "#rp-view", browser=metadata["browser"])
        elif self.path in {"/api/rewards/dashboard", "/api/rewards/redeem"} and not WINDOWS:
            result = {"ok": False, "msg": "请从页面链接打开微软 Rewards"}
        elif self.path in {"/api/rewards/dashboard", "/api/rewards/redeem"}:
            try:
                target = "https://rewards.bing.com/redeem" if self.path.endswith("/redeem") else REWARDS_DASHBOARD
                result = open_selected_browser(target)
            except OSError:
                result = {"ok": False, "msg": "无法打开微软 Rewards 页面，请稍后重试。"}
        elif self.path == "/api/risk/acknowledge":
            if not isinstance(body, dict) or body.get("confirmed") is not True:
                result = {"ok": False, "msg": "请先确认已阅读使用风险"}
            else:
                try:
                    save_prefs({"riskAcknowledged": True})
                    result = {"ok": True}
                except OSError:
                    result = {"ok": False, "msg": "无法保存风险确认，请检查数据目录权限"}
        elif self.path == "/api/guidance":
            result = update_guidance(body)
        elif self.path == "/api/participation":
            mode = body.get("mode") if isinstance(body, dict) else None
            if mode == "automatic" and not risk_acknowledged():
                result = {"ok": False, "msg": "请先确认自动任务的使用风险"}
            else:
                with _lock:
                    result = run_history.set_participation(DATA_DIR, mode)
                    if result["ok"]:
                        result["guidance"] = save_participation_choice(mode, body.get("onboarding") is True)
        elif match := re.fullmatch(r"/api/runs/([^/]+)/(login|retry|retry-all)", self.path):
            result = run_account_action(match[1], match[2], body)
        elif self.path == "/api/run":
            only = body.get("only") if isinstance(body, dict) else False
            if only is None or isinstance(only, str):
                if run_history.participation(DATA_DIR) == "browser":
                    with _lock:
                        result = launch_browser_assist()
                else:
                    result = start_run(only or None)
            else:
                result = {"ok": False, "msg": "账号参数不合法"}
        elif self.path == "/api/stop":
            result = stop_run()
        elif self.path == "/api/accounts/resume-tasks":
            email = body.get("email") if isinstance(body, dict) else None
            if not isinstance(email, str) or body.get("confirmed") is not True:
                result = {"ok": False, "msg": "请先在微软官网确认账号状态"}
            else:
                with _lock:
                    if run_state() in {"process", "task"}:
                        result = {"ok": False, "msg": "请等待当前运行结束后再恢复账号"}
                    else:
                        result = acct.resume_task_account(email)
        elif self.path == "/api/accounts/login":
            email = body.get("email") if isinstance(body, dict) else None
            if not isinstance(email, str):
                result = {"ok": False, "msg": "邮箱格式不对"}
            else:
                with _lock:
                    if run_state() is not None:
                        result = {"ok": False, "msg": "请等当前任务结束后再登录"}
                    else:
                        result = acct.start_login(email, existing_only=body.get("existingOnly") is True)
        elif self.path == "/api/accounts/update":
            result = acct.update(str(body.get("email", "")), body.get("fields") or {})
            if result.get("ok"):
                acct.write_env()
        elif self.path == "/api/accounts/switch":
            result = _switch_account(str(body.get("email", "")))
            if result.get("pending"):
                self._send(202, json.dumps(result).encode("utf-8"), "application/json; charset=utf-8")
                return
        elif self.path == "/api/accounts/remove":
            ok = acct.remove(str(body.get("email", "")))
            if ok:
                acct.write_env()
            result = {"ok": True} if ok else {"ok": False, "msg": "账号正在登录或已移除，请确认账号状态"}
        elif self.path == "/api/accounts/toggle":
            ok = acct.toggle(str(body.get("email", "")), bool(body.get("enabled", True)))
            if ok:
                acct.write_env()
            result = {"ok": ok}
        elif self.path == "/api/config":
            result = set_config(str(body.get("path", "")), body.get("value"))
        elif self.path == "/api/config/batch":
            result = set_config_batch(body.get("items") or {})
        elif self.path == "/api/browser/install":
            result = install_browser(body)
        elif self.path in ("/api/window/close", "/api/window/open"):
            opening = self.path.endswith("/open")
            action = _local_open if opening else _local_close
            run_id = body.get("runId") if opening and isinstance(body, dict) else None
            if run_id is not None and not valid_run_id(run_id):
                result = {"ok": False, "msg": "运行编号不合法"}
            elif action:
                if run_id is not None:
                    queue_window_run(run_id)
                result = {"ok": True}
                threading.Timer(0.15, action).start()
            else:
                result = {"ok": False, "msg": "当前非桌面模式"}
        elif self.path == "/api/cache/clean":
            try:
                result = clean_cache()
            except BaseException as exc:  # noqa: BLE001
                result = {"ok": False, "msg": f"清理失败: {exc}"}
        elif match := re.fullmatch(r"/api/notifications/(read|clear|preferences)", self.path):
            result = run_history.change_notifications(DATA_DIR, match[1], body.get("muted"))
        elif self.path == "/api/balance/sync":
            result = start_balance_sync(body.get("email") if isinstance(body, dict) else None)
        elif self.path == "/api/logs/prune":
            result = prune_old_logs()
        elif self.path == "/api/network/check":
            result = check_task_network()
        elif self.path == "/api/network/direct" or (WINDOWS and self.path == "/api/network/browser-direct"):
            if not isinstance(body, dict) or type(body.get("enabled")) is not bool:
                result = {"ok": False, "msg": "无效的直连设置"}
            else:
                try:
                    key = "browserDirect" if self.path.endswith("/browser-direct") else "taskDirect"
                    save_prefs({key: body["enabled"]})
                    result = {"ok": True}
                except OSError:
                    result = {"ok": False, "msg": "直连设置保存失败"}
        elif self.path in ("/api/feedback/preview", "/api/feedback/submit"):
            result = hub_feedback(body, preview=self.path.endswith("/preview"))
        elif self.path in ("/api/feedback/ticket", "/api/feedback/read", "/api/feedback/reply", "/api/feedback/progress"):
            result = hub_ticket(self.path.rsplit("/", 1)[1], body)
        elif self.path == "/api/prefs":
            result = set_prefs(body)
        elif self.path == "/api/accounts/bulk":
            result = acct.bulk(str(body.get("action", "")), body.get("emails"))
            if result.get("ok"):
                acct.write_env()
        elif self.path == "/api/schedule/skip":
            with _schedule_lock:
                result = sched_mod.skip_today()
        elif self.path == "/api/schedule/pause":
            with _schedule_lock:
                result = sched_mod.set_paused(body.get("paused"), body.get("until"))
        elif self.path == "/api/ui":
            _ui_state.clear()
            _ui_state.update(body if isinstance(body, dict) else {})
            result = {"ok": True}
        elif self.path == "/api/schedule":
            with _schedule_lock:
                result = sched_mod.update(str(body.get("mode", "manual")),
                                          body.get("times") or body.get("time"),
                                          body.get("retry"),
                                          body.get("weekdaysOnly"),
                                          body.get("catchUpMode"),
                                          body.get("catchUpMinutes"),
                                          body.get("groups"))
        else:
            self._send(404, b"not found", "text/plain")
            return
        self._send(200, json.dumps(result, ensure_ascii=False).encode("utf-8"),
                   "application/json; charset=utf-8")


def seed_config() -> None:
    example = HOME / "config.example.json"
    if CONFIG_FILE.exists() or not example.is_file():
        return
    config = json.loads(example.read_bytes())
    if WINDOWS:
        config["browserChannel"] = ""
    else:
        config["headless"] = True
    defaults = json.dumps(config, indent=4).encode("utf-8")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    try:
        with CONFIG_FILE.open("xb") as target:
            target.write(defaults)
    except FileExistsError:
        pass


def _schedule_monitor() -> None:
    while True:
        try:
            with _schedule_lock:
                sched_mod.supervise_if_missing()
        except OSError:
            pass
        time.sleep(30)


def prepare_backend() -> None:
    if not WINDOWS and not TOKEN:
        raise RuntimeError("无法创建面板令牌，请检查数据目录权限")
    seed_config()
    try:
        prune_old_logs()
    except Exception:
        pass
    try:
        purge_old_profiles()
    except Exception:
        pass
    updates.record_upgrade(ROOT, portable_version())
    threading.Thread(target=_schedule_monitor, daemon=True).start()
    print(f"Rewards 面板: http://127.0.0.1:{PORT}")
    print(f"应用根: {ROOT}")
    print(f"数据目录: {DATA_DIR}")


def main() -> None:
    with ExitStack() as resources:
        if CONTAINER and TOKEN:
            # Let polling read the last committed snapshot while the scheduler writes.
            # Keep the connection idle so the last request closing its connection
            # doesn't trigger a checkpoint and teardown on every poll.
            try:
                history = sqlite3.connect(DATA_DIR / "runs.sqlite3", timeout=5)
                resources.callback(history.close)
                wal = history.execute("PRAGMA journal_mode=WAL").fetchone()[0] == "wal"
            except sqlite3.OperationalError:
                wal = False
            if not wal:
                print("运行记录无法启用 WAL，保留原日志模式。并发查询时可能需要等待写入完成。", file=sys.stderr)
        prepare_backend()
        address = "0.0.0.0" if CONTAINER else "127.0.0.1"
        server = resources.enter_context(ThreadingHTTPServer((address, PORT), Handler))
        server.serve_forever()


if __name__ == "__main__":
    main()
