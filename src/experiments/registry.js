/**
 * 四波剪切波前复原专用小程序 · 实验注册表 (Experiment Registry)
 * 默认直接进入「四波剪切波前复原」，侧边栏提供三项四波剪切核心配套模块：
 * 1. 四波剪切波前复原 — 单帧干涉图 2D FFT 双向侧带解调、相位解包裹与 Zernike 波前重建
 * 2. 四波剪切光路     — 1064 nm 笼式光路、四孔选级、焦面光斑与子孔径剪切标定
 * 3. 开普勒扩束镜     — LM15-1064 (Ø1.5 mm) + 35/100 mm 双正镜高斯 ABCD 扩束与空间滤波
 * （原项目其余实验源码均保留于 src/experiments/ 目录内，可按需重新引入）
 */
import { QwlsiRecoveryExperiment } from './qwlsi-recovery/index.js';
import { QwlsiExperiment } from './qwlsi/index.js';
import { KeplerExpanderExperiment } from './kepler-expander/index.js';

export const EXPERIMENTS = [
    QwlsiRecoveryExperiment,
    QwlsiExperiment,
    KeplerExpanderExperiment
];

export function getExperimentById(id) {
    return EXPERIMENTS.find(exp => exp.id === id) || EXPERIMENTS[0];
}
