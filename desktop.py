#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Rewards 桌面外壳（无边框窗口）

职责：
    1. 注入环境变量，按需拉起后端（8765）
    2. 单实例：已有窗口则激活它并退出
    3. 记住窗口位置尺寸（data/prefs.json 的 win）
    4. 按设置关窗退出或保留在系统托盘
    5. 设置窗口 / 任务栏图标

拖动只发生在顶栏（页面自己派的 begin_drag 请求），页面其它地方不响应。
"""
from __future__ import annotations

import ctypes
import json
import math
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parent
# The portable Python's ._pth file excludes the script directory.
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from windows_notifications import AUMID, parse_activation, register_shortcut, run_scheme

ACTIVATION = parse_activation(sys.argv[1:]) if __name__ == "__main__" and len(sys.argv) > 1 else None
if __name__ == "__main__" and len(sys.argv) > 1 and ACTIVATION is None:
    raise SystemExit(2)
if ACTIVATION is not None:
    directory, port, _ = ACTIVATION
    os.environ["REWARDS_DATA_DIR"] = str(directory)
    os.environ["REWARDS_PORT"] = str(port)

os.environ["REWARDS_APP_ROOT"] = str(ROOT)
os.environ.setdefault("REWARDS_DATA_DIR", str(ROOT / "data"))
os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", str(ROOT / "browser"))

PORT = int(os.environ.get("REWARDS_PORT", "8765"))
URL = f"http://127.0.0.1:{PORT}"
TITLE = "Rewards"
DEFAULT_SIZE = (1440, 900)
MIN_SIZE = (1040, 700)
ICO = ROOT / "assets" / "icon.ico"
PNG = ROOT / "assets" / "icon.png"
DATA = Path(os.environ["REWARDS_DATA_DIR"]).resolve()
PREFS = DATA / "prefs.json"
TOKEN_FILE = DATA / ".api-token"

STATE = {"quitting": False, "hidden": False}


# ---------------------------------------------------------------- 基础设施

def _log(msg: str) -> None:
    try:
        (ROOT / "logs").mkdir(exist_ok=True)
        with open(ROOT / "logs" / "desktop.log", "a", encoding="utf-8") as fh:
            fh.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}\n")
    except Exception:
        pass


class DesktopServer(ThreadingHTTPServer):
    allow_reuse_address = False
    allow_reuse_port = False

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def start_backend(run_id: int | None = None) -> DesktopServer:
    sys.path.insert(0, str(ROOT / "panel"))
    import server  # noqa: PLC0415

    if not server.TOKEN:
        raise RuntimeError("无法创建面板令牌，请检查数据目录的写入权限。")
    # Only expose the native WebView bridge after we own this loopback listener.
    try:
        listener = DesktopServer(("127.0.0.1", PORT), server.Handler)
    except OSError as exc:
        raise RuntimeError(f"无法使用本机端口 {PORT}。请检查是否已打开其他版本，或端口被占用。") from exc
    try:
        server.prepare_backend()
        if run_id is not None:
            server.queue_window_run(run_id)
        threading.Thread(target=listener.serve_forever, daemon=True).start()
    except Exception:
        listener.server_close()
        raise
    return listener


def token() -> str:
    if os.environ.get("REWARDS_TOKEN"):
        return os.environ["REWARDS_TOKEN"]
    try:
        return TOKEN_FILE.read_text(encoding="utf-8").strip()
    except Exception:
        return ""


def page_url(*, chromium: bool = False) -> str:
    """带令牌的入口地址，首次访问会把 cookie 种下来"""
    t = token()
    params = {"desktop": "1"}
    if chromium:
        params["frame"] = "browser"
    if t:
        params["k"] = t
    return f"{URL}/?{urlencode(params)}"


class _LocalOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


_local_http = urllib.request.build_opener(urllib.request.ProxyHandler({}), _LocalOnly())


def api(path: str, method: str = "GET", body: dict | None = None, *, timeout: float = 8) -> dict:
    t = token()
    headers = {"Content-Type": "application/json"}
    if t:
        headers["Cookie"] = f"rw_token={t}"
    try:
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(f"{URL}{path}", data=data, method=method, headers=headers)
        with _local_http.open(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "msg": str(exc)}


def task_running() -> bool:
    return bool(api("/api/status").get("running"))


def stop_task() -> None:
    if task_running():
        api("/api/stop", "POST", {})


def close_policy() -> str:
    # FormClosing runs on the UI thread. Never wait for an HTTP round trip here.
    try:
        prefs = json.loads(PREFS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return "first"
    if not isinstance(prefs, dict) or prefs.get("askOnClose") is True:
        return "ask"
    if not isinstance(prefs.get("keepInTray"), bool):
        return "first"
    return "tray" if prefs["keepInTray"] else "exit"


def native_choice(policy: str) -> str:
    message = "是否将 Rewards 最小化到托盘？\n选“否”将退出程序并停止正在运行的任务。"
    if policy == "first":
        message += "\n以后可在「配置 → 通用设置」中更改。"
    answer = ctypes.windll.user32.MessageBoxW(0, message, TITLE, 0x23)  # YESNOCANCEL
    if answer not in (6, 7):
        return "cancel"
    if policy == "first":
        import server
        try:
            server.save_prefs({"keepInTray": answer == 6, "askOnClose": False})
        except OSError:
            _log("无法记住本次关闭选择")
    return "tray" if answer == 6 else "exit"


def tray_action(tray) -> str:
    try:
        if tray and tray.start():
            return "tray"
    except Exception as exc:
        _log(f"启动托盘失败: {exc}")
    if tray:
        tray.close()
    message = "系统托盘暂时不可用。是否退出 Rewards 并停止正在运行的任务？\n选“否”将保留窗口。"
    return "exit" if ctypes.windll.user32.MessageBoxW(0, message, TITLE, 0x134) == 6 else "cancel"


def bind_window_actions(open_panel, close_panel, exit_app) -> None:
    import server

    server._local_open = open_panel
    server._local_close = close_panel
    server._local_exit = exit_app


def make_tray(open_panel, open_pause_picker, exit_app):
    try:
        from windows_tray import Tray
    except ImportError as exc:
        _log(f"托盘不可用: {exc}")
        return None

    def pause_schedule(paused: bool, until: str | None = None) -> None:
        result = api("/api/schedule/pause", "POST", {"paused": paused, "until": until})
        if not result.get("ok"):
            msg = result.get("msg") or "无法更新定时暂停状态"
            _log(msg)
            ctypes.windll.user32.MessageBoxW(0, msg, TITLE, 0x30)

    def open_rewards() -> None:
        result = api("/api/rewards/dashboard", "POST", {})
        if not result.get("ok"):
            message = result.get("msg") or "无法打开微软 Rewards，请检查浏览器设置。"
            _log(message)
            ctypes.windll.user32.MessageBoxW(0, message, TITLE, 0x30)

    return Tray(ICO, open_panel, lambda: api("/api/schedule", timeout=2),
                pause_schedule, open_pause_picker, exit_app, _log, open_rewards=open_rewards)


def ensure_shortcut() -> None:
    """在开始菜单建一个带 AUMID 的快捷方式

    任务栏右键里显示 "Python"，是因为进程可执行文件是 pythonw.exe，
    Windows 只能读它自己的文件描述。给同名 AUMID 配一个快捷方式后，
    系统就能解析出应用名和图标。
    """
    try:
        shortcut = register_shortcut(ROOT, refresh=True)
        _log(f"快捷方式与 AUMID 就绪: {shortcut}")
    except Exception as exc:  # noqa: BLE001
        _log(f"快捷方式处理失败: {exc}")


# ---------------------------------------------------------------- 单实例

def activate_existing(run_id: int | None = None) -> bool:
    body = {"runId": run_id} if run_id is not None else {}
    return bool(api("/api/window/open", "POST", body, timeout=3).get("ok"))


def foreground(hwnd: int) -> None:
    user32 = ctypes.windll.user32
    if user32.IsIconic(hwnd) or not user32.IsWindowVisible(hwnd):
        user32.ShowWindow(hwnd, 9)      # SW_RESTORE
    user32.SetForegroundWindow(hwnd)


# ---------------------------------------------------------------- 窗口几何

def work_areas():
    """Match the logical coordinates used by the bundled WinForms backend."""
    try:
        import win32api
        user32 = ctypes.windll.user32
        scale = getattr(user32, "GetDpiForSystem", lambda: 96)() / 96 or 1
        monitors = [win32api.GetMonitorInfo(handle) for handle, _, _ in win32api.EnumDisplayMonitors()]
        monitors.sort(key=lambda info: not (info["Flags"] & 1))
        return [tuple(round(v / scale) for v in info["Work"]) for info in monitors]
    except (ImportError, AttributeError, OSError):
        return []


def fit_geometry(x, y, w, h, areas):
    w = max(MIN_SIZE[0], min(w, 4000))
    h = max(MIN_SIZE[1], min(h, 3000))
    if not areas:
        return (-1, -1, w, h) if min(x, y) <= -30000 else (x, y, w, h)

    def overlap(area):
        left, top, right, bottom = area
        return (max(0, min(x + w, right) - max(x, left))
                * max(0, min(y + h, bottom) - max(y, top)))

    area = max(areas, key=overlap)
    center = (x, y) == (-1, -1) or not overlap(area)
    left, top, right, bottom = areas[0] if center else area
    w, h = min(w, right - left), min(h, bottom - top)
    if center:
        return (left + right - w) // 2, (top + bottom - h) // 2, w, h
    return max(left, min(x, right - w)), max(top, min(y, bottom - h)), w, h


def load_geometry() -> tuple[int, int, int, int]:
    w, h = DEFAULT_SIZE
    x, y = -1, -1
    try:
        data = json.loads(PREFS.read_text(encoding="utf-8"))
        win = data.get("win") or {}
        w = int(win.get("w") or w)
        h = int(win.get("h") or h)
        x = int(win.get("x", -1))
        y = int(win.get("y", -1))
    except Exception:
        pass
    return fit_geometry(x, y, w, h, work_areas())


def window_state(window) -> str:
    return str(getattr(getattr(window, "native", None), "WindowState", "Normal"))


def restore_frameless_size(window, width: int, height: int) -> None:
    """Reapply the requested size after WinForms removes the standard frame."""
    if window_state(window) != "Normal" or window.fullscreen:
        return
    # before_show runs on the UI thread. The pywebview size getters wait for
    # shown, so use the native form and the same DPI scale as its get_size().
    form = window.native
    scale = form._scale
    if scale <= 0:
        return
    # get_size truncates to logical pixels. Round up to avoid losing another
    # pixel on each restart when the Windows scaling factor is fractional.
    target = math.ceil(width * scale), math.ceil(height * scale)
    if (form.Width, form.Height) != target:
        form.SetBounds(form.Left, form.Top, *target)


def save_geometry(window, force: bool = False) -> None:
    """WinForms 返回逻辑像素的外框尺寸，仅保存可见的普通窗口。"""
    if STATE["hidden"] or window_state(window) != "Normal" or getattr(window, "fullscreen", False):
        return
    try:
        data = {}
        if PREFS.exists():
            data = json.loads(PREFS.read_text(encoding="utf-8")) or {}
        cur = {"x": int(window.x), "y": int(window.y),
               "w": int(window.width), "h": int(window.height)}
        if min(cur["x"], cur["y"]) <= -30000 or min(cur["w"], cur["h"]) <= 0:
            return
        old = data.get("win") or {}
        if not force and old:
            same_pos = abs(cur["x"] - int(old.get("x", -999))) <= 2 and abs(cur["y"] - int(old.get("y", -999))) <= 2
            close_size = abs(cur["w"] - int(old.get("w", 0))) <= 2 and abs(cur["h"] - int(old.get("h", 0))) <= 2
            if same_pos and close_size:
                return
        import server
        server.save_prefs({"win": cur})
    except Exception as exc:  # noqa: BLE001
        _log(f"保存窗口尺寸失败: {exc}")




class _RECT(ctypes.Structure):
    _fields_ = [("left", ctypes.c_long), ("top", ctypes.c_long),
                ("right", ctypes.c_long), ("bottom", ctypes.c_long)]


class _POINT(ctypes.Structure):
    _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


_dragging = threading.Lock()


def _drag_loop(hwnd: int) -> None:
    """按住期间每 8ms 把窗口挪到“光标位移”对应的位置

    不走 JS 桥逐帧通信，所以拖动是跟手的。
    """
    if not _dragging.acquire(blocking=False):
        return
    try:
        user32 = ctypes.windll.user32
        if not hwnd:
            return
        start = _POINT()
        user32.GetCursorPos(ctypes.byref(start))
        rect = _RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(rect))
        base_x, base_y = rect.left, rect.top

        SWP_NOSIZE, SWP_NOZORDER, SWP_NOACTIVATE = 0x0001, 0x0004, 0x0010
        VK_LBUTTON = 0x01
        while user32.GetAsyncKeyState(VK_LBUTTON) & 0x8000:
            cur = _POINT()
            user32.GetCursorPos(ctypes.byref(cur))
            user32.SetWindowPos(hwnd, None,
                                base_x + (cur.x - start.x),
                                base_y + (cur.y - start.y),
                                0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE)
            time.sleep(0.008)
    finally:
        _dragging.release()

# ---------------------------------------------------------------- 图标

def apply_icon(window) -> bool:
    if not ICO.exists():
        _log("icon.ico 不存在")
        return False
    user32 = ctypes.windll.user32
    hwnd = window.native.Handle.ToInt64()
    if not hwnd:
        _log("找不到窗口句柄，图标未设置")
        return False
    IMAGE_ICON, LR_LOADFROMFILE, WM_SETICON = 1, 0x10, 0x0080
    ok = 0
    for size, which in ((32, 1), (16, 0)):
        handle = user32.LoadImageW(None, str(ICO), IMAGE_ICON, size, size, LR_LOADFROMFILE)
        if handle:
            user32.SendMessageW(hwnd, WM_SETICON, which, handle)
            ok += 1
    _log(f"窗口图标已设置 hwnd={hwnd} 尺寸数={ok}")
    return ok > 0


# ---------------------------------------------------------------- 页面 API

def native_glass_supported() -> bool:
    return sys.platform == "win32" and sys.getwindowsversion().build >= 22621


def system_transparency_enabled() -> bool:
    # WebView2 doesn't expose the Windows transparency switch on every runtime.
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                            r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") as key:
            return bool(winreg.QueryValueEx(key, "EnableTransparency")[0])
    except FileNotFoundError:
        return True  # Windows default on a fresh profile
    except OSError:
        return False


def set_glass_backdrop(hwnd: int, dark: bool, enabled: bool) -> bool:
    """Use the live Windows desktop acrylic material, without capturing the desktop."""
    if not hwnd or not native_glass_supported():
        return False
    try:
        enabled = enabled and system_transparency_enabled()
        dwm = ctypes.windll.dwmapi
        handle = ctypes.c_void_p(hwnd)

        def attribute(key, value):
            data = ctypes.c_int(value)
            return dwm.DwmSetWindowAttribute(handle, key, ctypes.byref(data), ctypes.sizeof(data)) == 0

        attribute(20, int(dark))  # DWMWA_USE_IMMERSIVE_DARK_MODE
        margins = (ctypes.c_int * 4)(*([-1 if enabled else 0] * 4))
        if dwm.DwmExtendFrameIntoClientArea(handle, ctypes.byref(margins)) != 0:
            return False
        # DWMWA_SYSTEMBACKDROP_TYPE, DWMSBT_TRANSIENTWINDOW / DWMSBT_NONE
        return attribute(38, 3 if enabled else 1) and enabled
    except (OSError, AttributeError):
        return False


class Api:
    """暴露给页面的窗口控制（属性一律下划线开头，避免被序列化递归）"""

    def __init__(self) -> None:
        self._win = None
        self._glass_hwnd = 0
        self._choice = None
        self._asking = threading.Lock()

    def set_backdrop(self, dark: bool, enabled: bool) -> bool:
        return set_glass_backdrop(self._glass_hwnd, dark is True, enabled is True)

    def attach(self, window) -> None:
        self._win = window

    def minimize(self) -> bool:
        if self._win:
            self._win.minimize()
            return True
        return False

    def toggle_max(self) -> bool:
        if not self._win:
            return False
        try:
            if window_state(self._win) == "Maximized":
                self._win.restore()
            else:
                self._win.maximize()
        except Exception:
            _log("切换窗口大小失败")
        return window_state(self._win) == "Maximized"

    def drag(self) -> bool:
        """页面顶栏按下时调用，开始拖动窗口"""
        if not self._win or window_state(self._win) != "Normal":
            return False
        hwnd = self._win.native.Handle.ToInt64()
        threading.Thread(target=_drag_loop, args=(hwnd,), daemon=True).start()
        return True

    def close(self, choice=None) -> bool:
        """页面的关闭按钮走同一个原生关窗事件。"""
        if self._win:
            try:
                self._choice = choice if choice in ("tray", "exit") else None
                self._win.destroy()
            except Exception:
                self._choice = None
                return False
            return True
        return False

    def _ask_close(self, policy):
        if not self._asking.acquire(blocking=False):
            return
        try:
            # Dispatch without waiting for the asynchronous dialog on the UI thread.
            try:
                if self._win.evaluate_js(
                    "typeof closeFromPanel === 'function' && !!window.pywebview?.api?.close "
                    "&& !document.getElementById('closeBehavior').disabled && (closeFromPanel(), true)"
                ):
                    return
            except Exception:
                _log("关闭对话框尚未就绪，使用系统确认框")
            if not STATE["quitting"]:
                choice = native_choice(policy)
                if choice != "cancel":
                    self.close(choice)
        finally:
            self._asking.release()

    def _on_closing(self, tray, allow_tray=True) -> bool:
        if STATE["quitting"]:
            return True
        choice, self._choice = self._choice, None
        if allow_tray:
            if STATE["hidden"]:
                return False
            choice = choice or close_policy()
            if choice in ("first", "ask"):
                threading.Thread(target=self._ask_close, args=(choice,), daemon=True).start()
                return False
        if not STATE["hidden"]:
            save_geometry(self._win)
        if allow_tray and choice == "tray":
            choice = tray_action(tray)
            if choice == "tray":
                self._win.hide()
                STATE["hidden"] = True
            if choice != "exit":
                return False
        STATE["quitting"] = True
        stop_task()
        return True


# ---------------------------------------------------------------- 启动

def bundled_webview_runtime() -> Path | None:
    runtime = ROOT / "runtime" / "webview2"
    if not (runtime / "msedgewebview2.exe").is_file():
        return None
    if sys.getwindowsversion().build < 22000:
        # Fixed WebView2 on Windows 10 gives its renderer an AppContainer token.
        icacls = Path(os.environ["SystemRoot"]) / "System32" / "icacls.exe"
        subprocess.run(
            [str(icacls), str(runtime), "/grant",
             "*S-1-15-2-2:(OI)(CI)(RX)", "*S-1-15-2-1:(OI)(CI)(RX)"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW,
            check=True,
        )
    return runtime


def fallback_chromium(mark_ready) -> int:
    from panel.browser_download import installed_browser

    found = installed_browser(ROOT, headless=False)
    if not found:
        from portable_launcher import install_chromium

        node = ROOT / "app" / "node.exe"
        cli = ROOT / "app" / "node_modules" / "patchright" / "cli.js"
        if node.is_file() and cli.is_file():
            try:
                env = dict(os.environ, PLAYWRIGHT_BROWSERS_PATH=str(ROOT / "browser"))
                install_chromium(node, cli, env)
            except (OSError, subprocess.SubprocessError) as exc:
                _log(f"无法准备桌面备用 Chromium: {exc}")
            found = installed_browser(ROOT, headless=False)
    if not found:
        print("找不到内置浏览器，也无法使用 pywebview")
        return 1
    x, y, w, h = load_geometry()
    args = [str(found), f"--app={page_url(chromium=True)}",
            f"--user-data-dir={ROOT / 'ui-profile'}",
            f"--window-size={w},{h}", "--no-first-run", "--no-default-browser-check", "--disable-background-mode"]
    if (x, y) != (-1, -1):
        args.append(f"--window-position={x},{y}")
    wake = threading.Event()
    browser = None
    pause_picker = False

    def browser_window() -> int:
        if not browser or browser.poll() is not None:
            return 0
        try:
            import win32gui
            import win32process
        except ImportError:
            return 0
        found_windows = []

        def collect(hwnd, _):
            if (win32gui.IsWindowVisible(hwnd) and win32gui.GetClassName(hwnd) == "Chrome_WidgetWin_1"
                    and win32process.GetWindowThreadProcessId(hwnd)[1] == browser.pid):
                found_windows.append(hwnd)

        win32gui.EnumWindows(collect, None)
        return next(iter(found_windows), 0)

    def open_panel() -> None:
        hwnd = browser_window()
        if hwnd:
            foreground(hwnd)
        elif browser and browser.poll() is not None:
            wake.set()

    def open_pause_picker() -> None:
        nonlocal pause_picker
        pause_picker = True
        open_panel()

    def close_panel() -> None:
        if hwnd := browser_window():
            ctypes.windll.user32.PostMessageW(hwnd, 0x0010, 0, 0)  # WM_CLOSE

    def exit_app() -> None:
        STATE["quitting"] = True
        close_panel()
        wake.set()

    tray = make_tray(open_panel, open_pause_picker, exit_app)
    bind_window_actions(open_panel, close_panel, exit_app)
    code = 0
    try:
        while not STATE["quitting"]:
            browser_args = args.copy()
            if pause_picker:
                browser_args[1] += "#schedule-pause"
                pause_picker = False
            browser = subprocess.Popen(browser_args)
            mark_ready()
            code = browser.wait()
            if code or STATE["quitting"]:
                break
            choice = close_policy()
            if choice in ("first", "ask"):
                choice = native_choice(choice)
            if choice == "tray":
                choice = tray_action(tray)
            if choice == "exit":
                break
            if choice == "cancel":
                continue
            wake.wait()
            wake.clear()
            tray.close()
        return code
    finally:
        if tray:
            tray.close()
        stop_task()


def main() -> int:
    import win32api
    import win32event
    import winerror

    # Keep the mutex handle alive for the lifetime of this desktop instance.
    name = f"RewardsDesktop-{run_scheme(DATA)}-{PORT}"
    instance = win32event.CreateMutex(None, False, name)
    existing = win32api.GetLastError() == winerror.ERROR_ALREADY_EXISTS
    ready = win32event.CreateEvent(None, True, False, name + "-ready")
    try:
        run_id = ACTIVATION[2] if ACTIVATION else None
        if existing:
            if win32event.WaitForSingleObject(ready, 12000) == win32event.WAIT_OBJECT_0 and activate_existing(run_id):
                return 0
            return startup_error("已有实例尚未响应。请稍后重试，或从系统托盘打开 Rewards。")
        try:
            start_backend(run_id)
        except Exception as exc:
            _log(f"本地服务启动失败: {type(exc).__name__}")
            return startup_error(str(exc) if isinstance(exc, RuntimeError) else "面板启动失败，请检查安装文件和数据目录权限。")
        start_event = os.environ.pop("REWARDS_START_EVENT", "")

        def mark_ready():
            nonlocal start_event
            win32event.SetEvent(ready)
            if start_event.startswith("RewardsStartup-"):
                try:
                    signal = win32event.OpenEvent(0x0002, False, start_event)  # EVENT_MODIFY_STATE
                    try:
                        win32event.SetEvent(signal)
                    finally:
                        signal.Close()
                except win32api.error:
                    _log("启动器已关闭")
                start_event = ""

        return run_desktop(mark_ready)
    finally:
        if not existing:
            win32event.ResetEvent(ready)
        ready.Close()
        instance.Close()


def startup_error(message: str) -> int:
    _log(message)
    ctypes.windll.user32.MessageBoxW(0, message, TITLE, 0x30)
    return 1


def run_desktop(mark_ready) -> int:
    if os.environ.get("REWARDS_USE_CHROMIUM_UI") == "1":
        return fallback_chromium(mark_ready)

    try:
        import webview  # noqa: PLC0415
        webview.settings["ALLOW_DOWNLOADS"] = True
        runtime = bundled_webview_runtime()
        if runtime is not None:
            webview.settings["WEBVIEW2_RUNTIME_PATH"] = str(runtime)
        elif ACTIVATION:
            from portable_launcher import system_runtime_available

            if not system_runtime_available():
                return fallback_chromium(mark_ready)
    except Exception as exc:  # noqa: BLE001
        _log(f"WebView 初始化失败（{exc}），改用内置浏览器窗口")
        return fallback_chromium(mark_ready)

    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(AUMID)
    except Exception:
        pass
    ensure_shortcut()

    x, y, w, h = load_geometry()
    api_obj = Api()
    min_size = min(w, MIN_SIZE[0]), min(h, MIN_SIZE[1])
    win_kwargs = dict(width=w, height=h, min_size=min_size, background_color="#f4f6fa",
                      frameless=True, easy_drag=False, js_api=api_obj)
    if (x, y) != (-1, -1):
        win_kwargs.update(x=x, y=y)

    try:
        window = webview.create_window(TITLE, page_url(), **win_kwargs)
    except Exception as exc:  # noqa: BLE001
        print(f"WebView2 启动失败（{exc}），改用内置浏览器窗口")
        return fallback_chromium(mark_ready)

    def open_panel() -> None:
        if STATE["quitting"]:
            return
        window.show()
        if hwnd := window.native.Handle.ToInt64():
            foreground(hwnd)
        if window_state(window) == "Normal":
            current = window.x, window.y, window.width, window.height
            x, y, w, h = fit_geometry(*current, work_areas())
            if current[2:] != (w, h):
                window.resize(w, h)
            if current[:2] != (x, y):
                window.move(x, y)
        STATE["hidden"] = False
        if tray:
            tray.close()

    def open_pause_picker() -> None:
        open_panel()
        if not STATE["quitting"]:
            window.evaluate_js("openSchedulePause()")

    def exit_app() -> None:
        STATE["quitting"] = True
        stop_task()
        api_obj.close()

    tray = make_tray(open_panel, open_pause_picker, exit_app)

    def on_closing(allow_tray: bool = True) -> bool:
        return api_obj._on_closing(tray, allow_tray)

    def native_closing(_sender, args) -> None:
        if not on_closing(str(args.CloseReason) == "UserClosing"):
            args.Cancel = True

    def bind_closing() -> None:
        if hasattr(getattr(window, "native", None), "FormClosing"):
            window.native.FormClosing += native_closing
            try:
                restore_frameless_size(window, w, h)
            except Exception as exc:
                _log(f"恢复无边框窗口尺寸失败: {exc}")
            if native_glass_supported():
                try:
                    from System.Drawing import Color
                    window.native.webview.DefaultBackgroundColor = Color.Transparent
                    window.native.BackColor = Color.Black
                    api_obj._glass_hwnd = window.native.Handle.ToInt64()
                except Exception as exc:
                    _log(f"Window material unavailable: {exc}")
        else:
            window.events.closing += lambda: on_closing()

    def geometry_keeper():
        """每 3 秒比对一次窗口位置尺寸，变化就写盘（不依赖关闭事件）"""
        last = None
        while True:
            time.sleep(3)
            try:
                if STATE["hidden"] or window_state(window) != "Normal" or getattr(window, "fullscreen", False):
                    continue
                cur = (int(window.x), int(window.y), int(window.width), int(window.height))
                if cur != last:
                    last = cur
                    save_geometry(window)
            except Exception:
                return

    def sync_maximized():
        maximized = json.dumps(window_state(window) == "Maximized")
        window.run_js(f"if (typeof setWinMax === 'function') setWinMax({maximized})")

    window.events.maximized += sync_maximized
    window.events.restored += sync_maximized
    threading.Thread(target=geometry_keeper, daemon=True).start()
    api_obj.attach(window)
    window.events.shown += lambda: apply_icon(window)

    try:
        if hasattr(window.events, "before_show"):
            window.events.before_show += bind_closing
        else:
            window.events.closing += lambda: on_closing()
        _log("关闭事件已注册")
    except Exception as exc:  # noqa: BLE001
        _log(f"关闭事件注册失败: {exc}")

    try:
        def on_start():
            bind_window_actions(open_panel, api_obj.close, exit_app)
            mark_ready()

        # webview.start(func) invokes func before the native window is created.
        window.events.loaded += on_start
        window.events.loaded += sync_maximized
        webview.start()
    except Exception as exc:  # noqa: BLE001
        _log(f"桌面窗口启动失败（{exc}），改用内置浏览器窗口")
        if tray:
            tray.close()
        return fallback_chromium(mark_ready)
    finally:
        if tray:
            tray.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
