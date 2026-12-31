# 四波剪切波前复原与 CCD 实采平台

零构建、原生 ES Modules + 本地 ToupCam CCD 采集服务驱动的全屏 3D 光学仿真与实验波前重建平台。

## 启动方式

Windows 双击根目录 `start-server.bat`，Linux 运行 `./start-server.sh`，或直接执行：

```bash
python3 start-server.py
```

默认打开 `http://127.0.0.1:8000/`（局域网同网段亦可访问）。

## 三大核心模块

1. **四波剪切波前复原（默认入口，`?exp=qwlsi-recovery`）**
   - **CCD 实采闭环**：通过 `ccd_sdk/toupcam.dll` 直连 **ToupTek `IUA5000KMA`** 单色相机，支持实时预览、过曝标红、质心监测、自动/最短/`÷2`/`×2`/手动曝光调节、一键「拍干涉图并分析」与「拍参考帧」（自动归档原始无损 `.tif` + `.json` 到 `captures/`）。
   - **离线 TIFF 与历史库**：支持浏览器直接导入 8/16 位 `.tif / .tiff / .png / .jpg / .bmp` 相机原图，并自动扫描加载 `captures/` 与参考库历史 TIFF。
   - **4 套真实系统独立参数与 35 项 Zernike 重建**：
     - `1064 nm 共焦准直（100→35 mm）`（清单配置）
     - `1064 nm 点源共轭（−300 mm · 100→35 mm）`
     - `1064 nm 点源优化（−300 mm · 75→35 mm）`
     - `635 nm 实验室红光双镜（60→75 mm · 12/21 标定 sx=0.784 / sy=0.747 mm）`
   - **导出与 3D 联动**：一键导出四联高清 PNG 波前图与 35 项 Zernike 系数 JSON 报告，3D 舞台实时联动对应笼式光路与 `RdBu_r` 伪彩 3D 复原波前曲面。
2. **四波剪切光路（`?exp=qwlsi`）**
   - 1064 nm 1:1 笼式光路（`LM15-1064 + UTAD-15 + 扩束镜 + MCX10613-B + CRM1T/M LCCG25-1064-36 + CXY1A Ø0.30 mm 四孔 + MCX10608-B + IUA5000KMA`）、焦面选级与局部放大。
3. **开普勒扩束镜（`?exp=kepler-expander`）**
   - `LM15-1064`（Ø1.5 mm, 1064 nm）配 `35→100 / 75 / 60 / 200 mm` 双正镜精确复高斯 ABCD 扩束与实焦点针孔空间滤波。
