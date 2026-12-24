# PRISM H3 Ubuntu 四卡四路局域网部署准备包

## 目标与边界

本目录用于把一台四卡 Ubuntu 服务器部署为四个互相隔离的 PRISM H3 局域网页工作台：

- 物理 GPU 0～3 各绑定一套 ComfyUI/H3；
- 四套 PRISM Web 分别连接各自后端；
- 现有 H3、模型和自定义节点优先复用，不自动覆盖；
- 模型目录共享，输入、输出、临时文件和 ComfyUI 用户目录按通道隔离；
- 不接入 xthy.tv，不提供统一 API，不做中央队列调度；
- ComfyUI 只监听 `127.0.0.1`，不会向局域网或公网暴露；
- PRISM Web 默认也只监听 `127.0.0.1`，现场确认局域网地址后才修改为具体内网 IP；
- 当前 Web 本身不提供登录鉴权，只适用于受信任局域网；不得绑定公网地址，若客户需要账号或跨网访问，应另行加反向代理、认证和防火墙规则；
- 不自动安装或升级 NVIDIA 驱动、CUDA、Torch、ComfyUI、H3 模型和自定义节点。

本准备包不能代替目标机实测。Ubuntu 26.04、Blackwell GPU、现有 BF16 H3 运行时和 128GB 系统内存的四路稳定性必须在目标机逐级验收。

## 预设端口

为避免碰撞客户现有的 `8188` 和可能存在的 `3000`：

| 通道 | 物理 GPU | ComfyUI 回环端口 | PRISM 局域网页端口 |
| --- | ---: | ---: | ---: |
| 1 | 0 | 8288 | 3001 |
| 2 | 1 | 8289 | 3002 |
| 3 | 2 | 8290 | 3003 |
| 4 | 3 | 8291 | 3004 |

端口可在唯一的 `site.env` 中整体调整，无需修改脚本。

## 明天的执行顺序

### 1. 只读预检

先上传本目录，然后执行：

```bash
bash preflight-readonly.sh | tee prism-h3-preflight.txt
```

如果已知道现有 ComfyUI 和 Python 路径：

```bash
bash preflight-readonly.sh /path/to/ComfyUI /path/to/python | tee prism-h3-preflight.txt
```

预检不安装、不停止服务、不修改模型和系统配置。

### 2. 填写唯一现场配置

```bash
cp site.env.example site.env
```

只修改 `site.env` 中的以下现场值：

- `PRISM_RUN_USER`、`PRISM_RUN_GROUP`；
- `COMFYUI_DIR`、`COMFYUI_PYTHON`；
- `PRISM_DATA_ROOT`，必须位于客户 8TB 数据盘；
- `PRISM_ALLOW_OS_VOLUME`保持`0`，防止把四路数据误写到系统根分区；
- `PRISM_WEB_BIND`，必须填写服务器实际局域网 IP；
- `PRISM_GPU_INDEXES`，按现场 `nvidia-smi` 选择四张物理卡；安装时会固化为 GPU UUID；
- `PRISM_APP_DIR` 和准备包内 Web 归档的实际路径。

不要把密码、私钥、授权内容或 API Key 写入配置。

### 3. 安装前门禁

```bash
sudo bash install-layout.sh --config ./site.env --check
```

门禁会检查四张 GPU、Node.js、现有 ComfyUI/Python、`--user-directory` 支持、8TB 数据盘挂载、具体内网绑定地址、端口和 PRISM Web 归档哈希。任何一项失败都先停止，不自动改环境。

### 4. 安装布局但不启动

```bash
sudo bash install-layout.sh --config ./site.env --apply
```

该步骤只会：

- 安装四路启动脚本和 systemd 模板；
- 创建四套独立数据目录；
- 校验并解压 PRISM H3 0.4.47 Web standalone；
- 写入四份通道配置；
- 执行 `systemctl daemon-reload`。

它不会启动 ComfyUI、加载模型或提交生成任务。

### 5. 先启动一路

```bash
sudo /opt/prism-h3-lanes/bin/start-one.sh 1
sudo /opt/prism-h3-lanes/bin/status-all.sh
```

打开 `http://<PRISM_WEB_BIND>:3001`，只提交一个约 4 秒、480P 的短任务。失败后保留日志，不自动重试。

### 6. 一路通过后再启动其余三路

```bash
sudo /opt/prism-h3-lanes/bin/start-all-staggered.sh
sudo /opt/prism-h3-lanes/bin/status-all.sh
```

脚本按通道顺序启动并检查健康状态；任一路失败就停止继续启动，不会自动修改参数或重复启动失败通道。

### 7. 四路真实验收

四个网页分别提交一个约 4 秒、480P 的任务，固定记录：

- 四个提交时间、prompt ID 和通道号；
- `nvidia-smi` 中四张物理卡的进程与显存峰值；
- 系统内存与交换分区峰值；
- 四个输出文件的路径、大小、时长和解码结果；
- 任一路失败时的 journal 日志和其他三路状态。

只有四个任务同时成功、输出可解码且不串目录，才能登记为“四路并发通过”。

### 8. 验收后设置开机逐路启动

```bash
sudo systemctl disable prism-h3-comfy@1 prism-h3-web@1 2>/dev/null || true
sudo systemctl disable prism-h3-comfy@2 prism-h3-web@2 2>/dev/null || true
sudo systemctl disable prism-h3-comfy@3 prism-h3-web@3 2>/dev/null || true
sudo systemctl disable prism-h3-comfy@4 prism-h3-web@4 2>/dev/null || true
sudo systemctl enable prism-h3-start-all.service
```

统一启动服务会按1→4逐路等待健康后再启动下一路，降低四个Python/节点进程同时初始化的冲击。任一路失败即停止继续启动，不自动重试。模型通常在任务提交时才加载，因此逐路启动不能代替四个BF16任务的系统内存峰值验收。启用后应安排一次受控重启验收，不要连续重启或自动重提模型任务。

每路首次启动前还会按GPU UUID检查现有计算进程；如果客户原H3或其他任务正在占用该卡，脚本会拒绝碰撞，不会擅自停止客户进程。

## 日志与停止

```bash
journalctl -u prism-h3-comfy@1 -u prism-h3-web@1 --since today --no-pager
sudo /opt/prism-h3-lanes/bin/stop-all.sh
```

`stop-all.sh`只停止四路服务，不删除配置、模型、输入、输出、历史或日志。

## 回退

- 客户现有 H3 安装和原启动方式保持原位；准备包不覆盖它们。
- 新增内容集中在 `/etc/prism-h3`、`/opt/prism-h3-lanes`、`PRISM_APP_DIR` 和 `PRISM_DATA_ROOT`。
- 需要回退时先停止并禁用新增服务，再恢复客户原启动方式；不要删除原模型或原输出。
- PRISM 0.4.30-cloud-v05 仅作为紧急出片的备用前端，不自动安装。
