/**
 * 光学仿真实验室平台宿主启动器 (App Host)
 * 统一托管通用 LabStage、WindowManager、LabShell 全局实验室设置栏，并调度注册的光学实验
 */
import { LabStage } from './engine/lab-stage.js';
import { WindowManager } from './ui/window-manager.js';
import { LabShell } from './ui/lab-shell.js';
import { EXPERIMENTS, getExperimentById } from './experiments/registry.js';

class OpticsLabApp {
    constructor() {
        this.stage = null;
        this.windowManager = null;
        this.shell = null;
        this.chromeRoot = document.getElementById('global-chrome-root');
        this.uiRoot = document.getElementById('experiment-ui-root');
        this.activeInstance = null;
        this.activeId = null;

        // 跨实验持久化的通用 3D 实验室显示偏好
        this.prefs = {
            showRays: true,
            animate: true,
            showBeamGlow: true,
            showLabels: true
        };
    }

    start(initialId) {
        this.windowManager = new WindowManager({
            toastBoxEl: document.getElementById('toast-box'),
            toastTextEl: document.getElementById('toast-text')
        });

        this.stage = new LabStage(document.getElementById('three-container'), {
            onFallback: msg => {
                const fb = document.getElementById('webgl-fallback');
                const msgEl = document.getElementById('webgl-fallback-msg');
                if (msgEl) msgEl.textContent = msg;
                if (fb) fb.classList.remove('hidden');
            }
        });
        this.stage.init();
        const initialIntensity = getExperimentById(initialId)?.initialDarkIntensity;
        if (initialIntensity !== undefined) this.stage.setDarkIntensity(initialIntensity);

        this.shell = new LabShell({
            rootEl: this.chromeRoot,
            stage: this.stage,
            windowManager: this.windowManager,
            prefs: this.prefs,
            experiments: EXPERIMENTS,
            onSelectExperiment: nextId => this.switchExperiment(nextId),
            onPrefsChange: (prefs, key) => {
                if (this.activeInstance && typeof this.activeInstance.onPrefsChange === 'function') {
                    this.activeInstance.onPrefsChange(prefs, key);
                }
            },
            onLightChange: mode => {
                if (this.activeInstance && typeof this.activeInstance.onLightChange === 'function') {
                    this.activeInstance.onLightChange(mode);
                }
            },
            onReset: () => {
                this.prefs.showRays = true;
                this.prefs.animate = true;
                this.prefs.showBeamGlow = true;
                this.prefs.showLabels = true;
                this.stage.darkIntensity = getExperimentById(this.activeId)?.initialDarkIntensity ?? 0;
                this.stage.brightPreset = 'amber580';
                this.stage.setLightMode('dark');
                this.shell.sync();
                if (this.activeInstance && typeof this.activeInstance.reset === 'function') {
                    this.activeInstance.reset();
                }
            },
            onResetCamera: () => {
                if (this.activeInstance && typeof this.activeInstance.resetCamera === 'function') {
                    this.activeInstance.resetCamera();
                }
            }
        });
        this.shell.mount();

        this.mountExperiment(initialId);
    }

    switchExperiment(nextId) {
        const exp = getExperimentById(nextId);
        if (!exp || exp.id === this.activeId) return;
        this.mountExperiment(exp.id);
        const url = new URL(window.location.href);
        url.searchParams.set('exp', exp.id);
        window.history.replaceState({}, '', url);
        this.windowManager.showToast(`已切换：${exp.name}`);
    }

    mountExperiment(expId) {
        const exp = getExperimentById(expId);
        if (!exp) return;

        if (this.activeInstance && typeof this.activeInstance.unmount === 'function') {
            this.activeInstance.unmount();
            this.activeInstance = null;
        }
        this.stage.onUserOrbit = null;
        this.shell.setLeftCustomPanel(null);

        document.title = `${exp.name} · 光学仿真实验室`;
        this.activeId = exp.id;
        this.activeInstance = exp.mount({
            stage: this.stage,
            uiRoot: this.uiRoot,
            windowManager: this.windowManager,
            prefs: this.prefs,
            setLeftCustomPanel: cfg => this.shell.setLeftCustomPanel(cfg),
            switchExperiment: nextId => this.switchExperiment(nextId)
        });

        this._mountExperimentSwitcher();
        this.shell.setActiveExperiment(exp);
        this.shell.sync();
        this.shell.syncWindowButtons();
    }

    _mountExperimentSwitcher() {
        if (EXPERIMENTS.length <= 1) return;
        const slot = document.getElementById('exp-switcher-slot');
        if (!slot) return;

        const wrap = document.createElement('div');
        wrap.className = 'relative flex items-center';

        const select = document.createElement('select');
        select.className = 'appearance-none bg-white/10 hover:bg-white/16 border border-white/15 rounded-full pl-2.5 pr-6 py-0.5 text-[12.5px] font-semibold text-white outline-none cursor-pointer transition';
        select.setAttribute('aria-label', '切换光学实验');
        EXPERIMENTS.forEach(exp => {
            const opt = document.createElement('option');
            opt.value = exp.id;
            opt.textContent = exp.shortName;
            opt.selected = exp.id === this.activeId;
            opt.className = 'bg-[#1c1c1e] text-white';
            select.appendChild(opt);
        });
        select.addEventListener('change', () => this.switchExperiment(select.value));

        const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        chevron.setAttribute('viewBox', '0 0 24 24');
        chevron.setAttribute('fill', 'none');
        chevron.setAttribute('stroke', 'currentColor');
        chevron.setAttribute('stroke-width', '2.4');
        chevron.setAttribute('class', 'w-3 h-3 text-white/75 pointer-events-none absolute right-2');
        chevron.innerHTML = '<path d="m6 9 6 6 6-6"/>';

        wrap.appendChild(select);
        wrap.appendChild(chevron);
        slot.innerHTML = '';
        slot.appendChild(wrap);
    }
}

// 目录只需要本地资源。进入实验后再加载工作台样式和 3D 运行库。
function loadScript(src) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.onload = resolve;
        script.onerror = () => reject(new Error(`无法加载 ${src}`));
        script.src = src;
        document.head.append(script);
    });
}

async function start() {
    const loading = document.getElementById('lab-loading');
    const id = new URLSearchParams(window.location.search).get('exp');
    if (!getExperimentById(id)) {
        const { mountDirectory } = await import('./ui/experiment-directory.js');
        mountDirectory(document.getElementById('experiment-directory'), Boolean(id));
    } else {
        await Promise.all([
            loadScript('https://cdn.tailwindcss.com'),
            // Three.js 不可用时仍由 LabStage 提示，并保留二维观测。
            loadScript('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js')
                .catch(err => console.warn(err))
        ]);
        document.getElementById('lab-stage').hidden = false;
        document.getElementById('toast-box').hidden = false;
        new OpticsLabApp().start(id);
    }
    loading.hidden = true;
}

start().catch(err => {
    console.error('光学实验室平台初始化异常', err);
    document.querySelector('#lab-loading span').textContent = '加载失败，请检查网络连接后刷新。';
});
