/**
 * 四波剪切波前重建专用内核 (QwlsiRecoveryEngine · 零 DOM / 零 Three.js)
 * 完整对标实验室 `CCD实时采集.cmd` (`wavefront_page.py` + `scripts/ccd_three_maps.py`) 流程，
 * 并为 4 套真实光路系统分别提供独立物理参数与 35 项 Zernike 波前重建：
 *   1. 1064 nm 共焦准直（清单 100→35 mm）
 *   2. 1064 nm 点源共轭（−300 mm · 100→35 mm）
 *   3. 1064 nm 点源优化（−300 mm · 75→35 mm）
 *   4. 635 nm 红光双镜（60→75 mm · 12/21 实测标定 sx=0.784, sy=0.747 mm）
 */
import { FFT2D } from '../../core/fft2d.js';

export const REAL_SYSTEMS = Object.freeze({
    ir1064_collimated: {
        id: 'ir1064_collimated',
        shortName: '1064 准直 100→35',
        name: '1064 nm 共焦准直（清单 100→35 mm）',
        desc: 'LM15-1064 扩束 Ø10 → MCX10613-B (100) → LCCG25 → Ø0.30四孔(1.00) → MCX10608-B (35) → IUA5000KMA',
        wavelengthNm: 1064,
        f1Mm: 101.65,
        f2Mm: 35.57,
        defaultSpacingMm: 137.22,
        defaultSensorMm: 48.01,
        sxMm: 0.701,
        syMm: 0.701,
        pupilDiamMm: 3.499,
        pixelUm: 3.45,
        carrierCycles: 16,
        beamColorHex: 0x56ffea,
        layoutKind: 'ir1064_collimated',
        // 该真实系统的默认微弱固有系统像差（用于单帧 vs 参考扣除演示，单位 nm）
        sysAberrationNm: { focus: 35, astig: -28, oblique: 18, coma_x: 22, sphere: 30 }
    },
    ir1064_point100: {
        id: 'ir1064_point100',
        shortName: '1064 点源 100→35',
        name: '1064 nm 点源共轭（−300 mm · 100→35 mm）',
        desc: '−300 mm 点源 → MCX10613-B (100) → LCCG25 → 四孔 → MCX10608-B (35) → IUA5000KMA',
        wavelengthNm: 1064,
        f1Mm: 101.65,
        f2Mm: 35.57,
        defaultSpacingMm: 189.31,
        defaultSensorMm: 43.80,
        sxMm: 0.820,
        syMm: 0.820,
        pupilDiamMm: 2.313,
        pixelUm: 3.45,
        carrierCycles: 16,
        beamColorHex: 0x38bdf8,
        layoutKind: 'ir1064_point100',
        sysAberrationNm: { focus: 55, astig: -22, oblique: 15, coma_x: -18, sphere: 42 }
    },
    ir1064_point75: {
        id: 'ir1064_point75',
        shortName: '1064 点源 75→35',
        name: '1064 nm 点源优化（−300 mm · 75→35 mm）',
        desc: '−300 mm 点源 → f₁=75 mm → LCCG25 → 四孔 → MCX10608-B (35) → IUA5000KMA（剪切比 20.2%）',
        wavelengthNm: 1064,
        f1Mm: 76.24,
        f2Mm: 35.57,
        defaultSpacingMm: 137.78,
        defaultSensorMm: 47.95,
        sxMm: 0.703,
        syMm: 0.703,
        pupilDiamMm: 3.480,
        pixelUm: 3.45,
        carrierCycles: 16,
        beamColorHex: 0x60a5fa,
        layoutKind: 'ir1064_point75',
        sysAberrationNm: { focus: 40, astig: 20, oblique: -16, coma_y: 20, sphere: 26 }
    },
    red635_dual: {
        id: 'red635_dual',
        shortName: '635 红光 60→75',
        name: '635 nm 实验室红光双镜（60→75 mm · 12/21 标定）',
        desc: '635 nm 准直 → f₁=60 mm → 光阑 → f₂=75 mm → IUA5000KMA（实测 sx 0.784 / sy 0.747 mm）',
        wavelengthNm: 635,
        f1Mm: 60.0,
        f2Mm: 75.0,
        defaultSpacingMm: 135.0,
        defaultSensorMm: 45.0,
        sxMm: 0.784,
        syMm: 0.747,
        pupilDiamMm: 5.0133,
        pixelUm: 3.45,
        carrierCycles: 16,
        beamColorHex: 0xff453a,
        layoutKind: 'red635_dual',
        sysAberrationNm: { focus: 48, astig: -32, oblique: 24, coma_x: 16, sphere: 22 }
    }
});

export const IDEAL_TARGETS = Object.freeze([
    { id: 'relay',   label: '双镜近轴', mode: null,    useAmp: false },
    { id: 'flat',    label: '初始平面', mode: null,    useAmp: false },
    { id: 'focus',   label: '离焦',     mode: [2, 0],  useAmp: true  },
    { id: 'astig',   label: '正交像散', mode: [2, 2],  useAmp: true  },
    { id: 'oblique', label: '斜向像散', mode: [2, -2], useAmp: true  },
    { id: 'coma_x',  label: '水平彗差', mode: [3, 1],  useAmp: true  },
    { id: 'coma_y',  label: '竖直彗差', mode: [3, -1], useAmp: true  },
    { id: 'sphere',  label: '初级球差', mode: [4, 0],  useAmp: true  }
]);

// 生成标准 35 项非活塞 OSA/ANSI Zernike 模态表（n = 1..7，共 35 项；前 2 项为倾斜，后 33 项用于最小二乘拟合）
const FACTORIAL = [1, 1, 2, 6, 24, 120, 720, 5040];

export const ZERNIKE_35_MODES = (() => {
    const list = [];
    for (let n = 1; n <= 7; n++) {
        for (let m = -n; m <= n; m += 2) {
            const absM = Math.abs(m);
            const norm = Math.sqrt((m === 0 ? 1 : 2) * (n + 1));
            const terms = [];
            const kMax = (n - absM) >> 1;
            for (let k = 0; k <= kMax; k++) {
                const sign = (k & 1) ? -1 : 1;
                const c = sign * FACTORIAL[n - k] /
                    (FACTORIAL[k] * FACTORIAL[((n + absM) >> 1) - k] * FACTORIAL[((n - absM) >> 1) - k]);
                terms.push([c, n - 2 * k]);
            }
            list.push({
                index: list.length + 1,
                n,
                m,
                absM,
                norm,
                terms,
                label: `Z(${n},${m >= 0 ? '+' : ''}${m})`
            });
        }
    }
    return Object.freeze(list);
})();

const MODE_LOOKUP = new Map(ZERNIKE_35_MODES.map((item, idx) => [`${item.n},${item.m}`, idx]));

export function evalZernikeMode(modeObj, u, v) {
    const r2 = u * u + v * v;
    const r = Math.sqrt(r2);
    let radial = 0;
    const terms = modeObj.terms;
    for (let i = 0; i < terms.length; i++) {
        const [c, p] = terms[i];
        radial += c * (p === 0 ? 1 : p === 1 ? r : p === 2 ? r2 : Math.pow(r, p));
    }
    if (modeObj.m === 0) return modeObj.norm * radial;
    const theta = Math.atan2(v, u);
    const ang = modeObj.m > 0 ? Math.cos(modeObj.absM * theta) : Math.sin(modeObj.absM * theta);
    return modeObj.norm * radial * ang;
}

export const RECOVERY_DEFAULTS = Object.freeze({
    systemId: 'ir1064_collimated',
    target: 'relay',
    amplitudeNm: 0,
    spacingMm: 137.22,
    sensorMm: 48.01,
    useReference: false,
    filterRadiusPx: 9,
    noiseLevel: 0.012
});

function solveLinearSystem(A, b) {
    const n = b.length;
    const M = A.map((row, i) => {
        const r = new Float64Array(n + 1);
        r.set(row);
        r[n] = b[i];
        return r;
    });
    for (let col = 0; col < n; col++) {
        let pivot = col;
        let best = Math.abs(M[col][col]);
        for (let r = col + 1; r < n; r++) {
            const v = Math.abs(M[r][col]);
            if (v > best) { best = v; pivot = r; }
        }
        if (best < 1e-12) continue;
        if (pivot !== col) {
            const tmp = M[col]; M[col] = M[pivot]; M[pivot] = tmp;
        }
        const diag = M[col][col];
        for (let c = col; c <= n; c++) M[col][c] /= diag;
        for (let r = 0; r < n; r++) {
            if (r === col) continue;
            const factor = M[r][col];
            if (factor === 0) continue;
            for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
        }
    }
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = M[i][n];
    return out;
}

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0; a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export class QwlsiRecoveryEngine {
    constructor(size = 128) {
        this.size = size;
        this.total = size * size;
        this.fft = new FFT2D(size);

        this.pupilMask      = new Uint8Array(this.total);
        this.overlapMask    = new Uint8Array(this.total);
        this.fitMask        = new Uint8Array(this.total);
        this.interferogram  = new Float32Array(this.total);
        this.refInterfero   = new Float32Array(this.total);
        this.specRe         = new Float32Array(this.total);
        this.specIm         = new Float32Array(this.total);
        this.specMagLog     = new Float32Array(this.total);
        this._workRe        = new Float32Array(this.total);
        this._workIm        = new Float32Array(this.total);

        this._sigXRe        = new Float32Array(this.total);
        this._sigXIm        = new Float32Array(this.total);
        this._sigYRe        = new Float32Array(this.total);
        this._sigYIm        = new Float32Array(this.total);
        this._refXRe        = new Float32Array(this.total);
        this._refXIm        = new Float32Array(this.total);
        this._refYRe        = new Float32Array(this.total);
        this._refYIm        = new Float32Array(this.total);

        this.wrapDx         = new Float32Array(this.total);
        this.wrapDy         = new Float32Array(this.total);
        // 对标 ccd_three_maps.py 的 5 幅核心图
        this.dxPhaseRad     = new Float32Array(this.total); // 01_X: 水平差分相位 (rad)
        this.dyPhaseRad     = new Float32Array(this.total); // 02_Y: 竖直差分相位 (rad)
        this.recWaveNm      = new Float32Array(this.total); // 03_Z35: 35 项恢复波前 (nm)
        this.idealWaveNm    = new Float32Array(this.total); // 04_ideal: 理想波前 (nm)
        this.diffWaveNm     = new Float32Array(this.total); // 05_difference: 恢复减理想 (nm)

        this._queue         = new Int32Array(this.total);
        this._visited       = new Uint8Array(this.total);

        // 外部导入真实相机图像槽位（可选，支持测试帧 + 参考帧）
        this.uploadedTest = null;
        this.uploadedRef  = null;
        // 按系统缓存 35 项 Zernike 差分基与掩膜（切换滑块或实时拍照时免重复计算，提速 ~20×）
        this._systemCache = new Map();
    }

    _getSystemBasis(sys) {
        const cached = this._systemCache.get(sys.id);
        if (cached) return cached;

        const N = this.size;
        const half = N / 2;
        const radiusMm = sys.pupilDiamMm / 2;
        const viewHalfMm = radiusMm * 1.32;
        const mmPerPx = (2 * viewHalfMm) / N;
        const pupilRadiusPx = radiusMm / mmPerPx;
        const hx = (sys.sxMm / 2) / radiusMm;
        const hy = (sys.syMm / 2) / radiusMm;

        const pupilMask = new Uint8Array(this.total);
        const overlapMask = new Uint8Array(this.total);
        const fitMask = new Uint8Array(this.total);
        const overlapIndices = [];
        const fitIndices = [];

        for (let y = 0; y < N; y++) {
            const v = (half - y) / pupilRadiusPx;
            for (let x = 0; x < N; x++) {
                const u = (x - half) / pupilRadiusPx;
                const idx = y * N + x;
                const inPupil = (u * u + v * v) <= 1.0;
                pupilMask[idx] = inPupil ? 1 : 0;
                let ov = inPupil ? 1 : 0;
                if (ov) {
                    for (const su of [-hx, hx]) for (const sv of [-hy, hy]) {
                        if ((u + su) ** 2 + (v + sv) ** 2 > 1.0) { ov = 0; break; }
                    }
                }
                overlapMask[idx] = ov;
                if (ov) overlapIndices.push(idx);
            }
        }
        for (let y = 0; y < N; y++) {
            for (let x = 0; x < N; x++) {
                const idx = y * N + x;
                let ok = overlapMask[idx];
                if (ok) {
                    outer: for (let dy = -2; dy <= 2; dy++) {
                        for (let dx = -2; dx <= 2; dx++) {
                            const yy = y + dy, xx = x + dx;
                            if (yy < 0 || yy >= N || xx < 0 || xx >= N || !overlapMask[yy * N + xx]) {
                                ok = 0; break outer;
                            }
                        }
                    }
                }
                fitMask[idx] = ok;
                if (ok) fitIndices.push(idx);
            }
        }

        const fitModes = ZERNIKE_35_MODES.slice(2);
        const numFit = fitModes.length; // 33
        const dim = numFit + 2;
        const nFitPx = fitIndices.length;
        const nOvPx = overlapIndices.length;

        const dxBasis = new Float32Array(nFitPx * numFit);
        const dyBasis = new Float32Array(nFitPx * numFit);
        const ovBasis = new Float32Array(nOvPx * numFit);
        const ATA = Array.from({ length: dim }, () => new Float64Array(dim));
        const rowX = new Float64Array(dim);
        const rowY = new Float64Array(dim);

        for (let pIdx = 0; pIdx < nFitPx; pIdx++) {
            const idx = fitIndices[pIdx];
            const x = idx % N;
            const y = (idx - x) / N;
            const u = (x - half) / pupilRadiusPx;
            const v = (half - y) / pupilRadiusPx;
            const base = pIdx * numFit;
            for (let m = 0; m < numFit; m++) {
                const mo = fitModes[m];
                const zTL = evalZernikeMode(mo, u - hx, v + hy);
                const zTR = evalZernikeMode(mo, u + hx, v + hy);
                const zBL = evalZernikeMode(mo, u - hx, v - hy);
                const zBR = evalZernikeMode(mo, u + hx, v - hy);
                const dxv = 0.5 * ((zTR - zTL) + (zBR - zBL));
                const dyv = 0.5 * ((zTL - zBL) + (zTR - zBR));
                dxBasis[base + m] = dxv;
                dyBasis[base + m] = dyv;
                rowX[m] = dxv;
                rowY[m] = dyv;
            }
            rowX[numFit] = 1; rowX[numFit + 1] = 0;
            rowY[numFit] = 0; rowY[numFit + 1] = 1;
            for (let i = 0; i < dim; i++) {
                const rxi = rowX[i], ryi = rowY[i];
                for (let j = i; j < dim; j++) {
                    ATA[i][j] += rxi * rowX[j] + ryi * rowY[j];
                }
            }
        }
        for (let i = 0; i < dim; i++) {
            ATA[i][i] += (i < numFit ? 1e-4 : 1e-8);
            for (let j = 0; j < i; j++) ATA[i][j] = ATA[j][i];
        }

        for (let pIdx = 0; pIdx < nOvPx; pIdx++) {
            const idx = overlapIndices[pIdx];
            const x = idx % N;
            const y = (idx - x) / N;
            const u = (x - half) / pupilRadiusPx;
            const v = (half - y) / pupilRadiusPx;
            const base = pIdx * numFit;
            for (let m = 0; m < numFit; m++) {
                ovBasis[base + m] = evalZernikeMode(fitModes[m], u, v);
            }
        }

        // 计算有效重叠区紧密包围盒（供 2D 画布自动放大铺满视场）
        let minX = N, maxX = 0, minY = N, maxY = 0;
        for (let pIdx = 0; pIdx < nOvPx; pIdx++) {
            const idx = overlapIndices[pIdx];
            const x = idx % N, y = (idx - x) / N;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
        const spanPx = Math.max(24, maxX - minX + 1, maxY - minY + 1);
        const padPx = Math.ceil(spanPx * 0.10);
        const cropSpan = Math.min(N, spanPx + padPx * 2);
        const cropX0 = Math.max(0, Math.min(N - cropSpan, Math.floor((minX + maxX + 1 - cropSpan) / 2)));
        const cropY0 = Math.max(0, Math.min(N - cropSpan, Math.floor((minY + maxY + 1 - cropSpan) / 2)));
        const cropHalfMm = (cropSpan * mmPerPx) / 2;

        const entry = {
            radiusMm, viewHalfMm, pupilRadiusPx, hx, hy,
            cropBox: { x0: cropX0, y0: cropY0, span: cropSpan, halfMm: cropHalfMm },
            pupilMask, overlapMask, fitMask,
            overlapIndices: Int32Array.from(overlapIndices),
            fitIndices: Int32Array.from(fitIndices),
            dxBasis, dyBasis, ovBasis, ATA, numFit, dim
        };
        this._systemCache.set(sys.id, entry);
        return entry;
    }

    setUploadedFrames(testFloat, refFloat) {
        this.uploadedTest = testFloat || null;
        this.uploadedRef  = refFloat || null;
    }

    evaluate(rawParams = {}) {
        const p = { ...RECOVERY_DEFAULTS, ...rawParams };
        const sys = REAL_SYSTEMS[p.systemId] || REAL_SYSTEMS.ir1064_collimated;
        const targetInfo = IDEAL_TARGETS.find(t => t.id === p.target) || IDEAL_TARGETS[0];
        const spacingMm = Math.max(10, Number(p.spacingMm) || sys.defaultSpacingMm);
        const sensorMm = Math.max(5, Number(p.sensorMm) || sys.defaultSensorMm);
        const amplitudeNm = targetInfo.useAmp ? (Number(p.amplitudeNm) || 0) : 0;
        const useRef = Boolean(p.useReference) || Boolean(this.uploadedRef);
        const noise = Math.max(0, Math.min(0.15, Number(p.noiseLevel) || 0));

        const N = this.size;
        const half = N / 2;
        const sb = this._getSystemBasis(sys);
        const { radiusMm, viewHalfMm, pupilRadiusPx, hx, hy, fitIndices, overlapIndices, dxBasis, dyBasis, ovBasis, ATA, numFit, dim } = sb;
        this.pupilMask.set(sb.pupilMask);
        this.overlapMask.set(sb.overlapMask);
        this.fitMask.set(sb.fitMask);

        // 计算双镜近轴离焦曲率 (1/mm)：相对本系统标称共轭间距的偏离量 ΔL = spacing - defaultSpacing
        const C = (spacingMm - sys.defaultSpacingMm) / (sys.f1Mm * sys.f2Mm);
        const A = 1 - (sys.f1Mm + sys.f2Mm + (spacingMm - sys.defaultSpacingMm)) / sys.f1Mm + sensorMm * C;
        const curvPerMm = Math.abs(A) > 1e-4 ? (C / A) : 0;

        // 构造该真实系统的背景像差与目标像差函数（单位：nm，坐标为归一化瞳坐标 u, v）
        const sysCoeff = new Float64Array(ZERNIKE_35_MODES.length);
        const namedMap = { focus: '2,0', astig: '2,2', oblique: '2,-2', coma_x: '3,1', coma_y: '3,-1', sphere: '4,0' };
        for (const [k, nm] of Object.entries(sys.sysAberrationNm || {})) {
            const idx = MODE_LOOKUP.get(namedMap[k]);
            if (idx !== undefined) sysCoeff[idx] = nm;
        }
        const targetModeIdx = targetInfo.mode ? MODE_LOOKUP.get(`${targetInfo.mode[0]},${targetInfo.mode[1]}`) : -1;

        const evalSysNm = (u, v) => {
            let s = 0;
            for (let m = 2; m < ZERNIKE_35_MODES.length; m++) {
                if (sysCoeff[m] !== 0) s += sysCoeff[m] * evalZernikeMode(ZERNIKE_35_MODES[m], u, v);
            }
            return s;
        };
        const evalRelayCurvNm = (u, v) => {
            const xMm = u * radiusMm, yMm = v * radiusMm;
            return 0.5e6 * curvPerMm * (xMm * xMm + yMm * yMm);
        };
        const evalTestOnlyNm = (u, v) => {
            let val = 0;
            if (targetInfo.id === 'relay') val += evalRelayCurvNm(u, v);
            else if (targetModeIdx >= 0 && amplitudeNm !== 0) {
                val += amplitudeNm * evalZernikeMode(ZERNIKE_35_MODES[targetModeIdx], u, v);
            }
            return val;
        };

        // 2. 获取或仿真生成四波剪切干涉图（及参考帧）
        let fcX = sys.carrierCycles;
        let fcY = sys.carrierCycles;
        const filterR = Math.max(4, Math.min(12, Math.round(Number(p.filterRadiusPx) || 9)));

        if (this.uploadedTest) {
            this.interferogram.set(this.uploadedTest);
            this.fft.computeCenteredSpectrum(this.interferogram, this.specRe, this.specIm, this.specMagLog);
            const detected = this._detectCarrierPeaks();
            fcX = detected.fx;
            fcY = detected.fy;
            this._extractComplexSideband(half + fcX, half, filterR, this._sigXRe, this._sigXIm);
            this._extractComplexSideband(half, half + fcY, filterR, this._sigYRe, this._sigYIm);
            if (this.uploadedRef) {
                this.refInterfero.set(this.uploadedRef);
                this.fft.computeCenteredSpectrum(this.refInterfero, this.specRe, this.specIm, null);
                this._extractComplexSideband(half + fcX, half, filterR, this._refXRe, this._refXIm);
                this._extractComplexSideband(half, half + fcY, filterR, this._refYRe, this._refYIm);
                // 恢复显示测试帧频谱
                this.fft.computeCenteredSpectrum(this.interferogram, this.specRe, this.specIm, this.specMagLog);
            }
        } else {
            // 物理模拟：测试帧 = 系统背景 + 目标波前；参考帧 = 系统背景（若 target=relay 且扣参考，模拟同光路背景参考）
            const rand1 = mulberry32(1064 + sys.wavelengthNm);
            const rand2 = mulberry32(2026 + sys.wavelengthNm);
            const testWaveFn = (u, v) => evalSysNm(u, v) + evalTestOnlyNm(u, v);
            const refWaveFn  = (u, v) => evalSysNm(u, v) + (targetInfo.id === 'relay' ? evalRelayCurvNm(u, v) : 0);
            this._synthInterferogram(testWaveFn, sys.wavelengthNm, hx, hy, fcX, pupilRadiusPx, noise, rand1, this.interferogram);
            if (useRef) {
                this._synthInterferogram(refWaveFn, sys.wavelengthNm, hx, hy, fcX, pupilRadiusPx, noise, rand2, this.refInterfero);
                this.fft.computeCenteredSpectrum(this.refInterfero, this.specRe, this.specIm, null);
                this._extractComplexSideband(half + fcX, half, filterR, this._refXRe, this._refXIm);
                this._extractComplexSideband(half, half + fcY, filterR, this._refYRe, this._refYIm);
            }
            this.fft.computeCenteredSpectrum(this.interferogram, this.specRe, this.specIm, this.specMagLog);
            this._extractComplexSideband(half + fcX, half, filterR, this._sigXRe, this._sigXIm);
            this._extractComplexSideband(half, half + fcY, filterR, this._sigYRe, this._sigYIm);
        }

        // 3. 若开启参考扣除，执行 fields *= bg.conj()（完全对标 ccd_three_maps.py）
        const doRefSub = useRef && (Boolean(this.uploadedRef) || !this.uploadedTest);
        for (let i = 0; i < this.total; i++) {
            let xr = this._sigXRe[i], xi = this._sigXIm[i];
            let yr = this._sigYRe[i], yi = this._sigYIm[i];
            if (doRefSub) {
                const bxr = this._refXRe[i], bxi = this._refXIm[i];
                const byr = this._refYRe[i], byi = this._refYIm[i];
                const nxr = xr * bxr + xi * bxi;
                const nxi = xi * bxr - xr * bxi;
                const nyr = yr * byr + yi * byi;
                const nyi = yi * byr - yr * byi;
                xr = nxr; xi = nxi; yr = nyr; yi = nyi;
            }
            this.wrapDx[i] = Math.atan2(xi, xr);
            this.wrapDy[i] = Math.atan2(yi, yr);
        }

        // 4. 在共同重叠区内做 2D 相位解包裹并去均值（图 01_X、02_Y，单位 rad）
        this._unwrap2D(this.wrapDx, this.dxPhaseRad);
        this._unwrap2D(this.wrapDy, this.dyPhaseRad);
        this._zeroMeanInMask(this.dxPhaseRad, this.overlapMask);
        this._zeroMeanInMask(this.dyPhaseRad, this.overlapMask);

        // 5. 使用缓存的 35 项 Zernike 差分基与正规矩阵快速求解最小二乘（免重复评估多项式）
        const ATb = new Float64Array(dim);
        const radToNm = sys.wavelengthNm / (2 * Math.PI);
        const nFitPx = fitIndices.length;

        for (let pIdx = 0; pIdx < nFitPx; pIdx++) {
            const idx = fitIndices[pIdx];
            const bx = this.dxPhaseRad[idx] * radToNm;
            const by = this.dyPhaseRad[idx] * radToNm;
            const base = pIdx * numFit;
            for (let m = 0; m < numFit; m++) {
                ATb[m] += dxBasis[base + m] * bx + dyBasis[base + m] * by;
            }
            ATb[numFit] += bx;
            ATb[numFit + 1] += by;
        }

        const sol = solveLinearSystem(ATA, ATb);
        const coeffNm = new Float64Array(ZERNIKE_35_MODES.length);
        for (let m = 0; m < numFit; m++) coeffNm[m + 2] = sol[m];

        // 6. 使用缓存光瞳基向量快速生成 03_Z35 恢复波前、04_ideal 理想波前、05_difference 差值图
        this.recWaveNm.fill(0);
        this.idealWaveNm.fill(0);
        this.diffWaveNm.fill(0);

        const nOvPx = overlapIndices.length;
        for (let pIdx = 0; pIdx < nOvPx; pIdx++) {
            const idx = overlapIndices[pIdx];
            const base = pIdx * numFit;
            let wRec = 0;
            for (let m = 0; m < numFit; m++) wRec += sol[m] * ovBasis[base + m];
            this.recWaveNm[idx] = wRec;

            let wIdeal = 0;
            if (targetInfo.id === 'relay') {
                if (!doRefSub) {
                    const x = idx % N, y = (idx - x) / N;
                    wIdeal = evalRelayCurvNm((x - half) / pupilRadiusPx, (half - y) / pupilRadiusPx);
                }
            } else if (targetModeIdx >= 2 && amplitudeNm !== 0) {
                wIdeal = amplitudeNm * ovBasis[base + (targetModeIdx - 2)];
            }
            this.idealWaveNm[idx] = wIdeal;
        }

        this._zeroMeanInMask(this.recWaveNm, this.overlapMask);
        this._zeroMeanInMask(this.idealWaveNm, this.overlapMask);

        for (let pIdx = 0; pIdx < nOvPx; pIdx++) {
            const idx = overlapIndices[pIdx];
            this.diffWaveNm[idx] = this.recWaveNm[idx] - this.idealWaveNm[idx];
        }

        const statsDx   = this._maskStats(this.dxPhaseRad, this.overlapMask);
        const statsDy   = this._maskStats(this.dyPhaseRad, this.overlapMask);
        const statsRec  = this._maskStats(this.recWaveNm, this.overlapMask);
        const statsIdl  = this._maskStats(this.idealWaveNm, this.overlapMask);
        const statsDiff = this._maskStats(this.diffWaveNm, this.overlapMask);

        // 快速计算 35 项梯度拟合残差 (rad)
        let resSq = 0;
        const offX = sol[numFit], offY = sol[numFit + 1];
        for (let pIdx = 0; pIdx < nFitPx; pIdx++) {
            const idx = fitIndices[pIdx];
            const base = pIdx * numFit;
            let pxNm = offX, pyNm = offY;
            for (let m = 0; m < numFit; m++) {
                pxNm += sol[m] * dxBasis[base + m];
                pyNm += sol[m] * dyBasis[base + m];
            }
            const ex = (pxNm - this.dxPhaseRad[idx] * radToNm) / radToNm;
            const ey = (pyNm - this.dyPhaseRad[idx] * radToNm) / radToNm;
            resSq += ex * ex + ey * ey;
        }
        const residualRad = nFitPx > 0 ? Math.sqrt(resSq / (2 * nFitPx)) : 0;

        let targetLabel = targetInfo.label;
        if (targetInfo.id === 'relay') {
            targetLabel = doRefSub ? '同光路差分' : `双镜 ${spacingMm.toFixed(1)} mm`;
        } else if (targetInfo.useAmp) {
            targetLabel = `${targetInfo.label} ${amplitudeNm >= 0 ? '+' : ''}${amplitudeNm.toFixed(0)} nm`;
        }

        // 取幅值最大的前 8 项 Zernike 系数供 UI 展示
        const topModes = ZERNIKE_35_MODES
            .map((m, idx) => ({ ...m, nm: coeffNm[idx] }))
            .slice(2)
            .sort((a, b) => Math.abs(b.nm) - Math.abs(a.nm))
            .slice(0, 8);

        return {
            system: sys,
            targetInfo,
            targetLabel,
            spacingMm,
            sensorMm,
            amplitudeNm,
            referenced: doRefSub,
            fromUpload: Boolean(this.uploadedTest),
            viewHalfMm,
            cropBox: sb.cropBox,
            curvaturePerMm: curvPerMm,
            sidebands: {
                x: { cx: half + fcX, cy: half, r: filterR },
                y: { cx: half, cy: half + fcY, r: filterR }
            },
            coeffNm,
            topModes,
            residualRad,
            stats: {
                dx: statsDx,
                dy: statsDy,
                rec: statsRec,
                ideal: statsIdl,
                diff: statsDiff
            }
        };
    }

    _synthInterferogram(waveNmFn, lambdaNm, hx, hy, fc, pupilRadiusPx, noise, rand, out) {
        const N = this.size;
        const half = N / 2;
        const kc = (2 * Math.PI * fc) / N;
        const nmToRad = (2 * Math.PI) / lambdaNm;
        const shifts = [[-hx, hy], [hx, hy], [-hx, -hy], [hx, -hy]];
        const tilts  = [[-0.5, 0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, -0.5]];

        let maxI = 1e-6;
        for (let y = 0; y < N; y++) {
            const v = (half - y) / pupilRadiusPx;
            for (let x = 0; x < N; x++) {
                const u = (x - half) / pupilRadiusPx;
                let re = 0, im = 0;
                for (let k = 0; k < 4; k++) {
                    const us = u + shifts[k][0];
                    const vs = v + shifts[k][1];
                    if (us * us + vs * vs <= 1.0) {
                        const ph = waveNmFn(us, vs) * nmToRad + kc * (tilts[k][0] * x + tilts[k][1] * y);
                        re += Math.cos(ph);
                        im += Math.sin(ph);
                    }
                }
                const val = re * re + im * im;
                out[y * N + x] = val;
                if (val > maxI) maxI = val;
            }
        }
        for (let i = 0; i < this.total; i++) {
            let v = out[i] / maxI;
            if (noise > 0) {
                const g = (rand() + rand() + rand() - 1.5) * 1.15;
                v = Math.max(0, v + noise * g);
            }
            out[i] = v;
        }
    }

    _detectCarrierPeaks() {
        const N = this.size;
        const half = N >> 1;
        const minF = Math.max(6, Math.floor(N * 0.06));
        const maxF = Math.floor(N * 0.30);
        let bestX = 16, bestXVal = -1;
        for (let fx = minF; fx <= maxF; fx++) {
            const idx = half * N + (half + fx);
            const mag = Math.hypot(this.specRe[idx], this.specIm[idx]);
            if (mag > bestXVal) { bestXVal = mag; bestX = fx; }
        }
        let bestY = 16, bestYVal = -1;
        for (let fy = minF; fy <= maxF; fy++) {
            const idx = (half + fy) * N + half;
            const mag = Math.hypot(this.specRe[idx], this.specIm[idx]);
            if (mag > bestYVal) { bestYVal = mag; bestY = fy; }
        }
        return { fx: bestX, fy: bestY };
    }

    _extractComplexSideband(peakX, peakY, radius, outRe, outIm) {
        const N = this.size;
        const half = N >> 1;
        const wRe = this._workRe;
        const wIm = this._workIm;
        wRe.fill(0);
        wIm.fill(0);

        const rCeil = Math.ceil(radius * 1.35);
        const sigma2 = (radius * 0.65) ** 2;
        for (let dy = -rCeil; dy <= rCeil; dy++) {
            const sy = peakY + dy, ty = half + dy;
            if (sy < 0 || sy >= N || ty < 0 || ty >= N) continue;
            for (let dx = -rCeil; dx <= rCeil; dx++) {
                const sx = peakX + dx, tx = half + dx;
                if (sx < 0 || sx >= N || tx < 0 || tx >= N) continue;
                const d2 = dx * dx + dy * dy;
                if (d2 > rCeil * rCeil) continue;
                const w = d2 <= radius * radius ? 1.0 : Math.exp(-(d2 - radius * radius) / (2 * sigma2));
                const sIdx = sy * N + sx;
                const tIdx = ty * N + tx;
                wRe[tIdx] = this.specRe[sIdx] * w;
                wIm[tIdx] = this.specIm[sIdx] * w;
            }
        }
        this.fft.inverse(wRe, wIm);
        for (let y = 0; y < N; y++) {
            for (let x = 0; x < N; x++) {
                const i = y * N + x;
                const sign = ((x + y) & 1) ? -1 : 1;
                outRe[i] = wRe[i] * sign;
                outIm[i] = wIm[i] * sign;
            }
        }
    }

    _unwrap2D(wrapped, unwrapped) {
        const N = this.size;
        const half = N >> 1;
        const visited = this._visited;
        const queue = this._queue;
        visited.fill(0);
        unwrapped.fill(0);
        const seed = half * N + half;
        if (!this.overlapMask[seed]) return;

        let head = 0, tail = 0;
        queue[tail++] = seed;
        visited[seed] = 1;
        unwrapped[seed] = wrapped[seed];

        const TWO_PI = 2 * Math.PI;
        const dirs = [-1, 1, -N, N];
        while (head < tail) {
            const cur = queue[head++];
            const cx = cur % N;
            const cy = (cur - cx) / N;
            const baseVal = unwrapped[cur];
            const baseWrap = wrapped[cur];
            for (let k = 0; k < 4; k++) {
                if ((k === 0 && cx === 0) || (k === 1 && cx === N - 1) ||
                    (k === 2 && cy === 0) || (k === 3 && cy === N - 1)) continue;
                const nxt = cur + dirs[k];
                if (visited[nxt] || !this.overlapMask[nxt]) continue;
                let diff = wrapped[nxt] - baseWrap;
                diff -= TWO_PI * Math.round(diff / TWO_PI);
                unwrapped[nxt] = baseVal + diff;
                visited[nxt] = 1;
                queue[tail++] = nxt;
            }
        }
    }

    _zeroMeanInMask(arr, mask) {
        let sum = 0, cnt = 0;
        for (let i = 0; i < this.total; i++) {
            if (mask[i]) { sum += arr[i]; cnt++; }
        }
        const mean = cnt > 0 ? sum / cnt : 0;
        for (let i = 0; i < this.total; i++) {
            arr[i] = mask[i] ? (arr[i] - mean) : 0;
        }
    }

    _maskStats(arr, mask) {
        let mn = Infinity, mx = -Infinity, sq = 0, cnt = 0;
        for (let i = 0; i < this.total; i++) {
            if (!mask[i]) continue;
            const v = arr[i];
            if (v < mn) mn = v;
            if (v > mx) mx = v;
            sq += v * v;
            cnt++;
        }
        if (!cnt) return { min: 0, max: 0, pv: 0, rms: 0, maxAbs: 0 };
        return {
            min: mn,
            max: mx,
            pv: mx - mn,
            rms: Math.sqrt(sq / cnt),
            maxAbs: Math.max(Math.abs(mn), Math.abs(mx))
        };
    }
}
