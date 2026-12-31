/**
 * 开普勒扩束镜纯物理计算内核 (Keplerian Beam Expander · 零 DOM / 零 Three.js)
 * 含近轴边缘光线追迹、复高斯光束 ABCD 传输（含 M² 因子）、厚透镜 BFL 机械空气间距与针孔空间滤波。
 * 器件参数溯源：
 *   - 激光器：LBTEK LM15-1064 (1064 nm ± 1 nm, Ø15×90 mm, ~5 mW, ~1.5 mm 圆斑, ≤1.5 mrad)
 *   - 转接环：LBTEK UTAD-15 (Ø15 → Ø25.4 mm, 长 12.2 mm, 带侧面夹紧耳)
 *   - 透镜目录：LBTEK N-BK7 Ø25.4 mm AR 700–1100 nm 平凸镜系列 (SM1 套筒)
 */
import { refractiveIndex } from '../../core/materials.js';

export const KEPLER_LENS_CATALOG = Object.freeze({
    35:  { part: 'MCX10608-B', od: 25.4, radius: 18.02, ct: 7.23, et: 2.0, nominalF: 35.0,  nominalBfl: 30.1,  ar: '700–1100 nm', sm1Od: 30.5, sm1Len: 14.0 },
    60:  { part: 'MCX10611-B', od: 25.4, radius: 30.90, ct: 4.80, et: 2.0, nominalF: 60.0,  nominalBfl: 56.8,  ar: '700–1100 nm', sm1Od: 30.5, sm1Len: 12.7 },
    75:  { part: 'MCX10612-B', od: 25.4, radius: 38.63, ct: 4.16, et: 2.0, nominalF: 75.0,  nominalBfl: 72.3,  ar: '700–1100 nm', sm1Od: 30.5, sm1Len: 12.7 },
    100: { part: 'MCX10613-B', od: 25.4, radius: 51.50, ct: 3.59, et: 2.0, nominalF: 100.0, nominalBfl: 97.3,  ar: '700–1100 nm', sm1Od: 30.5, sm1Len: 12.7 },
    200: { part: 'MCX10616-B', od: 25.4, radius: 103.0, ct: 2.80, et: 2.0, nominalF: 200.0, nominalBfl: 198.2, ar: '700–1100 nm', sm1Od: 30.5, sm1Len: 12.7 }
});

export const KEPLER_PRESET_PAIRS = Object.freeze([
    { id: '35-100', label: '35→100', f1Nom: 35, f2Nom: 100, note: '实有 2.86×' },
    { id: '35-75',  label: '35→75',  f1Nom: 35, f2Nom: 75,  note: '2.14×' },
    { id: '35-60',  label: '35→60',  f1Nom: 35, f2Nom: 60,  note: '1.71×' },
    { id: '35-200', label: '35→200', f1Nom: 35, f2Nom: 200, note: '5.71×' }
]);

export const KEPLER_SPEC = Object.freeze({
    wavelengthNm: 1064,
    laser: {
        part: 'LM15-1064',
        adapter: 'UTAD-15',
        od: 15.0,
        length: 90.0,
        adapterOd: 25.4,
        adapterLen: 12.2,
        powerMw: 5.0,
        defaultDiamMm: 1.5,
        defaultDivMrad: 1.5,
        per: '>50:1'
    },
    l1: KEPLER_LENS_CATALOG[35],
    l2: KEPLER_LENS_CATALOG[100],
    clearApertureMm: 22.0,
    cage: { pitch: 30, rodDiameter: 6, side: 41, thickness: 12.7 }
});

export const KEPLER_DEFAULTS = Object.freeze({
    wavelengthNm: 1064,
    f1Nom: 35,
    f2Nom: 100,
    inputDiamMm: 1.5,
    inputDivMrad: 1.5,
    defocusMm: 0.0,
    screenDistMm: 180,
    pinholeUm: 0
});

// 复高斯光束 q 参数 ABCD 工具 (q = re + i*im)
function qFreeSpace(q, d) {
    return { re: q.re + d, im: q.im };
}

function qThinLens(q, f) {
    // q' = q / (1 - q / f)
    const denRe = 1 - q.re / f;
    const denIm = -q.im / f;
    const den2 = denRe * denRe + denIm * denIm;
    return {
        re: (q.re * denRe + q.im * denIm) / den2,
        im: (q.im * denRe - q.re * denIm) / den2
    };
}

function qToBeam(q, lambdaEffMm) {
    // 1/q = 1/R - i * lambdaEff / (pi * w^2)
    const mod2 = q.re * q.re + q.im * q.im;
    const invRe = q.re / mod2;
    const invIm = -q.im / mod2; // negative for valid beam
    const w = Math.sqrt(Math.max(1e-12, lambdaEffMm / (Math.PI * Math.max(1e-12, -invIm))));
    const R = Math.abs(invRe) < 1e-7 ? Infinity : 1 / invRe;
    return { w, R };
}

/**
 * 计算开普勒扩束镜精确高斯 ABCD 传输、几何边缘光线、厚透镜空气间距与工位坐标（单位：mm）
 */
export function computeKeplerLayout(raw = {}) {
    const p = { ...KEPLER_DEFAULTS, ...raw };
    const wavelengthNm = Math.max(400, Math.min(1600, Number(p.wavelengthNm) || 1064));
    const l1Spec = KEPLER_LENS_CATALOG[p.f1Nom] || KEPLER_SPEC.l1;
    const l2Spec = KEPLER_LENS_CATALOG[p.f2Nom] || KEPLER_SPEC.l2;
    const inputDiamMm = Math.max(0.4, Math.min(8.0, Number(p.inputDiamMm) || 1.5));
    const inputDivMrad = Math.max(0, Math.min(6.0, Number(p.inputDivMrad) || 0));
    const defocusMm = Math.max(-20, Math.min(20, Number(p.defocusMm) || 0));
    const screenDistMm = Math.max(40, Math.min(340, Number(p.screenDistMm) || 180));
    const pinholeUm = Math.max(0, Number(p.pinholeUm) || 0);

    const lambdaMm = wavelengthNm * 1e-6;
    const n = refractiveIndex('nbk7', wavelengthNm);
    const f1 = l1Spec.radius / (n - 1);
    const f2 = l2Spec.radius / (n - 1);
    const bfl1 = f1 - l1Spec.ct / n;
    const bfl2 = f2 - l2Spec.ct / n;

    const magnification = f2 / f1;
    const confocalSpacing = f1 + f2;
    const spacing = confocalSpacing + defocusMm;
    // 两片平凸镜平面相对（均朝向内部实焦点）时的平面到平面真实机械空气间距
    const airGapMm = bfl1 + bfl2 + defocusMm;

    // 1:1 光学平台工位坐标 (mm)，整体居中于隔振平台 [-750, +750] 内
    const xL1 = -160;
    const xLaserExit = xL1 - 60;
    const xFocus = xL1 + f1;
    const xL2 = xL1 + spacing;
    const xScreen = xL2 + screenDistMm;

    // 几何边缘光线追迹（以共轴平行边缘光 y1 = D_in / 2, u1 = 0 为基准）
    const y1 = inputDiamMm / 2;
    const u1After = -y1 / f1;
    const y2 = y1 + u1After * spacing;
    const u2After = u1After - y2 / f2;
    const yScreenGeo = y2 + u2After * screenDistMm;

    // 复高斯光束 ABCD 传输：从 laserExit 处束腰 w_in = D_in / 2 出发，含真实 M² 发散因子
    const wIn = inputDiamMm / 2;
    const diffLimitDivMrad = (2 * lambdaMm / (Math.PI * wIn)) * 1000;
    const mSquared = inputDivMrad > 0 ? Math.max(1.0, inputDivMrad / diffLimitDivMrad) : 1.0;
    const lambdaEffMm = mSquared * lambdaMm;
    const zRIn = (Math.PI * wIn * wIn) / lambdaEffMm;

    const qStart = { re: 0, im: zRIn };
    const qAtL1 = qFreeSpace(qStart, xL1 - xLaserExit);
    const qAfterL1 = qThinLens(qAtL1, f1);
    // 内部真实束腰位于 Re(qAfterL1) + d = 0 处
    const focusOffsetFromL1 = -qAfterL1.re;
    const qAtWaist = qFreeSpace(qAfterL1, focusOffsetFromL1);
    const waistBeam = qToBeam(qAtWaist, lambdaEffMm);
    const waistRadiusMm = waistBeam.w;
    const waistDiamUm = 2 * waistRadiusMm * 1000;
    const rayleighRangeMm = qAtWaist.im;

    const qAtL2 = qFreeSpace(qAfterL1, spacing);
    const l2Beam = qToBeam(qAtL2, lambdaEffMm);
    const qAfterL2 = qThinLens(qAtL2, f2);
    const qAtScreen = qFreeSpace(qAfterL2, screenDistMm);
    const screenBeam = qToBeam(qAtScreen, lambdaEffMm);

    // 远场出射发散角（由出射后束腰 w_out0 决定：theta = 2 * lambdaEff / (pi * w_out0)）
    const wOutWaistMm = Math.sqrt(Math.max(1e-12, (qAfterL2.im * lambdaEffMm) / Math.PI));
    const outputDivMrad = (2 * lambdaEffMm / (Math.PI * wOutWaistMm)) * 1000;

    // 空间滤波针孔透过率（若开启针孔，视作滤除高阶模将出射 M² 趋近 1.0 的理想基模效果）
    let pinholeTransmission = 1.0;
    if (pinholeUm > 0) {
        const rpMm = pinholeUm / 2000;
        pinholeTransmission = 1 - Math.exp(-2 * (rpMm / waistRadiusMm) ** 2);
    }

    const outDiamAtL2 = 2 * l2Beam.w;
    const outDiamAtScreen = 2 * screenBeam.w;
    const outDiamGeoScreen = 2 * Math.abs(yScreenGeo);

    // 峰值光强估算（mW / mm²，按 5 mW 标称功率，I0 = 2P / (pi * w^2)）
    const powerMw = KEPLER_SPEC.laser.powerMw * pinholeTransmission;
    const focusPeakWcm2 = (2 * (KEPLER_SPEC.laser.powerMw * 1e-3)) / (Math.PI * (waistRadiusMm * 0.1) ** 2);
    const outPeakMwMm2 = (2 * powerMw) / (Math.PI * screenBeam.w * screenBeam.w);

    // 通光孔径告警判定
    const clipped = outDiamAtL2 > KEPLER_SPEC.clearApertureMm * 0.92;

    // 离焦状态判定
    let regime = '共焦准直';
    if (defocusMm > 0.15) regime = '离焦会聚';
    else if (defocusMm < -0.15) regime = '离焦发散';

    // 生成沿光轴的高斯 1/e² 包络采样点（供 2D 纵剖面精确绘制）
    const profile = [];
    const sampleSeg = (xA, xB, qA, steps) => {
        for (let i = 0; i <= steps; i++) {
            const d = (xB - xA) * (i / steps);
            const b = qToBeam(qFreeSpace(qA, d), lambdaEffMm);
            profile.push({ x: xA + d, w: b.w });
        }
    };
    sampleSeg(xLaserExit, xL1, qStart, 10);
    sampleSeg(xL1, xL2, qAfterL1, 48);
    sampleSeg(xL2, xScreen, qAfterL2, 32);

    // 30 mm 笼杆覆盖范围（从光源座后方贯穿至 L₂ 后方）
    const railStart = xLaserExit - 18;
    const railEnd = xL2 + 24;

    return {
        wavelengthNm,
        f1Nom: l1Spec.nominalF,
        f2Nom: l2Spec.nominalF,
        l1Spec,
        l2Spec,
        n,
        f1,
        f2,
        bfl1,
        bfl2,
        magnification,
        confocalSpacing,
        spacing,
        airGapMm,
        defocusMm,
        inputDiamMm,
        inputDivMrad,
        mSquared,
        outputDivMrad,
        outRadiusOfCurvMm: screenBeam.R,
        outDiamAtL2,
        outDiamAtScreen,
        outDiamGeoScreen,
        waistDiamUm,
        rayleighRangeMm,
        focusPeakWcm2,
        outPeakMwMm2,
        pinholeUm,
        pinholeTransmission,
        screenDistMm,
        clipped,
        regime,
        profile,
        rays: { y1, u1After, y2, u2After, yScreenGeo },
        positions: {
            laserExit: xLaserExit,
            l1: xL1,
            focus: xFocus,
            l2: xL2,
            screen: xScreen
        },
        rails: {
            start: railStart,
            end: railEnd,
            length: railEnd - railStart
        }
    };
}
