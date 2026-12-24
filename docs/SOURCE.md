# PRISM H3 源码与配套环境

本仓库以 2026 年 12 月 22 日的 0.4.47 开发工作区为基础，使用独立的 Git 提交历史。客户端和前端以本仓库的 `package.json`、`package-lock.json` 和源文件为准。

## 目录

| 路径 | 用途 |
| --- | --- |
| `app/`、`lib/`、`worker/` | 控制台、接口、工作流及服务入口 |
| `electron/`、`build/`、`public/`、`brand/` | 桌面进程、客户端授权验证、公钥和视觉资源 |
| `tools/` | 模型切换、队列控制、音频处理、ArcReel 桥接及升级辅助工具 |
| `runtime/` | 精修适配器和已部署节点的代码副本 |
| `tests/`、`test-assets/` | 回归测试、夹具及独立实验脚本 |
| `scripts/`、`packaging/`、`deploy/` | 构建、安装及部署脚本 |
| `docs/manual/` | 客户端配套手册及演示截图 |

## 验证与运行

在 Windows 上从仓库根目录执行以下命令。桌面开发需要 Electron 安装脚本正常完成。

```powershell
npm ci
npm test
npm run dev
```

`tests/long-video.test.mjs` 的一项检查直接读取 `E:/AI/ComfyUI-H3/ComfyUI/custom_nodes/ComfyUI-MiniMax-H3-Turbo/__init__.py`。使用其他后端路径时，请先核对对应节点文件和这条测试路径。单独运行 Web 构建使用 `npm run build`，独立运行时检查使用 `npm run test:standalone`。带有 submit、generate 或 launch 的实验脚本可能连接真实后端，需要先核对地址、输入和执行成本。

### 后端

`runtime/installed-nodes/` 保存本机使用的 PRISM 精修适配器、H3 精修、原生音轨锁定和 Turbo 节点的代码。共享检测实现包含 `ComfyUI-PRISM-FaceRefine/shared_detection.py` 和配套的精修选择器代码。顶层 `runtime/ComfyUI-PRISM-FaceRefine/` 保留项目内的原始适配器。部署时只使用同名节点的一份实现。队列插件在 `tools/prism-queue-control/`。

这些目录仅提供源码参考。后端环境、模型、Turbo 权重、身份识别模型、音视频输入和本地任务数据需另行准备。第三方代码的许可文件随对应源码保留。

### Windows 桌面打包

`package.json` 将 FFmpeg 工具从 `tools/ffmpeg/bin/` 复制到客户端。打包前请在该目录准备 Windows x64 版本的 `ffmpeg.exe` 和 `ffprobe.exe`。开发机使用 Gyan 8.1.1 essentials，版本与许可证见 [说明文件](../tools/ffmpeg/README.txt)。以下为开发机文件的 SHA-256。

| 文件 | SHA-256 |
| --- | --- |
| `ffmpeg.exe` | `228D7A8556258DE907FDB55F36850078EBC7680B84EC30D84EA02E99BEC1D1EB` |
| `ffprobe.exe` | `0FDE260F5ABD35C9CAFD96F594CC76365A780C1B73A90E35B6A3409EA1DB1BF0` |

### 安装器和发布记录

`packaging/installer/`、`packaging/unified-v14/` 和 `packaging/deliverables/` 下的七份安装器、清单和长视频测试依赖取自同仓库 2026 年 9 月 7 日的开发工作区。该清单含 11 项组件。v29 构建脚本还需要原有 v28 安装归档、二采组件及相应配置。

`.ai-pm/CURRENT_RELEASE_POINTERS.json` 记录原开发机的历史交付路径和原仓库提交。发布指针检查依赖原始提交历史、安装路径和交付归档。安装器成品、授权签发材料和模型权重由持有人单独管理。
