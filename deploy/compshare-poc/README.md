# PRISM H3 优云智算私有镜像 POC

## 当前边界

这是与 Windows 正式交付并行的 Linux 单用户云工作台验证层，不是已发布的社区镜像，也不是多人 SaaS。

- 不包含、下载或重新分发任何 H3 模型权重。
- 不包含授权文件、API Key、账号口令或其他用户数据。
- 不改动正式 Windows Electron 启动、安装和授权链。
- 第一轮只验证 PRISM Web、既有 H3/ComfyUI 后端、自启动、私有端口和持久化目录。
- 默认不向浏览器暴露 ComfyUI `8188`；由PRISM 3000的`/api/progress`同源SSE代理转发ComfyUI WebSocket进度。
- 未完成访问控制、模型许可和 Linux GPU 实机验证前，不允许公开发布。

## 架构

```text
优云实例端口 3000
        |
        v
PRISM Web 0.0.0.0:3000
        |
        v
ComfyUI 127.0.0.1:8188
        |
        v
/workspace/prism-h3-data/{input,output,temp,assets}
```

`Dockerfile`是覆盖层，不自行安装H3。构建时必须把`COMFYUI_BASE_IMAGE`替换为已经单独验证、包含合法H3/ComfyUI运行环境的优云私有基础镜像。

镜像同时把启动入口放在`/start.d/20-prism-h3-cloud.sh`，对应优云的服务自启动约定。若底层镜像已经自行启动ComfyUI，应设置`PRISM_MANAGE_COMFYUI=0`，避免启动第二个后端。

## 构建

在项目根目录执行：

```bash
docker build \
  --file deploy/compshare-poc/Dockerfile \
  --build-arg COMFYUI_BASE_IMAGE=<private-h3-comfyui-base> \
  --tag prism-h3-compshare-poc:0.1 .
```

默认约定基础镜像内存在：

```text
/workspace/ComfyUI/main.py
python3（或通过 COMFYUI_PYTHON 指向它的虚拟环境）
```

## 本地结构验证

```bash
node --test tests/cloud-image-poc.test.mjs
npm run build
```

## 优云私有镜像验收顺序

1. 从已验证的Linux H3基础实例创建私有镜像，暂不发布社区。
2. 构建或复制本覆盖层，确认只有3000端口对外开放。
3. 把持久化盘挂载或映射到`PRISM_DATA_DIR`；平台实际挂载路径不同时只改环境变量。
4. 启动后检查`/api/status`、GPU型号、显存、ComfyUI版本和基础节点/模型能力。
5. 第一轮只提交一次T2VA、864×480、约4秒、标准20步任务；失败不自动重试。
6. 核对`/history`、输出文件、媒体解码、运行时间和平台账单。
7. 关机并从私有镜像重新部署，重复启动与持久化读取检查，不重复生成。

## 暂不纳入第一轮

- Ref2VA、首尾帧、Motion Context长视频；
- Turbo、LightX、Spectrum组合验证；
- Windows NVIDIA VFX/RTX视频超分（Linux显式禁用；平台模型库UltraSharp替代链另行单变量实测）；
- 多租户、共享队列和账号体系；
- 社区公开发布、镜像小时加价和推广链接；
- 模型权重再分发及公开镜像许可结论。

## 上云前阻断项

- 平台端口访问是否只对实例所有者开放；若不是，必须先加入登录或一次性访问令牌。
- MiniMax H3模型、第三方节点和Motion Context GPL源码的镜像分发合规方案。
- Linux驱动、CUDA、Torch、ComfyUI及自定义节点的组合实机通过。
- 云实例授权策略替代Windows机器码授权，且密钥不能写入镜像层。
- 明确数据盘路径、关机保留规则、镜像体积和每次生成真实费用。
