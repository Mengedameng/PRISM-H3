# PRISM H3 控制台（原生 MiniMax H3 工作台）下载与安装指南

本仓库提供 **PRISM H3 控制台 v0.4.47（开源免授权版）** 的完整源码与可直接安装的 Windows 客户端。已**彻底移除离线机器码授权验证**，下载安装后可直接打开使用，无需授权文件或激活码。

---

## 一、原生 MiniMax H3 工作台客户端（GitHub 直接下载）

- **开源仓库**：https://github.com/Mengedameng/PRISM-H3
- **Release 页面**：https://github.com/Mengedameng/PRISM-H3/releases/tag/v0.4.47

| 文件 | 大小 | 说明 | 直链下载 |
| --- | --- | --- | --- |
| `PRISM-H3-Console-Setup-0.4.47.exe` | 162.72 MB | Windows 安装程序，双击选择目录安装并创建快捷方式 | [下载](https://github.com/Mengedameng/PRISM-H3/releases/download/v0.4.47/PRISM-H3-Console-Setup-0.4.47.exe) |
| `PRISM-H3-Console-Portable-0.4.47.zip` | 221.36 MB | 绿色便携版，解压后双击 `PRISM H3 控制台.exe` 运行 | [下载](https://github.com/Mengedameng/PRISM-H3/releases/download/v0.4.47/PRISM-H3-Console-Portable-0.4.47.zip) |
| `PRISM-H3_Unified-OpenSource-Installer-v0.4.47.zip` | 226.70 MB | 免授权版一键安装与更新器（配合下方网盘组件包自动部署） | [下载](https://github.com/Mengedameng/PRISM-H3/releases/download/v0.4.47/PRISM-H3_Unified-OpenSource-Installer-v0.4.47.zip) |
| `SHA256SUMS.txt` | 319 B | 安装包 SHA-256 校验值 | [下载](https://github.com/Mengedameng/PRISM-H3/releases/download/v0.4.47/SHA256SUMS.txt) |

---

## 二、大模型与 ComfyUI H3 组件包（约 70 GB，网盘下载）

由于完整模型与 CUDA 13.0 运行时组件包总体积约 **69.24 GB**（单个分卷最大 8 GB），超过 GitHub Release 单文件 2 GB 限制，请通过下方网盘获取：

> **百度网盘下载入口（已验证可用）**
> - **网盘平台**：百度网盘（文件夹：`PRISM-H3_开源免授权版_v0.4.47`）
> - **分享链接**：https://pan.baidu.com/s/1oZOT1cC2Lc8Lodl0ysHjwg?pwd=MEG6
> - **提取码**：`MEG6`

### 网盘内应包含的文件清单

1. `00_PRISM-H3_安装指南与组件清单.txt`：网盘内配套说明文档。
2. `PRISM-H3_Unified-OpenSource-Installer-v0.4.47.zip`（226.70 MB）：免授权版一键安装与更新器。
3. `长期复用组件/`（12 个编号子目录，压缩包合计约 **69.24 GB**，完整解压安装后约 **69.93 GB**）：
4. `独立客户端（已有后端可选）/`（内含 `Setup.exe`、`Portable.zip` 与 `SHA256SUMS.txt`，适合已有 ComfyUI H3 后端的用户单独安装）：

| 目录编号与名称 | 压缩包大小 | 是否必需 | 说明 |
| --- | --- | --- | --- |
| `01_FL2VA首尾帧模型` | 19.53 GB | 必需 | 文生 / 首帧 / 首尾帧基础模型（FL2VA Native INT8） |
| `02_TextEncoder文本编码器` | 14.61 GB | 必需 | Qwen3VL NVFP4 文本编码器 |
| `03_VideoVAE视频编码` | 4.85 GB | 必需 | 视频 VAE FP16 |
| `04_AudioVAE音频编码` | 0.56 GB | 必需 | 音频 VAE FP32 |
| `05_Windows运行环境` | 4.15 GB | 必需 | Windows CUDA 13.0 / PyTorch 运行时 |
| `06_H3加速组件` | 0.53 GB | 可选 | SageAttention、Spectrum 与 Turbo 加速（默认勾选） |
| `07_RTX视频超分` | 0.39 GB | 可选 | NVIDIA RTX 视频超分组件（默认勾选） |
| `08_Ref2VA全能参考模型` | 19.53 GB | 可选 | 全能参考图扩展模型（12GB 完整版默认勾选） |
| `09_H3当前功能更新` | 4.42 GB | 必需 | H3 当前节点、续接与加速模型更新 |
| `10_Herrgotts长视频组件` | < 1 MB | 可选 | Herrgotts H3 Infinite 无缝长视频续接组件 |
| `11_ComfyKitchen量化依赖` | 0.02 GB | 必需 | ComfyUI 0.31.1 量化运行依赖修复 |
| `12_H3二采BF16个人自用组件` | 0.65 GB | 必需 | H3 二采 BF16 放大组件 |

---

## 三、系统与硬件要求

- **操作系统**：Windows 10 / 11 64 位
- **显卡**：NVIDIA 独立显卡；**12 GB 及以上显存**推荐 12GB 完整版，**8 GB 显存**请选择 8GB 轻量版
- **显卡驱动**：**必须为 NVIDIA R580 或更高版本**（CUDA 13.0 / PyTorch 2.13+cu130 必需；已实测 RTX 4070 SUPER + 驱动 621.47 正常可用）
- **内存与虚拟内存**：建议 32 GB 及以上物理内存；虚拟内存保持系统自动管理，或在空间充足的 SSD 上设为初始 `32768 MB` / 最大 `65536 MB`
- **磁盘空间**：非系统盘 NTFS 分区，12GB 完整版安装前至少预留 **95 GB** 可用空间（8GB 轻量版至少 60 GB）

---

## 四、一键部署步骤

1. **升级显卡驱动**：确保 NVIDIA 驱动版本 ≥ **R580**。
2. **检查虚拟内存**：打开 Windows 高级系统设置确认已启用自动管理分页文件或已设置 32～64 GB。
3. **解压安装器**：将 `PRISM-H3_Unified-OpenSource-Installer-v0.4.47.zip` 解压到纯英文目录（例如 `E:\PRISM-H3-Installer`）。
4. **新建安装目录**：在空间充足的磁盘根目录新建纯英文文件夹，例如 `E:\H3`（不要放在桌面、下载目录或中文路径下）。
5. **运行安装**：双击 `一键安装或更新 PRISM H3 Unified.cmd`，选择组件源目录 `长期复用组件` 与安装目录 `E:\H3`，等待 SHA-256 校验与解压完成。
6. **启动使用**：双击桌面 **「PRISM H3 控制台」** 快捷方式（免授权直接进入），点击顶部 **「启动后端」**，待后端在线后即可使用。

> **断点续装**：已完成组件会在 `E:\H3\.prism-h3-components\` 写入回执；如果中途因驱动或空间问题中断，修复后重新运行安装器会自动跳过已完成组件。
