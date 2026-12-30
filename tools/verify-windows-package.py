import re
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
    if "rewardspanel/assets/ui/vista.svg" in names:
        raise ValueError("The portable package still contains the retired wallpaper")
    if names & {"rewardspanel/assets/ui/silver-day.webp", "rewardspanel/assets/ui/silver-night.webp",
                "rewardspanel/docs/home-silver.png", "rewardspanel/docs/update-download.png"}:
        raise ValueError("The portable package still contains retired theme previews")
    docs = set(re.findall(r"\]\((docs/[^)#]+)", (repo / "README.md").read_text(encoding="utf-8")))
    required = ("README.md", "THIRD-PARTY-NOTICES.md", "browser-assistant/LICENSE.txt",
                "docs/octicons-MIT-LICENSE.txt", "docs/upstream-MIT-LICENSE.txt", *sorted(docs), "Rewards.exe", "Restore-Previous.exe", "VERSION", "desktop.py", "portable_launcher.py",
                "panel/server.py", "panel/browser_download.py", "panel/index.html", "assets/icon.ico",
                "panel/feedback_hub.py", "panel/feedback_store.py",
                "assets/icon.png", "assets/icon.svg", "docs/general.png", "docs/home-minimal.png",
                "assets/ui/panel.css", "assets/ui/tide.css", "assets/ui/appearance.js",
                "assets/ui/liquid-glass-kit.js",
                *(f"assets/ui/{style}-{tone}.webp" for style in ("liquid", "minimal")
                  for tone in ("day", "night")),
                "assets/ui/Tide-LICENSE.txt", "assets/ui/Liquid-Glass-Kit-LICENSE.txt",
                "panel/balance-browser.cjs", "browser-assistant/Rewards-Panel-userscript.user.js",
                "app/node.exe", "app/dist/index.js",
                "app/dist/browser/Browser.js", "app/dist/util/Load.js", "app/dist/util/SessionStore.js",
                "runtime/python/python.exe", "runtime/python/pythonw.exe")
    if missing := {f"rewardspanel/{path.casefold()}" for path in required} - names:
        raise ValueError(f"Missing package entries: {sorted(missing)}")
    if archive.read("RewardsPanel/VERSION").decode().strip() != (repo / "VERSION").read_text().strip():
        raise ValueError("Packaged VERSION differs from the checkout")
    # An older base ZIP can contain stale files with the correct names.
    for path in required:
        if path.startswith(("assets/", "docs/", "panel/")) or path in ("panel/index.html", "README.md", "THIRD-PARTY-NOTICES.md", "browser-assistant/LICENSE.txt"):
            if archive.read("RewardsPanel/" + path) != (repo / path).read_bytes():
                raise ValueError(f"Stale packaged resource: {path}")
    if damaged := archive.testzip():
        raise ValueError(f"Damaged package entry: {damaged}")
    print(f"Verified ZIP structure, VERSION and CRC for {len(names)} files")
