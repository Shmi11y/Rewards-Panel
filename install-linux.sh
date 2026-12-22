#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

upstream=https://github.com/huaisha1224/Microsoft-Rewards.git
revision=65cc9773e1c096b994df74b2f8e34ef0b8769e18
for tool in git node npm python3; do
    command -v "$tool" >/dev/null || { echo "缺少 $tool" >&2; exit 1; }
done
node -e 'if (+process.versions.node.split(".")[0] < 24) process.exit(1)' ||
    { echo "请安装 Node.js 24 或更新版本" >&2; exit 1; }
python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' ||
    { echo "请安装 Python 3.10 或更新版本" >&2; exit 1; }

if [[ ! -e app ]]; then
    # Stage the source so a failed fetch never leaves a half-built app.
    scratch=$(mktemp -d "$PWD/.app-build.XXXXXX")
    trap 'rm -rf -- "$scratch"' EXIT
    staging="$scratch/checkout"
    git init -q "$staging"
    if git -C "$staging" -c http.lowSpeedLimit=1 -c http.lowSpeedTime=60 fetch --depth 1 "$upstream" "$revision"; then
        git -C "$staging" checkout --detach "$revision"
    else
        # Git smart HTTP can fail on some proxy routes. Never fall back to a moving branch.
        echo "Git 拉取失败，正在校验并使用同一提交的 GitHub 源码归档。" >&2
        staging="$scratch/archive"
        mkdir "$staging"
        python3 -I -B - "$revision" "$staging" <<'PY'
import hashlib
import subprocess
import sys
import urllib.request

revision, destination = sys.argv[1:]
# Refresh together with revision after comparing the archive to the pinned Git tree.
expected = "3e94c29caf18f9d9ebddc68d7f8cccef935471eef115bfac946d607258582f4c"
url = f"https://codeload.github.com/huaisha1224/Microsoft-Rewards/tar.gz/{revision}"
with urllib.request.urlopen(url, timeout=60) as response:
    archive = response.read(16 * 1024 * 1024)
if hashlib.sha256(archive).hexdigest() != expected:
    raise SystemExit("引擎源码归档 SHA256 不匹配，已停止安装。")
subprocess.run(["tar", "-xzf", "-", "--strip-components=1", "-C", destination,
                f"Microsoft-Rewards-{revision}/"], input=archive, check=True)
PY
    fi
    node tools/engine-deps.cjs stage "$staging"
    (
        cd -- "$staging"
        npm ci --include=dev --ignore-scripts
        npm run build
        npm prune --omit=dev --ignore-scripts
    )
    node tools/engine-deps.cjs verify "$staging"
    node tools/patch-patchright.cjs "$staging"
    mv -T -- "$staging" app
elif [[ ! -f app/dist/index.js || ! -f app/node_modules/patchright/cli.js ]]; then
    echo "现有 app 缺少构建产物，请先备份并移走该目录，再运行安装脚本。" >&2
    exit 1
else
    node tools/engine-deps.cjs verify app || {
        echo "现有 app 与本版依赖不一致。请备份并移走 app 目录后重新安装，保留 data 目录。" >&2
        exit 1
    }
    node tools/patch-patchright.cjs app
fi

if [[ ${1:-} == --engine-only ]]; then
    exit 0
fi
args=(install chromium)
if [[ ${1:-} == --with-deps ]]; then
    args=(install --with-deps chromium)
fi
export PLAYWRIGHT_BROWSERS_PATH="$PWD/browser"
python3 -B -c 'from pathlib import Path; from panel.browser_download import repair_markers; repair_markers(Path.cwd())'
node app/node_modules/patchright/cli.js "${args[@]}"
python3 -B - <<'PY'
from pathlib import Path
from panel.browser_download import complete_browser
if not complete_browser(Path.cwd()):
    raise SystemExit("Chromium 或无头内核缺失或无法执行，请检查 browser 目录权限后重新安装。")
PY
