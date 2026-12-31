/**
 * 四波剪切波前重建 2D 高清视图渲染器（对标 `wavefront_page.py` + `ccd_three_maps.py`）
 * - 自动紧密裁切至有效重叠波前区，使波前铺满 ~84% 画面，清晰辨识细节
 * - 512×512 高清画布 + RdBu_r 对称发散色标 + 清晰 HTML 数值标栏（不把小字压糊进低清像素）
 * - 支持点击任意画布弹出 520×520 高清放大检视窗（含坐标轴、色标刻度与水平/竖直剖面线）
 */

import { ZERNIKE_35_MODES, evalZernikeMode } from './engine.js';

const RDBU_STOPS = [
    [0.00,   5,  48,  97],
    [0.15,  33, 102, 172],
    [0.32, 103, 169, 207],
    [0.50, 247, 247, 247],
    [0.68, 239, 138,  98],
    [0.85, 178,  24,  43],
    [1.00, 103,   0,  31]
];

export function rdBuR(t) {
    const x = Math.max(0, Math.min(1, t));
    for (let i = 0; i < RDBU_STOPS.length - 1; i++) {
        const a = RDBU_STOPS[i], b = RDBU_STOPS[i + 1];
        if (x <= b[0]) {
            const u = (x - a[0]) / (b[0] - a[0]);
            return [
                Math.round(a[1] + (b[1] - a[1]) * u),
                Math.round(a[2] + (b[2] - a[2]) * u),
                Math.round(a[3] + (b[3] - a[3]) * u)
            ];
        }
    }
    return [103, 0, 31];
}

export class QwlsiRecoveryCanvas2D {
    constructor(root, size = 128) {
        this.size = size;
        this.slots = [0, 1, 2, 3].map(i => ({
            canvas: root.querySelector(`#qr-slot-${i}`),
            titleEl: root.querySelector(`#qr-title-${i}`),
            spanEl: root.querySelector(`#qr-span-${i}`),
            footEl: root.querySelector(`#qr-foot-${i}`)
        }));
        this.panes = [
            { title: 'X 差分相位', color: '#5eead4', canvas: this.slots[0].canvas },
            { title: 'Y 差分相位', color: '#38bdf8', canvas: this.slots[1].canvas },
            { title: '35项恢复波前', color: '#fbbf24', canvas: this.slots[2].canvas },
            { title: '理想波前', color: '#a78bfa', canvas: this.slots[3].canvas }
        ];
        this._imgBuf = this.slots[0].canvas
            ? this.slots[0].canvas.getContext('2d').createImageData(size, size)
            : null;
        this._off = document.createElement('canvas');
        this._off.width = size;
        this._off.height = size;
        this.lastConfigs = [];
        this.lastEngine = null;
        this.lastResult = null;
    }

    buildConfigs(engine, result, viewMode = 'standard') {
        const waveScale = Math.max(
            5,
            result.stats.rec.maxAbs,
            result.stats.ideal.maxAbs,
            result.stats.diff.maxAbs
        );
        const phaseLimit = Math.max(1.5, result.stats.dx.maxAbs, result.stats.dy.maxAbs);
        const all = {
            standard: [
                { kind: 'phase', mapKey: 'dx', title: '01 · X 水平差分相位', arr: engine.dxPhaseRad, stats: result.stats.dx, unit: 'rad', limit: phaseLimit },
                { kind: 'phase', mapKey: 'dy', title: '02 · Y 竖直差分相位', arr: engine.dyPhaseRad, stats: result.stats.dy, unit: 'rad', limit: phaseLimit },
                { kind: 'wave',  mapKey: 'rec', title: '03 · 35 项恢复波前',  arr: engine.recWaveNm,   stats: result.stats.rec, unit: 'nm', limit: waveScale },
                { kind: 'wave',  mapKey: 'ideal', title: `04 · 理想 · ${result.targetLabel}`, arr: engine.idealWaveNm, stats: result.stats.ideal, unit: 'nm', limit: waveScale }
            ],
            compare: [
                { kind: 'wave',  mapKey: 'ideal', title: `04 · 理想 · ${result.targetLabel}`, arr: engine.idealWaveNm, stats: result.stats.ideal, unit: 'nm', limit: waveScale },
                { kind: 'wave',  mapKey: 'rec', title: '03 · 35 项恢复波前',  arr: engine.recWaveNm,   stats: result.stats.rec,  unit: 'nm', limit: waveScale },
                { kind: 'wave',  mapKey: 'diff', title: '05 · 差值 (恢复−理想)', arr: engine.diffWaveNm,  stats: result.stats.diff, unit: 'nm', limit: waveScale },
                { kind: 'spec',  mapKey: 'spec', title: '2D FFT 双向侧带' }
            ],
            capture: [
                { kind: 'interf', mapKey: 'interf', title: result.fromUpload ? '实拍干涉图' : '仿真四波干涉图' },
                { kind: 'spec',   mapKey: 'spec', title: '2D FFT 双向侧带' },
                { kind: 'phase',  mapKey: 'dx', title: '01 · X 水平差分相位', arr: engine.dxPhaseRad, stats: result.stats.dx, unit: 'rad', limit: phaseLimit },
                { kind: 'wave',   mapKey: 'rec', title: '03 · 35 项恢复波前',  arr: engine.recWaveNm,  stats: result.stats.rec, unit: 'nm', limit: waveScale }
            ]
        };
        return all[viewMode] || all.standard;
    }

    draw(engine, result, viewMode = 'standard') {
        const active = this.buildConfigs(engine, result, viewMode);
        this.lastConfigs = active;
        this.lastEngine = engine;
        this.lastResult = result;
        const crop = result.cropBox || { x0: 0, y0: 0, span: this.size, halfMm: result.viewHalfMm };

        active.forEach((cfg, i) => {
            const slot = this.slots[i];
            if (!slot?.canvas) return;
            this.panes[i].title = cfg.title;
            if (slot.titleEl) slot.titleEl.textContent = cfg.title;

            if (cfg.kind === 'phase' || cfg.kind === 'wave') {
                const isNm = cfg.unit === 'nm';
                if (slot.spanEl) {
                    slot.spanEl.textContent = isNm
                        ? `RMS ${cfg.stats.rms.toFixed(1)} nm`
                        : `RMS ${cfg.stats.rms.toFixed(2)} rad`;
                }
                if (slot.footEl) {
                    slot.footEl.textContent = isNm
                        ? `PV ${cfg.stats.pv.toFixed(1)} nm · 量程 ±${cfg.limit.toFixed(0)} · ±${crop.halfMm.toFixed(2)} mm`
                        : `PV ${cfg.stats.pv.toFixed(2)} rad · 量程 ±${cfg.limit.toFixed(1)} · ±${crop.halfMm.toFixed(2)} mm`;
                }
                this._renderRdBuMap(slot.canvas, cfg.arr, engine.overlapMask, cfg.limit, cfg.unit, crop, false);
            } else if (cfg.kind === 'interf') {
                if (slot.spanEl) slot.spanEl.textContent = `λ ${result.system.wavelengthNm} nm`;
                if (slot.footEl) slot.footEl.textContent = `剪切 ${result.system.sxMm.toFixed(3)}/${result.system.syMm.toFixed(3)} mm · ±${result.viewHalfMm.toFixed(2)} mm`;
                this._renderInterferogram(slot.canvas, engine.interferogram, result);
            } else if (cfg.kind === 'spec') {
                if (slot.spanEl) slot.spanEl.textContent = `r = ${result.sidebands.x.r} px`;
                if (slot.footEl) slot.footEl.textContent = `载波峰 +fx/${result.sidebands.x.cx - 64} · +fy/${result.sidebands.y.cy - 64}`;
                this._renderSpectrum(slot.canvas, engine.specMagLog, result);
            }
        });
    }

    drawZoomed(targetCanvas, slotIndex) {
        const cfg = this.lastConfigs[slotIndex];
        const engine = this.lastEngine;
        const result = this.lastResult;
        if (!targetCanvas || !cfg || !engine || !result) return null;
        const crop = result.cropBox || { x0: 0, y0: 0, span: this.size, halfMm: result.viewHalfMm };
        if (cfg.kind === 'phase' || cfg.kind === 'wave') {
            this._renderHiResRdBu(targetCanvas, cfg, engine, result, crop);
        } else if (cfg.kind === 'interf') {
            this._renderInterferogram(targetCanvas, engine.interferogram, result);
        } else if (cfg.kind === 'spec') {
            this._renderSpectrum(targetCanvas, engine.specMagLog, result);
        }
        return cfg;
    }

    /**
     * 原生高分辨率（840×840）解析渲染：
     * - 恢复/理想/差值波前：逐像素直接求值 35 项 Zernike 解析式，亚像素抗锯齿四圆重叠边界 + 等高线
     * - X/Y 差分相位：解析亚像素边界内双线性平滑插值，彻底消除低分辨率锯齿
     */
    _renderHiResRdBu(canvas, cfg, engine, result, crop) {
        const ctx = canvas.getContext('2d');
        const W = canvas.width, H = canvas.height;
        const padL = 56, padR = 96, padT = 24, padB = 58;
        const side = Math.min(W - padL - padR, H - padT - padB);
        const ox = padL + Math.floor((W - padL - padR - side) / 2);
        const oy = padT + Math.floor((H - padT - padB - side) / 2);

        ctx.fillStyle = '#152435';
        ctx.fillRect(0, 0, W, H);

        const sys = result.system;
        const radiusMm = sys.pupilDiamMm / 2;
        const hx = (sys.sxMm / 2) / radiusMm;
        const hy = (sys.syMm / 2) / radiusMm;
        const halfMm = crop.halfMm;
        const limit = cfg.limit;
        const inv2Limit = 1 / Math.max(1e-6, 2 * limit);
        const contourStep = limit / 4;

        // 准备解析波前求值器（跳过系数为 0 的高阶项加速）
        const activeZ = [];
        if (cfg.mapKey === 'rec' || cfg.mapKey === 'diff') {
            for (let m = 2; m < ZERNIKE_35_MODES.length; m++) {
                const c = result.coeffNm[m];
                if (Math.abs(c) > 1e-4) activeZ.push([c, ZERNIKE_35_MODES[m]]);
            }
        }
        const targetModeObj = result.targetInfo.mode
            ? ZERNIKE_35_MODES.find(m => m.n === result.targetInfo.mode[0] && m.m === result.targetInfo.mode[1])
            : null;
        const evalIdealRaw = (u, v) => {
            if (result.targetInfo.id === 'relay') {
                if (result.referenced) return 0;
                const xMm = u * radiusMm, yMm = v * radiusMm;
                return 0.5e6 * result.curvaturePerMm * (xMm * xMm + yMm * yMm);
            }
            if (targetModeObj && result.amplitudeNm !== 0) {
                return result.amplitudeNm * evalZernikeMode(targetModeObj, u, v);
            }
            return 0;
        };

        // 计算解析去均值偏移（保证 0 点严格与 128 网格一致）
        let recOffset = 0, idealOffset = 0;
        if (cfg.kind === 'wave') {
            const N = engine.size, half = N / 2;
            const pupilRpx = radiusMm / ((2 * result.viewHalfMm) / N);
            let rs = 0, is = 0, cnt = 0;
            for (let j = 0; j < N; j += 2) {
                const v = (half - j) / pupilRpx;
                for (let i = 0; i < N; i += 2) {
                    if (!engine.overlapMask[j * N + i]) continue;
                    const u = (i - half) / pupilRpx;
                    let wr = 0;
                    for (let k = 0; k < activeZ.length; k++) wr += activeZ[k][0] * evalZernikeMode(activeZ[k][1], u, v);
                    rs += wr;
                    is += evalIdealRaw(u, v);
                    cnt++;
                }
            }
            if (cnt > 0) { recOffset = rs / cnt; idealOffset = is / cnt; }
        }

        // 离散相位双线性安全采样器（仅在 overlapMask 内部插值）
        const N = engine.size;
        const mmPerGridPx = (2 * result.viewHalfMm) / N;
        const sampleGridBilinear = (xMm, yMm) => {
            const gx = N / 2 + xMm / mmPerGridPx;
            const gy = N / 2 - yMm / mmPerGridPx;
            const x0 = Math.max(0, Math.min(N - 2, Math.floor(gx)));
            const y0 = Math.max(0, Math.min(N - 2, Math.floor(gy)));
            const fx = gx - x0, fy = gy - y0;
            const idxs = [y0 * N + x0, y0 * N + x0 + 1, (y0 + 1) * N + x0, (y0 + 1) * N + x0 + 1];
            const ws = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
            let sum = 0, wsum = 0;
            for (let k = 0; k < 4; k++) {
                if (engine.overlapMask[idxs[k]]) {
                    sum += cfg.arr[idxs[k]] * ws[k];
                    wsum += ws[k];
                }
            }
            return wsum > 1e-6 ? sum / wsum : 0;
        };

        const img = ctx.createImageData(side, side);
        const data = img.data;
        const bgR = 21, bgG = 36, bgB = 53;
        const aaWidth = (2 * halfMm / side) / radiusMm * 1.35;

        for (let py = 0; py < side; py++) {
            const yMm = halfMm * (1 - (2 * (py + 0.5)) / side);
            const v = yMm / radiusMm;
            for (let px = 0; px < side; px++) {
                const xMm = halfMm * ((2 * (px + 0.5)) / side - 1);
                const u = xMm / radiusMm;
                // 4 移位圆瞳的精确解析带符号距离（抗锯齿过渡）
                let maxDist = Math.hypot(u, v);
                for (const su of [-hx, hx]) for (const sv of [-hy, hy]) {
                    const d = Math.hypot(u + su, v + sv);
                    if (d > maxDist) maxDist = d;
                }
                const outIdx = (py * side + px) * 4;
                if (maxDist > 1.0 + aaWidth) {
                    data[outIdx] = bgR; data[outIdx + 1] = bgG; data[outIdx + 2] = bgB; data[outIdx + 3] = 255;
                    continue;
                }
                const cov = maxDist <= 1.0 - aaWidth ? 1.0 : Math.max(0, Math.min(1, (1.0 + aaWidth - maxDist) / (2 * aaWidth)));

                let val = 0;
                if (cfg.mapKey === 'rec') {
                    for (let k = 0; k < activeZ.length; k++) val += activeZ[k][0] * evalZernikeMode(activeZ[k][1], u, v);
                    val -= recOffset;
                } else if (cfg.mapKey === 'ideal') {
                    val = evalIdealRaw(u, v) - idealOffset;
                } else if (cfg.mapKey === 'diff') {
                    let wr = 0;
                    for (let k = 0; k < activeZ.length; k++) wr += activeZ[k][0] * evalZernikeMode(activeZ[k][1], u, v);
                    val = (wr - recOffset) - (evalIdealRaw(u, v) - idealOffset);
                } else {
                    val = sampleGridBilinear(xMm, yMm);
                }

                let [r, g, b] = rdBuR((val + limit) * inv2Limit);
                // 叠加细腻等高线增强立体可读性
                if (contourStep > 1e-4 && cov > 0.85) {
                    const frac = Math.abs(val / contourStep - Math.round(val / contourStep));
                    if (frac < 0.032) {
                        r = Math.round(r * 0.78);
                        g = Math.round(g * 0.78);
                        b = Math.round(b * 0.78);
                    }
                }
                data[outIdx]     = Math.round(bgR + (r - bgR) * cov);
                data[outIdx + 1] = Math.round(bgG + (g - bgG) * cov);
                data[outIdx + 2] = Math.round(bgB + (b - bgB) * cov);
                data[outIdx + 3] = 255;
            }
        }
        ctx.putImageData(img, ox, oy);

        // 精细坐标框、刻度与中心十字
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(ox, oy, side, side);

        ctx.strokeStyle = 'rgba(255,255,255,0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(ox, oy + side / 2); ctx.lineTo(ox + side, oy + side / 2);
        ctx.moveTo(ox + side / 2, oy); ctx.lineTo(ox + side / 2, oy + side);
        ctx.stroke();

        // X / Y 毫米刻度标签
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '15px monospace';
        const ticks = [-1, -0.5, 0, 0.5, 1];
        for (const f of ticks) {
            const mmVal = f * halfMm;
            const tx = ox + side * (0.5 + 0.5 * f);
            const ty = oy + side * (0.5 - 0.5 * f);
            ctx.strokeStyle = 'rgba(255,255,255,0.45)';
            ctx.beginPath();
            ctx.moveTo(tx, oy + side); ctx.lineTo(tx, oy + side + 6);
            ctx.moveTo(ox - 6, ty); ctx.lineTo(ox, ty);
            ctx.stroke();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillText(mmVal.toFixed(1), tx, oy + side + 9);
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            ctx.fillText(mmVal.toFixed(1), ox - 10, ty);
        }
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 15px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`CCD X / Y (mm) · 单位: ${cfg.unit}`, ox + side / 2, H - 14);

        // 右侧高清 5 刻度 RdBu_r 色标条
        const bw = 18, bx = ox + side + 18, by = oy, bh = side;
        for (let py = 0; py < bh; py++) {
            const [r, g, b] = rdBuR(1 - py / bh);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(bx, by + py, bw, 2);
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.strokeRect(bx, by, bw, bh);

        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 15px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const fmt = v => cfg.unit === 'nm' ? `${v >= 0 ? '+' : ''}${v.toFixed(0)}` : `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;
        for (const f of [1, 0.5, 0, -0.5, -1]) {
            const ly = by + bh * (0.5 - 0.5 * f);
            ctx.fillText(f === 0 ? '0' : fmt(f * limit), bx + bw + 7, ly);
        }
    }

    _blitCropped(canvas, pixelFn, crop, padRight = 32, padBottom = 0) {
        if (!canvas || !this._imgBuf) return;
        const N = this.size;
        const data = this._imgBuf.data;
        for (let i = 0; i < N * N; i++) {
            const [r, g, b] = pixelFn(i);
            const o = i * 4;
            data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
        }
        this._off.getContext('2d').putImageData(this._imgBuf, 0, 0);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#152435';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const drawW = canvas.width - padRight;
        const drawH = canvas.height - padBottom;
        const side = Math.min(drawW, drawH);
        const ox = Math.floor((drawW - side) / 2);
        const oy = Math.floor((drawH - side) / 2);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(this._off, crop.x0, crop.y0, crop.span, crop.span, ox, oy, side, side);
        return { ox, oy, side };
    }

    _renderRdBuMap(canvas, arr, mask, limit, unit, crop, detailed = false) {
        const inv = 1 / Math.max(1e-6, 2 * limit);
        const padR = detailed ? 68 : 34;
        const padB = detailed ? 28 : 0;
        const box = this._blitCropped(canvas, i => {
            if (!mask[i]) return [21, 36, 53];
            return rdBuR((arr[i] + limit) * inv);
        }, crop, padR, padB);
        if (!box) return;

        const ctx = canvas.getContext('2d');
        const w = canvas.width, h = canvas.height;

        // 清晰中心十字参考细线
        ctx.strokeStyle = 'rgba(255,255,255,0.16)';
        ctx.lineWidth = detailed ? 1.2 : 1;
        ctx.beginPath();
        ctx.moveTo(box.ox, box.oy + box.side / 2);
        ctx.lineTo(box.ox + box.side, box.oy + box.side / 2);
        ctx.moveTo(box.ox + box.side / 2, box.oy);
        ctx.lineTo(box.ox + box.side / 2, box.oy + box.side);
        ctx.stroke();

        // 右侧高清 RdBu_r 色标条 + 刻度数值
        const bw = detailed ? 14 : 10;
        const bx = detailed ? w - 58 : w - 22;
        const by = detailed ? 22 : 18;
        const bh = (detailed ? h - padB : h) - by * 2;
        for (let py = 0; py < bh; py++) {
            const [r, g, b] = rdBuR(1 - py / bh);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(bx, by + py, bw, 2);
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, bw, bh);

        if (detailed) {
            ctx.fillStyle = '#e2e8f0';
            ctx.font = 'bold 13px monospace';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            const fmt = v => unit === 'nm' ? `${v >= 0 ? '+' : ''}${v.toFixed(0)}` : `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;
            ctx.fillText(fmt(limit), bx + bw + 5, by + 4);
            ctx.fillText('0', bx + bw + 5, by + bh / 2);
            ctx.fillText(fmt(-limit), bx + bw + 5, by + bh - 4);
            ctx.fillStyle = '#94a3b8';
            ctx.font = '12px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`CCD 视场 X / Y: −${crop.halfMm.toFixed(2)} ~ +${crop.halfMm.toFixed(2)} mm (${unit})`, box.ox + box.side / 2, h - 12);
        }
    }

    _renderInterferogram(canvas, frame) {
        this._blitCropped(canvas, i => {
            const v = Math.sqrt(Math.max(0, Math.min(1, frame[i])));
            const g = Math.round(248 * v);
            return [Math.round(g * 0.88), g, Math.round(g * 0.96)];
        }, { x0: 0, y0: 0, span: this.size }, 0, 0);
    }

    _renderSpectrum(canvas, magLog, result) {
        this._blitCropped(canvas, i => {
            const v = Math.pow(Math.max(0, Math.min(1, magLog[i])), 0.72);
            return [Math.round(8 + 245 * v), Math.round(12 + 190 * v * v), Math.round(26 + 215 * Math.sqrt(v))];
        }, { x0: 0, y0: 0, span: this.size }, 0, 0);
        const ctx = canvas.getContext('2d');
        const scale = canvas.width / this.size;
        const drawBand = (band, color, label) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(band.cx * scale, band.cy * scale, band.r * scale, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = color;
            ctx.font = 'bold 18px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(label, band.cx * scale, band.cy * scale - band.r * scale - 8);
        };
        drawBand(result.sidebands.x, '#5eead4', '+fx (X)');
        drawBand(result.sidebands.y, '#fbbf24', '+fy (Y)');
    }

    destroy() {}
}
