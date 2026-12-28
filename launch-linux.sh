#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
export REWARDS_DATA_DIR="${REWARDS_DATA_DIR:-$PWD/data}"
export REWARDS_PORT="${REWARDS_PORT:-8765}"
if [[ ${REWARDS_CONTAINER:-} == 1 ]]; then
    mkdir -p -- "$REWARDS_DATA_DIR/engine-logs" "$REWARDS_DATA_DIR/panel-logs" "$REWARDS_DATA_DIR/diagnostics"
    # Redirect the three image links without granting node write access to the app directories.
    REWARDS_DATA_DIR="$(realpath -e -- "$REWARDS_DATA_DIR")"
    if [[ ! .runtime/data -ef "$REWARDS_DATA_DIR" ]]; then
        ln -sfnT -- "$REWARDS_DATA_DIR" .runtime/data
    fi
    export DISPLAY=:99
    Xvfb "$DISPLAY" -screen 0 1280x800x24 -nolisten tcp -ac &
    xvfb_pid=$!
    # A cold Docker Desktop VM can take several seconds to create the X11 socket.
    for attempt in {1..150}; do
        kill -0 "$xvfb_pid" 2>/dev/null || { echo "无法启动容器图形会话" >&2; exit 1; }
        [[ -S /tmp/.X11-unix/X99 ]] && break
        sleep .1
    done
    [[ -S /tmp/.X11-unix/X99 ]] || { echo "等待容器图形会话启动超时" >&2; exit 1; }
else
    if [[ ! -f app/dist/index.js || ! -d browser ]]; then
        echo "首次使用请先运行 bash install-linux.sh --with-deps" >&2
        exit 1
    fi
    echo '运行后可在另一个终端读取 data/.api-token，按 README 的地址打开面板。'
fi
exec python3 -u panel/server.py
