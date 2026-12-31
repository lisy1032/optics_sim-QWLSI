/**
 * 四波剪切波前重建与 CCD 实时采集工作台 UI 模板
 * 流程：① 连接 CCD 调曝光 → ② 拍干涉图/拍参考帧（或导入 8/16 位 TIFF）→ ③ 35 项 Zernike 波前重建与差值分析
 */
import { REAL_SYSTEMS, IDEAL_TARGETS, RECOVERY_DEFAULTS } from './engine.js';

export function buildRecoveryMarkup() {
    const sysList = Object.values(REAL_SYSTEMS);
    const sysButtons = sysList.map((s, i) => `
        <button class="ios-tile ${i === 0 ? 'is-active' : ''} py-1.5 px-2 text-[11px] font-medium text-center" data-sys="${s.id}" title="${s.desc}">${s.shortName}</button>
    `).join('');

    const targetOptions = IDEAL_TARGETS.map(t => `<option value="${t.id}">${t.label}</option>`).join('');

    return `
        <header class="fixed top-4 left-4 z-30 flex items-center gap-2 max-w-[calc(100vw-32px)] pointer-events-none">
            <div class="ios-pill px-3.5 h-10 flex items-center gap-2.5 pointer-events-auto max-w-full overflow-hidden">
                <div id="exp-switcher-slot" class="flex items-center">
                    <h1 class="text-[13px] font-semibold tracking-tight text-white whitespace-nowrap">四波剪切波前复原</h1>
                </div>
                <span class="ios-bar-sep"></span>
                <div class="flex items-center gap-2 text-[11.5px] font-mono-num text-white/80 whitespace-nowrap overflow-hidden">
                    <span id="qr-hud-ccd" class="text-white/55">CCD 仿真</span>
                    <span class="text-white/25">·</span>
                    <span id="qr-hud-sys" class="text-[#69e5be]">1064 准直 100→35</span>
                    <span class="text-white/25">·</span>
                    <span id="qr-hud-diff" class="text-[#fbbf24]">差值 RMS -- nm</span>
                </div>
            </div>
        </header>

        <!-- 浮动四联观测窗 -->
        <section id="win-planes" class="ios-window" aria-label="波前重建观测">
            <div class="ios-win-header" data-drag-handle="win-planes">
                <div class="ios-win-title flex items-center gap-3 min-w-0">
                    <span id="qr-status-banner" class="truncate text-[#69e5be]">准备就绪 · 支持 IUA5000KMA 实采 / TIFF 导入 / 物理仿真</span>
                </div>
                <div class="flex items-center gap-1.5" data-no-drag>
                    <button data-export="png" class="ios-bar-btn px-2 py-0.5 text-[11px]" title="导出四联高清波前图 PNG">导出图</button>
                    <button data-export="json" class="ios-bar-btn px-2 py-0.5 text-[11px]" title="导出 35 项 Zernike 系数与统计 JSON">导出数据</button>
                    <button data-expand-win="win-planes" class="ios-icon-btn" title="放大 / 还原">⤢</button>
                    <button data-collapse-win="win-planes" class="ios-icon-btn" title="收起 / 展开">−</button>
                    <button data-close-win="win-planes" class="ios-icon-btn" title="关闭">×</button>
                </div>
            </div>
            <div class="ios-win-body">
                <div class="qw-planes">
                    ${[0, 1, 2, 3].map(i => `
                        <div class="min-w-0 rounded-xl bg-[#0b1320]/75 border border-white/10 p-2 flex flex-col gap-1.5">
                            <div class="flex items-center justify-between gap-1 text-[11.5px] leading-tight">
                                <span id="qr-title-${i}" class="font-medium text-white/90 truncate">图 0${i + 1}</span>
                                <span id="qr-span-${i}" class="font-mono-num text-[11px] font-semibold text-[#69e5be] shrink-0">--</span>
                            </div>
                            <div class="plane-frame cursor-zoom-in" data-zoom-slot="${i}" title="点击放大查看高清波前图">
                                <canvas id="qr-slot-${i}" width="512" height="512" class="w-full h-full"></canvas>
                            </div>
                            <div id="qr-foot-${i}" class="text-[10.5px] font-mono-num text-white/60 text-center truncate">--</div>
                        </div>
                    `).join('')}
                </div>
            </div>
        </section>

        <!-- 点击任意波前图弹出的高清非模态放大检视窗 -->
        <section id="win-qr-zoom" class="ios-window is-hidden" style="top:64px;left:280px;width:580px;max-width:calc(100vw - 40px);z-index:45;" aria-label="波前图高清放大检视">
            <div class="ios-win-header" data-drag-handle="win-qr-zoom">
                <div class="ios-win-title"><span id="qr-zoom-title">波前图高清检视</span></div>
                <div class="flex items-center gap-1.5" data-no-drag>
                    <button data-close-zoom class="ios-icon-btn" title="关闭 (Esc)">×</button>
                </div>
            </div>
            <div class="ios-win-body p-3 space-y-2">
                <div class="rounded-xl overflow-hidden border border-white/15 bg-[#152435] aspect-square w-full">
                    <canvas id="qr-zoom-canvas" width="840" height="840" class="w-full h-full block"></canvas>
                </div>
                <div id="qr-zoom-stats" class="text-[12px] font-mono-num text-[#69e5be] text-center"></div>
            </div>
        </section>

        <!-- 右侧控制台：三步式 CCD 实采 + 波前重建 -->
        <section id="win-controls" class="ios-window" aria-label="CCD 采集与波前重建控制">
            <div class="ios-win-header" data-drag-handle="win-controls">
                <div class="ios-win-title"><span>CCD 采集 · 波前重建</span></div>
                <div class="flex items-center gap-1.5" data-no-drag>
                    <button data-collapse-win="win-controls" class="ios-icon-btn">−</button>
                    <button data-close-win="win-controls" class="ios-icon-btn">×</button>
                </div>
            </div>
            <div class="ios-win-body text-[12px] leading-relaxed text-white/80 space-y-3">
                <!-- 流程步骤条 -->
                <div class="grid grid-cols-3 gap-1 text-[10.5px] text-center font-medium">
                    <div id="qr-step-1" class="rounded-lg py-1 bg-white/10 text-white/75">① 连接 CCD</div>
                    <div id="qr-step-2" class="rounded-lg py-1 bg-white/10 text-white/75">② 拍照 / 选图</div>
                    <div id="qr-step-3" class="rounded-lg py-1 bg-[#5eead4]/20 text-[#5eead4]">③ 波前分析</div>
                </div>

                <!-- 步骤 ①：CCD 实时连接、预览与曝光控制 -->
                <div class="ios-group p-3 space-y-2">
                    <div class="flex items-center justify-between gap-2">
                        <span class="flex items-center gap-1.5 text-[11.5px] font-semibold text-white">
                            <span id="qr-ccd-dot" class="w-2 h-2 rounded-full bg-white/35 shrink-0"></span>
                            <span id="qr-ccd-label">IUA5000KMA · 未连接</span>
                        </span>
                        <div class="flex gap-1">
                            <button id="qr-btn-connect" data-ccd="connect" class="ios-bar-btn px-2 py-0.5 text-[11px] text-[#5eead4]">连接 CCD</button>
                            <button id="qr-btn-disconnect" data-ccd="disconnect" class="ios-bar-btn px-2 py-0.5 text-[11px] hidden">断开</button>
                        </div>
                    </div>

                    <!-- 实时/最近采集画面预览 -->
                    <div class="relative rounded-lg overflow-hidden bg-[#060c16] border border-white/10 h-[112px] flex items-center justify-center">
                        <img id="qr-ccd-preview" alt="CCD 实时预览" class="max-w-full max-h-full object-contain hidden" />
                        <div id="qr-ccd-empty" class="text-[11px] text-white/45 text-center px-3">
                            未连接实体相机 · 当前运行物理仿真<br>连接 USB 相机或导入实拍 TIFF 即可实测
                        </div>
                        <div id="qr-ccd-diag" class="absolute left-1.5 bottom-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono-num text-white/80 hidden"></div>
                    </div>

                    <!-- 曝光快捷控制（连接 CCD 后启用） -->
                    <div id="qr-exp-bar" class="space-y-1.5 opacity-55">
                        <div class="grid grid-cols-4 gap-1">
                            <button data-exp="auto" class="ios-bar-btn py-1 text-[10.5px]">自动曝光</button>
                            <button data-exp="min" class="ios-bar-btn py-1 text-[10.5px]">最短曝光</button>
                            <button data-exp="half" class="ios-bar-btn py-1 text-[10.5px]">÷2</button>
                            <button data-exp="double" class="ios-bar-btn py-1 text-[10.5px]">×2</button>
                        </div>
                        <div class="flex items-center gap-1.5">
                            <span class="text-[11px] text-white/60 shrink-0">曝光</span>
                            <input id="qr-exp-ms" type="number" step="0.5" min="0.1" value="10" class="w-16 bg-[#141b26] border border-white/15 rounded px-1.5 py-0.5 text-[11px] font-mono-num text-white outline-none">
                            <span class="text-[11px] text-white/50">ms</span>
                            <button data-exp="apply" class="ios-bar-btn px-2 py-0.5 text-[10.5px] ml-auto">应用</button>
                        </div>
                    </div>

                    <!-- 步骤 ②：一键拍照并重建 / 拍参考帧 -->
                    <div class="grid grid-cols-2 gap-1.5 pt-1">
                        <button id="qr-btn-snap-test" data-ccd="snap-test" class="py-1.5 px-2 rounded-lg bg-[#5eead4]/20 hover:bg-[#5eead4]/30 border border-[#5eead4]/40 text-[#5eead4] font-semibold text-[11.5px] transition">拍干涉图并分析</button>
                        <button id="qr-btn-snap-ref" data-ccd="snap-ref" class="py-1.5 px-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white/85 font-medium text-[11.5px] transition">拍参考帧</button>
                    </div>

                    <!-- 离线导入 8/16 位 TIFF 或历史库一键加载 -->
                    <div class="grid grid-cols-2 gap-1.5">
                        <label class="ios-bar-btn text-center cursor-pointer py-1 text-[11px]">
                            导入 TIFF / 图(测)
                            <input id="qr-upload-test" type="file" accept=".tif,.tiff,image/tiff,image/png,image/jpeg,image/bmp" hidden>
                        </label>
                        <label class="ios-bar-btn text-center cursor-pointer py-1 text-[11px]">
                            导入参考 TIFF
                            <input id="qr-upload-ref" type="file" accept=".tif,.tiff,image/tiff,image/png,image/jpeg,image/bmp" hidden>
                        </label>
                    </div>

                    <div id="qr-history-row" class="flex items-center gap-1.5 pt-0.5">
                        <select id="qr-history-select" class="flex-1 min-w-0 bg-[#141b26] border border-white/15 rounded px-1.5 py-1 text-[11px] text-white/85 outline-none">
                            <option value="">历史实拍 TIFF（点击刷新）</option>
                        </select>
                        <button data-history="test" class="ios-bar-btn px-1.5 py-1 text-[10.5px] shrink-0" title="作为测试干涉图载入并重建">载入</button>
                        <button data-history="ref" class="ios-bar-btn px-1.5 py-1 text-[10.5px] shrink-0" title="设为参考帧">设参</button>
                    </div>

                    <div id="qr-upload-bar" class="hidden flex items-center justify-between text-[11px] text-[#69e5be] pt-0.5">
                        <span id="qr-upload-name" class="truncate"></span>
                        <button data-clear-upload class="text-white/70 hover:text-white underline shrink-0 ml-2">切回仿真</button>
                    </div>
                </div>

                <!-- 步骤 ③：4 套真实系统光路 -->
                <div>
                    <div class="ios-section-label">真实系统光路（独立参数与标定）</div>
                    <div class="grid grid-cols-2 gap-1.5">${sysButtons}</div>
                    <div id="qr-sys-desc" class="mt-1.5 text-[11px] text-white/55 leading-snug"></div>
                </div>

                <!-- 波前视图切换 -->
                <div>
                    <div class="ios-section-label">波前图面视图</div>
                    <div class="ios-segmented" style="grid-template-columns:repeat(3,1fr)">
                        <button class="ios-seg-btn is-active" data-view="standard">四图重建</button>
                        <button class="ios-seg-btn" data-view="compare">查看差值</button>
                        <button class="ios-seg-btn" data-view="capture">干涉/频谱</button>
                    </div>
                </div>

                <!-- 理想波前（CCD 坐标）对照 -->
                <div class="ios-group p-3 space-y-2.5">
                    <div class="flex items-center justify-between">
                        <span class="text-[11px] font-semibold text-white/60 uppercase tracking-wider">理想波前对照</span>
                        <label class="inline-flex items-center gap-1.5 cursor-pointer">
                            <input id="qr-ref-toggle" type="checkbox" class="accent-[#5eead4] w-3.5 h-3.5">
                            <span id="qr-ref-state" class="text-[11px] text-white/70">参考扣除</span>
                        </label>
                    </div>
                    <div class="flex items-center gap-2">
                        <label for="qr-target" class="text-[11.5px] shrink-0">目标波前</label>
                        <select id="qr-target" class="flex-1 bg-[#1c2330] border border-white/15 rounded-lg px-2 py-1 text-[12px] text-white outline-none">
                            ${targetOptions}
                        </select>
                    </div>
                    <div id="qr-amp-row">
                        <div class="flex justify-between text-[11.5px] mb-0.5">
                            <span>目标系数 (nm)</span>
                            <span class="font-mono-num text-[#fbbf24]" id="qr-val-amp">0 nm</span>
                        </div>
                        <input id="qr-amp" type="range" class="ios-slider w-full" min="-400" max="400" step="10" value="${RECOVERY_DEFAULTS.amplitudeNm}">
                    </div>
                    <div id="qr-relay-rows" class="space-y-2">
                        <div>
                            <div class="flex justify-between text-[11.5px] mb-0.5">
                                <span>镜间距 (mm)</span>
                                <span class="font-mono-num text-[#5eead4]" id="qr-val-spacing">${RECOVERY_DEFAULTS.spacingMm.toFixed(1)} mm</span>
                            </div>
                            <input id="qr-spacing" type="range" class="ios-slider w-full" min="80" max="220" step="0.5" value="${RECOVERY_DEFAULTS.spacingMm}">
                        </div>
                        <div>
                            <div class="flex justify-between text-[11.5px] mb-0.5">
                                <span>后镜到 CCD (mm)</span>
                                <span class="font-mono-num text-white/80" id="qr-val-sensor">${RECOVERY_DEFAULTS.sensorMm.toFixed(1)} mm</span>
                            </div>
                            <input id="qr-sensor" type="range" class="ios-slider w-full" min="20" max="90" step="0.5" value="${RECOVERY_DEFAULTS.sensorMm}">
                        </div>
                    </div>
                    <div>
                        <div class="flex justify-between text-[11.5px] mb-0.5">
                            <span>侧带滤波半径 r</span>
                            <span class="font-mono-num text-[#fbbf24]" id="qr-val-filter">9 px</span>
                        </div>
                        <input id="qr-filter" type="range" class="ios-slider w-full" min="4" max="12" step="1" value="${RECOVERY_DEFAULTS.filterRadiusPx}">
                    </div>
                    <div>
                        <div class="flex justify-between text-[11.5px] mb-0.5">
                            <span>仿真读出噪声</span>
                            <span class="font-mono-num text-white/80" id="qr-val-noise">1.2%</span>
                        </div>
                        <input id="qr-noise" type="range" class="ios-slider w-full" min="0" max="0.10" step="0.004" value="${RECOVERY_DEFAULTS.noiseLevel}">
                    </div>
                </div>

                <!-- 定量指标与前 8 阶 Zernike 系数 -->
                <div class="ios-group p-3 space-y-1 font-mono-num text-[11.5px]" id="qr-metrics"></div>
                <div class="ios-group p-3 space-y-1 font-mono-num text-[11px]" id="qr-z35-top"></div>
            </div>
        </section>

        <!-- 非模态 BOM -->
        <section id="win-bom" class="ios-window is-hidden" aria-label="系统器件清单">
            <div class="ios-win-header" data-drag-handle="win-bom">
                <div class="ios-win-title"><span>当前真实系统参数与硬件</span></div>
                <div class="flex items-center gap-1.5" data-no-drag>
                    <button data-collapse-win="win-bom" class="ios-icon-btn">−</button>
                    <button data-close-win="win-bom" class="ios-icon-btn">×</button>
                </div>
            </div>
            <div class="ios-win-body text-[12px] text-white/80" id="qr-bom-body"></div>
        </section>

        <!-- 非模态原理窗 -->
        <section id="win-theory" class="ios-window is-hidden" aria-label="波前重建原理">
            <div class="ios-win-header" data-drag-handle="win-theory">
                <div class="ios-win-title"><span>CCD 采集与 35 项波前重建流程</span></div>
                <div class="flex items-center gap-1.5" data-no-drag>
                    <button data-collapse-win="win-theory" class="ios-icon-btn">−</button>
                    <button data-close-win="win-theory" class="ios-icon-btn">×</button>
                </div>
            </div>
            <div class="ios-win-body text-[12px] leading-relaxed text-white/80 space-y-2.5">
                <p><strong>步骤 ① 连接 CCD 与调曝光</strong>：本地服务通过 <code>ccd_sdk/toupcam.dll</code> 直连 ToupTek <code>IUA5000KMA</code> 单色工业相机，实时显示预览图、质心位置与过曝标红（确保 <code>clip % = 0%</code>，防止条纹削顶）。</p>
                <p><strong>步骤 ② 拍照存档与参考帧扣除</strong>：点击「拍参考帧」采集同光路参考干涉图并自动启用 <code>fields *= bg.conj()</code> 扣除静态系统像差；再点击「拍干涉图并分析」，自动归档 8/16 位无损 <code>.tif</code> 至 <code>captures/</code> 目录并送入重建内核。亦支持直接导入或回看历史 <code>.tif</code> 相机原图。</p>
                <p><strong>步骤 ③ 35 项 Zernike 最小二乘重建</strong>：从二维频谱提取 X/Y 双向载波侧带做逆傅里叶解调与二维相位解包裹，按四点剪切平均差分矩阵求解 33 项非倾斜 Zernike 系数，输出 <code>01_X</code>、<code>02_Y</code>、<code>03_Z35</code>、<code>04_ideal</code> 与 <code>05_difference</code> 并同步渲染 3D 复原波前曲面。</p>
            </div>
        </section>

        <!-- 相机视角坞 -->
        <div id="camera-dock" class="ios-pill px-1.5 h-10 flex items-center gap-0.5">
            ${[['iso', '等轴测'], ['wavefront', '3D波前'], ['side', '侧视'], ['top', '俯视'], ['source', '光源'], ['mask', '四孔'], ['ccd', '相机']]
                .map(([id, label], i) => `<button class="ios-bar-btn ${i === 0 ? 'is-active' : ''}" data-cam="${id}">${label}</button>`).join('')}
        </div>
    `;
}
