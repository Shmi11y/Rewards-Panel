import stat
import sys
from pathlib import Path
from zipfile import ZipFile

repo = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(repo / "panel"))
from updates import _program_path


with ZipFile(sys.argv[1]) as archive:
    names = set()
    for entry in archive.infolist():
        if entry.is_dir():
            continue
        name = entry.filename
        key = name.casefold()
        if (not _program_path(repo / "RewardsPanel", name)
                or stat.S_ISLNK(entry.external_attr >> 16)
                or "__pycache__" in key.split("/") or key in names):
            raise ValueError(f"Invalid or duplicate portable package path: {name}")
        names.add(key)
    required = ("Rewards.exe", "Restore-Previous.exe", "VERSION", "desktop.py", "portable_launcher.py",
                "panel/server.py", "panel/browser_download.py", "panel/index.html", "assets/icon.ico",
                "panel/balance-browser.cjs", "browser-assistant/Rewards-Panel-userscript.user.js",
                "app/node.exe", "app/dist/index.js",
                "app/dist/browser/Browser.js", "app/dist/util/Load.js", "app/dist/util/SessionStore.js",
                "runtime/python/python.exe", "runtime/python/pythonw.exe")
    if missing := {f"rewardspanel/{path.casefold()}" for path in required} - names:
        raise ValueError(f"Missing package entries: {sorted(missing)}")
    if archive.read("RewardsPanel/VERSION").decode().strip() != (repo / "VERSION").read_text().strip():
        raise ValueError("Packaged VERSION differs from the checkout")
    if damaged := archive.testzip():
        raise ValueError(f"Damaged package entry: {damaged}")
    print(f"Verified ZIP structure, VERSION and CRC for {len(names)} files")
