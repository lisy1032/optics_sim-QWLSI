/**
 * 开普勒扩束镜实验插件入口 (KeplerExpanderExperiment)
 */
import { syncSliderFill, syncAllSliders } from '../../ui/controls.js';
import { KEPLER_DEFAULTS, KEPLER_PRESET_PAIRS, computeKeplerLayout } from './engine.js';
import { KeplerCanvas2D } from './canvas-2d.js';
import { KeplerScene3D } from './scene-3d.js';
import { buildKeplerMarkup } from './template.js';

export const KeplerExpanderExperiment = {
    id: 'kepler-expander',
    name: '开普勒扩束镜',
    shortName: '开普勒扩束',
    summary: '1064 nm · Ø1.5 mm 入射，35/100 mm 双正镜高斯 ABCD 扩束与空间滤波',
    initialDarkIntensity: 0.65,

    mount({ stage, uiRoot, windowManager, prefs }) {
        uiRoot.innerHTML = buildKeplerMarkup();
        windowManager.bindRoot(uiRoot);

        const params = { ...KEPLER_DEFAULTS };
        const canvas2D = new KeplerCanvas2D(uiRoot);
        const scene3D = new KeplerScene3D(stage, canvas2D);
        let layout = computeKeplerLayout(params);

        function setCamActive(key) {
            scene3D.focus(key);
            uiRoot.querySelectorAll('[data-cam]').forEach(btn => {
                btn.classList.toggle('is-active', btn.dataset.cam === key);
            });
        }

        function syncButtons() {
            const pairId = `${params.f1Nom}-${params.f2Nom}`;
            uiRoot.querySelectorAll('[data-pair]').forEach(btn => {
                btn.classList.toggle('is-active', btn.dataset.pair === pairId);
            });
            const active = Math.abs(params.defocusMm) < 0.15 ? 'confocal'
                : params.defocusMm > 0 ? 'converge' : 'diverge';
            uiRoot.querySelectorAll('[data-preset]').forEach(btn => {
                if (!btn.classList.contains('ios-seg-btn')) return;
                btn.classList.toggle('is-active', btn.dataset.preset === active);
            });
            uiRoot.querySelectorAll('[data-pinhole]').forEach(btn => {
                btn.classList.toggle('is-active', Number(btn.dataset.pinhole) === params.pinholeUm);
            });
        }

        function update() {
            layout = computeKeplerLayout(params);
            canvas2D.draw(layout);
            scene3D.updateLayout(layout);

            uiRoot.querySelector('#ke-hud-diam').textContent = `${layout.inputDiamMm.toFixed(2)} → ${layout.outDiamAtScreen.toFixed(2)} mm`;
            uiRoot.querySelector('#ke-hud-regime').textContent = layout.regime;
            uiRoot.querySelector('#ke-pair-span').textContent = `${layout.f1Nom} → ${layout.f2Nom} mm (${layout.magnification.toFixed(2)}×)`;
            uiRoot.querySelector('#ke-in-span').textContent = `Ø${layout.inputDiamMm.toFixed(2)} mm`;
            uiRoot.querySelector('#ke-out-span').textContent = `Ø${layout.outDiamAtScreen.toFixed(2)} mm`;
            uiRoot.querySelector('#ke-val-diam').textContent = `${params.inputDiamMm.toFixed(2)} mm`;
            uiRoot.querySelector('#ke-val-defocus').textContent = `${params.defocusMm >= 0 ? '+' : ''}${params.defocusMm.toFixed(1)} mm`;
            uiRoot.querySelector('#ke-val-div').textContent = `${params.inputDivMrad.toFixed(2)} mrad`;
            uiRoot.querySelector('#ke-val-screen').textContent = `${params.screenDistMm} mm`;

            const rStr = Number.isFinite(layout.outRadiusOfCurvMm)
                ? `${(layout.outRadiusOfCurvMm / 1000).toFixed(2)} m`
                : '∞ (准直平面波)';

            uiRoot.querySelector('#ke-results').innerHTML = [
                ['扩束倍率 M (f₂/f₁)', `${layout.magnification.toFixed(3)}×`],
                ['f₁ / f₂ (1064 nm)', `${layout.f1.toFixed(2)} / ${layout.f2.toFixed(2)} mm`],
                ['主面间距 L (共焦+Δz)', `${layout.spacing.toFixed(2)} mm`],
                ['平面空气隙 (BFL₁+BFL₂)', `${layout.airGapMm.toFixed(2)} mm`],
                ['实焦点束腰 Ø2w₀', `${layout.waistDiamUm.toFixed(1)} μm`],
                ['焦点峰值光强 (5 mW)', `${layout.focusPeakWcm2.toFixed(0)} W/cm²`],
                ['观测面光斑 Ø', `${layout.outDiamAtScreen.toFixed(2)} mm`],
                ['出射发散角 θ₂', `${layout.outputDivMrad.toFixed(2)} mrad`],
                ['出射波前曲率 R', rStr],
                ...(params.pinholeUm > 0 ? [['针孔透过率', `${(layout.pinholeTransmission * 100).toFixed(1)}%`]] : [])
            ].map(([k, v]) => `<div class="flex justify-between">${k}<span class="text-[#5eead4]">${v}</span></div>`).join('');

            syncButtons();
        }

        const onInput = e => {
            const el = e.target;
            if (!el.classList.contains('ios-slider')) return;
            syncSliderFill(el);
            if (el.id === 'ke-diam') params.inputDiamMm = Number(el.value);
            else if (el.id === 'ke-defocus') params.defocusMm = Number(el.value);
            else if (el.id === 'ke-div') params.inputDivMrad = Number(el.value);
            else if (el.id === 'ke-screen') params.screenDistMm = Number(el.value);
            update();
        };

        const onClick = e => {
            const btn = e.target.closest('button');
            if (!btn) return;
            const d = btn.dataset;
            if (d.closeWin) windowManager.toggle(d.closeWin, false);
            else if (d.collapseWin) windowManager.collapse(d.collapseWin);
            else if (d.expandWin) windowManager.expand(d.expandWin);
            else if (d.cam || d.focus) setCamActive(d.cam || d.focus);
            else if (d.pair) {
                const pair = KEPLER_PRESET_PAIRS.find(item => item.id === d.pair);
                if (pair) {
                    params.f1Nom = pair.f1Nom;
                    params.f2Nom = pair.f2Nom;
                    update();
                }
            } else if (d.preset) {
                params.defocusMm = d.preset === 'confocal' ? 0 : d.preset === 'converge' ? 6 : -6;
                const slider = uiRoot.querySelector('#ke-defocus');
                if (slider) { slider.value = String(params.defocusMm); syncSliderFill(slider); }
                update();
            } else if (d.pinhole !== undefined) {
                params.pinholeUm = Number(d.pinhole);
                update();
            }
        };

        stage.onUserOrbit = () => uiRoot.querySelector('[data-cam].is-active')?.classList.remove('is-active');
        uiRoot.addEventListener('input', onInput);
        uiRoot.addEventListener('click', onClick);

        canvas2D.draw(layout);
        scene3D.mount(layout, prefs);
        syncAllSliders(uiRoot);
        update();
        setCamActive('iso');

        stage.setLaptopFeed({
            expName: '开普勒扩束镜',
            panes: canvas2D.panes,
            getStatus: () => `1064 nm · ${layout.inputDiamMm.toFixed(1)}→${layout.outDiamAtScreen.toFixed(2)} mm · 空气隙 ${layout.airGapMm.toFixed(1)} mm`
        });

        return {
            onPrefsChange(next) { scene3D.syncPrefs(next); },
            onLightChange() { scene3D.syncLighting(); },
            reset() {
                Object.assign(params, KEPLER_DEFAULTS);
                uiRoot.querySelector('#ke-diam').value = String(params.inputDiamMm);
                uiRoot.querySelector('#ke-defocus').value = String(params.defocusMm);
                uiRoot.querySelector('#ke-div').value = String(params.inputDivMrad);
                uiRoot.querySelector('#ke-screen').value = String(params.screenDistMm);
                syncAllSliders(uiRoot);
                update();
                setCamActive('iso');
                windowManager.showToast('已重置开普勒扩束镜');
            },
            resetCamera() { setCamActive('iso'); },
            unmount() {
                uiRoot.removeEventListener('input', onInput);
                uiRoot.removeEventListener('click', onClick);
                stage.onUserOrbit = null;
                canvas2D.destroy();
                scene3D.destroy();
                windowManager.clearBindings();
                uiRoot.replaceChildren();
            }
        };
    }
};
