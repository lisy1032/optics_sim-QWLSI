/**
 * 开普勒扩束镜 2D 实时定量观测画布
 * - 光路纵剖面：精确高斯 ABCD 1/e² 包络 + 边缘光线 + 平凸镜真实朝向（平面朝实焦点）+ BFL 空气间距标注
 * - 入射光斑：与出射光斑锁定相同物理视场比例尺，右上角叠加实焦点束腰 vs 针孔微距示意图
 * - 出射光斑：同比例尺高斯斑 + 1D 径向剖面曲线 + 波前曲率 / 发散角 / 峰值光强读数
 */
export class KeplerCanvas2D {
    constructor(root) {
        this.rayCanvas = root.querySelector('#ke-ray');
        this.inCanvas = root.querySelector('#ke-in');
        this.outCanvas = root.querySelector('#ke-out');
        this.panes = [
            { title: '光路纵剖面', color: '#38bdf8', canvas: this.rayCanvas },
            { title: '入射光斑', color: '#5eead4', canvas: this.inCanvas },
            { title: '出射光斑', color: '#fbbf24', canvas: this.outCanvas }
        ];
    }

    draw(layout) {
        // 入射与出射共用自适应物理视场，确保扩束比例一目了然
        const maxDiam = Math.max(layout.inputDiamMm, layout.outDiamAtScreen, layout.outDiamAtL2);
        const fieldChoices = [8, 12, 16, 24, 32];
        const sharedField = fieldChoices.find(f => f >= maxDiam * 1.55) || 32;

        this._drawRayDiagram(layout);
        this._drawSpot(this.inCanvas, layout.inputDiamMm, sharedField, '#5eead4', '入射', layout);
        this._drawSpot(this.outCanvas, layout.outDiamAtScreen, sharedField, '#fbbf24', '出射', layout);
    }

    _drawRayDiagram(layout) {
        const canvas = this.rayCanvas;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const w = canvas.width, h = canvas.height;

        ctx.fillStyle = '#050b14';
        ctx.fillRect(0, 0, w, h);

        // 精细参考网格
        ctx.strokeStyle = 'rgba(148,163,184,0.08)';
        ctx.lineWidth = 1;
        for (let gx = 40; gx < w; gx += 40) {
            ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
        }
        for (let gy = 40; gy < h; gy += 40) {
            ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
        }

        const { laserExit, l1, focus, l2, screen } = layout.positions;
        const xMin = laserExit - 22;
        const xMax = screen + 26;
        const padX = 26;
        const mapX = x => padX + ((x - xMin) / (xMax - xMin)) * (w - padX * 2);
        const cy = h * 0.52;
        const maxHalfY = Math.max(6.5, layout.outDiamAtL2 * 0.75, layout.outDiamAtScreen * 0.75, layout.inputDiamMm * 1.3);
        const scaleY = (h * 0.31) / maxHalfY;
        const mapY = y => cy - y * scaleY;

        // 光轴中心虚线
        ctx.save();
        ctx.setLineDash([6, 5]);
        ctx.strokeStyle = 'rgba(148,163,184,0.42)';
        ctx.beginPath();
        ctx.moveTo(padX - 8, cy);
        ctx.lineTo(w - padX + 8, cy);
        ctx.stroke();
        ctx.restore();

        // 1. 精确复高斯 1/e² 光束包络填充
        if (layout.profile.length > 1) {
            const beamGrad = ctx.createLinearGradient(0, cy - h * 0.3, 0, cy + h * 0.3);
            beamGrad.addColorStop(0, 'rgba(56,189,248,0.06)');
            beamGrad.addColorStop(0.5, 'rgba(94,234,212,0.28)');
            beamGrad.addColorStop(1, 'rgba(56,189,248,0.06)');
            ctx.fillStyle = beamGrad;
            ctx.beginPath();
            layout.profile.forEach((pt, idx) => {
                const px = mapX(pt.x), py = mapY(pt.w);
                if (idx === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            });
            for (let i = layout.profile.length - 1; i >= 0; i--) {
                const pt = layout.profile[i];
                ctx.lineTo(mapX(pt.x), mapY(-pt.w));
            }
            ctx.closePath();
            ctx.fill();

            // 高斯包络轮廓细线
            ctx.strokeStyle = 'rgba(56,189,248,0.55)';
            ctx.lineWidth = 1.4;
            for (const s of [1, -1]) {
                ctx.beginPath();
                layout.profile.forEach((pt, idx) => {
                    const px = mapX(pt.x), py = mapY(s * pt.w);
                    if (idx === 0) ctx.moveTo(px, py);
                    else ctx.lineTo(px, py);
                });
                ctx.stroke();
            }
        }

        // 2. 几何上下边缘光线（清晰展示实焦点倒像交叉）
        const { y1, y2, yScreenGeo } = layout.rays;
        const x0 = mapX(laserExit), x1 = mapX(l1), xf = mapX(focus), x2 = mapX(l2), xs = mapX(screen);
        const drawRay = (sign, color) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            ctx.moveTo(x0, mapY(sign * y1));
            ctx.lineTo(x1, mapY(sign * y1));
            ctx.lineTo(xf, mapY(0));
            ctx.lineTo(x2, mapY(sign * y2));
            ctx.lineTo(xs, mapY(sign * yScreenGeo));
            ctx.stroke();
        };
        drawRay(1, '#5eead4');
        drawRay(-1, '#fbbf24');

        // 3. 平凸透镜真实朝向示意（曲面朝外平行光，平面朝内实焦点以最小化球差）
        const drawPlanoConvex = (x, convexDir, label, sub) => {
            const lh = h * 0.34;
            const bulge = convexDir * 11;
            ctx.fillStyle = 'rgba(125,211,252,0.22)';
            ctx.strokeStyle = '#7dd3fc';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x, cy - lh);
            ctx.quadraticCurveTo(x + bulge, cy, x, cy + lh);
            ctx.lineTo(x, cy - lh);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#f1f5f9';
            ctx.font = 'bold 16px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(label, x, cy - lh - 22);
            ctx.fillStyle = '#94a3b8';
            ctx.font = '13px monospace';
            ctx.fillText(sub, x, cy - lh - 5);
        };
        drawPlanoConvex(x1, -1, 'L₁', `f=${layout.f1Nom}`);
        drawPlanoConvex(x2, +1, 'L₂', `f=${layout.f2Nom}`);

        // 4. 内部实焦点光斑高光 + 可选针孔挡板
        const fGlow = ctx.createRadialGradient(xf, cy, 0, xf, cy, 16);
        fGlow.addColorStop(0, 'rgba(251,191,36,0.95)');
        fGlow.addColorStop(0.4, 'rgba(251,191,36,0.35)');
        fGlow.addColorStop(1, 'rgba(251,191,36,0)');
        ctx.fillStyle = fGlow;
        ctx.beginPath();
        ctx.arc(xf, cy, 16, 0, Math.PI * 2);
        ctx.fill();

        if (layout.pinholeUm > 0) {
            ctx.strokeStyle = '#f97316';
            ctx.lineWidth = 3.2;
            ctx.beginPath();
            ctx.moveTo(xf, cy - 68); ctx.lineTo(xf, cy - 7);
            ctx.moveTo(xf, cy + 7); ctx.lineTo(xf, cy + 68);
            ctx.stroke();
        }

        // 5. 观测屏
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(xs, cy - h * 0.34);
        ctx.lineTo(xs, cy + h * 0.34);
        ctx.stroke();

        // 6. 底部尺寸标尺（L₁→L₂ 主面距 & 平面空气间距）
        const dimY = h - 38;
        ctx.strokeStyle = 'rgba(148,163,184,0.55)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(x1, dimY); ctx.lineTo(x2, dimY);
        ctx.moveTo(x1, dimY - 5); ctx.lineTo(x1, dimY + 5);
        ctx.moveTo(x2, dimY - 5); ctx.lineTo(x2, dimY + 5);
        ctx.stroke();
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '13px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`L ${layout.spacing.toFixed(1)} mm (空气隙 ${layout.airGapMm.toFixed(1)})`, (x1 + x2) / 2, dimY - 7);

        // 顶部状态栏
        ctx.textAlign = 'left';
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 14px monospace';
        ctx.fillText(`M = ${layout.magnification.toFixed(2)}× · M² = ${layout.mSquared.toFixed(2)}`, 14, 24);
        ctx.textAlign = 'right';
        ctx.fillStyle = Math.abs(layout.defocusMm) < 0.15 ? '#5eead4' : '#fbbf24';
        ctx.fillText(`${layout.regime} (Δz ${layout.defocusMm >= 0 ? '+' : ''}${layout.defocusMm.toFixed(1)} mm)`, w - 14, 24);

        if (layout.clipped) {
            ctx.fillStyle = '#f87171';
            ctx.textAlign = 'center';
            ctx.fillText('⚠ 光斑接近 SM1 通光孔径边缘 (Ø22 mm)', w / 2, 46);
        }
    }

    _drawSpot(canvas, diamMm, fieldMm, accent, tag, layout) {
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const n = canvas.width;
        ctx.fillStyle = '#040a12';
        ctx.fillRect(0, 0, n, n);

        const cx = n / 2, cy = n / 2;
        const pxPerMm = n / fieldMm;
        const rPx = Math.max(2, (diamMm / 2) * pxPerMm);

        // 同心刻度圆 + 十字线
        ctx.strokeStyle = 'rgba(148,163,184,0.16)';
        ctx.lineWidth = 1;
        const stepMm = fieldMm <= 12 ? 2 : 4;
        for (let refD = stepMm; refD < fieldMm; refD += stepMm) {
            ctx.beginPath();
            ctx.arc(cx, cy, (refD / 2) * pxPerMm, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(0, cy); ctx.lineTo(n, cy);
        ctx.moveTo(cx, 0); ctx.lineTo(cx, n);
        ctx.stroke();

        // 高斯二维光斑
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rPx * 1.95);
        const rgb = tag === '入射' ? '94,234,212' : '251,191,36';
        for (let i = 0; i <= 24; i++) {
            const t = i / 24;
            const rRatio = t * 1.95;
            const inten = Math.exp(-2 * rRatio * rRatio);
            grad.addColorStop(t, `rgba(${rgb},${(inten * 0.96).toFixed(3)})`);
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, n, n);

        // 1/e² 标称光斑虚线圈
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // 底部叠加 1D 径向强度曲线 + 1/e² 水平参考线
        const baseY = n - 24;
        const ampH = 66;
        ctx.strokeStyle = 'rgba(148,163,184,0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        const e2Y = baseY - Math.exp(-2) * ampH;
        ctx.moveTo(14, e2Y); ctx.lineTo(n - 14, e2Y);
        ctx.stroke();

        ctx.strokeStyle = accent;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let x = 0; x < n; x += 2) {
            const rMm = (x - cx) / pxPerMm;
            const val = Math.exp(-2 * (rMm / Math.max(0.05, diamMm / 2)) ** 2);
            const py = baseY - val * ampH;
            if (x === 0) ctx.moveTo(x, py);
            else ctx.lineTo(x, py);
        }
        ctx.stroke();

        // 入射画布右上角：内部实焦点束腰 vs 针孔微距小窗
        if (tag === '入射') {
            const box = 114, bx = n - box - 12, by = 12;
            ctx.fillStyle = 'rgba(3,11,22,0.88)';
            ctx.strokeStyle = 'rgba(94,234,212,0.35)';
            ctx.lineWidth = 1.2;
            ctx.fillRect(bx, by, box, box);
            ctx.strokeRect(bx, by, box, box);

            const icx = bx + box / 2, icy = by + box / 2 + 4;
            const insetSpanUm = Math.max(120, layout.waistDiamUm * 2.6, layout.pinholeUm * 1.45);
            const pxPerUm = (box - 22) / insetSpanUm;
            const wr = Math.max(2.5, (layout.waistDiamUm / 2) * pxPerUm);

            const wg = ctx.createRadialGradient(icx, icy, 0, icx, icy, wr * 1.9);
            wg.addColorStop(0, 'rgba(251,191,36,0.95)');
            wg.addColorStop(0.5, 'rgba(251,191,36,0.38)');
            wg.addColorStop(1, 'rgba(251,191,36,0)');
            ctx.fillStyle = wg;
            ctx.beginPath();
            ctx.arc(icx, icy, wr * 1.9, 0, Math.PI * 2);
            ctx.fill();

            if (layout.pinholeUm > 0) {
                ctx.strokeStyle = '#f97316';
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.arc(icx, icy, (layout.pinholeUm / 2) * pxPerUm, 0, Math.PI * 2);
                ctx.stroke();
            }
            ctx.fillStyle = '#fbbf24';
            ctx.font = '11px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`焦斑 Ø${layout.waistDiamUm.toFixed(0)}μm`, icx, by + 15);
            if (layout.pinholeUm > 0) {
                ctx.fillStyle = '#fb923c';
                ctx.fillText(`针孔 ${(layout.pinholeTransmission * 100).toFixed(0)}%`, icx, by + box - 6);
            }
        }

        // 左上角定量标注 + 物理比例尺
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 18px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`Ø ${diamMm.toFixed(2)} mm`, 14, 28);
        ctx.fillStyle = 'rgba(203,213,225,0.75)';
        ctx.font = '13px monospace';
        ctx.fillText(`同比例视场 ${fieldMm} mm`, 14, 48);

        if (tag === '出射') {
            ctx.textAlign = 'right';
            ctx.fillStyle = '#fbbf24';
            ctx.font = 'bold 14px monospace';
            ctx.fillText(`θ₂ ${layout.outputDivMrad.toFixed(2)} mrad`, n - 14, 28);
            ctx.fillStyle = 'rgba(203,213,225,0.78)';
            ctx.font = '12.5px monospace';
            const rText = Number.isFinite(layout.outRadiusOfCurvMm)
                ? `R ${(layout.outRadiusOfCurvMm / 1000).toFixed(2)} m`
                : 'R ∞ (平面波)';
            ctx.fillText(rText, n - 14, 48);
        }
    }

    destroy() {}
}
