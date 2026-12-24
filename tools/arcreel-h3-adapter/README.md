# PRISM H3 ArcReel 本地桥接器

本工具让 ArcReel 通过内置的 `MiniMax H3` 调用端点使用本机 PRISM H3。桥接器提供固定的 ArcReel 地址，并自动读取 PRISM 桌面客户端每次启动生成的集成地址与令牌。

## 启动

1. 启动 PRISM H3 控制台，确认 ComfyUI 后端在线且队列可用。
2. 把本目录放在 PRISM 安装目录内，或在配置文件中填写 `prism_discovery_file` 的完整路径。
3. 双击 `检查连接.cmd`。首次运行会创建 `arcreel-h3-adapter.json` 并生成本地 API Key。
4. 检查通过后双击 `启动桥接器.cmd`，运行期间保持窗口打开。

若自动发现失败，将 `arcreel-h3-adapter.json` 中的 `prism_discovery_file` 设置为 PRISM 安装目录内的：

```text
integration\integration-bridge.json
```

## ArcReel 配置

在 ArcReel 的“供应商”页面新建自定义供应商：

- 名称：`本地 PRISM H3`
- 发现协议：`OpenAI`
- Base URL：`http://127.0.0.1:18980`
- API Key：复制 `arcreel-h3-adapter.json` 中的 `api_key`
- 模型：`MiniMax-H3`
- 调用端点：`MiniMax H3`

保存后，在“模型选择”中把视频模型切换为 `本地 PRISM H3 / MiniMax-H3`。

## 生成映射

- 无图片：PRISM 文生视频
- 一张首帧：PRISM 首帧视频
- 首帧与尾帧：PRISM 首尾帧视频
- 参考图片或参考音频：PRISM 全能参考模式；需要目标后端已安装 Ref2VA
- ArcReel 的 `768P` 在 8GB Lite 自动使用本地 480P，其余运行档自动使用本地 720P
- ArcReel 的 `2K` 默认不提交；只有在配置中明确开启后才映射到本地 1080P
- 默认以原生 20 步提交；720P、8～15秒、20步等高显存组合由桥接器携带风险确认并直接入队

`generation.confirm_high_risk` 设为 `true` 时直接提交高显存组合，设为 `false` 时保留PRISM确认门禁。桥接器不会在失败后重新提交任务。

## Docker 中的 ArcReel

将 `listen_host` 改为 `0.0.0.0`，并将 `public_base_url` 设置为：

```text
http://host.docker.internal:18980
```

ArcReel 的 Base URL 同样填写该地址。仅在受信任的本机使用，并保留 Windows 防火墙限制。
