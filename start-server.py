#!/usr/bin/env python3
"""
四波剪切波前复原仿真与实采平台 · 本地服务器
- 静态 ES Module 服务（自动修正 .js/.mjs MIME + 禁缓存）
- 本地 CCD 实时采集 API (/api/ccd/*)：连接 ToupCam IUA5000KMA、调曝光、实时预览、拍照存档 TIFF、历史图回看与 8/16 位 TIFF 解码
"""
from __future__ import annotations

import argparse
import base64
import functools
import http.server
import json
import socket
import sys
import threading
import time
import urllib.parse
import webbrowser
from pathlib import Path

from ccd_service import CCD, decode_image_bytes, frame_to_grid128, inspect_frame, render_preview_png

ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_HOST = "0.0.0.0"
DEFAULT_PORT = 8000


class OpticsLabRequestHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".wasm": "application/wasm",
    }

    def log_message(self, format: str, *args) -> None:
        # 屏蔽高频实时预览轮询日志，保持终端整洁
        if args and "/api/ccd/preview.png" in str(args[0]):
            return
        super().log_message(format, *args)

    def handle_one_request(self) -> None:
        try:
            super().handle_one_request()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def _send_json(self, obj: dict, code: int = 200) -> None:
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _read_body(self) -> bytes:
        length = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(length) if length > 0 else b""

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/ccd/status":
            self._send_json(CCD.status())
            return
        if parsed.path == "/api/ccd/history":
            self._send_json({"ok": True, "items": CCD.list_history()})
            return
        if parsed.path == "/api/ccd/preview.png":
            png = CCD.get_preview_png()
            if png is None:
                self.send_error(404, "No live frame")
                return
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(png)))
            self.end_headers()
            self.wfile.write(png)
            return
        super().do_GET()

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        try:
            if parsed.path == "/api/ccd/connect":
                self._send_json(CCD.connect())
                return
            if parsed.path == "/api/ccd/disconnect":
                self._send_json(CCD.disconnect())
                return
            if parsed.path == "/api/ccd/exposure":
                payload = json.loads(self._read_body().decode("utf-8") or "{}")
                self._send_json(CCD.set_exposure(payload))
                return
            if parsed.path == "/api/ccd/capture":
                payload = json.loads(self._read_body().decode("utf-8") or "{}")
                res = CCD.capture(
                    save=bool(payload.get("save", True)),
                    role=str(payload.get("role", "干涉图")),
                    system_id=str(payload.get("systemId", "")),
                )
                self._send_json(res, 200 if res.get("ok") else 400)
                return
            if parsed.path == "/api/ccd/load":
                payload = json.loads(self._read_body().decode("utf-8") or "{}")
                res = CCD.load_history_file(str(payload.get("path", "")))
                self._send_json(res, 200 if res.get("ok") else 400)
                return
            if parsed.path == "/api/ccd/decode":
                raw = self._read_body()
                if not raw:
                    self._send_json({"ok": False, "error": "未收到图像数据"}, 400)
                    return
                arr, bits = decode_image_bytes(raw)
                stats = inspect_frame(arr, bits)
                grid = frame_to_grid128(arr, bits, 128)
                preview = base64.b64encode(render_preview_png(arr, bits)).decode("ascii")
                self._send_json({"ok": True, "stats": stats, "grid128": grid, "preview_b64": preview})
                return
            self.send_error(404, "Unknown API endpoint")
        except Exception as exc:
            self._send_json({"ok": False, "error": str(exc)}, 500)


class ReusableThreadingHTTPServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def find_available_port(host: str, start_port: int, max_tries: int = 20) -> int:
    for offset in range(max_tries):
        port = start_port + offset
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind((host, port))
                return port
            except OSError:
                continue
    raise OSError(f"端口 {start_port}..{start_port + max_tries - 1} 均已被占用")


def get_lan_ip() -> str | None:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("8.8.8.8", 80))
            ip = sock.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
    except OSError:
        pass
    try:
        ip = socket.gethostbyname(socket.gethostname())
        if ip and not ip.startswith("127."):
            return ip
    except OSError:
        pass
    return None


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="启动四波剪切波前复原与 CCD 采集本地服务器")
    parser.add_argument("-p", "--port", type=int, default=DEFAULT_PORT, help=f"监听端口（默认 {DEFAULT_PORT}）")
    parser.add_argument("--host", default=DEFAULT_HOST, help=f"绑定地址（默认 {DEFAULT_HOST}）")
    parser.add_argument("--no-browser", action="store_true", help="启动后不自动打开浏览器")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    try:
        port = find_available_port(args.host, args.port)
    except OSError as exc:
        print(f"[错误] {exc}", file=sys.stderr)
        return 1

    handler = functools.partial(OpticsLabRequestHandler, directory=str(ROOT_DIR))
    server = ReusableThreadingHTTPServer((args.host, port), handler)
    is_wildcard = args.host in ("0.0.0.0", "::", "")
    local_url = f"http://127.0.0.1:{port}/" if is_wildcard else f"http://{args.host}:{port}/"
    lan_ip = get_lan_ip() if is_wildcard else None

    print("=" * 56)
    print("  四波剪切波前复原 & CCD 采集平台 · 服务已启动")
    print(f"  工作目录   : {ROOT_DIR}")
    print(f"  本机访问   : {local_url}")
    if lan_ip:
        print(f"  局域网访问 : http://{lan_ip}:{port}/")
    print("  停止服务   : 按 Ctrl + C")
    print("=" * 56)

    if not args.no_browser:
        def _open() -> None:
            time.sleep(0.4)
            webbrowser.open(local_url)
        threading.Thread(target=_open, daemon=True).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n正在关闭服务器...")
    finally:
        CCD.disconnect()
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
