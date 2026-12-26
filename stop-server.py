#!/usr/bin/env python3
"""
光学仿真实验室 · 本地静态服务器关闭脚本

start-server.py 启动时会在仓库根目录写入 `.server.<端口>.json` 状态文件。
本脚本读取这些文件，核验对应进程确实是 start-server.py，再结束进程并清理状态文件。
默认关闭本目录下所有由 start-server.py 启动的实例；可用 --port 只关闭指定端口。
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
STATE_GLOB = ".server.*.json"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="关闭光学仿真实验室本地 HTTP 服务器")
    parser.add_argument(
        "-p",
        "--port",
        type=int,
        default=None,
        help="只关闭指定端口的服务器（默认关闭本目录下所有已启动的服务器）",
    )
    return parser.parse_args()


def is_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if os.name == "nt":
        try:
            result = subprocess.run(
                ["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=5,
            )
            return f'"{pid}"' in (result.stdout or "")
        except (OSError, subprocess.SubprocessError):
            return True
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return True


def looks_like_server_process(pid: int) -> bool:
    """确认 PID 仍指向 start-server.py，避免 PID 复用后误杀其他进程。"""
    if os.name == "nt":
        ps = (
            "$p = Get-CimInstance Win32_Process -Filter "
            f"'ProcessId={pid}'; "
            "if ($p -and $p.CommandLine) { Write-Output $p.CommandLine }"
        )
        try:
            result = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=10,
            )
        except (OSError, subprocess.SubprocessError):
            return True
        return "start-server.py" in (result.stdout or "")

    proc = Path(f"/proc/{pid}/cmdline")
    if proc.exists():
        try:
            return b"start-server.py" in proc.read_bytes()
        except OSError:
            pass
    try:
        result = subprocess.run(
            ["ps", "-p", str(pid), "-o", "args="],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=5,
        )
        return "start-server.py" in (result.stdout or "")
    except (OSError, subprocess.SubprocessError):
        return True


def terminate(pid: int) -> bool:
    if os.name == "nt":
        try:
            result = subprocess.run(
                ["taskkill", "/PID", str(pid), "/T", "/F"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=10,
            )
        except (OSError, subprocess.SubprocessError):
            return False
        return result.returncode == 0 and not is_alive(pid)

    try:
        os.kill(pid, signal.SIGTERM)
    except OSError:
        return False
    for _ in range(20):
        if not is_alive(pid):
            return True
        time.sleep(0.1)
    try:
        os.kill(pid, signal.SIGKILL)
    except OSError:
        pass
    time.sleep(0.2)
    return not is_alive(pid)


def request_graceful_stop(pid: int, stop_file: Path, timeout: float = 4.0) -> bool:
    """写入 .server.<端口>.stop，让 start-server.py 的守候线程自行关闭。"""
    try:
        stop_file.write_text("", encoding="utf-8")
    except OSError:
        return False
    deadline = time.time() + timeout
    while time.time() < deadline:
        if not is_alive(pid):
            return True
        time.sleep(0.1)
    return not is_alive(pid)


def main() -> int:
    args = parse_args()
    state_files = sorted(ROOT_DIR.glob(STATE_GLOB))
    if not state_files:
        print("未发现正在运行的服务器（没有 .server.*.json 状态文件）。")
        return 0

    matched = 0
    stopped = 0
    failed = 0

    for state_file in state_files:
        try:
            data = json.loads(state_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            print(f"[清理] 无法读取状态文件 {state_file.name}: {exc}")
            state_file.unlink(missing_ok=True)
            continue

        try:
            port = int(data.get("port"))
            pid = int(data.get("pid"))
        except (TypeError, ValueError):
            print(f"[清理] 状态文件格式错误: {state_file.name}")
            state_file.unlink(missing_ok=True)
            continue

        if args.port is not None and port != args.port:
            continue
        matched += 1

        stop_file = state_file.with_suffix(".stop")

        if not is_alive(pid):
            print(f"[清理] 端口 {port} 的服务器进程 PID {pid} 已不存在。")
            state_file.unlink(missing_ok=True)
            stop_file.unlink(missing_ok=True)
            continue

        if not looks_like_server_process(pid):
            print(f"[跳过] PID {pid} 不是 start-server.py 进程（可能已复用），删除陈旧状态文件。")
            state_file.unlink(missing_ok=True)
            stop_file.unlink(missing_ok=True)
            continue

        if request_graceful_stop(pid, stop_file):
            stopped += 1
            print(f"[已停止] PID {pid} · 端口 {port} · {data.get('url', '')}")
            state_file.unlink(missing_ok=True)
            stop_file.unlink(missing_ok=True)
        else:
            stop_file.unlink(missing_ok=True)
            if terminate(pid):
                stopped += 1
                print(f"[已停止] PID {pid} · 端口 {port} · {data.get('url', '')}")
                state_file.unlink(missing_ok=True)
            else:
                failed += 1
                print(f"[失败] 无法停止 PID {pid}（端口 {port}），请手动结束该进程。")

    if matched == 0:
        if args.port is not None:
            print(f"没有发现端口 {args.port} 的服务器实例。")
        else:
            print("没有匹配的服务器实例。")
    else:
        print(f"处理完成：停止 {stopped} 个服务器。")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
