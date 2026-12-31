#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

has_deps() {
    "$1" -c 'import sys, numpy, PIL; raise SystemExit(0 if sys.version_info.major >= 3 else 1)' >/dev/null 2>&1
}

is_py3() {
    "$1" -c 'import sys; raise SystemExit(0 if sys.version_info.major >= 3 else 1)' >/dev/null 2>&1
}

CANDIDATES=()
[[ -n "${PYTHON:-}" ]] && CANDIDATES+=("$PYTHON")
[[ -n "${VIRTUAL_ENV:-}" ]] && CANDIDATES+=("$VIRTUAL_ENV/bin/python")
[[ -n "${CONDA_PREFIX:-}" ]] && CANDIDATES+=("$CONDA_PREFIX/bin/python")
CANDIDATES+=(
    "$SCRIPT_DIR/.venv/bin/python"
    "$SCRIPT_DIR/venv/bin/python"
)
if command -v python3 >/dev/null 2>&1; then
    CANDIDATES+=("$(command -v python3)")
fi
if command -v python >/dev/null 2>&1; then
    CANDIDATES+=("$(command -v python)")
fi
CANDIDATES+=(
    "$HOME/anaconda3/bin/python"
    "$HOME/miniconda3/bin/python"
    "$HOME/miniforge3/bin/python"
    "$HOME/mambaforge/bin/python"
    "/opt/anaconda/bin/python"
    "/opt/miniconda3/bin/python"
)

PYTHON_BIN=""
FALLBACK_PY=""

for cand in "${CANDIDATES[@]}"; do
    [[ -n "$cand" && -x "$cand" ]] || continue
    if has_deps "$cand"; then
        PYTHON_BIN="$cand"
        break
    fi
    if [[ -z "$FALLBACK_PY" ]] && is_py3 "$cand"; then
        FALLBACK_PY="$cand"
    fi
done

if [[ -z "$PYTHON_BIN" ]]; then
    if [[ -n "$FALLBACK_PY" ]]; then
        echo "[错误] 检测到 Python 3 ($FALLBACK_PY)，但缺少依赖 numpy 或 Pillow。" >&2
        echo "请先安装依赖或激活包含 numpy / pillow 的环境，例如：" >&2
        echo "  $FALLBACK_PY -m pip install numpy pillow" >&2
    else
        echo "[错误] 未检测到 Python 3，请先安装 Python 3（含 numpy、pillow）。" >&2
    fi
    exit 1
fi

if [[ -d "$SCRIPT_DIR/ccd_sdk" ]]; then
    export LD_LIBRARY_PATH="$SCRIPT_DIR/ccd_sdk${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi

exec "$PYTHON_BIN" "$SCRIPT_DIR/start-server.py" "$@"
