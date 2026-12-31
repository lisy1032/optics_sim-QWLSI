/**
 * 四波剪切波前重建 3D 场景
 * - 根据所选 4 套真实系统自动切换对应的 1:1 笼式光路（1064 准直 100→35 / 1064 点源 100→35 / 1064 点源 75→35 / 635 红光 60→75）
 * - 平台前侧同步展示 RdBu_r 伪彩 3D 复原波前 / 差值曲面（零 GC 原地更新顶点高度与色彩）
 */
import { BENCH_METRICS, mm } from '../../core/catalog.js';
import { createCageRelay } from '../../engine/hardware/cage.js';
import { createLabelSprite } from '../../engine/textures.js';
import { REFERENCE, ORDERS, paperLayout } from '../qwlsi/engine.js';
import { rdBuR } from './canvas-2d.js';

function buildCageLayoutForSystem(systemId) {
    if (systemId === 'ir1064_point100') return paperLayout(true);
    if (systemId === 'ir1064_point75')  return paperLayout(true, 75);
    if (systemId === 'red635_dual') {
        // 635 nm 实验室红光双镜（60 mm → 光阑 → 75 mm → CCD，镜间距 135 mm，后镜→CCD 45 mm）
        const base = paperLayout(false);
        return {
            ...base,
            point: false,
            frontFocal: 60,
            L: 60,
            gap: 28,
            f2: 75,
            pupil: 5.013,
            shear: 0.784,
            pitch: 1.0,
            positions: [-100, 0, 32, 60, 135, 180],
            rails: { start: -130, end: 225.6, segments: [152.4, 203.2], rods: 'ER6 + ER8', brace: null }
        };
    }
    return paperLayout(false);
}

export class QwlsiRecoveryScene3D {
    constructor(stage) {
        this.stage = stage;
        this.systemId = null;
        this.layout = null;
        this.assembly = null;
        this.wfGroup = null;
        this.wfGeo = null;
        this.labels = null;
        this.rays = null;
        this.beams = null;
        this.dots = null;
        this._stopTick = null;
        this._gridN = 48;
    }

    mount(systemId, prefs) {
        if (!this.stage.ready) return;
        this.destroy();

        this.systemId = systemId;
        this.layout = buildCageLayoutForSystem(systemId);

        const T = window.THREE;
        const { Y_AXIS, TABLE_TOP_Y } = BENCH_METRICS;
        const root = this.stage.experimentRoot;

        // 1. 对应真实系统的 1:1 笼式光路
        this.assembly = createCageRelay(REFERENCE, this.layout);
        root.add(this.assembly.root);

        // 红光 635 nm 系统将扩束光束色染红，1064 nm 保持青绿伪彩
        const isRed = systemId === 'red635_dual';
        if (isRed) {
            for (const g of [this.assembly.expanderBeams, this.assembly.expanderRays]) {
                g?.traverse(obj => { if (obj.material?.color) obj.material.color.setHex(0xff453a); });
            }
        }

        // 1b. 主光路四波剪切光束包络、边缘光线与光子流动画 (光源 → L₁ → 光栅 → 四孔 → L₂ → CCD)
        this.rays = new T.Group();
        this.beams = new T.Group();
        this.dots = new T.Group();
        root.add(this.rays, this.beams, this.dots);

        const stations = this.layout.positions.map(mm);
        const { diameter, gap, L, f2, shear, pupil, pitch } = this.layout;
        const r = diameter / 2, h = pitch / 2;
        const radii = [this.layout.point ? 0 : r, r, r * gap / L, 0, pupil / 2, pupil / 2].map(mm);
        const offsets = [0, 0, 0, h, h * (1 + f2 / gap), shear / 2].map(mm);
        const palette = isRed
            ? [0xff453a, 0xff7a59, 0xff5e7e, 0xff9f43]
            : [0x56ffea, 0xffbc72, 0x7acfff, 0xf699ee];
        const dotGeo = new T.SphereGeometry(mm(0.42), 8, 6);
        const tracks = [];
        ORDERS.forEach(([p, q], index) => {
            const color = palette[index];
            const dotMat = new T.MeshBasicMaterial({ color });
            const lineMat = new T.LineBasicMaterial({ color, transparent: true, opacity: 0.95 });
            const glowMat = new T.MeshBasicMaterial({
                color, transparent: true, opacity: 0.19, depthWrite: false, side: T.DoubleSide
            });
            const centers = stations.map((x, j) => new T.Vector3(x, Y_AXIS + q * offsets[j], p * offsets[j]));
            for (let j = index ? 2 : 0; j < 5; j++) {
                const a = centers[j], b = centers[j + 1];
                const dir = b.clone().sub(a);
                const beam = new T.Mesh(new T.CylinderGeometry(radii[j + 1], radii[j], dir.length(), 32, 1, true), glowMat);
                beam.position.lerpVectors(a, b, 0.5);
                beam.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
                this.beams.add(beam);
                const sign = j < 3 ? 1 : -1;
                for (const side of [-sign, sign]) {
                    const start = a.clone(), end = b.clone();
                    start.y += side * radii[j];
                    end.y += side * radii[j + 1];
                    this.rays.add(new T.Line(new T.BufferGeometry().setFromPoints([start, end]), lineMat));
                }
                const dot = new T.Mesh(dotGeo, dotMat);
                this.dots.add(dot);
                tracks.push({ dot, a, b, offset: (j * 0.2 + index * 0.05) % 1 });
            }
        });
        this._stopTick = this.stage.onTick(() => {
            if (!this.dots?.visible) return;
            const phase = performance.now() * 0.0009;
            for (let i = 0; i < tracks.length; i++) {
                const { dot, a, b, offset } = tracks[i];
                dot.position.lerpVectors(a, b, (phase + offset) % 1);
            }
        });

        // 2. 平台前侧 3D 波前曲面展示台 (z = +175 mm)
        this.wfGroup = new T.Group();
        const pedX = mm(40), pedZ = mm(175);
        const pedMat = new T.MeshStandardMaterial({ color: 0x161d29, metalness: 0.6, roughness: 0.35 });
        const rimMat = new T.MeshStandardMaterial({ color: 0x69e5be, metalness: 0.5, roughness: 0.3 });

        const ped = new T.Mesh(new T.CylinderGeometry(mm(68), mm(72), mm(14), 48), pedMat);
        ped.position.set(pedX, TABLE_TOP_Y + mm(7), pedZ);
        this.wfGroup.add(ped);

        const ring = new T.Mesh(new T.TorusGeometry(mm(62), mm(1.2), 12, 48).rotateX(Math.PI / 2), rimMat);
        ring.position.set(pedX, TABLE_TOP_Y + mm(42), pedZ);
        this.wfGroup.add(ring);

        const gn = this._gridN;
        this.wfGeo = new T.PlaneGeometry(mm(120), mm(120), gn, gn).rotateX(-Math.PI / 2);
        const count = this.wfGeo.attributes.position.count;
        this.wfGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(count * 3), 3));
        const wfMesh = new T.Mesh(
            this.wfGeo,
            new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.14, side: T.DoubleSide })
        );
        wfMesh.position.set(pedX, TABLE_TOP_Y + mm(44), pedZ);
        this.wfGroup.add(wfMesh);
        root.add(this.wfGroup);

        // 3. 3D 浮标
        this.labels = new T.Group();
        const pos = this.layout.positions;
        const defs = [
            [this.layout.point ? pos[0] : pos[0] - 80, Y_AXIS + mm(48), 0, isRed ? '635 nm 准直光源' : this.layout.point ? '1064 点光源' : 'LM15 + 扩束镜'],
            [pos[1], Y_AXIS + mm(62), 0, isRed ? '前镜 f=60' : systemId === 'ir1064_point75' ? '前镜 f=75' : 'MCX10613-B (100)'],
            [pos[2], Y_AXIS + mm(46), 0, 'LCCG25 棋盘光栅'],
            [pos[3], Y_AXIS + mm(72), 0, '四孔选级光阑'],
            [pos[4], Y_AXIS + mm(62), 0, isRed ? '后镜 f=75' : 'MCX10608-B (35)'],
            [pos[5], Y_AXIS + mm(56), 0, 'IUA5000KMA 相机'],
            [40, TABLE_TOP_Y + mm(96), 175, '3D 复原波前曲面']
        ];
        for (const [x, y, z, text] of defs) {
            const sp = createLabelSprite(text, isRed ? '#ff6b6b' : '#5eead4');
            sp.position.set(mm(x), y, mm(z));
            sp.scale.set(mm(58), mm(14.5), 1);
            this.labels.add(sp);
        }
        root.add(this.labels);

        this.syncPrefs(prefs);
        this.focus('iso');
    }

    updateWavefront(engine, result, showDiff = false) {
        if (!this.wfGeo) return;
        const posAttr = this.wfGeo.attributes.position;
        const colAttr = this.wfGeo.attributes.color;
        const N = engine.size;
        const half = N / 2;
        const arr = showDiff ? engine.diffWaveNm : engine.recWaveNm;
        const limit = Math.max(5, result.stats.rec.maxAbs, result.stats.ideal.maxAbs, result.stats.diff.maxAbs);
        const hScale = mm(22) / limit;
        const spanHalf = mm(60);

        for (let i = 0; i < posAttr.count; i++) {
            const px = posAttr.getX(i);
            const pz = posAttr.getZ(i);
            const u = px / spanHalf;
            const v = -pz / spanHalf;
            const ix = Math.max(0, Math.min(N - 1, Math.round(half + u * (N * 0.37))));
            const iy = Math.max(0, Math.min(N - 1, Math.round(half - v * (N * 0.37))));
            const idx = iy * N + ix;
            if (u * u + v * v <= 1.0 && engine.overlapMask[idx]) {
                const val = arr[idx];
                posAttr.setY(i, val * hScale);
                const [r, g, b] = rdBuR((val + limit) / (2 * limit));
                colAttr.setXYZ(i, r / 255, g / 255, b / 255);
            } else {
                posAttr.setY(i, -mm(18));
                colAttr.setXYZ(i, 0.08, 0.14, 0.21);
            }
        }
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        this.wfGeo.computeVertexNormals();
    }

    syncPrefs(prefs) {
        if (!this.assembly) return;
        if (this.labels) this.labels.visible = prefs.showLabels;
        if (this.rays) this.rays.visible = prefs.showRays;
        if (this.beams) this.beams.visible = prefs.showBeamGlow;
        if (this.dots) this.dots.visible = prefs.showRays && prefs.animate;
        if (this.assembly.expanderRays) this.assembly.expanderRays.visible = prefs.showRays;
        if (this.assembly.expanderBeams) this.assembly.expanderBeams.visible = prefs.showBeamGlow;
    }

    focus(key) {
        if (!this.layout) return;
        const pos = this.layout.positions;
        const isPoint = this.layout.point;
        const presets = {
            iso:      { theta: 0.48, phi: 1.16, radius: isPoint ? 0.92 : 0.72, center: [mm(isPoint ? -20 : -10), BENCH_METRICS.Y_AXIS - mm(40), mm(40)] },
            wavefront:{ theta: 0.35, phi: 1.05, radius: 0.28, center: [mm(40), BENCH_METRICS.TABLE_TOP_Y + mm(48), mm(175)] },
            side:     { theta: 0.0,  phi: Math.PI / 2, radius: isPoint ? 0.88 : 0.68, center: [mm(-10), BENCH_METRICS.Y_AXIS - mm(10), 0] },
            top:      { theta: 0.0,  phi: 0.08, radius: isPoint ? 0.92 : 0.72, center: [mm(-10), BENCH_METRICS.Y_AXIS, mm(50)] },
            source:   { theta: 1.02, phi: 1.26, radius: 0.30, center: [mm(isPoint ? pos[0] : pos[0] - 95), BENCH_METRICS.Y_AXIS - mm(8), 0] },
            mask:     { theta: -0.95, phi: 1.26, radius: 0.14, center: [mm(pos[3]), BENCH_METRICS.Y_AXIS - mm(8), 0] },
            ccd:      { theta: -1.02, phi: 1.26, radius: 0.18, center: [mm(pos[5]), BENCH_METRICS.Y_AXIS - mm(8), 0] }
        };
        this.stage.setCameraTarget(presets[key] || presets.iso);
    }

    destroy() {
        this._stopTick?.();
        this._stopTick = null;
        this.wfGeo = null;
        this.assembly = null;
        this.rays = null;
        this.beams = null;
        this.dots = null;
        this.stage.clearExperimentRoot();
    }
}
