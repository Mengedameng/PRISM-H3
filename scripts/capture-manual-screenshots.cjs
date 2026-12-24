/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const OUTPUT = path.join(ROOT, "docs", "manual", "screenshots-v0.4.47");
const BASE_URL = process.env.PRISM_H3_SCREENSHOT_URL || "http://localhost:4173";
const DEMO_VIDEO = path.join(ROOT, "packaging", "交付", "样品视频", "H3_FUEL_COST_20STEP_10S_1280X736_SEED2026081219_00001_.mp4");
const DEMO_IMAGE = path.join(ROOT, "electron", "assets", "PRISM-H3-icon.png");
const BROWSER_EXE = process.env.PRISM_H3_SCREENSHOT_BROWSER || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const media = (filename) => ({ filename, subfolder: "manual-demo", type: "output", outputDirectory: "D:\\PRISM-H3\\outputs" });
const segmentPrompts = [
  "雨夜旧城街道，橘猫站在石台上观察前方纸风车，镜头缓慢向前推进，雨声持续。",
  "橘猫轻轻跃下石台，纸风车被夜风带动旋转，镜头平稳跟随，保持人物与场景连续。",
  "橘猫沿湿润石板路向暖光窗户走去，水面映出灯光，摄影机从侧后方低位跟拍。",
  "橘猫停在门前回头看向纸风车，室内暖光照亮轮廓，镜头缓慢停稳并形成明确结尾。",
];

function version(segmentIndex, number, mode = "single") {
  return {
    id: `demo-s${segmentIndex}-v${number}`,
    number,
    prompt: segmentPrompts[segmentIndex - 1],
    mode,
    status: "success",
    media: media(`demo_s${segmentIndex}_v${number}.mp4`),
    latentChainId: `manual-demo-s${segmentIndex}-v${number}`,
    latentClipIndex: segmentIndex,
    actualSeconds: 4.08,
    frames: 98,
    createdAt: Date.now() - (10 - number) * 60_000,
  };
}

const demoProject = {
  id: "manual-demo-long-video",
  chainId: "manual-demo-long-video",
  title: "雨夜橘猫与纸风车",
  status: "success",
  segmentCount: 4,
  finalMedia: media("demo_long_final.mp4"),
  selectionDirty: true,
  config: { resolution: "720p", ratio: "16:9", customWidth: 1280, customHeight: 736, steps: 20, seed: 20260903, accelerationModel: "none", sage: true, teSpeed: true, spectrum: false },
  segments: [1, 2, 3, 4].map((index) => {
    const versions = index === 2 ? [version(index, 1), version(index, 2, "double"), version(index, 3, "double")] : index === 3 ? [version(index, 1), version(index, 2, "single")] : [version(index, 1)];
    const selected = versions.at(-1);
    return {
      index,
      id: `demo-segment-${index}`,
      prompt: selected.prompt,
      draftPrompt: selected.prompt,
      draftMode: index === 2 ? "double" : "single",
      seconds: 4,
      status: "success",
      media: selected.media,
      versions,
      selectedVersionId: selected.id,
      actualSeconds: 4.08,
      frames: 98,
    };
  }),
  references: [],
  createdAt: Date.now() - 86_400_000,
  updatedAt: Date.now() - 3_600_000,
};

const historyItems = [
  {
    promptId: "manual-history-1", status: "success", completed: true,
    startedAt: Date.now() - 7_200_000, completedAt: Date.now() - 6_700_000, error: "",
    mode: "first", prompt: "橘猫在雨夜旧城中观察旋转的纸风车，镜头缓慢推进。", references: [],
    resolution: "720p", aspectRatio: "16:9", frameFit: "crop", steps: 20, seed: 20260903,
    sage: true, teSpeed: true, spectrum: false, turbo: false, accelerationModel: "none",
    customLoras: [{ loraName: "cinematic-rain.safetensors", displayName: "电影雨夜", strength: 0.85 }],
    turboLowVram: false, cropDelivery: true, rtxUpscale: false, rtxUpscaleScale: 2, rtxUpscaleQuality: "HIGH",
    width: 1280, height: 720, frames: 124, seconds: 5.17, prefix: "manual-demo",
    ...media("demo_short_01.mp4"),
  },
  {
    promptId: "manual-history-2", status: "success", completed: true,
    startedAt: Date.now() - 5_600_000, completedAt: Date.now() - 5_100_000, error: "",
    mode: "text", prompt: "蒸汽列车穿过清晨森林，镜头从高处平稳跟随。", references: [],
    resolution: "720p", aspectRatio: "16:9", frameFit: "crop", steps: 4, seed: 17021,
    sage: true, teSpeed: false, spectrum: false, turbo: true, accelerationModel: "turbo4",
    customLoras: [], turboLowVram: false, cropDelivery: false, rtxUpscale: true, rtxUpscaleScale: 2, rtxUpscaleQuality: "HIGH",
    width: 2560, height: 1472, frames: 98, seconds: 4.08, prefix: "manual-demo",
    ...media("demo_short_02.mp4"),
  },
  {
    promptId: "manual-queue-running", status: "running", completed: false,
    startedAt: Date.now() - 90_000, completedAt: 0, error: "", mode: "text",
    prompt: "电影感雪山日出，云海缓慢流动", references: [], resolution: "720p", aspectRatio: "16:9", frameFit: "crop",
    steps: 20, seed: 31001, sage: true, teSpeed: true, spectrum: false, turbo: false, turboLowVram: false,
    cropDelivery: false, rtxUpscale: false, rtxUpscaleScale: 2, rtxUpscaleQuality: "HIGH", width: 1280, height: 736, frames: 124, seconds: 5.17, prefix: "manual-demo", filename: "", subfolder: "", type: "output",
  },
  ...[1, 2, 3].map((index) => ({
    promptId: `manual-queue-${index}`, status: "queued", completed: false,
    startedAt: Date.now() - (60 - index) * 1000, completedAt: 0, error: "", mode: index === 2 ? "first" : "text",
    prompt: ["雨夜街道中的橘猫缓慢前行", "复古火车穿过松林与薄雾", "海边灯塔在暮色中亮起"][index - 1],
    references: [], resolution: "720p", aspectRatio: "16:9", frameFit: "crop", steps: index === 1 ? 10 : 20,
    seed: 42000 + index, sage: true, teSpeed: index !== 1, spectrum: index === 1, turbo: false, turboLowVram: false,
    cropDelivery: false, rtxUpscale: false, rtxUpscaleScale: 2, rtxUpscaleQuality: "HIGH", width: 1280, height: 736, frames: 124, seconds: 5.17,
    prefix: "manual-demo", filename: "", subfolder: "", type: "output",
  })),
];

const customLoras = [
  { id: "lora-1", displayName: "电影雨夜", category: "style", loraName: "PRISM_USER/cinematic-rain.safetensors", sha256: "demo", size: 128000000, strength: 0.85, triggerWords: "电影雨夜，湿润反光", sourceNote: "自有训练素材", licenseNote: "项目内部使用", status: "ready", validationMessage: "已识别 MiniMax H3 LoRA 结构", targetBranch: "h3", importedAt: new Date().toISOString(), enabled: true },
  { id: "lora-2", displayName: "复古胶片质感", category: "style", loraName: "PRISM_USER/retro-film.safetensors", sha256: "demo2", size: 96000000, strength: 0.70, triggerWords: "复古胶片，柔和颗粒", sourceNote: "授权素材", licenseNote: "允许商业项目", status: "ready", validationMessage: "已识别 MiniMax H3 LoRA 结构", targetBranch: "h3", importedAt: new Date().toISOString(), enabled: true },
];

const capabilities = {
  coreAvailable: true, baseReady: true, referenceReady: true, ggufAvailable: true, ggufMode: false,
  sageAvailable: true, teSpeedAvailable: true, spectrumAvailable: true, turboReady: true,
  secondPassAvailable: true, secondPassUnavailableReason: "", lightx2v544Ready: true, lightx2v768Ready: true,
  rtxSuperResolutionAvailable: true, rtxSuperResolutionUnavailableReason: "", videoSuperResolutionAvailable: true,
  videoSuperResolutionBackend: "rtx", motionContextAvailable: true, digitalHumanMusicAvailable: false, missing: [],
  selected: { baseModel: "MiniMax-H3-FL2VA", baseModelLoader: "native", referenceModel: "MiniMax-H3-Ref2VA", referenceModelLoader: "native", textEncoder: "Qwen-Image-Edit", textEncoderLoader: "native", videoVae: "MiniMax-H3-VAE", audioVae: "MiniMax-H3-AudioVAE", turboLora: "H3-Turbo-v4", lightx2v544Lora: "LightX2V-544p", lightx2v768Lora: "LightX2V-768p", upscaleModel: "NVIDIA RTX VSR", upscaleModel2x: "NVIDIA RTX VSR", upscaleModel4x: "NVIDIA RTX VSR" },
};

let showQueue = true;

async function fulfillVideo(route, bytes) {
  const range = route.request().headers().range;
  if (!range) {
    return route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(bytes.length),
        "Accept-Ranges": "bytes",
      },
      body: bytes,
    });
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match) return route.fulfill({ status: 416 });
  const start = match[1] ? Number.parseInt(match[1], 10) : 0;
  const end = match[2] ? Math.min(Number.parseInt(match[2], 10), bytes.length - 1) : bytes.length - 1;
  if (start >= bytes.length || end < start) return route.fulfill({ status: 416 });
  const chunk = bytes.subarray(start, end + 1);
  return route.fulfill({
    status: 206,
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(chunk.length),
      "Content-Range": `bytes ${start}-${end}/${bytes.length}`,
      "Accept-Ranges": "bytes",
    },
    body: chunk,
  });
}

async function revealVideoFrames(page, selector = "video") {
  const videos = page.locator(selector);
  const count = await videos.count();
  for (let index = 0; index < count; index += 1) {
    const video = videos.nth(index);
    await video.scrollIntoViewIfNeeded().catch(() => undefined);
    await video.evaluate(async (node) => {
      node.muted = true;
      node.preload = "auto";
      node.load();
      if (node.readyState < 2) {
        await new Promise((resolve) => {
          const done = () => resolve();
          node.addEventListener("loadeddata", done, { once: true });
          node.addEventListener("error", done, { once: true });
          setTimeout(done, 5000);
        });
      }
      if (Number.isFinite(node.duration) && node.duration > 0) {
        node.currentTime = Math.min(2.4, Math.max(0.2, node.duration * 0.35));
        await new Promise((resolve) => {
          const done = () => resolve();
          node.addEventListener("seeked", done, { once: true });
          setTimeout(done, 3000);
        });
      }
      node.pause();
    }).catch(() => undefined);
  }
  await page.waitForTimeout(350);
}

async function main() {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: BROWSER_EXE });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, colorScheme: "dark" });
  await context.addInitScript(({ historyItems, customLoras, demoProject }) => {
    localStorage.setItem("prism-h3-theme", "dark");
    window.h3Desktop = {
      getInfo: async () => ({
        version: "0.4.47", comfyUrl: "http://127.0.0.1:8188",
        backendProfiles: [{ id: "paired-h3", name: "PRISM H3 配套后端", launcher: "D:\\PRISM-H3\\启动后端.cmd", url: "http://127.0.0.1:8188" }],
        selectedBackendId: "paired-h3", autoStartBackend: true, logsPath: "D:\\PRISM-H3\\logs", historyPath: "本机生成历史",
        output: { outputDirectory: "D:\\PRISM-H3\\outputs", defaultOutputDirectory: "D:\\PRISM-H3\\outputs", custom: false, available: true, freeBytes: 512 * 1024 ** 3, managed: true },
        digitalHumanAudio: { ready: false, mediaReady: true, reason: "", mediaReason: "", model: "", processor: "" },
        hardware: { gpu: { name: "NVIDIA GeForce RTX 4070 Ti", driver: "演示", memoryMiB: 12282 }, ramGiB: 64 },
      }),
      detectComfyUi: async () => [], listCustomLoras: async () => customLoras, loadHistory: async () => historyItems,
      saveHistory: async () => historyItems.length, loadDraft: async () => null, saveDraft: async () => true,
      listLongVideoProjects: async () => [demoProject], listDeletedLongVideoProjects: async () => [],
      saveLongVideoProject: async (project) => project, updateCustomLora: async () => customLoras,
      openManual: async () => "", openTutorial: async () => "", openOutputDirectory: async () => "", openLogs: async () => "",
      openComfyUi: async () => undefined, openMediaFile: async () => "", showMediaInFolder: async () => true,
    };
  }, { historyItems, customLoras, demoProject });

  const videoBytes = fs.readFileSync(DEMO_VIDEO);
  const imageBytes = fs.readFileSync(DEMO_IMAGE);
  const page = await context.newPage();
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/status") {
      const runningJobs = showQueue ? [{ promptId: "manual-queue-running", kind: "generate", operation: "generate", title: "雪山日出", source: "", scale: 0, quality: "" }] : [];
      const pendingJobs = showQueue ? [1, 2, 3].map((index) => ({ promptId: `manual-queue-${index}`, kind: "generate", operation: "generate", title: `演示任务 ${index}`, source: "", scale: 0, quality: "" })) : [];
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, online: true, comfyUrl: "http://127.0.0.1:8188", comfyWebsocketUrl: "", comfyProgressUrl: "", running: runningJobs.length, pending: pendingJobs.length, runningPromptId: runningJobs[0]?.promptId || "", pendingPromptIds: pendingJobs.map((item) => item.promptId), runningJobs, pendingJobs, device: "NVIDIA GeForce RTX 4070 Ti", vramTotal: 12 * 1024 ** 3, vramFree: 8.6 * 1024 ** 3, comfyVersion: "0.31.1", refModelAvailable: true, runtimeProfile: "12gb_stable", capabilities }) });
    }
    if (url.pathname === "/api/history") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: false, items: [] }) });
    if (url.pathname === "/api/upscale-history") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, items: [{ promptId: "upscale-demo", status: "success", startedAt: Date.now() - 3_600_000, completedAt: Date.now() - 3_400_000, error: "", source: "雨夜橘猫原片.mp4", scale: 2, quality: "HIGH", ...media("demo_upscaled.mp4") }] }) });
    if (url.pathname === "/api/media") return fulfillVideo(route, videoBytes);
    if (url.pathname === "/api/reference-media") return route.fulfill({ status: 200, contentType: "image/png", body: imageBytes });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });

  await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 60_000 });
  await page.locator(".app-shell").waitFor({ state: "visible" });
  await page.addStyleTag({ content: "nextjs-portal, vite-error-overlay { display: none !important; }" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUTPUT, "01-console-home.png") });

  await page.getByRole("button", { name: "连接设置" }).click();
  await page.locator(".settings-panel").screenshot({ path: path.join(OUTPUT, "02-settings-and-capabilities.png") });
  await page.getByRole("button", { name: "关闭设置" }).click();

  await page.locator(".mode-card").filter({ hasText: "全能参考" }).click();
  await page.locator(".main-panel").screenshot({ path: path.join(OUTPUT, "03-generation-modes-and-reference.png") });

  await page.getByRole("button", { name: "导入管理" }).click();
  await page.locator(".control-section").filter({ hasText: "加速链" }).screenshot({ path: path.join(OUTPUT, "04-acceleration-controls.png") });
  await page.locator(".custom-lora-section").screenshot({ path: path.join(OUTPUT, "05-multi-lora.png") });

  await page.getByRole("button", { name: /视频超分/ }).first().click();
  await page.locator("input[type=file]").setInputFiles(DEMO_VIDEO);
  await page.waitForTimeout(700);
  await revealVideoFrames(page, ".upscale-workspace video");
  await page.locator(".upscale-workspace").screenshot({ path: path.join(OUTPUT, "06-video-upscale-workbench.png") });

  showQueue = false;
  await page.getByRole("button", { name: /无缝长视频/ }).first().click();
  await page.locator(".long-config-grid input").first().fill("雨夜橘猫与纸风车");
  await page.locator(".long-config-grid select").first().selectOption("4");
  const promptBoxes = page.locator(".long-segment-list textarea");
  for (let index = 0; index < 4; index += 1) await promptBoxes.nth(index).fill(segmentPrompts[index]);
  await page.locator(".long-video-panel").screenshot({ path: path.join(OUTPUT, "07-long-video-setup.png") });

  await page.evaluate((project) => localStorage.setItem("prism-h3-long-video-v1", JSON.stringify({ chain: project })), demoProject);
  await page.reload({ waitUntil: "networkidle" });
  await page.addStyleTag({ content: "nextjs-portal, vite-error-overlay { display: none !important; }" });
  await page.getByRole("button", { name: /无缝长视频/ }).first().click();
  await page.waitForTimeout(900);
  await revealVideoFrames(page, ".long-video-panel video");
  await page.locator(".long-final").screenshot({ path: path.join(OUTPUT, "08-long-video-seam-timeline.png") });
  await page.locator("#long-segment-card-2 .long-version-picker").evaluate((node) => { node.open = true; });
  await page.locator("#long-segment-card-2 .long-prompt-editor").evaluate((node) => { node.open = true; });
  await page.locator("#long-segment-card-2").screenshot({ path: path.join(OUTPUT, "09-long-video-segment-versions.png") });

  await page.getByRole("button", { name: /生成历史/ }).click();
  await page.getByRole("tab", { name: /全部/ }).click();
  await page.locator(".history-category-bar").screenshot({ path: path.join(OUTPUT, "10-history-categories.png") });
  await page.getByRole("tab", { name: /单段视频/ }).click();
  await revealVideoFrames(page, ".single-video-history-panel video");
  await page.locator(".single-video-history-panel video").evaluateAll((nodes) => nodes.forEach((node) => { node.controls = false; }));
  await page.locator(".single-video-history-panel .history-card").filter({ hasText: "蒸汽列车" }).screenshot({ path: path.join(OUTPUT, "11-single-video-history.png") });
  await page.getByRole("tab", { name: /无缝长视频/ }).click();
  await revealVideoFrames(page, ".long-video-history-panel video");
  await page.locator(".long-video-history-panel video").evaluateAll((nodes) => nodes.forEach((node) => { node.controls = false; }));
  await page.locator(".long-video-history-panel").screenshot({ path: path.join(OUTPUT, "12-long-video-history.png") });

  showQueue = true;
  await page.getByRole("button", { name: /生成工作台/ }).click();
  await page.waitForTimeout(3_700);
  await page.locator(".queue-panel").screenshot({ path: path.join(OUTPUT, "13-queue-order-controls.png") });

  await browser.close();
  console.log(OUTPUT);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
