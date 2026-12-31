"""
ToupCam IUA5000KMA 本地 CCD 采集、诊断、TIFF 归档与解码服务。
供 start-server.py 的 /api/ccd/* 接口调用；未接物理相机时安全降级，不影响仿真功能。
"""
from __future__ import annotations

import base64
import ctypes
import io
import json
import os
import queue
import sys
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageOps

ROOT_DIR = Path(__file__).resolve().parent
SDK_DIR = ROOT_DIR / "ccd_sdk"
CAPTURES_DIR = ROOT_DIR / "captures"
DATA_DIR = ROOT_DIR / "data"
CAPTURES_DIR.mkdir(parents=True, exist_ok=True)

# 确保能找到 ccd_sdk/toupcam.py 与 toupcam.dll
if SDK_DIR.is_dir():
    if str(SDK_DIR) not in sys.path:
        sys.path.insert(0, str(SDK_DIR))
    if hasattr(os, "add_dll_directory"):
        try:
            os.add_dll_directory(str(SDK_DIR))
        except OSError:
            pass

try:
    import toupcam as sdk  # type: ignore
    SDK_AVAILABLE = True
    SDK_IMPORT_ERROR = ""
except Exception as exc:  # pragma: no cover
    sdk = None
    SDK_AVAILABLE = False
    SDK_IMPORT_ERROR = str(exc)


def inspect_frame(a: np.ndarray, bits: int = 8) -> dict[str, Any]:
    h, w = a.shape
    ceiling = (1 << bits) - 1
    cols = a.sum(axis=0, dtype=np.float64)
    rows = a.sum(axis=1, dtype=np.float64)
    total = float(cols.sum())
    if total > 0:
        cx = float(cols @ np.arange(w) / total)
        cy = float(rows @ np.arange(h) / total)
    else:
        cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    clip_mask = a >= ceiling
    return {
        "width": int(w),
        "height": int(h),
        "bits": int(bits),
        "peak": int(a.max()),
        "minimum": int(a.min()),
        "mean": round(float(a.mean()), 2),
        "full_scale": int(ceiling),
        "saturated": int(np.count_nonzero(clip_mask)),
        "clip_pct": round(100.0 * float(clip_mask.mean()), 3),
        "centroid_px": [round(cx, 1), round(cy, 1)],
    }


def frame_to_grid128(a: np.ndarray, bits: int = 8, size: int = 128) -> list[float]:
    """以光斑质心为中心裁出正方形区域并缩放为 128×128 归一化浮点数组 [0, 1]。"""
    h, w = a.shape
    info = inspect_frame(a, bits)
    cx, cy = info["centroid_px"]
    # 若为 2448×2048 相机原图，取中心 1472×1472（匹配 ccd_three_maps.py 视场），否则取最短边
    span = min(h, w, 1472) if min(h, w) >= 1472 else min(h, w)
    half = span // 2
    x0 = max(0, min(w - span, int(round(cx)) - half))
    y0 = max(0, min(h - span, int(round(cy)) - half))
    crop = a[y0:y0 + span, x0:x0 + span].astype(np.float32)
    mn, mx = float(crop.min()), float(crop.max())
    if mx > mn:
        crop = (crop - mn) / (mx - mn)
    else:
        crop = np.zeros_like(crop)
    pil = Image.fromarray((crop * 255.0).astype(np.uint8), mode="L")
    pil = pil.resize((size, size), Image.Resampling.BILINEAR)
    arr = np.asarray(pil, dtype=np.float32) / 255.0
    return [round(float(v), 4) for v in arr.ravel()]


def render_preview_png(a: np.ndarray, bits: int = 8, highlight_clip: bool = True, max_side: int = 420) -> bytes:
    """生成带自动对比度、过曝标红与质心十字的灰度预览 PNG。"""
    h, w = a.shape
    info = inspect_frame(a, bits)
    arr8 = (a >> (bits - 8)).astype(np.uint8) if bits > 8 else a.astype(np.uint8)
    raw = Image.fromarray(arr8, mode="L")
    pic = ImageOps.autocontrast(raw)
    pic.thumbnail((max_side, max_side), Image.Resampling.BILINEAR)
    sx, sy = pic.width / w, pic.height / h
    pic = pic.convert("RGB")
    if highlight_clip:
        ceiling = (1 << bits) - 1
        clipped = Image.fromarray((a >= ceiling).astype(np.uint8) * 255, mode="L")
        mask = clipped.resize(pic.size, Image.Resampling.BOX)
        pic.paste((255, 37, 77), (0, 0, pic.width, pic.height), mask)
    draw = ImageDraw.Draw(pic)
    cx, cy = info["centroid_px"]
    for x, y, color in [((w - 1) / 2, (h - 1) / 2, "#00fbff"), (cx, cy, "#ffc658")]:
        px, py = x * sx, y * sy
        draw.line((px - 8, py, px + 8, py), fill=color, width=1)
        draw.line((px, py - 8, px, py + 8), fill=color, width=1)
    buf = io.BytesIO()
    pic.save(buf, format="PNG")
    return buf.getvalue()


def decode_image_bytes(raw_bytes: bytes) -> tuple[np.ndarray, int]:
    """解码 8/16 位 TIFF、PNG、JPG、BMP 为 2D 灰度数组及有效位深。"""
    with Image.open(io.BytesIO(raw_bytes)) as im:
        if im.mode in ("I;16", "I;16L", "I;16B", "I"):
            arr = np.asarray(im)
            if arr.dtype != np.uint16:
                arr = np.clip(arr, 0, 65535).astype(np.uint16)
            peak = int(arr.max()) if arr.size else 0
            bits = 12 if peak <= 4095 else 16
            return arr, bits
        gray = im.convert("L")
        return np.asarray(gray, dtype=np.uint8), 8


class CcdManager:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._settings: queue.SimpleQueue[Any] = queue.SimpleQueue()
        self._worker: threading.Thread | None = None

        self._connected = False
        self._model = "IUA5000KMA"
        self._error = ""
        self._exp_us = 10000
        self._auto_exp = False
        self._exp_min_us = 100
        self._exp_max_us = 2000000
        self._gain_pct = 100
        self._latest_frame: np.ndarray | None = None
        self._latest_meta: dict[str, Any] | None = None

    def status(self) -> dict[str, Any]:
        with self._lock:
            return {
                "sdk_available": SDK_AVAILABLE,
                "sdk_error": SDK_IMPORT_ERROR,
                "connected": self._connected,
                "streaming": self._connected and self._latest_frame is not None,
                "model": self._model,
                "error": self._error,
                "exposure_ms": round(self._exp_us / 1000.0, 3),
                "auto_exp": self._auto_exp,
                "min_ms": round(self._exp_min_us / 1000.0, 3),
                "max_ms": round(self._exp_max_us / 1000.0, 3),
                "gain_percent": self._gain_pct,
                "stats": self._latest_meta,
            }

    def connect(self) -> dict[str, Any]:
        if not SDK_AVAILABLE:
            return {"ok": False, "error": f"未加载 ToupCam SDK：{SDK_IMPORT_ERROR}"}
        with self._lock:
            if self._worker and self._worker.is_alive():
                return {"ok": True, "status": self.status()}
            self._stop.clear()
            self._error = ""
            self._connected = False
            self._latest_frame = None
            self._latest_meta = None
            while not self._settings.empty():
                self._settings.get_nowait()
            self._worker = threading.Thread(target=self._stream_loop, name="toupcam-stream", daemon=True)
            self._worker.start()

        # 等待最多 2.5 秒确认相机握手结果
        deadline = time.monotonic() + 2.5
        while time.monotonic() < deadline:
            st = self.status()
            if st["connected"]:
                return {"ok": True, "status": st}
            if st["error"]:
                return {"ok": False, "error": st["error"], "status": st}
            time.sleep(0.08)
        st = self.status()
        return {"ok": st["connected"], "error": st["error"] or "连接超时，请检查 USB 与相机占用。", "status": st}

    def disconnect(self) -> dict[str, Any]:
        self._stop.set()
        worker = self._worker
        if worker and worker.is_alive():
            worker.join(timeout=2.0)
        with self._lock:
            self._connected = False
            self._worker = None
        return {"ok": True, "status": self.status()}

    def set_exposure(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            if not self._connected:
                return {"ok": False, "error": "相机未连接"}
            cur_us = self._exp_us
            lo, hi = self._exp_min_us, self._exp_max_us
        if payload.get("minimum"):
            self._settings.put(("minimum", None))
            return {"ok": True}
        if payload.get("auto") is True:
            self._settings.put(("auto", True))
            return {"ok": True}
        if "factor" in payload:
            val = max(lo, min(hi, round(cur_us * float(payload["factor"]))))
            self._settings.put(("manual", val))
            return {"ok": True, "exposure_ms": round(val / 1000.0, 3)}
        if "ms" in payload:
            val = max(lo, min(hi, round(float(payload["ms"]) * 1000.0)))
            self._settings.put(("manual", val))
            return {"ok": True, "exposure_ms": round(val / 1000.0, 3)}
        return {"ok": False, "error": "缺少曝光参数"}

    def get_preview_png(self) -> bytes | None:
        with self._lock:
            if self._latest_frame is None or self._latest_meta is None:
                return None
            frame = self._latest_frame.copy()
            bits = int(self._latest_meta.get("bits", 8))
        return render_preview_png(frame, bits)

    def capture(self, save: bool = True, role: str = "干涉图", system_id: str = "") -> dict[str, Any]:
        with self._lock:
            if self._latest_frame is None or self._latest_meta is None:
                return {"ok": False, "error": "尚未收到相机画面，请先连接 IUA5000KMA。"}
            frame = self._latest_frame.copy()
            meta = dict(self._latest_meta)
        bits = int(meta.get("bits", 8))
        now = datetime.now().astimezone()
        filename = now.strftime("CCD_%H%M%S_%f")[:-3] + ".tif"
        saved_path = ""
        if save:
            day_dir = CAPTURES_DIR / now.strftime("%Y-%m-%d")
            day_dir.mkdir(parents=True, exist_ok=True)
            tif_path = day_dir / filename
            Image.fromarray(frame).save(tif_path, format="TIFF")
            meta_out = {**meta, "role": role, "system_id": system_id, "saved_at": now.isoformat()}
            tif_path.with_suffix(".json").write_text(json.dumps(meta_out, ensure_ascii=False, indent=2), encoding="utf-8")
            saved_path = str(tif_path)

        grid = frame_to_grid128(frame, bits, 128)
        preview = base64.b64encode(render_preview_png(frame, bits)).decode("ascii")
        return {
            "ok": True,
            "filename": filename,
            "saved_path": saved_path,
            "role": role,
            "stats": meta,
            "grid128": grid,
            "preview_b64": preview,
        }

    def list_history(self, limit: int = 40) -> list[dict[str, Any]]:
        items: list[tuple[float, Path, str]] = []
        scan_dirs = (("captures", CAPTURES_DIR), ("data", DATA_DIR))
        exts = (".tif", ".tiff", ".png", ".bmp", ".jpg", ".jpeg")
        for source_name, folder in scan_dirs:
            if not folder.is_dir():
                continue
            for p in folder.rglob("*"):
                if not p.is_file() or p.suffix.lower() not in exts:
                    continue
                try:
                    items.append((p.stat().st_mtime, p, source_name))
                except OSError:
                    continue
        items.sort(key=lambda t: t[0], reverse=True)
        out = []
        for mtime, p, src in items[:limit]:
            out.append({
                "name": p.name,
                "source": src,
                "path": str(p),
                "time": datetime.fromtimestamp(mtime).strftime("%m-%d %H:%M:%S"),
            })
        return out

    def load_history_file(self, path_str: str) -> dict[str, Any]:
        p = Path(path_str).resolve()
        root_resolved = ROOT_DIR.resolve()
        if not str(p).startswith(str(root_resolved)):
            return {"ok": False, "error": f"仅允许读取 {ROOT_DIR} 内的图像文件"}
        if not p.is_file():
            return {"ok": False, "error": "文件不存在"}
        arr, bits = decode_image_bytes(p.read_bytes())
        stats = inspect_frame(arr, bits)
        grid = frame_to_grid128(arr, bits, 128)
        preview = base64.b64encode(render_preview_png(arr, bits)).decode("ascii")
        return {
            "ok": True,
            "filename": p.name,
            "stats": stats,
            "grid128": grid,
            "preview_b64": preview,
        }

    def _stream_loop(self) -> None:  # pragma: no cover (hardware thread)
        cam = None
        ready = threading.Event()
        failed = threading.Event()

        def notify(event, _ctx):
            if event in (sdk.TOUPCAM_EVENT_ERROR, sdk.TOUPCAM_EVENT_DISCONNECTED):
                failed.set()
            if event == sdk.TOUPCAM_EVENT_IMAGE or failed.is_set():
                ready.set()

        try:
            all_cams = sdk.Toupcam.EnumV2()
            cams = [c for c in all_cams if "IUA5000KMA" in c.displayname] or list(all_cams)
            if not cams:
                raise RuntimeError("未检测到 ToupCam 相机（IUA5000KMA），请检查 USB 连接并关闭其他采集软件。")
            target = cams[0]
            cam = sdk.Toupcam.Open(target.id)
            if not cam:
                raise RuntimeError("相机打开失败，可能已被其他软件占用。")
            cam.put_Option(sdk.TOUPCAM_OPTION_RAW, 1)
            w, h = cam.get_Size()
            _, bits = cam.get_RawFormat()
            dtype = np.uint16 if cam.get_Option(sdk.TOUPCAM_OPTION_BITDEPTH) else np.uint8
            if dtype == np.uint8:
                bits = 8
            buf = ctypes.create_string_buffer(w * h * np.dtype(dtype).itemsize)
            low, high, _ = cam.get_ExpTimeRange()
            with self._lock:
                self._connected = True
                self._model = target.displayname
                self._exp_min_us = int(low)
                self._exp_max_us = int(high)
                self._exp_us = int(cam.get_ExpoTime())
                self._auto_exp = bool(cam.get_AutoExpoEnable())
                self._gain_pct = int(cam.get_ExpoAGain())
            cam.StartPullModeWithCallback(notify, None)
            while not self._stop.is_set():
                while not self._settings.empty():
                    cmd, val = self._settings.get_nowait()
                    try:
                        if cmd == "minimum":
                            cam.put_AutoExpoEnable(0)
                            cam.put_ExpoTime(low)
                            cam.put_ExpoAGain(cam.get_ExpoAGainRange()[0])
                        elif cmd == "auto":
                            cam.put_AutoExpoEnable(1)
                        elif cmd == "manual":
                            cam.put_AutoExpoEnable(0)
                            cam.put_ExpoTime(int(val))
                    except Exception as exc:
                        with self._lock:
                            self._error = f"曝光设置失败: {exc}"
                if not ready.wait(0.1):
                    continue
                ready.clear()
                if failed.is_set():
                    raise RuntimeError("相机已断开或报告传输错误。")
                info = sdk.ToupcamFrameInfoV3()
                cam.PullImageV3(buf, 0, 0, -1, info)
                if (info.width, info.height) != (w, h):
                    continue
                pixels = np.frombuffer(buf, dtype=dtype).reshape(h, w).copy()
                meta = inspect_frame(pixels, bits)
                meta["exposure_us"] = int(info.expotime or cam.get_ExpoTime())
                meta["gain_percent"] = int(info.expogain or cam.get_ExpoAGain())
                meta["frame_seq"] = int(info.seq)
                with self._lock:
                    self._latest_frame = pixels
                    self._latest_meta = meta
                    self._exp_us = meta["exposure_us"]
                    self._auto_exp = bool(cam.get_AutoExpoEnable())
                    self._gain_pct = meta["gain_percent"]
        except Exception as exc:
            with self._lock:
                self._error = str(exc)
        finally:
            if cam:
                try:
                    cam.Close()
                except Exception:
                    pass
            with self._lock:
                self._connected = False


CCD = CcdManager()
