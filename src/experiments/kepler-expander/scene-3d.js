/**
 * 开普勒扩束镜 1:1 SI 米制 3D 笼式光路场景 (KeplerScene3D · 零 GC 实时滑移)
 * - 硬件一次挂载，滑块拖动时零几何重建：L₂ 沿 4 根笼杆平滑移动、观测靶平滑前后滑移、
 *   双层光束包络与边缘光线顶点缓冲原地更新（零 GC 分配）。
 * - 真实器件：LBTEK LM15-1064 (Ø15×90 mm) + UTAD-15 夹紧耳转接环 + Thorlabs CP33T/M / CXY1A +
 *   麓邦 MCX 平凸镜 SM1 滚花套筒 + 1064 nm 红外观察靶。
 */
import { BENCH_METRICS, mm } from '../../core/catalog.js';
import { createTablePostAssembly } from '../../engine/hardware/interferometry.js';
import { createLabelSprite } from '../../engine/textures.js';
import { KEPLER_SPEC } from './engine.js';

function createLm15LabelTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 192;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#11161f';
    ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(36, 26, 220, 140);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(54, 44, 184, 46);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DANGER', 146, 78);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('CLASS IIIb · 1064 nm', 146, 122);
    ctx.font = '13px monospace';
    ctx.fillText('PEAK < 500mW', 146, 148);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 30px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('LM15-1064', 284, 86);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '20px monospace';
    ctx.fillText('LBTEK · Ø15×90', 284, 128);

    const tex = new window.THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
}

function createKnurlTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#707070';
    ctx.fillRect(0, 0, 128, 64);
    for (let x = 0; x < 128; x += 4) {
        ctx.fillStyle = x % 8 === 0 ? '#a8a8a8' : '#383838';
        ctx.fillRect(x, 0, 2, 64);
    }
    const tex = new window.THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = window.THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
    tex.needsUpdate = true;
    return tex;
}

function createTargetHeaderTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 48;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#18202c';
    ctx.fillRect(0, 0, 256, 48);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('1064 nm IR TARGET', 128, 24);
    const tex = new window.THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
}

// 预分配 32 段圆锥筒几何体（零 GC 原地更新两端 x 与半径）
function createDynamicFrustum(material, segments = 32) {
    const T = window.THREE;
    const verts = new Float32Array((segments + 1) * 2 * 3);
    const indices = [];
    for (let i = 0; i < segments; i++) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
        indices.push(a, b, c, b, d, c);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(verts, 3));
    geo.setIndex(indices);
    const mesh = new T.Mesh(geo, material);
    mesh.frustumCulled = false;

    const cosT = new Float32Array(segments + 1);
    const sinT = new Float32Array(segments + 1);
    for (let i = 0; i <= segments; i++) {
        const ang = (i / segments) * Math.PI * 2;
        cosT[i] = Math.cos(ang);
        sinT[i] = Math.sin(ang);
    }

    return {
        mesh,
        update(x1, r1, x2, r2, axisY) {
            const arr = geo.attributes.position.array;
            for (let i = 0; i <= segments; i++) {
                const c = cosT[i], s = sinT[i];
                const base = i * 6;
                arr[base]     = x1;
                arr[base + 1] = axisY + r1 * c;
                arr[base + 2] = r1 * s;
                arr[base + 3] = x2;
                arr[base + 4] = axisY + r2 * c;
                arr[base + 5] = r2 * s;
            }
            geo.attributes.position.needsUpdate = true;
        }
    };
}

export class KeplerScene3D {
    constructor(stage, canvas2D) {
        this.stage = stage;
        this.canvas2D = canvas2D;
        this.layout = null;

        this._mounted = false;
        this._l2LensKey = null;
        this._textures = [];
        this.screenTex = null;

        this.rodMeshes = [];
        this.capStart = [];
        this.capEnd = [];
        this.laserGroup = null;
        this.emitDisc = null;
        this.l1Group = null;
        this.l2Group = null;
        this.l2GlassMesh = null;
        this.pinholeGroup = null;
        this.screenGroup = null;
        this.waistDot = null;

        this.labels = null;
        this.labelSprites = {};
        this.rays = null;
        this.beams = null;
        this.dots = null;

        this._beamCoreSegs = [];
        this._beamHaloSegs = [];
        this._beamCoreMat = null;
        this._beamHaloMat = null;
        this._chiefGeo = null;
        this._marginalGeos = [];
        this._tracks = [];
        this._stopTick = null;
    }

    mount(layout, prefs) {
        this.layout = layout;
        if (!this.stage.ready) return;
        this.destroy();

        const T = window.THREE;
        const { Y_AXIS } = BENCH_METRICS;
        const { cage, laser } = KEPLER_SPEC;
        const root = this.stage.experimentRoot;

        const knurlTex = createKnurlTexture();
        const labelTex = createLm15LabelTexture();
        const targetHdrTex = createTargetHeaderTexture();
        this._textures.push(knurlTex, labelTex, targetHdrTex);

        const anodized = new T.MeshStandardMaterial({ color: 0x2b3442, metalness: 0.58, roughness: 0.34 });
        const anodizedLight = new T.MeshStandardMaterial({ color: 0x3b485b, metalness: 0.62, roughness: 0.30 });
        const black = new T.MeshStandardMaterial({ color: 0x10151e, metalness: 0.40, roughness: 0.44 });
        const knurlBlack = new T.MeshStandardMaterial({
            color: 0x151b24, metalness: 0.46, roughness: 0.46, bumpMap: knurlTex, bumpScale: mm(0.24)
        });
        const steel = new T.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.88, roughness: 0.20 });
        const steelDark = new T.MeshStandardMaterial({ color: 0x64748b, metalness: 0.82, roughness: 0.26 });
        const brass = new T.MeshStandardMaterial({ color: 0xd4a652, metalness: 0.85, roughness: 0.28 });
        this._glassMat = new T.MeshPhysicalMaterial({
            color: 0x8edbff, transparent: true, opacity: 0.34,
            roughness: 0.06, metalness: 0.05, clearcoat: 0.6, side: T.DoubleSide, depthWrite: false
        });

        const halfPitch = cage.pitch / 2;
        const offsets = [-halfPitch, halfPitch];
        const bore = 1.035 * 25.4 / 2;

        const circle = (r, x = 0, y = 0) => {
            const p = new T.Path();
            p.absarc(mm(x), mm(y), mm(r), 0, Math.PI * 2, false);
            return p;
        };
        const solid = (shape, depth, bevel = false) =>
            new T.ExtrudeGeometry(shape, {
                depth: mm(depth),
                bevelEnabled: bevel,
                bevelThickness: bevel ? mm(0.45) : 0,
                bevelSize: bevel ? mm(0.45) : 0,
                bevelSegments: bevel ? 2 : 1,
                curveSegments: 40
            }).translate(0, 0, -mm(depth / 2)).rotateY(Math.PI / 2);

        const makeRing = (outer, inner, thickness, mat) => {
            const s = new T.Shape();
            s.absarc(0, 0, mm(outer), 0, Math.PI * 2, false);
            s.holes.push(circle(inner));
            return new T.Mesh(solid(s, thickness, false), mat);
        };
        const roundedRect = (w, h, r = 2.8) => {
            const s = new T.Shape();
            const a = mm(w / 2), b = mm(h / 2), rad = mm(r);
            s.moveTo(-a + rad, -b);
            s.lineTo(a - rad, -b);
            s.absarc(a - rad, -b + rad, rad, -Math.PI / 2, 0, false);
            s.lineTo(a, b - rad);
            s.absarc(a - rad, b - rad, rad, 0, Math.PI / 2, false);
            s.lineTo(-a + rad, b);
            s.absarc(-a + rad, b - rad, rad, Math.PI / 2, Math.PI, false);
            s.lineTo(-a, -b + rad);
            s.absarc(-a + rad, -b + rad, rad, Math.PI, Math.PI * 1.5, false);
            s.closePath();
            return s;
        };

        const cpShape = roundedRect(cage.side, cage.side, 2.8);
        cpShape.holes.push(circle(bore));
        for (const y of offsets) for (const z of offsets) cpShape.holes.push(circle(cage.rodDiameter / 2, y, z));
        const cpGeo = solid(cpShape, cage.thickness, true);
        const screwGeo = new T.CylinderGeometry(mm(1.8), mm(1.8), mm(2.6), 12);

        const addCpPlateTo = (group, withPost = true) => {
            const plate = new T.Mesh(cpGeo, anodized);
            plate.position.y = Y_AXIS;
            group.add(plate);
            for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
                const sc = new T.Mesh(screwGeo, steel);
                sc.position.set(0, Y_AXIS + sy * mm(cage.side / 2 + 0.8), sz * mm(halfPitch));
                group.add(sc);
            }
            if (withPost) group.add(createTablePostAssembly(Y_AXIS - mm(cage.side / 2)));
        };

        // 1. 4 × Ø6 mm 不锈钢笼杆（单位长度 1 m，updateLayout 时通过 scale.x 动态伸缩）
        const unitRodGeo = new T.CylinderGeometry(mm(cage.rodDiameter / 2), mm(cage.rodDiameter / 2), 1, 28).rotateZ(Math.PI / 2);
        const capGeo = new T.CylinderGeometry(mm(cage.rodDiameter / 2 + 0.25), mm(cage.rodDiameter / 2 - 0.5), mm(1.2), 18).rotateZ(Math.PI / 2);
        this.rodMeshes = [];
        this.capStart = [];
        this.capEnd = [];
        for (const y of offsets) for (const z of offsets) {
            const rod = new T.Mesh(unitRodGeo, steel);
            rod.position.set(0, Y_AXIS + mm(y), mm(z));
            root.add(rod);
            this.rodMeshes.push(rod);

            const cs = new T.Mesh(capGeo, steelDark);
            cs.position.set(0, Y_AXIS + mm(y), mm(z));
            cs.rotation.y = Math.PI;
            root.add(cs);
            this.capStart.push(cs);

            const ce = new T.Mesh(capGeo, steelDark);
            ce.position.set(0, Y_AXIS + mm(y), mm(z));
            root.add(ce);
            this.capEnd.push(ce);
        }

        // 2. 光源组件：LBTEK LM15-1064 (Ø15×90 mm) + UTAD-15 (带夹紧耳) + 笼板
        this.laserGroup = new T.Group();
        addCpPlateTo(this.laserGroup, true);
        // UTAD-15 环 + 顶部夹紧块与内六角螺钉（还原实拍图特征）
        const utadRing = makeRing(laser.adapterOd / 2, laser.od / 2, laser.adapterLen, black);
        utadRing.position.y = Y_AXIS;
        this.laserGroup.add(utadRing);
        const utadLug = new T.Mesh(new T.BoxGeometry(mm(11), mm(9.5), mm(9.5)), black);
        utadLug.position.set(0, Y_AXIS + mm(14.5), 0);
        this.laserGroup.add(utadLug);
        const utadScrew = new T.Mesh(new T.CylinderGeometry(mm(2.0), mm(2.0), mm(3.2), 12).rotateX(Math.PI / 2), steel);
        utadScrew.position.set(0, Y_AXIS + mm(15.2), mm(5.0));
        this.laserGroup.add(utadScrew);

        // LM15-1064 圆柱机身（前出光端位于 group 内 x = +8 mm，即 laserExit）
        const laserBodyMat = new T.MeshStandardMaterial({ map: labelTex, metalness: 0.45, roughness: 0.36 });
        const body = new T.Mesh(
            new T.CylinderGeometry(mm(laser.od / 2), mm(laser.od / 2), mm(laser.length), 32).rotateZ(Math.PI / 2),
            laserBodyMat
        );
        body.position.set(mm(8 - laser.length / 2), Y_AXIS, 0);
        this.laserGroup.add(body);
        const bezel = makeRing(laser.od / 2, 3.2, 2.2, anodizedLight);
        bezel.position.set(mm(8.1), Y_AXIS, 0);
        this.laserGroup.add(bezel);
        const tailBoot = new T.Mesh(new T.CylinderGeometry(mm(4.5), mm(3.2), mm(10), 16).rotateZ(Math.PI / 2), black);
        tailBoot.position.set(mm(8 - laser.length - 5), Y_AXIS, 0);
        this.laserGroup.add(tailBoot);
        const cord = new T.CatmullRomCurve3([
            new T.Vector3(mm(8 - laser.length - 10), Y_AXIS, 0),
            new T.Vector3(mm(8 - laser.length - 36), Y_AXIS - mm(22), -mm(18)),
            new T.Vector3(mm(8 - laser.length - 48), mm(14), -mm(75))
        ]);
        this.laserGroup.add(new T.Mesh(new T.TubeGeometry(cord, 24, mm(1.8), 10, false), black));

        // 单位半径出光发光盘（通过 scale 随 D₁ 实时缩放）
        this.emitDisc = new T.Mesh(
            new T.CircleGeometry(mm(1), 40).rotateY(Math.PI / 2),
            new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0x5eead4, emissiveIntensity: 1.0, side: T.DoubleSide })
        );
        this.emitDisc.position.set(mm(8.25), Y_AXIS, 0);
        this.laserGroup.add(this.emitDisc);
        root.add(this.laserGroup);

        // 3. 透镜安装工位工厂（平凸镜 + SM1 滚花套筒 + 压圈 + 笼板）
        const buildLensGlass = (spec, sign) => {
            const profile = [new T.Vector2(0, 0), new T.Vector2(mm(spec.od / 2), 0)];
            for (let i = 48; i >= 0; i--) {
                const r = spec.od * i / 96;
                const sag = spec.radius - Math.sqrt(spec.radius ** 2 - r ** 2);
                profile.push(new T.Vector2(mm(r), mm(spec.ct - sag)));
            }
            const mesh = new T.Mesh(new T.LatheGeometry(profile, 72), this._glassMat);
            mesh.position.set(mm(-sign * spec.ct / 2), Y_AXIS, 0);
            mesh.rotation.z = -sign * Math.PI / 2;
            return mesh;
        };
        const buildLensStation = (spec, sign) => {
            const g = new T.Group();
            addCpPlateTo(g, true);
            const tubeOuter = spec.sm1Od / 2;
            const tubeLen = Math.max(cage.thickness + 1.5, spec.sm1Len);
            const barrel = makeRing(tubeOuter, spec.od / 2 - 0.5, tubeLen, knurlBlack);
            barrel.position.y = Y_AXIS;
            g.add(barrel);
            const collar = makeRing(bore, tubeOuter, cage.thickness, anodizedLight);
            collar.position.y = Y_AXIS;
            g.add(collar);
            for (const s of [-1, 1]) {
                const rr = makeRing(spec.od / 2 + 0.4, spec.od / 2 - 1.15, 1.1, anodizedLight);
                rr.position.set(mm(s * (tubeLen / 2 + 0.5)), Y_AXIS, 0);
                g.add(rr);
            }
            const glassMesh = buildLensGlass(spec, sign);
            g.add(glassMesh);
            return { group: g, glassMesh };
        };

        const l1Built = buildLensStation(layout.l1Spec, -1);
        this.l1Group = l1Built.group;
        root.add(this.l1Group);

        const l2Built = buildLensStation(layout.l2Spec, 1);
        this.l2Group = l2Built.group;
        this.l2GlassMesh = l2Built.glassMesh;
        this._l2LensKey = layout.l2Spec.part;
        this._buildLensGlass = buildLensGlass;
        root.add(this.l2Group);

        // 4. 焦面 CXY1A 空间滤波针孔座（默认隐藏，选择针孔时直接显隐）
        this.pinholeGroup = new T.Group();
        addCpPlateTo(this.pinholeGroup, false);
        const carriage = makeRing(15.8, bore - 0.5, cage.thickness + 1.2, anodizedLight);
        carriage.position.y = Y_AXIS;
        this.pinholeGroup.add(carriage);
        const addMicro = (dy, dz, rotX) => {
            const shaft = new T.Mesh(new T.CylinderGeometry(mm(2.2), mm(2.2), mm(11.5), 14), steel);
            shaft.position.set(0, Y_AXIS + mm(dy * 27.5), mm(dz * 27.5));
            shaft.rotation.x = rotX;
            this.pinholeGroup.add(shaft);
            const knob = new T.Mesh(new T.CylinderGeometry(mm(4.4), mm(4.4), mm(8.0), 20), knurlBlack);
            knob.position.set(0, Y_AXIS + mm(dy * 34.5), mm(dz * 34.5));
            knob.rotation.x = rotX;
            this.pinholeGroup.add(knob);
            const cap = new T.Mesh(new T.CylinderGeometry(mm(3.6), mm(3.6), mm(1.2), 18), brass);
            cap.position.set(0, Y_AXIS + mm(dy * 38.8), mm(dz * 38.8));
            cap.rotation.x = rotX;
            this.pinholeGroup.add(cap);
        };
        addMicro(1, 0, 0);
        addMicro(0, 1, Math.PI / 2);
        const foil = makeRing(bore, 0.25, 1.2, black);
        foil.position.y = Y_AXIS;
        this.pinholeGroup.add(foil);
        const pinRim = makeRing(0.85, 0.25, 1.5, brass);
        pinRim.position.y = Y_AXIS;
        this.pinholeGroup.add(pinRim);
        root.add(this.pinholeGroup);

        // 5. 红外观察靶（随观测距离 z 平滑移动）
        this.screenGroup = new T.Group();
        if (this.canvas2D?.outCanvas) {
            this.screenTex = new T.CanvasTexture(this.canvas2D.outCanvas);
            this.screenTex.minFilter = T.LinearFilter;
            const targetW = 48;
            const frame = new T.Mesh(solid(roundedRect(targetW + 10, targetW + 16, 3.2), 7, true), anodized);
            frame.position.set(mm(4.0), Y_AXIS + mm(2.5), 0);
            this.screenGroup.add(frame);

            const hdr = new T.Mesh(
                new T.PlaneGeometry(mm(40), mm(7.5)).rotateY(-Math.PI / 2),
                new T.MeshStandardMaterial({ map: targetHdrTex, roughness: 0.45, metalness: 0.2 })
            );
            hdr.position.set(mm(0.2), Y_AXIS + mm(targetW / 2 + 4.8), 0);
            this.screenGroup.add(hdr);

            const screenMesh = new T.Mesh(
                new T.PlaneGeometry(mm(targetW), mm(targetW)).rotateY(-Math.PI / 2),
                new T.MeshStandardMaterial({
                    map: this.screenTex, emissiveMap: this.screenTex,
                    emissive: 0xffffff, emissiveIntensity: 0.78, roughness: 0.5, side: T.DoubleSide
                })
            );
            screenMesh.position.set(mm(0.0), Y_AXIS, 0);
            this.screenGroup.add(screenMesh);
            const scrPost = createTablePostAssembly(Y_AXIS - mm(targetW / 2 + 5.5));
            scrPost.position.x = mm(4.0);
            this.screenGroup.add(scrPost);
        }
        root.add(this.screenGroup);

        // 6. 双层动态光束（核心亮束 + 外层柔和光晕，零 GC 原地更新）
        this.beams = new T.Group();
        this._beamCoreMat = new T.MeshBasicMaterial({
            color: 0x5eead4, transparent: true, opacity: 0.24, depthWrite: false, side: T.DoubleSide
        });
        this._beamHaloMat = new T.MeshBasicMaterial({
            color: 0x38bdf8, transparent: true, opacity: 0.11, depthWrite: false, side: T.DoubleSide
        });
        this._beamCoreSegs = [];
        this._beamHaloSegs = [];
        for (let i = 0; i < 4; i++) {
            const core = createDynamicFrustum(this._beamCoreMat, 32);
            const halo = createDynamicFrustum(this._beamHaloMat, 32);
            this.beams.add(core.mesh, halo.mesh);
            this._beamCoreSegs.push(core);
            this._beamHaloSegs.push(halo);
        }
        this.waistDot = new T.Mesh(
            new T.SphereGeometry(mm(0.9), 14, 12),
            new T.MeshBasicMaterial({ color: 0xfbbf24 })
        );
        this.waistDot.position.set(0, Y_AXIS, 0);
        this.beams.add(this.waistDot);
        root.add(this.beams);

        // 7. 动态边缘光线 + 主光轴 + 16 颗零 GC 光子粒子
        this.rays = new T.Group();
        this.dots = new T.Group();
        const rayMat = new T.LineBasicMaterial({ color: 0x5eead4, transparent: true, opacity: 0.9 });
        const chiefMat = new T.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.55 });
        this._chiefGeo = new T.BufferGeometry();
        this._chiefGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(6), 3));
        this.rays.add(new T.Line(this._chiefGeo, chiefMat));

        this._marginalGeos = [];
        this._tracks = [];
        const dotGeo = new T.SphereGeometry(mm(0.52), 8, 6);
        const dotMat = new T.MeshBasicMaterial({ color: 0x7dd3fc });
        for (let d = 0; d < 4; d++) {
            const g = new T.BufferGeometry();
            g.setAttribute('position', new T.BufferAttribute(new Float32Array(5 * 3), 3));
            this.rays.add(new T.Line(g, rayMat));
            this._marginalGeos.push(g);
            for (let k = 0; k < 4; k++) {
                const dot = new T.Mesh(dotGeo, dotMat);
                this.dots.add(dot);
                this._tracks.push({ dot, a: new T.Vector3(), b: new T.Vector3(), offset: (k + d * 0.12) * 0.25 });
            }
        }
        root.add(this.rays, this.dots);

        // 8. 3D 胶囊浮标
        this.labels = new T.Group();
        const labelDefs = [
            ['laser', 'LM15-1064', 46],
            ['l1', 'L₁ f=35 mm', 62],
            ['focus', '内部实焦点', 40],
            ['l2', 'L₂ f=100 mm', 62],
            ['screen', '红外观察靶', 58]
        ];
        this.labelSprites = {};
        for (const [key, text, dy] of labelDefs) {
            const sp = createLabelSprite(text, '#5eead4');
            sp.position.set(0, Y_AXIS + mm(dy), 0);
            sp.scale.set(mm(58), mm(14.5), 1);
            this.labels.add(sp);
            this.labelSprites[key] = sp;
        }
        root.add(this.labels);

        this._mounted = true;
        this.updateLayout(layout);
        this.syncPrefs(prefs);
        this.syncLighting();

        this._stopTick = this.stage.onTick(() => {
            if (!this.dots?.visible) return;
            const t = performance.now() * 0.00085;
            for (let i = 0; i < this._tracks.length; i++) {
                const tr = this._tracks[i];
                tr.dot.position.lerpVectors(tr.a, tr.b, (t + tr.offset) % 1);
            }
        });
    }

    updateLayout(layout) {
        this.layout = layout;
        if (!this._mounted || !this.stage.ready) return;

        const { Y_AXIS } = BENCH_METRICS;
        const { laserExit, l1: xL1, focus: xFocus, l2: xL2, screen: xScreen } = layout.positions;

        // 仅当切换后镜焦距型号时，原地替换后镜镜片玻璃网格
        if (this._l2LensKey !== layout.l2Spec.part && this.l2GlassMesh) {
            this.l2Group.remove(this.l2GlassMesh);
            this.l2GlassMesh.geometry.dispose();
            this.l2GlassMesh = this._buildLensGlass(layout.l2Spec, 1);
            this.l2Group.add(this.l2GlassMesh);
            this._l2LensKey = layout.l2Spec.part;
        }

        // 动态调整笼杆跨距（不重建几何体）
        const rLen = mm(layout.rails.length);
        const rMid = mm((layout.rails.start + layout.rails.end) / 2);
        const rStart = mm(layout.rails.start - 0.5);
        const rEnd = mm(layout.rails.end + 0.5);
        for (let i = 0; i < this.rodMeshes.length; i++) {
            this.rodMeshes[i].scale.x = rLen;
            this.rodMeshes[i].position.x = rMid;
            this.capStart[i].position.x = rStart;
            this.capEnd[i].position.x = rEnd;
        }

        // 平滑移动各光机工位
        this.laserGroup.position.x = mm(laserExit - 8);
        this.emitDisc.scale.setScalar(layout.inputDiamMm / 2);
        this.l1Group.position.x = mm(xL1);
        this.l2Group.position.x = mm(xL2);
        this.pinholeGroup.position.x = mm(xFocus);
        this.pinholeGroup.visible = layout.pinholeUm > 0;
        this.screenGroup.position.x = mm(xScreen);
        this.waistDot.position.x = mm(xFocus);

        // 更新 3D 浮标位置
        this.labelSprites.laser.position.x = mm(laserExit - 26);
        this.labelSprites.l1.position.x = mm(xL1);
        this.labelSprites.focus.position.x = mm(xFocus);
        this.labelSprites.l2.position.x = mm(xL2);
        this.labelSprites.screen.position.x = mm(xScreen);

        // 更新双层 3D 光束包络（使用精确高斯半径）
        const rIn = mm(Math.max(0.2, layout.inputDiamMm / 2));
        const rWaist = mm(Math.max(0.08, layout.waistDiamUm / 2000));
        const rL2 = mm(Math.max(0.2, layout.outDiamAtL2 / 2));
        const rScr = mm(Math.max(0.2, layout.outDiamAtScreen / 2));
        const segs = [
            [mm(laserExit), rIn, mm(xL1), rIn],
            [mm(xL1), rIn, mm(xFocus), rWaist],
            [mm(xFocus), rWaist, mm(xL2), rL2],
            [mm(xL2), rL2, mm(xScreen), rScr]
        ];
        for (let i = 0; i < 4; i++) {
            const [xa, ra, xb, rb] = segs[i];
            this._beamCoreSegs[i].update(xa, ra * 0.72, xb, rb * 0.72, Y_AXIS);
            this._beamHaloSegs[i].update(xa, ra * 1.12, xb, rb * 1.12, Y_AXIS);
        }

        // 更新主光轴与 4 条边缘光线 + 光子轨道（零 GC）
        const cArr = this._chiefGeo.attributes.position.array;
        cArr[0] = mm(laserExit); cArr[1] = Y_AXIS; cArr[2] = 0;
        cArr[3] = mm(xScreen);   cArr[4] = Y_AXIS; cArr[5] = 0;
        this._chiefGeo.attributes.position.needsUpdate = true;

        const { y1, y2, yScreenGeo } = layout.rays;
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        let trackIdx = 0;
        for (let d = 0; d < 4; d++) {
            const [sy, sz] = dirs[d];
            const arr = this._marginalGeos[d].attributes.position.array;
            const xs = [mm(laserExit), mm(xL1), mm(xFocus), mm(xL2), mm(xScreen)];
            const ys = [mm(sy * y1), mm(sy * y1), 0, mm(sy * y2), mm(sy * yScreenGeo)];
            const zs = [mm(sz * y1), mm(sz * y1), 0, mm(sz * y2), mm(sz * yScreenGeo)];
            for (let k = 0; k < 5; k++) {
                arr[k * 3]     = xs[k];
                arr[k * 3 + 1] = Y_AXIS + ys[k];
                arr[k * 3 + 2] = zs[k];
            }
            this._marginalGeos[d].attributes.position.needsUpdate = true;
            for (let k = 0; k < 4; k++) {
                const tr = this._tracks[trackIdx++];
                tr.a.set(xs[k], Y_AXIS + ys[k], zs[k]);
                tr.b.set(xs[k + 1], Y_AXIS + ys[k + 1], zs[k + 1]);
            }
        }

        if (this.screenTex) this.screenTex.needsUpdate = true;
    }

    syncLighting() {
        if (!this._beamCoreMat || !this._beamHaloMat) return;
        const isDark = this.stage.lightMode === 'dark';
        this._beamCoreMat.opacity = isDark ? 0.26 : 0.16;
        this._beamHaloMat.opacity = isDark ? 0.12 : 0.07;
    }

    syncPrefs(prefs) {
        if (!this.labels) return;
        this.labels.visible = prefs.showLabels;
        this.rays.visible = prefs.showRays;
        this.beams.visible = prefs.showBeamGlow;
        this.dots.visible = prefs.showRays && prefs.animate;
    }

    focus(key) {
        if (!this.layout) return;
        const p = this.layout.positions;
        const mid = (p.laserExit + p.screen) / 2;
        const span = Math.max(0.45, mm(p.screen - p.laserExit) * 1.18);
        const presets = {
            iso:    { theta: 0.42, phi: 1.20, radius: span, center: [mm(mid), BENCH_METRICS.Y_AXIS - mm(32), 0] },
            side:   { theta: 0.0,  phi: Math.PI / 2, radius: span * 0.92, center: [mm(mid), BENCH_METRICS.Y_AXIS - mm(8), 0] },
            top:    { theta: 0.0,  phi: 0.08, radius: span, center: [mm(mid), BENCH_METRICS.Y_AXIS, 0] },
            laser:  { theta: 0.95, phi: 1.26, radius: 0.18, center: [mm(p.laserExit - 28), BENCH_METRICS.Y_AXIS - mm(4), 0] },
            l1:     { theta: 0.72, phi: 1.26, radius: 0.14, center: [mm(p.l1), BENCH_METRICS.Y_AXIS - mm(4), 0] },
            focus:  { theta: 0.45, phi: 1.28, radius: 0.12, center: [mm(p.focus), BENCH_METRICS.Y_AXIS - mm(4), 0] },
            l2:     { theta: -0.72, phi: 1.26, radius: 0.14, center: [mm(p.l2), BENCH_METRICS.Y_AXIS - mm(4), 0] },
            screen: { theta: -0.95, phi: 1.26, radius: 0.19, center: [mm(p.screen), BENCH_METRICS.Y_AXIS - mm(4), 0] }
        };
        this.stage.setCameraTarget(presets[key] || presets.iso);
    }

    destroy() {
        this._stopTick?.();
        this._stopTick = null;
        this.screenTex?.dispose();
        this.screenTex = null;
        for (const tex of this._textures) tex.dispose();
        this._textures = [];
        this._tracks = [];
        this._mounted = false;
        this.stage.clearExperimentRoot();
    }
}
