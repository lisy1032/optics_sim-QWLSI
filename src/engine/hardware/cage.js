// 真实比例 30 mm 笼式四波剪切光路组件 (1:1 SI 米制)
// 参考厂商与型号：
//   - Thorlabs CP33T/M (41×41×12.7 mm, 30 mm 孔距, SM1, M4) & ER 系列 Ø6 mm 笼杆
//   - Thorlabs CRM1T/M 30 mm 笼式旋转座 (360° 刻度盘, 2° 分度, M4)
//   - Thorlabs CXY1A 30 mm 笼式 XY 平移座 (±1 mm, 100 TPI 微调螺杆, SM1)
//   - 麓邦 MCX10613-B / MCX10608-B (N-BK7 Ø25.4 mm 平凸镜, SM1 套筒) & LCCG25-1064-36 (切边 1.5 mm)
//   - ToupTek IUA5000KMA 工业相机 (68×68×28.1 mm CNC 机身, C-Mount, 2448×2048, 3.45 μm)
// 暗室材质规范：所有无源刻蚀/印刷贴图均采用受光 MeshStandardMaterial，仅光源出光面与状态 LED 使用受控 emissive。
import { BENCH_METRICS, mm } from '../../core/catalog.js';
import { createTablePostAssembly } from './interferometry.js';

function createRotationDialTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    const cx = 256, cy = 256;

    ctx.fillStyle = '#18202c';
    ctx.fillRect(0, 0, 512, 512);

    // 拉丝同心圆暗纹
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let r = 175; r < 248; r += 3) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
    }

    // 360° 激光刻蚀刻度：每 2° 短线，每 10° 中线，每 20° 长线 + 数字
    ctx.translate(cx, cy);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 18px sans-serif';
    for (let deg = 0; deg < 360; deg += 2) {
        const rad = deg * Math.PI / 180;
        const major = deg % 20 === 0;
        const mid = deg % 10 === 0;
        const rOut = 248;
        const rIn = major ? 220 : mid ? 230 : 237;
        ctx.strokeStyle = major ? '#e2e8f0' : mid ? '#cbd5e1' : 'rgba(203,213,225,0.55)';
        ctx.lineWidth = major ? 2.4 : 1.2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(rad) * rIn, Math.sin(rad) * rIn);
        ctx.lineTo(Math.cos(rad) * rOut, Math.sin(rad) * rOut);
        ctx.stroke();

        if (major) {
            ctx.save();
            ctx.rotate(rad + Math.PI / 2);
            ctx.fillStyle = '#e2e8f0';
            ctx.fillText(String(deg), 0, -202);
            ctx.restore();
        }
    }

    const tex = new window.THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
}

function createCameraNameplateTexture(ccd) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 192;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#151b24';
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = 'rgba(148,163,184,0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, 492, 172);

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText('TOUPTEK PHOTONICS', 32, 62);

    ctx.fillStyle = '#f1f5f9';
    ctx.font = 'bold 44px monospace';
    ctx.fillText(ccd.part, 32, 118);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '22px monospace';
    ctx.fillText(`${ccd.cols}×${ccd.rows} · ${ccd.pitchUm} μm · C-Mount`, 32, 158);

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
        ctx.fillStyle = x % 8 === 0 ? '#a8a8a8' : '#3a3a3a';
        ctx.fillRect(x, 0, 2, 64);
    }
    const tex = new window.THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = window.THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
    tex.needsUpdate = true;
    return tex;
}

function createLm15Texture() {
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
    ctx.fillText('LBTEK · Ø1.5mm', 284, 128);
    const tex = new window.THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
}

export function createCageRelay(spec, layout) {
    const T = window.THREE;
    const { cage, grating, ccd } = spec;
    const { positions, holeUm, pitch } = layout;
    const root = new T.Group();
    const axis = BENCH_METRICS.Y_AXIS;

    const knurlTex = createKnurlTexture();
    const dialTex = createRotationDialTexture();
    const plateTex = createCameraNameplateTexture(ccd);

    // 真实光机表面材质（阳极氧化铝、不锈钢、黄铜、镀膜玻璃）
    const anodized = new T.MeshStandardMaterial({ color: 0x2b3442, metalness: 0.58, roughness: 0.34 });
    const anodizedLight = new T.MeshStandardMaterial({ color: 0x3b485b, metalness: 0.62, roughness: 0.30 });
    const black = new T.MeshStandardMaterial({ color: 0x10151e, metalness: 0.38, roughness: 0.44 });
    const knurlBlack = new T.MeshStandardMaterial({
        color: 0x161c26, metalness: 0.45, roughness: 0.46, bumpMap: knurlTex, bumpScale: mm(0.25)
    });
    const steel = new T.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.88, roughness: 0.20 });
    const steelDark = new T.MeshStandardMaterial({ color: 0x64748b, metalness: 0.82, roughness: 0.26 });
    const brass = new T.MeshStandardMaterial({ color: 0xd4a652, metalness: 0.85, roughness: 0.28 });
    const fiberYellow = new T.MeshStandardMaterial({ color: 0xeab308, metalness: 0.08, roughness: 0.52 });
    const cameraBodyMat = new T.MeshStandardMaterial({ color: 0x1e2530, metalness: 0.62, roughness: 0.32 });
    const glass = new T.MeshPhysicalMaterial({
        color: 0x8edbff, transparent: true, opacity: 0.34,
        roughness: 0.06, metalness: 0.05, clearcoat: 0.6, side: T.DoubleSide, depthWrite: false
    });
    const arEdgeMat = new T.MeshStandardMaterial({
        color: 0x38bdf8, metalness: 0.4, roughness: 0.2, transparent: true, opacity: 0.42
    });

    const halfPitch = cage.pitch / 2;
    const offsets = [-halfPitch, halfPitch];
    const bore = 1.035 * 25.4 / 2; // SM1 公称螺纹半径 13.145 mm

    function place(geometry, material, x, y = 0, z = 0) {
        const mesh = new T.Mesh(geometry, material);
        mesh.position.set(mm(x), axis + mm(y), mm(z));
        root.add(mesh);
        return mesh;
    }
    function solid(shape, depth, bevel = false) {
        return new T.ExtrudeGeometry(shape, {
            depth: mm(depth),
            bevelEnabled: bevel,
            bevelThickness: bevel ? mm(0.45) : 0,
            bevelSize: bevel ? mm(0.45) : 0,
            bevelSegments: bevel ? 2 : 1,
            curveSegments: 40
        }).translate(0, 0, -mm(depth / 2)).rotateY(Math.PI / 2);
    }
    function circle(radius, x = 0, y = 0) {
        const p = new T.Path();
        p.absarc(mm(x), mm(y), mm(radius), 0, Math.PI * 2, false);
        return p;
    }
    function ringGeometry(outer, inner, thickness) {
        const shape = new T.Shape();
        shape.absarc(0, 0, mm(outer), 0, Math.PI * 2, false);
        shape.holes.push(circle(inner));
        return solid(shape, thickness, false);
    }
    function ring(x, outer, inner, thickness, material) {
        return place(ringGeometry(outer, inner, thickness), material, x);
    }
    function roundedRect(w, h, r = 2.6) {
        const shape = new T.Shape();
        const a = mm(w / 2), b = mm(h / 2), rad = mm(Math.min(r, w / 4, h / 4));
        shape.moveTo(-a + rad, -b);
        shape.lineTo(a - rad, -b);
        shape.absarc(a - rad, -b + rad, rad, -Math.PI / 2, 0, false);
        shape.lineTo(a, b - rad);
        shape.absarc(a - rad, b - rad, rad, 0, Math.PI / 2, false);
        shape.lineTo(-a + rad, b);
        shape.absarc(-a + rad, b - rad, rad, Math.PI / 2, Math.PI, false);
        shape.lineTo(-a, -b + rad);
        shape.absarc(-a + rad, -b + rad, rad, Math.PI, Math.PI * 1.5, false);
        shape.closePath();
        return shape;
    }
    function outline(w, h) {
        const shape = new T.Shape();
        const a = mm(w / 2), b = mm(h / 2);
        shape.moveTo(-a, -b);
        shape.lineTo(a, -b);
        shape.lineTo(a, b);
        shape.lineTo(-a, b);
        shape.closePath();
        return shape;
    }
    function post(x, bodyHeight) {
        const support = createTablePostAssembly(axis - mm(bodyHeight / 2));
        support.position.x = mm(x);
        root.add(support);
    }

    // 通用：4 颗角部 M4 内六角锁紧螺钉（沿笼板外侧面）
    const clampScrewGeo = new T.CylinderGeometry(mm(1.9), mm(1.9), mm(2.8), 14);
    function addCornerScrews(x, halfSide = cage.side / 2) {
        for (const sy of [-1, 1]) {
            const top = place(clampScrewGeo, steel, x, sy * (halfSide + 0.9), halfPitch);
            top.rotation.x = 0;
            const top2 = place(clampScrewGeo, steel, x, sy * (halfSide + 0.9), -halfPitch);
            top2.rotation.x = 0;
        }
    }

    // Thorlabs Ø6 mm ER 系列笼杆 + 端面收口 + 拼接处接头环
    let stop = layout.rails.start;
    for (let s = 0; s < layout.rails.segments.length; s++) {
        const length = layout.rails.segments[s];
        const rod = new T.CylinderGeometry(mm(cage.rodDiameter / 2), mm(cage.rodDiameter / 2),
            mm(length), 32).rotateZ(Math.PI / 2);
        for (const y of offsets) for (const z of offsets) place(rod, steel, stop + length / 2, y, z);
        if (s > 0) {
            const seamGeo = new T.CylinderGeometry(mm(cage.rodDiameter / 2 + 0.35), mm(cage.rodDiameter / 2 + 0.35),
                mm(1.6), 24).rotateZ(Math.PI / 2);
            for (const y of offsets) for (const z of offsets) place(seamGeo, steelDark, stop, y, z);
        }
        stop += length;
    }
    const capGeo = new T.CylinderGeometry(mm(cage.rodDiameter / 2 + 0.25), mm(cage.rodDiameter / 2 - 0.5),
        mm(1.2), 20).rotateZ(Math.PI / 2);
    for (const y of offsets) for (const z of offsets) {
        place(capGeo, steelDark, layout.rails.start - 0.5, y, z).rotation.y = Math.PI;
        place(capGeo, steelDark, layout.rails.end + 0.5, y, z);
    }

    // 标准 Thorlabs CP33T/M 笼板 (倒角方体 + SM1 内孔 + 4×Ø6 mm 笼杆孔)
    const cpShape = roundedRect(cage.side, cage.side, 2.8);
    cpShape.holes.push(circle(bore));
    for (const y of offsets) for (const z of offsets) cpShape.holes.push(circle(cage.rodDiameter / 2, y, z));
    const cpGeo = solid(cpShape, cage.thickness, true);

    const [source, first, second, mask, rear, sensor] = positions;
    const [front, grid] = layout.paper ? [first, second] : [second, first];

    // ---------- 1. 光源端：点源光纤输入 / 准直模式 LM15-1064 (Ø1.5 mm) + 笼式开普勒扩束镜 ----------
    const seat = source - cage.thickness / 2;
    place(cpGeo, anodized, seat);
    addCornerScrews(seat);
    post(seat, cage.side);
    if (layout.rails.brace !== null) {
        place(cpGeo, anodized, layout.rails.brace);
        addCornerScrews(layout.rails.brace);
    }

    const aperture = layout.point ? 0 : layout.diameter / 2;
    const expanderBeams = new T.Group();
    const expanderRays = new T.Group();
    root.add(expanderBeams, expanderRays);

    const light = new T.MeshStandardMaterial({
        color: 0xffffff, emissive: 0x20ecec,
        emissiveIntensity: 1.0, side: T.DoubleSide, polygonOffset: true,
        polygonOffsetFactor: -1, polygonOffsetUnits: -1
    });

    if (layout.point) {
        place(new T.CylinderGeometry(mm(bore), mm(bore), mm(cage.thickness), 64)
            .rotateZ(Math.PI / 2), black, seat);
        // 点光源模式：SM1 滚花光纤准直/点源头 + FC/APC 法兰 + 黄色铠装光纤尾纤
        const collLen = 22;
        ring(seat - collLen / 2, 15.2, 6.0, collLen, knurlBlack);
        place(new T.CylinderGeometry(mm(11.0), mm(13.5), mm(5.5), 32).rotateZ(Math.PI / 2), anodizedLight, seat - collLen - 2.7);
        place(new T.CylinderGeometry(mm(4.8), mm(4.8), mm(10.0), 20).rotateZ(Math.PI / 2), steel, seat - collLen - 10.2);
        place(new T.CylinderGeometry(mm(5.4), mm(3.2), mm(8.0), 16).rotateZ(Math.PI / 2), brass, seat - collLen - 19.0);
        const fiberCurve = new T.CatmullRomCurve3([
            new T.Vector3(mm(seat - collLen - 23), axis, 0),
            new T.Vector3(mm(seat - collLen - 42), axis - mm(10), -mm(10)),
            new T.Vector3(mm(seat - collLen - 55), axis - mm(48), -mm(32)),
            new T.Vector3(mm(seat - collLen - 40), mm(12), -mm(68))
        ]);
        root.add(new T.Mesh(new T.TubeGeometry(fiberCurve, 28, mm(1.6), 10, false), fiberYellow));
        place(new T.SphereGeometry(mm(1), 16, 12), light, source);
    } else {
        // 平面波 / 准直模式：LBTEK LM15-1064 (Ø1.5 mm) + UTAD-15 + 笼式开普勒扩束镜 (1.5 mm → Ø10/15 mm)
        const expLen = 110;                     // 扩束前镜到出射准直镜间距 110 mm
        const xExpIn = seat - expLen;           // 扩束镜入射小焦距镜位置 (-216.35 mm)
        const xLaserPlate = xExpIn - 42;        // LM15-1064 + UTAD-15 笼板位置 (-258.35 mm)
        const xLaserExit = xLaserPlate + 8;     // 激光头前端出光面 (-250.35 mm)
        const xExpStart = xLaserPlate - 16;     // 扩束段笼杆起点 (-274.35 mm)

        // 扩束段延伸 4 × Ø6 mm 笼杆，与主笼杆在 layout.rails.start 处平齐拼接
        const extLen = layout.rails.start - xExpStart;
        if (extLen > 1) {
            const extRod = new T.CylinderGeometry(mm(cage.rodDiameter / 2), mm(cage.rodDiameter / 2),
                mm(extLen), 32).rotateZ(Math.PI / 2);
            const seamGeo = new T.CylinderGeometry(mm(cage.rodDiameter / 2 + 0.35), mm(cage.rodDiameter / 2 + 0.35),
                mm(1.6), 24).rotateZ(Math.PI / 2);
            for (const y of offsets) for (const z of offsets) {
                place(extRod, steel, xExpStart + extLen / 2, y, z);
                place(seamGeo, steelDark, layout.rails.start, y, z);
                place(capGeo, steelDark, xExpStart - 0.5, y, z).rotation.y = Math.PI;
            }
        }

        // 1) LM15-1064 (Ø15×90 mm) + UTAD-15 转接环 (带侧面夹紧耳) + 笼板与接杆
        place(cpGeo, anodized, xLaserPlate);
        addCornerScrews(xLaserPlate);
        post(xLaserPlate, cage.side);
        ring(xLaserPlate, 12.7, 7.5, 12.2, black);
        place(new T.BoxGeometry(mm(11), mm(9.5), mm(9.5)), black, xLaserPlate, 14.5, 0);
        place(new T.CylinderGeometry(mm(2.0), mm(2.0), mm(3.2), 12).rotateX(Math.PI / 2), steel, xLaserPlate, 15.2, 5.0);

        const lmTex = createLm15Texture();
        const lmMat = new T.MeshStandardMaterial({ map: lmTex, metalness: 0.45, roughness: 0.36 });
        place(new T.CylinderGeometry(mm(7.5), mm(7.5), mm(90), 32).rotateZ(Math.PI / 2), lmMat, xLaserExit - 45);
        ring(xLaserExit + 0.1, 7.5, 3.0, 2.0, anodizedLight);
        place(new T.CylinderGeometry(mm(4.5), mm(3.2), mm(10), 16).rotateZ(Math.PI / 2), black, xLaserExit - 95);
        const cordCurve = new T.CatmullRomCurve3([
            new T.Vector3(mm(xLaserExit - 100), axis, 0),
            new T.Vector3(mm(xLaserExit - 125), axis - mm(22), -mm(18)),
            new T.Vector3(mm(xLaserExit - 138), mm(14), -mm(70))
        ]);
        root.add(new T.Mesh(new T.TubeGeometry(cordCurve, 24, mm(1.8), 10, false), black));
        place(new T.CircleGeometry(mm(0.75), 32).rotateY(Math.PI / 2), light, xLaserExit + 0.25);

        // 2) 扩束前镜 E₁（小焦距平凸镜 + SM1 滚花套筒）
        place(cpGeo, anodized, xExpIn);
        addCornerScrews(xExpIn);
        ring(xExpIn, 15.25, 12.2, 14.0, knurlBlack);
        ring(xExpIn, bore, 15.25, cage.thickness, anodizedLight);
        place(new T.CylinderGeometry(mm(12.2), mm(12.2), mm(3.6), 40).rotateZ(Math.PI / 2), glass, xExpIn);

        // 3) 扩束出射准直镜 E₂（位于 seat 笼板内 + SM1 滚花套筒 + 限光孔径环）
        ring(seat, 15.25, aperture, 14.0, knurlBlack);
        ring(seat, bore, 15.25, cage.thickness, anodizedLight);
        place(new T.CylinderGeometry(mm(12.2), mm(12.2), mm(3.5), 40).rotateZ(Math.PI / 2), glass, seat);
        place(new T.CircleGeometry(mm(aperture), 64).rotateY(Math.PI / 2), light, source);

        // 4) 扩束镜内部 1.5 mm → 实焦点 → Ø10/15 mm 可视光束与边缘光线
        const rIn = 0.75; // LM15-1064 半径 0.75 mm (直径 1.5 mm)
        const rOut = aperture;
        const xExpFocus = xExpIn + expLen * (rIn / (rIn + rOut));
        const expGlow = new T.MeshBasicMaterial({
            color: 0x56ffea, transparent: true, opacity: 0.22, depthWrite: false, side: T.DoubleSide
        });
        const expLine = new T.LineBasicMaterial({ color: 0x56ffea, transparent: true, opacity: 0.92 });
        const addExpCone = (xa, xb, ra, rb) => {
            const len = Math.abs(xb - xa);
            const cone = new T.Mesh(new T.CylinderGeometry(mm(rb), mm(ra), mm(len), 32, 1, true), expGlow);
            cone.rotation.z = -Math.PI / 2;
            cone.position.set(mm((xa + xb) / 2), axis, 0);
            expanderBeams.add(cone);
        };
        addExpCone(xLaserExit, xExpIn, rIn, rIn);
        addExpCone(xExpIn, xExpFocus, rIn, 0.08);
        addExpCone(xExpFocus, seat, 0.08, rOut);
        addExpCone(seat, source, rOut, rOut);
        const focusCore = new T.Mesh(new T.SphereGeometry(mm(0.65), 12, 10), new T.MeshBasicMaterial({ color: 0xfbbf24 }));
        focusCore.position.set(mm(xExpFocus), axis, 0);
        expanderBeams.add(focusCore);

        for (const s of [-1, 1]) {
            const pts = [
                new T.Vector3(mm(xLaserExit), axis + mm(s * rIn), 0),
                new T.Vector3(mm(xExpIn), axis + mm(s * rIn), 0),
                new T.Vector3(mm(xExpFocus), axis, 0),
                new T.Vector3(mm(seat), axis - mm(s * rOut), 0),
                new T.Vector3(mm(source), axis - mm(s * rOut), 0)
            ];
            expanderRays.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), expLine));
        }
    }

    // ---------- 2. 前镜 L1 (MCX10613-B) 与后镜 L2 (MCX10608-B)：CP33T/M + SM1 透镜套筒 ----------
    for (const [x, sign, lens] of [[front, -1, spec.l1], [rear, 1, spec.l2]]) {
        place(cpGeo, anodized, x);
        addCornerScrews(x);
        post(x, cage.side);

        if (x === front && layout.frontFocal) {
            ring(x, bore, lens.od / 2 - 0.6, cage.thickness, anodizedLight);
            place(new T.CircleGeometry(mm(lens.od / 2 - 0.6), 64).rotateY(Math.PI / 2), glass, x);
            continue;
        }
        const profile = [new T.Vector2(0, 0), new T.Vector2(mm(lens.od / 2), 0)];
        for (let i = 48; i >= 0; i--) {
            const r = lens.od * i / 96;
            const sag = lens.radius - Math.sqrt(lens.radius ** 2 - r ** 2);
            profile.push(new T.Vector2(mm(r), mm(lens.ct - sag)));
        }
        place(new T.LatheGeometry(profile, 80), glass, x - sign * lens.ct / 2).rotation.z = -sign * Math.PI / 2;

        // 镜片边缘磨砂/增透环
        const et = lens.et ?? 2.0;
        ring(x - sign * (lens.ct / 2 - et / 2), lens.od / 2 + 0.05, lens.od / 2 - 0.35, et, arEdgeMat);

        // SM1 标准滚花透镜套筒 + SM1RR 压圈
        const tubeOuter = (lens.sm1Od ?? 30.5) / 2;
        const tubeLen = Math.max(cage.thickness + 1.5, lens.sm1Len ?? cage.thickness + 2);
        ring(x, tubeOuter, lens.od / 2 - 0.5, tubeLen, knurlBlack);
        ring(x, bore, tubeOuter, cage.thickness, anodizedLight);
        // 压圈与卡槽缺口细节
        ring(x - sign * (tubeLen / 2 + 0.5), lens.od / 2 + 0.4, lens.od / 2 - 1.15, 1.1, anodizedLight);
        ring(x + sign * (tubeLen / 2 + 0.5), lens.od / 2 + 0.4, lens.od / 2 - 1.15, 1.1, anodizedLight);
    }

    // 标定子孔径片
    if (layout.calibration) {
        ring(front + spec.l1.ct / 2 + 0.2, spec.l1.od / 2, 0.15, 0.1, black);
    }

    // ---------- 3. 棋盘光栅 (LCCG25-1064-36)：Thorlabs CRM1T/M 30 mm 笼式旋转座 ----------
    place(cpGeo, anodized, grid);
    addCornerScrews(grid);
    // 旋转内环（前后 360° 刻度盘 + 顶部滚花锁紧手拧螺钉）
    const dialFaceMat = new T.MeshStandardMaterial({
        map: dialTex, metalness: 0.48, roughness: 0.38, side: T.DoubleSide
    });
    ring(grid, 17.8, 13.0, 9.2, knurlBlack);
    for (const faceSign of [-1, 1]) {
        place(
            new T.RingGeometry(mm(12.8), mm(17.9), 64).rotateY(Math.PI / 2),
            dialFaceMat,
            grid + faceSign * 6.55
        );
    }
    // 侧面 360° 锁紧拇指螺钉（右上斜向伸出）
    const lockStem = place(new T.CylinderGeometry(mm(2.2), mm(2.2), mm(8.5), 14), steel, grid, 16.5, 14.5);
    lockStem.rotation.x = Math.PI / 4;
    const lockKnob = place(new T.CylinderGeometry(mm(4.0), mm(4.0), mm(4.5), 20), brass, grid, 20.0, 18.0);
    lockKnob.rotation.x = Math.PI / 4;

    const radius = grating.od / 2;
    const angle = Math.acos(1 - grating.cut / radius);
    const substrate = new T.Shape();
    substrate.absarc(0, 0, mm(radius), angle, Math.PI * 2 - angle, false);
    substrate.closePath();
    place(solid(substrate, grating.ct, false), glass, grid);
    ring(grid, bore, radius, 8.5, black);

    // 液晶棋盘相位区 (15 × 15 mm)
    const pattern = new T.DataTexture(new Uint8Array([
        70,190,190,255, 30,63,124,255, 30,63,124,255, 70,190,190,255
    ]), 2, 2);
    pattern.wrapS = pattern.wrapT = T.RepeatWrapping;
    const field = grating.ca;
    pattern.repeat.setScalar(field / (2 * grating.cellUm / 1000));
    pattern.generateMipmaps = true;
    pattern.minFilter = T.LinearMipmapLinearFilter;
    pattern.needsUpdate = true;
    place(new T.PlaneGeometry(mm(field), mm(field)).rotateY(Math.PI / 2),
        new T.MeshStandardMaterial({ map: pattern, side: T.DoubleSide, transparent: true, opacity: 0.52 }), grid);

    // ---------- 4. 定做四孔光阑：Thorlabs CXY1A 30 mm 笼式 XY 平移座 ----------
    place(cpGeo, anodized, mask);
    addCornerScrews(mask);
    // 内部 SM1 滑动托架
    ring(mask, 15.8, bore - 0.5, cage.thickness + 1.2, anodizedLight);
    // X / Y 轴 100 TPI 精密微调螺杆 (+Y 顶置、+Z 侧置) 与对侧弹簧顶针
    const addMicrometer = (dy, dz, rotX) => {
        const collar = place(new T.CylinderGeometry(mm(3.4), mm(3.4), mm(4.2), 18), steelDark, mask, dy * 22.0, dz * 22.0);
        collar.rotation.x = rotX;
        const shaft = place(new T.CylinderGeometry(mm(2.2), mm(2.2), mm(11.5), 16), steel, mask, dy * 28.5, dz * 28.5);
        shaft.rotation.x = rotX;
        const knob = place(new T.CylinderGeometry(mm(4.6), mm(4.6), mm(8.5), 24), knurlBlack, mask, dy * 35.0, dz * 35.0);
        knob.rotation.x = rotX;
        const cap = place(new T.CylinderGeometry(mm(3.8), mm(3.8), mm(1.2), 20), brass, mask, dy * 39.5, dz * 39.5);
        cap.rotation.x = rotX;
        // 对侧回程弹簧柱塞
        const plunger = place(new T.CylinderGeometry(mm(2.8), mm(2.8), mm(4.0), 14), brass, mask, -dy * 22.2, -dz * 22.2);
        plunger.rotation.x = rotX;
    };
    addMicrometer(1, 0, 0);
    addMicrometer(0, 1, Math.PI / 2);

    const foil = new T.Shape();
    foil.absarc(0, 0, mm(bore), 0, Math.PI * 2, false);
    for (const u of [-pitch / 2, pitch / 2]) for (const v of [-pitch / 2, pitch / 2]) {
        foil.holes.push(circle(holeUm / 2000, u, v));
    }
    black.side = T.DoubleSide;
    if (!layout.open) {
        place(new T.ShapeGeometry(foil, 48).rotateY(Math.PI / 2), black, mask);
        const rimMat = new T.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.85, roughness: 0.22, side: T.DoubleSide });
        for (const u of [-pitch / 2, pitch / 2]) for (const v of [-pitch / 2, pitch / 2]) {
            place(ringGeometry(holeUm / 2000 + 0.04, holeUm / 2000, 0.35), rimMat, mask, v, u);
        }
    }

    // ---------- 5. 探测器端：ToupTek IUA5000KMA 工业相机 (68×68×28.1 mm CNC 机身 + C-Mount) ----------
    place(cpGeo, anodized, sensor);
    addCornerScrews(sensor);

    const width = ccd.cols * layout.pixelUm / 1000;
    const height = ccd.rows * layout.pixelUm / 1000;
    const carrier = new T.Shape();
    carrier.absarc(0, 0, mm(bore), 0, Math.PI * 2, false);
    carrier.holes.push(outline(width, height));
    place(new T.ShapeGeometry(carrier).rotateY(Math.PI / 2), black, sensor);
    place(new T.PlaneGeometry(mm(width), mm(height)).rotateY(-Math.PI / 2),
        new T.MeshStandardMaterial({ color: 0x3b82f6, metalness: 0.72, roughness: 0.18, side: T.DoubleSide }), sensor);

    // C-Mount 转 SM1 笼式转接筒（连接后笼板与相机机身前端面）
    const bodyW = 68, bodyH = 68, bodyD = 28.1;
    const camFrontX = sensor + 10.5;
    const camCenterX = camFrontX + bodyD / 2;
    ring(sensor + 7.0, 14.8, 10.5, 6.8, steelDark);
    ring(camFrontX - 1.8, 17.5, 11.2, 3.6, knurlBlack);

    // 68 × 68 × 28.1 mm CNC 倒角机身
    const bodyShape = roundedRect(bodyW, bodyH, 5.5);
    place(solid(bodyShape, bodyD, true), cameraBodyMat, camCenterX);

    // 两侧散热凹槽条纹（增强真实工业相机质感）
    const finGeo = new T.BoxGeometry(mm(2.2), mm(46), mm(1.6));
    for (const sideZ of [-1, 1]) {
        for (let f = -2; f <= 2; f++) {
            place(finGeo, black, camCenterX + f * 4.4, 0, sideZ * (bodyW / 2 + 0.25));
        }
    }

    // 相机侧面铭牌（受光 MeshStandardMaterial，暗室不发白）
    const nameplate = place(
        new T.PlaneGeometry(mm(24), mm(9)),
        new T.MeshStandardMaterial({ map: plateTex, roughness: 0.42, metalness: 0.2 }),
        camCenterX,
        bodyH * 0.30,
        bodyW / 2 + 0.75
    );
    nameplate.rotation.y = 0;

    // 背面 USB 3.0 接口、金属螺孔与低亮状态 LED
    const backX = camFrontX + bodyD + 0.5;
    place(new T.BoxGeometry(mm(4.5), mm(12), mm(11)), steelDark, backX + 1.5, -14, 14);
    place(new T.BoxGeometry(mm(3.0), mm(8.5), mm(7.5)), black, backX + 3.0, -14, 14);
    const ledMat = new T.MeshStandardMaterial({
        color: 0x14532d, emissive: 0x22c55e, emissiveIntensity: 0.45, roughness: 0.25
    });
    place(new T.SphereGeometry(mm(1.5), 10, 10), ledMat, backX + 1.0, 18, 18);

    // 相机底部安装接杆支撑（消除末端悬空）
    post(camCenterX, bodyH);

    return { root, expanderBeams, expanderRays };
}
