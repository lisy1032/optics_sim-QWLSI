/**
 * 四波剪切波前重建与 CCD 实时采集插件入口 (QwlsiRecoveryExperiment)
 * 完整打通：连接 IUA5000KMA → 实时预览/调曝光 → 拍干涉图/拍参考帧（自动存 TIFF）→ 35 项 Zernike 波前重建
 * 未插相机时支持 8/16 位 TIFF 上传、历史实拍库一键加载与 4 套真实系统物理仿真。
 */
import { syncSliderFill, syncAllSliders } from '../../ui/controls.js';
import { QwlsiRecoveryEngine, REAL_SYSTEMS, IDEAL_TARGETS, RECOVERY_DEFAULTS } from './engine.js';
import { QwlsiRecoveryCanvas2D } from './canvas-2d.js';
import { QwlsiRecoveryScene3D } from './scene-3d.js';
import { buildRecoveryMarkup } from './template.js';

async function apiJson(url, opts) {
    const resp = await fetch(url, opts);
    const data = await resp.json().catch(() => ({ ok: false, error: `HTTP ${resp.status}` }));
    if (!resp.ok && data.ok !== false) data.ok = false;
    return data;
}

export const QwlsiRecoveryExperiment = {
    id: 'qwlsi-recovery',
    name: '四波剪切波前复原',
    shortName: '波前复原',
    summary: '连接 IUA5000KMA 实时采集拍照、TIFF 导入与 4 套真实系统 35 项 Zernike 波前重建',
    initialDarkIntensity: 0.70,

    mount({ stage, uiRoot, windowManager, prefs }) {
        uiRoot.innerHTML = buildRecoveryMarkup();
        windowManager.bindRoot(uiRoot);

        const params = { ...RECOVERY_DEFAULTS };
        let viewMode = 'standard';
        let zoomedSlot = -1;
        let uploadTestName = '';
        let uploadRefName = '';
        let ccdConnected = false;
        let pollTimer = null;
        let destroyed = false;

        const engine = new QwlsiRecoveryEngine(128);
        const canvas2D = new QwlsiRecoveryCanvas2D(uiRoot, 128);
        const scene3D = new QwlsiRecoveryScene3D(stage);
        let result = null;

        function setCamActive(key) {
            scene3D.focus(key);
            uiRoot.querySelectorAll('[data-cam]').forEach(btn => {
                btn.classList.toggle('is-active', btn.dataset.cam === key);
            });
        }

        function updateStepHighlight() {
            const s1 = uiRoot.querySelector('#qr-step-1');
            const s2 = uiRoot.querySelector('#qr-step-2');
            const s3 = uiRoot.querySelector('#qr-step-3');
            if (!s1 || !s2 || !s3) return;
            const hasReal = Boolean(uploadTestName);
            const activeCls = 'rounded-lg py-1 bg-[#5eead4]/22 text-[#5eead4] border border-[#5eead4]/35';
            const doneCls = 'rounded-lg py-1 bg-emerald-500/15 text-emerald-300';
            const idleCls = 'rounded-lg py-1 bg-white/10 text-white/60';

            s1.className = ccdConnected ? doneCls : activeCls;
            s2.className = hasReal ? doneCls : (ccdConnected ? activeCls : idleCls);
            s3.className = hasReal ? activeCls : doneCls;
        }

        function showPreviewBase64(b64, stats) {
            const img = uiRoot.querySelector('#qr-ccd-preview');
            const empty = uiRoot.querySelector('#qr-ccd-empty');
            const diag = uiRoot.querySelector('#qr-ccd-diag');
            if (img && b64) {
                img.src = 'data:image/png;base64,' + b64;
                img.classList.remove('hidden');
                if (empty) empty.classList.add('hidden');
            }
            if (diag && stats) {
                const clip = Number(stats.clip_pct || 0);
                diag.textContent = `${stats.width}×${stats.height} · 峰 ${stats.peak}/${stats.full_scale} · 过曝 ${clip.toFixed(2)}%`;
                diag.classList.remove('hidden');
                diag.classList.toggle('text-[#ff453a]', clip > 0.5);
                diag.classList.toggle('text-white/80', clip <= 0.5);
            }
        }

        function syncControlVisibility() {
            const targetObj = IDEAL_TARGETS.find(t => t.id === params.target) || IDEAL_TARGETS[0];
            const ampRow = uiRoot.querySelector('#qr-amp-row');
            const relayRows = uiRoot.querySelector('#qr-relay-rows');
            if (ampRow) ampRow.hidden = !targetObj.useAmp;
            if (relayRows) relayRows.hidden = targetObj.id !== 'relay';

            const uploadBar = uiRoot.querySelector('#qr-upload-bar');
            const uploadName = uiRoot.querySelector('#qr-upload-name');
            if (uploadBar && uploadName) {
                const hasUpload = Boolean(uploadTestName || uploadRefName);
                uploadBar.classList.toggle('hidden', !hasUpload);
                uploadName.textContent = [uploadTestName && `测:${uploadTestName}`, uploadRefName && `参:${uploadRefName}`]
                    .filter(Boolean).join(' · ');
            }
            updateStepHighlight();
        }

        function syncInputsFromParams() {
            uiRoot.querySelector('#qr-target').value = params.target;
            uiRoot.querySelector('#qr-amp').value = String(params.amplitudeNm);
            uiRoot.querySelector('#qr-spacing').value = String(params.spacingMm);
            uiRoot.querySelector('#qr-sensor').value = String(params.sensorMm);
            uiRoot.querySelector('#qr-filter').value = String(params.filterRadiusPx);
            uiRoot.querySelector('#qr-noise').value = String(params.noiseLevel);
            uiRoot.querySelector('#qr-ref-toggle').checked = Boolean(params.useReference);
            syncAllSliders(uiRoot);
            syncControlVisibility();
        }

        function updateBom(sys) {
            const body = uiRoot.querySelector('#qr-bom-body');
            if (!body) return;
            const rows = [
                ['source', `${sys.wavelengthNm} nm 光源输入`, sys.desc],
                ['mask', '焦面四孔选级与剪切标定', `剪切量 sx = ${sys.sxMm.toFixed(3)} mm · sy = ${sys.syMm.toFixed(3)} mm · 瞳像 Ø${sys.pupilDiamMm.toFixed(2)} mm`],
                ['ccd', '双镜焦距与 ToupTek IUA5000KMA', `f₁ = ${sys.f1Mm.toFixed(2)} mm · f₂ = ${sys.f2Mm.toFixed(2)} mm · 默认镜距 ${sys.defaultSpacingMm} mm · 后镜到 CCD ${sys.defaultSensorMm} mm · 3.45 μm`],
                ['wavefront', '3D 实时复原波前曲面', '光学平台前侧实时呈现 35 项 Zernike 复原波前或恢复减理想差值曲面']
            ];
            body.innerHTML = rows.map(([key, title, desc]) => `
                <div class="flex gap-3 py-2 border-b border-white/10 items-center">
                    <div class="flex-1"><strong class="text-white">${title}</strong><p class="text-white/60">${desc}</p></div>
                    <button data-focus="${key}" class="ios-bar-btn">聚焦</button>
                </div>
            `).join('');
        }

        function run(rebuild3D = false) {
            const sys = REAL_SYSTEMS[params.systemId] || REAL_SYSTEMS.ir1064_collimated;
            if (rebuild3D || scene3D.systemId !== sys.id) {
                scene3D.mount(sys.id, prefs);
                updateBom(sys);
            }

            result = engine.evaluate(params);
            canvas2D.draw(engine, result, viewMode);
            scene3D.updateWavefront(engine, result, viewMode === 'compare');
            if (zoomedSlot >= 0) renderZoomModal();

            const st = result.stats;
            const sourceTag = result.fromUpload ? `实拍 ${uploadTestName}` : '物理仿真';
            const refText = result.referenced ? '已扣参考' : '未扣参考·单帧';
            const diffNote = result.referenced ? '差值 RMS' : '图面差值 RMS';

            uiRoot.querySelector('#qr-hud-ccd').textContent = ccdConnected ? 'CCD 在线' : (result.fromUpload ? '实拍 TIFF' : '物理仿真');
            uiRoot.querySelector('#qr-hud-sys').textContent = sys.shortName;
            uiRoot.querySelector('#qr-hud-diff').textContent = `${diffNote} ${st.diff.rms.toFixed(2)} nm`;
            uiRoot.querySelector('#qr-status-banner').textContent =
                `${sourceTag} · ${sys.shortName} · ${refText} · 已比较 ${result.targetLabel} · ${diffNote} ${st.diff.rms.toFixed(2)} nm`;
            uiRoot.querySelector('#qr-sys-desc').textContent = sys.desc;
            uiRoot.querySelector('#qr-ref-state').textContent = result.referenced ? '已扣参考' : '参考扣除';

            uiRoot.querySelector('#qr-val-amp').textContent = `${params.amplitudeNm >= 0 ? '+' : ''}${params.amplitudeNm} nm`;
            uiRoot.querySelector('#qr-val-spacing').textContent = `${params.spacingMm.toFixed(1)} mm`;
            uiRoot.querySelector('#qr-val-sensor').textContent = `${params.sensorMm.toFixed(1)} mm`;
            uiRoot.querySelector('#qr-val-filter').textContent = `${params.filterRadiusPx} px`;
            uiRoot.querySelector('#qr-val-noise').textContent = `${(params.noiseLevel * 100).toFixed(1)}%`;

            uiRoot.querySelector('#qr-metrics').innerHTML = [
                ['数据来源 / 波长', `${sourceTag} · ${sys.wavelengthNm} nm`],
                ['标定剪切 sx / sy', `${sys.sxMm.toFixed(3)} / ${sys.syMm.toFixed(3)} mm`],
                ['35 项恢复 PV / RMS', `${st.rec.pv.toFixed(1)} / ${st.rec.rms.toFixed(2)} nm`],
                ['理想波前 PV / RMS', `${st.ideal.pv.toFixed(1)} / ${st.ideal.rms.toFixed(2)} nm`],
                [diffNote, `${st.diff.rms.toFixed(2)} nm (PV ${st.diff.pv.toFixed(1)} nm)`],
                ['35 项梯度拟合残差', `${(result.residualRad * 1000).toFixed(1)} mrad`]
            ].map(([k, v]) => `<div class="flex justify-between">${k}<span class="text-[#69e5be]">${v}</span></div>`).join('');

            uiRoot.querySelector('#qr-z35-top').innerHTML =
                `<div class="flex justify-between text-white/50 pb-1 border-b border-white/10"><span>35 项主成分 (Top 8)</span><span>恢复系数 (nm)</span></div>` +
                result.topModes.map(item =>
                    `<div class="flex justify-between"><span>#${item.index} ${item.label}</span><span class="text-[#fbbf24]">${item.nm >= 0 ? '+' : ''}${item.nm.toFixed(1)} nm</span></div>`
                ).join('');

            uiRoot.querySelectorAll('[data-sys]').forEach(btn => {
                btn.classList.toggle('is-active', btn.dataset.sys === params.systemId);
            });
            uiRoot.querySelectorAll('[data-view]').forEach(btn => {
                btn.classList.toggle('is-active', btn.dataset.view === viewMode);
            });
            updateStepHighlight();
        }

        function applyCcdStatus(st) {
            if (destroyed || !st) return;
            ccdConnected = Boolean(st.connected);
            const dot = uiRoot.querySelector('#qr-ccd-dot');
            const lbl = uiRoot.querySelector('#qr-ccd-label');
            const btnConn = uiRoot.querySelector('#qr-btn-connect');
            const btnDisc = uiRoot.querySelector('#qr-btn-disconnect');
            const expBar = uiRoot.querySelector('#qr-exp-bar');
            const expInput = uiRoot.querySelector('#qr-exp-ms');

            if (dot) {
                dot.className = ccdConnected
                    ? 'w-2 h-2 rounded-full bg-[#30d158] shadow-[0_0_8px_#30d158] shrink-0'
                    : 'w-2 h-2 rounded-full bg-white/35 shrink-0';
            }
            if (lbl) {
                lbl.textContent = ccdConnected
                    ? `${st.model} · 实时 (${st.exposure_ms} ms)`
                    : `${st.model || 'IUA5000KMA'} · 未连接`;
            }
            if (btnConn) btnConn.classList.toggle('hidden', ccdConnected);
            if (btnDisc) btnDisc.classList.toggle('hidden', !ccdConnected);
            if (expBar) expBar.classList.toggle('opacity-55', !ccdConnected);
            if (expInput && ccdConnected && document.activeElement !== expInput) {
                expInput.value = String(st.exposure_ms);
            }
            if (ccdConnected && st.streaming) {
                const img = uiRoot.querySelector('#qr-ccd-preview');
                const empty = uiRoot.querySelector('#qr-ccd-empty');
                if (img) {
                    img.src = `/api/ccd/preview.png?t=${Date.now()}`;
                    img.classList.remove('hidden');
                    if (empty) empty.classList.add('hidden');
                }
                if (st.stats) {
                    const diag = uiRoot.querySelector('#qr-ccd-diag');
                    const clip = Number(st.stats.clip_pct || 0);
                    if (diag) {
                        diag.textContent = `曝光 ${st.exposure_ms}ms · 峰 ${st.stats.peak}/${st.stats.full_scale} · 过曝 ${clip.toFixed(2)}%`;
                        diag.classList.remove('hidden');
                        diag.classList.toggle('text-[#ff453a]', clip > 0.5);
                        diag.classList.toggle('text-white/80', clip <= 0.5);
                    }
                }
            }
            updateStepHighlight();
        }

        async function refreshHistory() {
            try {
                const res = await apiJson('/api/ccd/history');
                if (destroyed || !res.ok) return;
                const sel = uiRoot.querySelector('#qr-history-select');
                if (!sel) return;
                const prev = sel.value;
                sel.innerHTML = res.items.length
                    ? res.items.map(it => `<option value="${it.path}">[${it.source}] ${it.time} · ${it.name}</option>`).join('')
                    : '<option value="">暂无历史 TIFF（拍照后自动存档）</option>';
                if (prev) sel.value = prev;
            } catch { /* ignore when static-only */ }
        }

        async function pollCcd() {
            if (destroyed) return;
            try {
                const st = await apiJson('/api/ccd/status');
                applyCcdStatus(st);
            } catch { /* ignore */ }
            if (!destroyed) {
                pollTimer = setTimeout(pollCcd, ccdConnected ? 320 : 2500);
            }
        }

        const onInput = e => {
            const el = e.target;
            if (el.id === 'qr-target') {
                params.target = el.value;
                const info = IDEAL_TARGETS.find(t => t.id === params.target);
                if (info && !info.useAmp) params.amplitudeNm = 0;
                else if (info?.useAmp && params.amplitudeNm === 0) params.amplitudeNm = 50;
                syncInputsFromParams();
                run(false);
                return;
            }
            if (el.id === 'qr-ref-toggle') {
                params.useReference = el.checked;
                run(false);
                return;
            }
            if (!el.classList.contains('ios-slider')) return;
            syncSliderFill(el);
            if (el.id === 'qr-amp') params.amplitudeNm = Number(el.value);
            else if (el.id === 'qr-spacing') params.spacingMm = Number(el.value);
            else if (el.id === 'qr-sensor') params.sensorMm = Number(el.value);
            else if (el.id === 'qr-filter') params.filterRadiusPx = Number(el.value);
            else if (el.id === 'qr-noise') params.noiseLevel = Number(el.value);
            run(false);
        };

        const onChange = async e => {
            const el = e.target;
            if (el.id !== 'qr-upload-test' && el.id !== 'qr-upload-ref') return;
            const file = el.files?.[0];
            if (!file) return;
            try {
                windowManager.showToast(`正在解码 ${file.name}…`);
                const res = await apiJson('/api/ccd/decode', {
                    method: 'POST',
                    body: await file.arrayBuffer()
                });
                if (!res.ok) throw new Error(res.error || '解码失败');
                const grid = Float32Array.from(res.grid128);
                if (el.id === 'qr-upload-test') {
                    uploadTestName = file.name;
                    engine.setUploadedFrames(grid, engine.uploadedRef);
                    showPreviewBase64(res.preview_b64, res.stats);
                } else {
                    uploadRefName = file.name;
                    params.useReference = true;
                    engine.setUploadedFrames(engine.uploadedTest, grid);
                }
                syncInputsFromParams();
                run(false);
                windowManager.showToast(`已载入并完成重建：${file.name}`);
            } catch (err) {
                windowManager.showToast(err.message || '图像解码失败');
            }
            el.value = '';
        };

        function renderZoomModal() {
            const win = uiRoot.querySelector('#win-qr-zoom');
            const zc = uiRoot.querySelector('#qr-zoom-canvas');
            const zt = uiRoot.querySelector('#qr-zoom-title');
            const zs = uiRoot.querySelector('#qr-zoom-stats');
            if (!win || !zc || zoomedSlot < 0) return;
            const cfg = canvas2D.drawZoomed(zc, zoomedSlot);
            if (!cfg) return;
            if (zt) zt.textContent = cfg.title;
            if (zs) {
                zs.textContent = cfg.stats
                    ? `RMS ${cfg.stats.rms.toFixed(2)} ${cfg.unit} · PV ${cfg.stats.pv.toFixed(2)} ${cfg.unit} · 对称量程 ±${cfg.limit.toFixed(1)} ${cfg.unit}`
                    : (uiRoot.querySelector(`#qr-foot-${zoomedSlot}`)?.textContent || '');
            }
            win.classList.remove('is-hidden');
        }

        const onClick = async e => {
            const zoomEl = e.target.closest('[data-zoom-slot]');
            if (zoomEl) {
                zoomedSlot = Number(zoomEl.dataset.zoomSlot);
                renderZoomModal();
                return;
            }
            const btn = e.target.closest('button');
            if (!btn) return;
            const d = btn.dataset;
            if (d.closeZoom !== undefined) {
                zoomedSlot = -1;
                uiRoot.querySelector('#win-qr-zoom')?.classList.add('is-hidden');
                return;
            }
            if (d.closeWin) windowManager.toggle(d.closeWin, false);
            else if (d.collapseWin) windowManager.collapse(d.collapseWin);
            else if (d.expandWin) windowManager.expand(d.expandWin);
            else if (d.cam || d.focus) setCamActive(d.cam || d.focus);
            else if (d.sys && REAL_SYSTEMS[d.sys]) {
                const sys = REAL_SYSTEMS[d.sys];
                params.systemId = sys.id;
                params.spacingMm = sys.defaultSpacingMm;
                params.sensorMm = sys.defaultSensorMm;
                syncInputsFromParams();
                run(true);
            } else if (d.view) {
                viewMode = d.view;
                run(false);
            } else if (d.ccd === 'connect') {
                windowManager.showToast('正在连接 IUA5000KMA…');
                const res = await apiJson('/api/ccd/connect', { method: 'POST' });
                if (res.status) applyCcdStatus(res.status);
                windowManager.showToast(res.ok ? '已连接 IUA5000KMA 相机' : (res.error || '相机未连接'));
                clearTimeout(pollTimer);
                pollTimer = setTimeout(pollCcd, 250);
            } else if (d.ccd === 'disconnect') {
                const res = await apiJson('/api/ccd/disconnect', { method: 'POST' });
                if (res.status) applyCcdStatus(res.status);
                windowManager.showToast('已断开 CCD 连接');
            } else if (d.exp) {
                if (!ccdConnected) { windowManager.showToast('请先连接 CCD 相机'); return; }
                const body = d.exp === 'auto' ? { auto: true }
                    : d.exp === 'min' ? { minimum: true }
                    : d.exp === 'half' ? { factor: 0.5 }
                    : d.exp === 'double' ? { factor: 2.0 }
                    : { ms: Number(uiRoot.querySelector('#qr-exp-ms').value) || 10 };
                const res = await apiJson('/api/ccd/exposure', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
                });
                windowManager.showToast(res.ok ? '已更新曝光参数' : (res.error || '曝光设置失败'));
            } else if (d.ccd === 'snap-test' || d.ccd === 'snap-ref') {
                const isRef = d.ccd === 'snap-ref';
                if (!ccdConnected) {
                    windowManager.showToast('未检测到实体 CCD：已切回物理仿真并更新分析（插上相机点击「连接 CCD」即可实拍）');
                    if (isRef) { params.useReference = true; syncInputsFromParams(); }
                    run(false);
                    return;
                }
                const res = await apiJson('/api/ccd/capture', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ save: true, role: isRef ? '参考帧' : '干涉图', systemId: params.systemId })
                });
                if (!res.ok) { windowManager.showToast(res.error || '拍照失败'); return; }
                const grid = Float32Array.from(res.grid128);
                if (isRef) {
                    uploadRefName = res.filename;
                    params.useReference = true;
                    engine.setUploadedFrames(engine.uploadedTest, grid);
                } else {
                    uploadTestName = res.filename;
                    engine.setUploadedFrames(grid, engine.uploadedRef);
                    showPreviewBase64(res.preview_b64, res.stats);
                }
                syncInputsFromParams();
                run(false);
                refreshHistory();
                windowManager.showToast(`已保存 ${res.filename} 并完成 35 项波前重建`);
            } else if (d.history) {
                const sel = uiRoot.querySelector('#qr-history-select');
                const path = sel?.value;
                if (!path) { windowManager.showToast('暂无可选历史 TIFF'); return; }
                const res = await apiJson('/api/ccd/load', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path })
                });
                if (!res.ok) { windowManager.showToast(res.error || '读取历史 TIFF 失败'); return; }
                const grid = Float32Array.from(res.grid128);
                if (d.history === 'ref') {
                    uploadRefName = res.filename;
                    params.useReference = true;
                    engine.setUploadedFrames(engine.uploadedTest, grid);
                } else {
                    uploadTestName = res.filename;
                    engine.setUploadedFrames(grid, engine.uploadedRef);
                    showPreviewBase64(res.preview_b64, res.stats);
                }
                syncInputsFromParams();
                run(false);
                windowManager.showToast(`已载入历史 TIFF：${res.filename}`);
            } else if (d.export === 'json' && result) {
                const payload = {
                    exported_at: new Date().toISOString(),
                    system: result.system.name,
                    wavelength_nm: result.system.wavelengthNm,
                    shear_mm: [result.system.sxMm, result.system.syMm],
                    pupil_diam_mm: result.system.pupilDiamMm,
                    referenced: result.referenced,
                    source: result.fromUpload ? uploadTestName : 'simulation',
                    target: result.targetLabel,
                    spacing_mm: result.spacingMm,
                    sensor_mm: result.sensorMm,
                    stats_nm: {
                        recovered: result.stats.rec,
                        ideal: result.stats.ideal,
                        difference: result.stats.diff
                    },
                    residual_rad: result.residualRad,
                    zernike_35_nm: Array.from(result.coeffNm, v => Number(v.toFixed(3)))
                };
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `qwlsi_${result.system.id}_Z35.json`;
                a.click();
                URL.revokeObjectURL(url);
                windowManager.showToast('已导出 35 项 Zernike 报告 JSON');
            } else if (d.export === 'png' && result) {
                const out = document.createElement('canvas');
                const tile = 320, pad = 16, hdr = 44;
                out.width = tile * 4 + pad * 5;
                out.height = tile + pad * 2 + hdr;
                const ctx = out.getContext('2d');
                ctx.fillStyle = '#09111d';
                ctx.fillRect(0, 0, out.width, out.height);
                ctx.fillStyle = '#69e5be';
                ctx.font = 'bold 16px sans-serif';
                ctx.fillText(uiRoot.querySelector('#qr-status-banner')?.textContent || '四波剪切波前重建', pad, 28);
                canvas2D.slots.forEach((slot, i) => {
                    if (!slot.canvas) return;
                    const x = pad + i * (tile + pad);
                    ctx.fillStyle = '#e2e8f0';
                    ctx.font = '13px sans-serif';
                    ctx.fillText(slot.titleEl?.textContent || `0${i + 1}`, x, hdr + 6);
                    ctx.drawImage(slot.canvas, x, hdr + 14, tile, tile);
                });
                const url = out.toDataURL('image/png');
                const a = document.createElement('a');
                a.href = url;
                a.download = `qwlsi_${result.system.id}_${viewMode}.png`;
                a.click();
                windowManager.showToast('已导出四联高清波前图 PNG');
            } else if (d.clearUpload !== undefined) {
                uploadTestName = '';
                uploadRefName = '';
                engine.setUploadedFrames(null, null);
                syncControlVisibility();
                run(false);
            }
        };

        const onKeyDown = e => {
            if (e.key === 'Escape' && zoomedSlot >= 0) {
                zoomedSlot = -1;
                uiRoot.querySelector('#win-qr-zoom')?.classList.add('is-hidden');
            }
        };

        stage.onUserOrbit = () => uiRoot.querySelector('[data-cam].is-active')?.classList.remove('is-active');
        uiRoot.addEventListener('input', onInput);
        uiRoot.addEventListener('change', onChange);
        uiRoot.addEventListener('click', onClick);
        window.addEventListener('keydown', onKeyDown);

        syncInputsFromParams();
        run(true);
        refreshHistory();
        pollCcd();

        stage.setLaptopFeed({
            expName: '四波剪切波前复原',
            panes: canvas2D.panes,
            getStatus: () => `${result.system.shortName} · ${result.targetLabel} · 差值 RMS ${result.stats.diff.rms.toFixed(1)} nm`
        });

        return {
            onPrefsChange(next) { scene3D.syncPrefs(next); },
            onLightChange() { scene3D.syncPrefs(prefs); },
            reset() {
                Object.assign(params, RECOVERY_DEFAULTS);
                viewMode = 'standard';
                uploadTestName = '';
                uploadRefName = '';
                engine.setUploadedFrames(null, null);
                syncInputsFromParams();
                run(true);
                setCamActive('iso');
                windowManager.showToast('已重置波前重建参数');
            },
            resetCamera() { setCamActive('iso'); },
            unmount() {
                destroyed = true;
                clearTimeout(pollTimer);
                uiRoot.removeEventListener('input', onInput);
                uiRoot.removeEventListener('change', onChange);
                uiRoot.removeEventListener('click', onClick);
                window.removeEventListener('keydown', onKeyDown);
                stage.onUserOrbit = null;
                canvas2D.destroy();
                scene3D.destroy();
                windowManager.clearBindings();
                uiRoot.replaceChildren();
            }
        };
    }
};
