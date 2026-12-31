/**
 * 开普勒扩束镜实验浮动 UI 模板 (iOS Spatial Dark Glass 非模态工作台)
 */
import { KEPLER_SPEC, KEPLER_PRESET_PAIRS } from './engine.js';

export function buildKeplerMarkup() {
    const pairButtons = KEPLER_PRESET_PAIRS.map((p, i) => `
        <button class="ios-seg-btn ${i === 0 ? 'is-active' : ''}" data-pair="${p.id}" title="${p.note}">${p.label}</button>
    `).join('');

    return `
        <header class="fixed top-4 left-4 z-30 flex items-center gap-2 max-w-[calc(100vw-32px)] pointer-events-none">
            <div class="ios-pill px-3.5 h-10 flex items-center gap-2.5 pointer-events-auto max-w-full overflow-hidden">
                <div id="exp-switcher-slot" class="flex items-center">
                    <h1 class="text-[13px] font-semibold tracking-tight text-white whitespace-nowrap">开普勒扩束镜</h1>
                </div>
                <span class="ios-bar-sep"></span>
                <div class="flex items-center gap-2 text-[11.5px] font-mono-num text-white/80 whitespace-nowrap overflow-hidden">
                    <span class="text-[#5eead4]">1064 nm</span>
                    <span class="text-white/25">·</span>
                    <span id="ke-hud-diam">1.50 → 4.29 mm</span>
                    <span class="text-white/25 hidden sm:inline">·</span>
                    <span id="ke-hud-regime" class="text-[#fbbf24] hidden sm:inline">共焦准直</span>
                </div>
            </div>
        </header>

        <!-- 浮动观测窗：三联 2D 实时定量视图 -->
        <section id="win-planes" class="ios-window" aria-label="开普勒扩束镜观测">
            <div class="ios-win-header" data-drag-handle="win-planes">
                <div class="ios-win-title"><span>开普勒扩束观测 · 高斯 ABCD</span></div>
                <div class="flex items-center gap-1.5" data-no-drag>
                    <button data-expand-win="win-planes" class="ios-icon-btn" title="放大 / 还原">⤢</button>
                    <button data-collapse-win="win-planes" class="ios-icon-btn" title="收起 / 展开">−</button>
                    <button data-close-win="win-planes" class="ios-icon-btn" title="关闭">×</button>
                </div>
            </div>
            <div class="ios-win-body">
                <div class="grid grid-cols-3 gap-3 min-w-[520px]">
                    <div class="min-w-0">
                        <div class="flex justify-between text-[11.5px] text-white/75 mb-1.5">
                            <span>光路纵剖面</span><span class="font-mono-num text-white/50" id="ke-pair-span">35 → 100 mm</span>
                        </div>
                        <div class="plane-frame"><canvas id="ke-ray" width="512" height="512" class="w-full h-full"></canvas></div>
                    </div>
                    <div class="min-w-0">
                        <div class="flex justify-between text-[11.5px] text-white/75 mb-1.5">
                            <span>入射光斑 · 焦斑小窗</span><span class="font-mono-num text-[#5eead4]" id="ke-in-span">Ø1.50 mm</span>
                        </div>
                        <div class="plane-frame"><canvas id="ke-in" width="512" height="512" class="w-full h-full"></canvas></div>
                    </div>
                    <div class="min-w-0">
                        <div class="flex justify-between text-[11.5px] text-white/75 mb-1.5">
                            <span>出射光斑 · 观测面</span><span class="font-mono-num text-[#fbbf24]" id="ke-out-span">Ø4.29 mm</span>
                        </div>
                        <div class="plane-frame"><canvas id="ke-out" width="512" height="512" class="w-full h-full"></canvas></div>
                    </div>
                </div>
            </div>
        </section>

        <!-- 参数控制台 -->
        <section id="win-controls" class="ios-window" aria-label="开普勒扩束参数">
            <div class="ios-win-header" data-drag-handle="win-controls">
                <div class="ios-win-title"><span>开普勒扩束镜</span></div>
                <div class="flex items-center gap-1.5" data-no-drag>
                    <button data-collapse-win="win-controls" class="ios-icon-btn" title="收起 / 展开">−</button>
                    <button data-close-win="win-controls" class="ios-icon-btn" title="关闭">×</button>
                </div>
            </div>
            <div class="ios-win-body text-[12px] leading-relaxed text-white/80 space-y-3">
                <div>
                    <div class="ios-section-label">透镜组合 · f₁ → f₂ (mm)</div>
                    <div class="ios-segmented" style="grid-template-columns:repeat(4,1fr)">${pairButtons}</div>
                </div>

                <div>
                    <div class="ios-section-label">准直状态</div>
                    <div class="ios-segmented" style="grid-template-columns:repeat(3,1fr)">
                        <button class="ios-seg-btn is-active" data-preset="confocal">共焦准直</button>
                        <button class="ios-seg-btn" data-preset="converge">离焦会聚</button>
                        <button class="ios-seg-btn" data-preset="diverge">离焦发散</button>
                    </div>
                </div>

                <div class="ios-group p-3 space-y-3">
                    <div>
                        <div class="flex justify-between mb-1">
                            <span>入射光斑直径 D₁</span>
                            <span class="font-mono-num text-[#5eead4]" id="ke-val-diam">1.50 mm</span>
                        </div>
                        <input id="ke-diam" type="range" class="ios-slider w-full" min="0.5" max="6.0" step="0.1" value="1.5">
                    </div>
                    <div>
                        <div class="flex justify-between items-center mb-1">
                            <span>两镜离焦量 Δz</span>
                            <span class="flex items-center gap-2">
                                <button class="text-[10.5px] text-[#5eead4] hover:underline" data-preset="confocal">回零</button>
                                <span class="font-mono-num text-[#fbbf24]" id="ke-val-defocus">0.0 mm</span>
                            </span>
                        </div>
                        <input id="ke-defocus" type="range" class="ios-slider w-full" min="-15" max="15" step="0.5" value="0">
                    </div>
                    <div>
                        <div class="flex justify-between mb-1">
                            <span>入射发散角 θ₁</span>
                            <span class="font-mono-num text-white/80" id="ke-val-div">1.50 mrad</span>
                        </div>
                        <input id="ke-div" type="range" class="ios-slider w-full" min="0" max="3.0" step="0.1" value="1.5">
                    </div>
                    <div>
                        <div class="flex justify-between mb-1">
                            <span>观测靶距离 z</span>
                            <span class="font-mono-num text-white/80" id="ke-val-screen">180 mm</span>
                        </div>
                        <input id="ke-screen" type="range" class="ios-slider w-full" min="60" max="320" step="10" value="180">
                    </div>
                </div>

                <div>
                    <div class="ios-section-label">内部实焦点 · CXY1A 空间滤波针孔</div>
                    <div class="ios-segmented" style="grid-template-columns:repeat(4,1fr)">
                        <button class="ios-seg-btn is-active" data-pinhole="0">无</button>
                        <button class="ios-seg-btn" data-pinhole="50">Ø50μm</button>
                        <button class="ios-seg-btn" data-pinhole="100">Ø100μm</button>
                        <button class="ios-seg-btn" data-pinhole="200">Ø200μm</button>
                    </div>
                </div>

                <div class="ios-group p-3 space-y-1 font-mono-num text-[11.5px]" id="ke-results"></div>
            </div>
        </section>

        <!-- 非模态 BOM 清单 -->
        <section id="win-bom" class="ios-window is-hidden" aria-label="开普勒扩束器件清单">
            <div class="ios-win-header" data-drag-handle="win-bom">
                <div class="ios-win-title"><span>器件清单 (BOM)</span></div>
                <div class="flex items-center gap-1.5" data-no-drag>
                    <button data-collapse-win="win-bom" class="ios-icon-btn">−</button>
                    <button data-close-win="win-bom" class="ios-icon-btn">×</button>
                </div>
            </div>
            <div class="ios-win-body text-[12px] text-white/80">
                ${[
                    ['laser', `LBTEK ${KEPLER_SPEC.laser.part} + ${KEPLER_SPEC.laser.adapter}`, '1064 nm ± 1 nm · ~5 mW · Ø1.5 mm 圆斑 · ≤1.5 mrad · Ø15×90 mm + Ø15→Ø25.4 mm 带夹紧耳转接环'],
                    ['l1', `麓邦 ${KEPLER_SPEC.l1.part}（前镜 f=35）`, 'N-BK7 平凸镜 · Ø25.4 mm · R 18.02 · CT 7.23 / ET 2.0 mm · AR 700–1100 nm · SM1 套筒'],
                    ['focus', 'Thorlabs CXY1A + 空间滤波针孔', '位于 L₁ 后焦面实焦点（束腰 Ø32.1 μm），可插 Ø50 / 100 / 200 μm 针孔'],
                    ['l2', `麓邦 ${KEPLER_SPEC.l2.part}（后镜 f=100）`, 'N-BK7 平凸镜 · Ø25.4 mm · R 51.50 · CT 3.59 / ET 2.0 mm · AR 700–1100 nm · SM1 套筒'],
                    ['screen', '1064 nm 红外观察靶面', '实时显示同比例出射光斑与残余发散角，可沿光轴移动验证准直度']
                ].map(([key, title, desc]) => `
                    <div class="flex gap-3 py-2 border-b border-white/10 items-center">
                        <div class="flex-1"><strong class="text-white">${title}</strong><p class="text-white/60">${desc}</p></div>
                        <button data-focus="${key}" class="ios-bar-btn">聚焦</button>
                    </div>
                `).join('')}
            </div>
        </section>

        <!-- 非模态原理窗 -->
        <section id="win-theory" class="ios-window is-hidden" aria-label="开普勒扩束原理">
            <div class="ios-win-header" data-drag-handle="win-theory">
                <div class="ios-win-title"><span>开普勒扩束镜原理与装调</span></div>
                <div class="flex items-center gap-1.5" data-no-drag>
                    <button data-collapse-win="win-theory" class="ios-icon-btn">−</button>
                    <button data-close-win="win-theory" class="ios-icon-btn">×</button>
                </div>
            </div>
            <div class="ios-win-body text-[12px] leading-relaxed text-white/80 space-y-2.5">
                <p><strong>开普勒式扩束镜（Keplerian Beam Expander）</strong>由两片正透镜（默认 f₁ = 35 mm、f₂ = 100 mm）共焦组成，主面共焦距 L₀ = f₁ + f₂。</p>
                <p><strong>平凸镜朝向与实测空气隙</strong>：两片平凸镜应保持<strong>凸面朝向平行光、平面相对朝向内部实焦点</strong>以最小化球差。1064 nm 下 N-BK7 折射率 n ≈ 1.5066，两镜平面之间的真实机械空气间距为 BFL₁ + BFL₂ ≈ 30.77 + 99.27 = <strong>130.04 mm</strong>。</p>
                <p><strong>复高斯 ABCD 传输</strong>：横向扩束倍率 M = f₂ / f₁ ≈ 2.86×，LM15-1064 的 1.50 mm 光斑扩束至约 4.29 mm，远场发散角同比压缩 2.86 倍。若需为四波剪切提供 Ø8–10 mm 光束，可切换 35→200 mm 对比（5.71× → ~8.6 mm）。</p>
                <p><strong>内部实焦点滤波</strong>：两镜间存在真实焦点，可在此安装 CXY1A 针孔滤除空间高频噪声；大功率脉冲光下需注意焦点峰值功率密度，避免击穿空气或烧蚀针孔边缘。</p>
            </div>
        </section>

        <!-- 右下角相机视角坞 -->
        <div id="camera-dock" class="ios-pill px-1.5 h-10 flex items-center gap-0.5">
            ${[['iso', '等轴测'], ['side', '侧视'], ['top', '俯视'], ['laser', '光源'], ['l1', '前镜L₁'], ['focus', '实焦点'], ['l2', '后镜L₂'], ['screen', '观测面']]
                .map(([id, label], i) => `<button class="ios-bar-btn ${i === 0 ? 'is-active' : ''}" data-cam="${id}">${label}</button>`).join('')}
        </div>
    `;
}
