import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import test from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("returns a usable offline state when ComfyUI is not running", async () => {
  const previous = process.env.COMFY_URL;
  process.env.COMFY_URL = "http://127.0.0.1:65534";
  try {
    const workerUrl = new URL("../dist/server/index.js", import.meta.url);
    workerUrl.searchParams.set("offline-test", `${process.pid}-${Date.now()}`);
    const { default: worker } = await import(workerUrl.href);
    const response = await worker.fetch(
      new Request("http://localhost/api/status"),
      { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
      { waitUntil() {}, passThroughOnException() {} },
    );
    const status = await response.json();
    assert.equal(response.status, 200);
    assert.equal(status.online, false);
    assert.equal(status.ok, false);
    assert.equal(typeof status.error, "string");
  } finally {
    if (previous === undefined) delete process.env.COMFY_URL;
    else process.env.COMFY_URL = previous;
  }
});

test("standalone output contains desktop runtime peer dependencies", async () => {
  for (const packageName of [
    "react",
    "react-dom",
    "scheduler",
    "react-server-dom-webpack",
  ]) {
    const packageJson = new URL(
      `../dist/standalone/node_modules/${packageName}/package.json`,
      import.meta.url,
    );
    const manifest = JSON.parse(await readFile(packageJson, "utf8"));
    assert.equal(typeof manifest.version, "string", `${packageName} 未复制到独立运行时`);
  }
});

test("standalone launcher remains compatible with early Node 20 releases", async () => {
  const launcher = await readFile(
    new URL("../dist/standalone/server.js", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(launcher, /import\.meta\.dirname/);
  assert.match(launcher, /fileURLToPath\(new URL\("\."/);
});

test("rejects ICO before forwarding an upload to ComfyUI", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("ico-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const data = new FormData();
  data.append(
    "file",
    new File([new Uint8Array([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0])], "game.ico", {
      type: "image/x-icon",
    }),
  );
  const response = await worker.fetch(
    new Request("http://localhost/api/upload", { method: "POST", body: data }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
  const result = await response.json();
  assert.equal(response.status, 400);
  assert.match(result.error, /PNG.*JPG.*WEBP.*ICO/);
});

test("renders the H3 local console", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>PRISM H3 控制台<\/title>/i);
  assert.match(html, /PRISM H3/);
  assert.match(html, /控制台/);
  assert.match(html, /选择生成模式/);
  assert.match(html, /24 FPS 原生固定/);
  assert.doesNotMatch(html, /Your site is taking shape|Building your site/);
});

test("offers the 1280x736 10-second 20-step task a risk-confirmation path without queueing", async () => {
  let promptRequests = 0;
  const server = createServer((request, response) => {
    if (request.url?.startsWith("/prompt")) promptRequests += 1;
    response.writeHead(200, { "content-type": "application/json" });
    response.end("{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    const workerUrl = new URL("../dist/server/index.js", import.meta.url).href;
    const childScript = `
      const { default: worker } = await import(${JSON.stringify(workerUrl)});
      const response = await worker.fetch(new Request("http://localhost/api/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "text", prompt: "risk-test", resolution: "720p", aspectRatio: "16:9", seconds: 10, steps: 20, seed: 1, turbo: false, spectrum: false }),
      }));
      console.log(JSON.stringify({ status: response.status, result: await response.json() }));
    `;
    const { stdout } = await execFileAsync(process.execPath, ["--input-type=module", "--eval", childScript], {
      env: { ...process.env, COMFY_URL: `http://127.0.0.1:${address.port}` },
    });
    const checked = JSON.parse(stdout.trim());
    assert.equal(checked.status, 409);
    assert.equal(checked.result.riskConfirmationRequired, true);
    assert.match(checked.result.error, /确认后仍可提交/);
    assert.equal(promptRequests, 0);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("rejects unbounded or non-32-multiple custom dimensions before contacting ComfyUI", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("custom-size-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  for (const [customWidth, customHeight, expected] of [
    [2500, 1440, /32的倍数/],
    [2560, 2560, /不能超过/],
  ]) {
    const response = await worker.fetch(new Request("http://localhost/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "text", prompt: "size-test", resolution: "custom", customWidth, customHeight, aspectRatio: "16:9", seconds: 1, steps: 5, seed: 1, turbo: false, spectrum: false }),
    }));
    const result = await response.json();
    assert.equal(response.status, 400);
    assert.match(result.error, expected);
  }
});

test("confirms prompt-scoped cancellation only after the target leaves the fake queue", async () => {
  let running = true;
  let interruptRequests = 0;
  const server = createServer((request, response) => {
    if (request.url === "/interrupt") {
      interruptRequests += 1;
      running = false;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(request.url === "/queue"
      ? JSON.stringify({ queue_running: running ? [[0, "target-prompt", {}, {}, []]] : [], queue_pending: [] })
      : "{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    const workerUrl = new URL("../dist/server/index.js", import.meta.url).href;
    const childScript = `
      const { default: worker } = await import(${JSON.stringify(workerUrl)});
      const response = await worker.fetch(new Request("http://localhost/api/actions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "interrupt", promptId: "target-prompt" }),
      }));
      console.log(JSON.stringify({ status: response.status, result: await response.json() }));
    `;
    const { stdout } = await execFileAsync(process.execPath, ["--input-type=module", "--eval", childScript], {
      env: { ...process.env, COMFY_URL: `http://127.0.0.1:${address.port}` },
    });
    const checked = JSON.parse(stdout.trim());
    assert.equal(checked.status, 200);
    assert.equal(checked.result.confirmed, true);
    assert.equal(checked.result.promptId, "target-prompt");
    assert.equal(interruptRequests, 1);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("confirms pending cancellation only after the target leaves the fake queue", async () => {
  let pending = true;
  let deleteRequests = 0;
  const server = createServer((request, response) => {
    if (request.url === "/queue" && request.method === "POST") {
      deleteRequests += 1;
      pending = false;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(request.url === "/queue" && request.method === "GET"
      ? JSON.stringify({ queue_running: [], queue_pending: pending ? [[1, "pending-prompt", {}, {}, []]] : [] })
      : "{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    const workerUrl = new URL("../dist/server/index.js", import.meta.url).href;
    const childScript = `
      const { default: worker } = await import(${JSON.stringify(workerUrl)});
      const response = await worker.fetch(new Request("http://localhost/api/actions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "cancel-pending", promptId: "pending-prompt" }),
      }));
      console.log(JSON.stringify({ status: response.status, result: await response.json() }));
    `;
    const { stdout } = await execFileAsync(process.execPath, ["--input-type=module", "--eval", childScript], {
      env: { ...process.env, COMFY_URL: `http://127.0.0.1:${address.port}` },
    });
    const checked = JSON.parse(stdout.trim());
    assert.equal(checked.status, 200);
    assert.equal(checked.result.confirmed, true);
    assert.equal(checked.result.promptId, "pending-prompt");
    assert.equal(deleteRequests, 1);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("reorders the fake waiting queue without deleting or resubmitting prompts", async () => {
  let pending = [
    [30, "prompt-c", { c: 1 }, { marker: "c" }, ["3"]],
    [10, "prompt-a", { a: 1 }, { marker: "a" }, ["1"]],
    [20, "prompt-b", { b: 1 }, { marker: "b" }, ["2"]],
  ];
  let reorderRequests = 0;
  let destructiveRequests = 0;
  const server = createServer((request, response) => {
    if (request.url === "/prism/queue/reorder" && request.method === "POST") {
      reorderRequests += 1;
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const ids = JSON.parse(body).prompt_ids;
        const byId = new Map(pending.map((item) => [item[1], item]));
        const priorities = pending.map((item) => item[0]).sort((left, right) => left - right);
        pending = ids.map((id, index) => [priorities[index], ...byId.get(id).slice(1)]);
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ ok: true, prompt_ids: ids }));
      });
      return;
    }
    if ((request.url === "/queue" && request.method === "POST") || request.url === "/prompt") destructiveRequests += 1;
    response.writeHead(200, { "content-type": "application/json" });
    response.end(request.url === "/queue"
      ? JSON.stringify({ queue_running: [], queue_pending: pending })
      : "{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    const workerUrl = new URL("../dist/server/index.js", import.meta.url).href;
    const childScript = `
      const { default: worker } = await import(${JSON.stringify(workerUrl)});
      const response = await worker.fetch(new Request("http://localhost/api/actions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "reorder-pending", promptIds: ["prompt-c", "prompt-a", "prompt-b"] }),
      }));
      console.log(JSON.stringify({ status: response.status, result: await response.json() }));
    `;
    const { stdout } = await execFileAsync(process.execPath, ["--input-type=module", "--eval", childScript], {
      env: { ...process.env, COMFY_URL: `http://127.0.0.1:${address.port}` },
    });
    const checked = JSON.parse(stdout.trim());
    assert.equal(checked.status, 200);
    assert.equal(checked.result.confirmed, true);
    assert.deepEqual(checked.result.promptIds, ["prompt-c", "prompt-a", "prompt-b"]);
    assert.equal(reorderRequests, 1);
    assert.equal(destructiveRequests, 0);
    assert.deepEqual(pending.map((item) => item.slice(1)), [
      ["prompt-c", { c: 1 }, { marker: "c" }, ["3"]],
      ["prompt-a", { a: 1 }, { marker: "a" }, ["1"]],
      ["prompt-b", { b: 1 }, { marker: "b" }, ["2"]],
    ]);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("builds a capability-driven H3 chain and keeps risk guards", async () => {
  const [workflow, capabilities, route, uploadRoute, statusRoute, historyRoute, mediaRoute, actionsRoute, page, styles, packageJson, electronMain, preload, installEngine, preflight, riskPolicy] = await Promise.all([
    readFile(new URL("../lib/h3-workflow.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/h3-capabilities.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/generate/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/upload/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/status/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/history/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/media/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/actions/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../electron/main.cjs", import.meta.url), "utf8"),
    readFile(new URL("../electron/preload.cjs", import.meta.url), "utf8"),
    readFile(new URL("../packaging/installer/PRISM-H3-InstallEngine.ps1", import.meta.url), "utf8"),
    readFile(new URL("../packaging/installer/PRISM-H3-Preflight.ps1", import.meta.url), "utf8"),
    readFile(new URL("../lib/h3-risk.ts", import.meta.url), "utf8"),
  ]);

  assert.match(workflow, /MiniMaxH3MemoryEfficientSageAttentionPatch/);
  assert.match(workflow, /SpectrumApplyMiniMaxH3/);
  assert.match(workflow, /sampler_name: "res_multistep"/);
  assert.match(workflow, /MiniMaxH3ReferenceToVideo/);
  assert.match(workflow, /runtime\.diffusionModel/);
  assert.match(workflow, /runtime\.textEncoder/);
  assert.match(workflow, /UnetLoaderGGUF/);
  assert.match(workflow, /CLIPLoaderGGUF/);
  assert.match(workflow, /type: "wan"/);
  assert.match(workflow, /MiniMaxH3TurboSampler/);
  assert.match(workflow, /RTXVideoSuperResolution/);
  assert.match(workflow, /"resize_type\.scale"/);
  assert.match(workflow, /ref_images\.ref_image_/);
  assert.match(workflow, /ref_videos\.ref_video_/);
  assert.match(workflow, /ref_audios\.ref_audio_/);
  assert.match(workflow, /class_type: "LoadVideo"/);
  assert.match(workflow, /class_type: "VideoFrameSample"/);
  assert.match(workflow, /class_type: "GetVideoComponents"/);
  assert.match(workflow, /class_type: "LoadAudio"/);
  assert.match(workflow, /fps: 24/);
  assert.doesNotMatch(workflow, /minimax_h3_ref2va_pruned_int8_convrot\.safetensors/);
  assert.match(capabilities, /comfyFetch\("\/object_info"\)/);
  assert.match(capabilities, /"pruned_int8_convrot"/);
  assert.match(capabilities, /info\.UnetLoaderGGUF/);
  assert.match(capabilities, /info\.CLIPLoaderGGUF/);
  assert.match(capabilities, /ggufMode/);
  assert.match(capabilities, /spectrumAvailable/);
  assert.match(capabilities, /turboReady/);
  assert.match(capabilities, /rtxSuperResolutionAvailable/);
  assert.match(route, /validInteger\(body\.steps, accelerationModel === "none" \? 5 : 4, 30\)/);
  assert.doesNotMatch(route, /body\.steps !== 4/);
  assert.match(route, /body\.seconds, 1, 15/);
  assert.match(riskPolicy, /seconds >= 8/);
  assert.match(route, /参考提示词必须包含至少一个 <Picture n>、<Video n> 或 <Audio n> 标签/);
  assert.match(route, /没有对应的参考图片/);
  assert.match(page, /min=\{effectiveTurbo \? 4 : 5\} max="30"/);
  assert.match(page, /min="1" max="15"/);
  assert.match(page, /连接设置/);
  assert.match(page, /生成完成提示音/);
  assert.match(page, /棱镜升辉/);
  assert.match(page, /prism-h3-completion-sound-enabled/);
  assert.match(page, /playCompletionSound/);
  assert.match(page, /message\.type === "execution_success"/);
  assert.match(page, /visibilitychange/);
  assert.match(page, /window\.addEventListener\("focus"/);
  assert.match(page, /界面主题/);
  assert.match(page, /深色主题/);
  assert.match(page, /浅色主题/);
  assert.match(page, /prism-h3-theme/);
  assert.match(page, /Turbo v4 新版/);
  assert.match(page, /RTX 视频超分/);
  assert.match(page, /独立后处理/);
  assert.match(page, /标准/);
  assert.match(page, /快速预览/);
  assert.match(page, /480P · 4秒 · 最快可用组合/);
  assert.match(page, /20步 · Spectrum/);
  assert.match(page, /均衡/);
  assert.match(page, /10步 · Spectrum/);
  assert.match(page, /极速/);
  assert.match(page, /6步 · Turbo v4/);
  assert.match(page, /最终输出尺寸/);
  assert.match(page, /首帧实际参考/);
  assert.match(page, /Picture \{index \+ 1\}/);
  assert.match(page, /输入 @ 选择图片、视频或音频/);
  assert.match(page, /picture-mention-menu/);
  assert.match(page, /compileReferenceMentions/);
  assert.match(page, /remapPictureReferences/);
  assert.match(page, /VIDEO_ACCEPT/);
  assert.match(page, /AUDIO_ACCEPT/);
  assert.match(page, /参考视频会统一按 24fps 取样/);
  assert.match(page, /Browser metadata is the compatibility check needed/);
  assert.doesNotMatch(page, /视频文件头无效/);
  assert.match(page, /createImageBitmap/);
  assert.match(page, /transferImageFiles/);
  assert.match(page, /handleImagePaste/);
  assert.match(page, /handleImageDrop/);
  assert.match(page, /可粘贴\/拖入图片/);
  assert.match(page, /setTurboLowVram\(preset === "fast"\)/);
  assert.match(page, /检测本机 ComfyUI/);
  assert.match(page, /启动并连接/);
  assert.match(page, /安全关闭/);
  assert.match(page, /自动出现/);
  assert.match(page, /backendProfiles\.map/);
  assert.match(page, /添加后端启动程序/);
  assert.match(page, /更换/);
  assert.match(page, /删除/);
  assert.match(page, /\.png,\.jpg,\.jpeg,\.webp/);
  assert.match(page, /className="primary-column"/);
  assert.match(page, /className="side-column"/);
  assert.match(page, /new WebSocket/);
  assert.match(page, /generation-progress-card/);
  assert.match(page, /history-card-grid/);
  assert.match(page, /second-pass-history-tag/);
  assert.match(page, /一采与二采对比/);
  assert.match(page, /下载\{variant\.label\}/);
  assert.doesNotMatch(page, />数字人<\/button>/);
  assert.match(historyRoute, /outputVariants/);
  assert.match(historyRoute, /一采原片/);
  assert.match(historyRoute, /二采增强/);
  assert.match(page, /history-info-button/);
  assert.match(page, /HISTORY_STORAGE_KEY/);
  assert.match(page, /视频、提示词与参考图直接可见/);
  assert.match(page, /释放内存/);
  assert.match(page, /下一次仍可正常生成/);
  assert.match(page, /取消排队/);
  assert.match(page, /清空全部等待/);
  assert.match(page, /完整提示词/);
  assert.match(page, /生成用时/);
  assert.match(page, /视频原文件已移入回收站/);
  assert.match(styles, /\.primary-column,[\s\S]*?display: flex;[\s\S]*?flex-direction: column;/);
  assert.match(styles, /\.side-column \{[\s\S]*?gap: 20px;/);
  assert.match(styles, /\.history-card-grid \{[\s\S]*?grid-template-columns: repeat\(2/);
  assert.match(styles, /\.history-info-wrap:hover \.history-info-popover/);
  assert.match(statusRoute, /runningPromptId/);
  assert.match(statusRoute, /pendingPromptIds/);
  assert.match(statusRoute, /runtimeProfile/);
  assert.match(historyRoute, /references/);
  assert.match(historyRoute, /ref_images\.ref_image_/);
  assert.match(historyRoute, /ref_videos\.ref_video_/);
  assert.match(historyRoute, /ref_audios\.ref_audio_/);
  assert.match(historyRoute, /outputDirectory/);
  assert.match(actionsRoute, /cancel-pending/);
  assert.match(actionsRoute, /free-memory/);
  assert.match(actionsRoute, /unload_models: true/);
  assert.match(actionsRoute, /delete-history/);
  assert.match(uploadRoute, /不支持 ICO/);
  assert.match(uploadRoute, /crypto\.randomUUID/);
  assert.match(uploadRoute, /250 \* 1024 \* 1024/);
  assert.match(uploadRoute, /100 \* 1024 \* 1024/);
  assert.doesNotMatch(page, /RTX 4070 Ti/);
  assert.doesNotMatch(route, /RTX 4070 Ti/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  assert.match(packageJson, /"version": "0\.4\.47"/);
  assert.match(packageJson, /PRISM-H3-控制台操作手册-v0\.4\.47\.pdf/);
  assert.match(electronMain, /desktop:open-manual/);
  assert.match(preload, /openManual/);
  assert.match(page, /打开操作手册/);
  assert.match(packageJson, /PRISM-H3-图文实操教程-v0\.4\.18\.pdf/);
  assert.match(electronMain, /desktop:open-tutorial/);
  assert.match(preload, /openTutorial/);
  assert.match(page, /打开图文教程/);
  assert.match(route, /confirmRisk/);
  assert.match(riskPolicy, /const pixels = width \* height/);
  assert.match(riskPolicy, /pixels >= 900_000 && seconds >= 8 && steps >= 20/);
  assert.match(route, /409/);
  assert.doesNotMatch(route, /暂仅开放 480P/);
  assert.doesNotMatch(route, /暂不开放 Turbo 或 RTX/);
  assert.match(page, /8GB档可尝试720P与1080P/);
  assert.doesNotMatch(page, /暂锁定 480P/);
  assert.match(page, /ASPECT_RATIOS/);
  assert.match(page, /居中裁切/);
  assert.match(page, /拉伸填满/);
  assert.match(page, /系统只提示风险，不限制提交/);
  assert.match(page, /aria-label="我已了解风险，仍然提交"/);
  assert.match(page, /riskConfirmationRequired/);
  assert.match(page, /generationNeedsRiskConfirmation/);
  assert.match(route, /generationNeedsRiskConfirmation/);
  assert.match(styles, /\.risk-confirmation/);
  assert.match(page, /firstLastFirstFrame/);
  assert.match(page, /mode === "first-last" \? firstLastFirstFrame : firstFrame/);
  assert.match(page, /历史记录本地素材/);
  assert.match(page, /一键复用/);
  assert.match(page, /setHistoryReferencePreview/);
  assert.match(page, /aria-label="SageAttention"/);
  assert.match(packageJson, /"productName": "PRISM H3 控制台"/);
  assert.match(packageJson, /"executableName": "PRISM H3 控制台"/);
  assert.match(packageJson, /"shortcutName": "PRISM H3 控制台"/);
  assert.match(packageJson, /"icon": "build\/icon\.ico"/);
  assert.match(electronMain, /COMMON_COMFY_PORTS/);
  assert.match(electronMain, /discoverComfyUi/);
  assert.match(electronMain, /runtimeProfile\.name === "8gb_lite"/);
  assert.match(electronMain, /runtimeProfile\.name === "12gb_stable"/);
  assert.match(electronMain, /os\.totalmem\(\) < 48/);
  assert.match(electronMain, /"--disable-async-offload"/);
  assert.match(electronMain, /PRISM_H3_RUNTIME_PROFILE/);
  assert.match(electronMain, /"--disable-pinned-memory"/);
  assert.match(electronMain, /"--disable-dynamic-vram"/);
  assert.match(electronMain, /"--cache-none"/);
  assert.match(electronMain, /"--reserve-vram", "1\.5"/);
  assert.match(electronMain, /"--enable-cors-header"/);
  assert.match(electronMain, /"--output-directory"/);
  assert.match(electronMain, /generation-history\.json/);
  assert.match(electronMain, /reference-assets/);
  assert.match(electronMain, /PRISM_H3_ASSET_LIBRARY_PATH/);
  assert.match(electronMain, /choose-output-directory/);
  assert.match(electronMain, /scan-output-videos/);
  assert.match(electronMain, /configuredOutputDirectory/);
  assert.match(electronMain, /knownOutputDirectories/);
  assert.match(electronMain, /choose-backend-launcher/);
  assert.match(electronMain, /backendProfiles/);
  assert.match(electronMain, /remove-backend-profile/);
  assert.match(electronMain, /start-backend/);
  assert.match(electronMain, /stop-backend/);
  assert.match(electronMain, /ensurePairedBackendProfile/);
  assert.match(electronMain, /Get-NetTCPConnection/);
  assert.match(electronMain, /queue_running/);
  assert.match(electronMain, /verifyManagedBackendProcess/);
  assert.match(electronMain, /autoStartBackend/);
  assert.match(electronMain, /trashManagedOutput/);
  assert.match(electronMain, /shell\.trashItem/);
  assert.match(electronMain, /HOST: "127\.0\.0\.1"/);
  assert.match(electronMain, /PRISM-H3-splash\.webm/);
  assert.match(electronMain, /!mainWindow\.isVisible\(\).*mainWindow\.show\(\)/s);
  assert.match(preload, /detectComfyUi/);
  assert.match(preload, /startBackend/);
  assert.match(preload, /stopBackend/);
  assert.match(preload, /trashOutput/);
  assert.match(preload, /chooseOutputDirectory/);
  assert.match(preload, /loadHistory/);
  assert.match(preload, /scanOutputVideos/);
  assert.match(mediaRoute, /localVideoResponse/);
  assert.match(mediaRoute, /Content-Range/);
  assert.match(mediaRoute, /managedAssetResponse/);
  assert.match(uploadRoute, /assetLibraryRoot/);
  assert.doesNotMatch(preload, /importLicense/);
  assert.doesNotMatch(electronMain, /assertValidLicense/);
  assert.doesNotMatch(electronMain, /desktop:import-license/);
  assert.doesNotMatch(page, /导入授权文件/);
  assert.match(page, /保存与历史/);
  assert.match(page, /扫描旧视频/);
  assert.match(installEngine, /NON_ASCII_RUNTIME_PATH/);
  assert.match(installEngine, /PRISM H3 控制台\.lnk/);
  assert.match(preflight, /target\.ascii_runtime_path/);
  assert.match(preflight, /automatic_managed_pagefile/);
  assert.match(preflight, /12gb_stable/);
  assert.match(page, /friendlyGenerationError/);
  assert.match(page, /系统内存或虚拟内存不足/);
});
