import { EXPERIMENTS } from '../experiments/registry.js';

// 目录插图与简介。新注册的实验没有封面时使用插件自己的名称与摘要。
const covers = {
    '4f-spatial-filtering': ['4F 空间滤波系统', '调节空间滤波器，对比物面、频谱面与像面。'],
    michelson: ['迈克尔逊干涉仪', '改变光程差和反射镜倾角，观察干涉条纹。'],
    qwlsi: ['四波剪切光路', '1064 nm · 轴上点光源或准直光，观察出瞳共轭成像。']
};

function card(exp, index) {
    const [title, subtitle] = covers[exp.id] || [exp.name, exp.summary];
    return `
        <a class="experiment-card" href="?exp=${encodeURIComponent(exp.id)}" title="${exp.name}">
            <div class="experiment-art">
                ${covers[exp.id] ? `<img src="./assets/experiments/${exp.id}.webp" alt="" width="800" height="480">` : ''}
                <span aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
            </div>
            <div class="experiment-caption">
                <h2>${title}</h2>
                <p>${subtitle}</p>
                <span>进入实验 <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h17M13 5l7 7-7 7"/></svg></span>
            </div>
        </a>`;
}

export function mountDirectory(root, unknownExperiment) {
    document.title = '实验目录 · 光学仿真实验室';
    root.innerHTML = `
        <header class="directory-header">
            <div class="directory-width">
                <div class="directory-brand">
                    <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                        <g transform="rotate(-35 18 18)" stroke-width="2.4">
                            <ellipse cx="12" cy="18" rx="5.5" ry="13.5" stroke="#398dff"/>
                            <ellipse cx="18" cy="18" rx="5.5" ry="15" stroke="#55caff"/>
                            <ellipse cx="24" cy="18" rx="5.5" ry="13.5" stroke="#98eaff"/>
                        </g>
                    </svg>
                    OpticsLab<span>光学仿真实验室</span>
                </div>
                <button class="directory-help" popovertarget="lab-guide">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg>
                    操作指南
                </button>
                <div id="lab-guide" popover>
                    <strong>实验台操作</strong>
                    <dl>
                        <dt>旋转视角</dt><dd>拖动鼠标</dd>
                        <dt>平移视角</dt><dd>右键拖动</dd>
                        <dt>缩放</dt><dd>滚轮</dd>
                        <dt>复位视角</dt><dd>R</dd>
                        <dt>观测 / 控制 / 侧栏</dt><dd>1 / 2 / 3</dd>
                        <dt>切换全屏</dt><dd>F</dd>
                    </dl>
                </div>
            </div>
        </header>
        <div class="directory-width directory-body">
            <h1>实验目录</h1>
            ${unknownExperiment ? '<p role="status">该实验暂未开放，请从目录中选择。</p>' : ''}
            <nav class="experiment-grid" aria-label="选择实验">${EXPERIMENTS.map(card).join('')}</nav>
        </div>`;
    root.hidden = false;
}
