/* eslint-disable @typescript-eslint/no-require-imports */
const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require("electron");
const { spawn, execFile } = require("node:child_process");
const { createHash, randomUUID, timingSafeEqual } = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { promisify } = require("node:util");
const { batchLauncherArgs } = require("./windows-launch.cjs");
const {
  findLongVideoOutput,
  materializeLongVideoLatentChain,
  mergeLongVideoProjects,
  normalizeChainId,
  normalizeLongVideoProject,
  scanLongVideoProjects,
} = require("./long-video-output.cjs");
const { findDigitalHumanModelOutput, findDigitalHumanSegmentReviewOutput, normalizeTaskId } = require("./digital-human-output.cjs");

const execFileAsync = promisify(execFile);
const DEFAULT_COMFY_URL = "http://127.0.0.1:8188";
const COMMON_COMFY_PORTS = [8188, 8189, 8190, 8191, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8288, 8289];
const MIN_SPLASH_DURATION_MS = 3000;
const PAIRED_BACKEND_LAUNCHER = "run_h3_conservative.bat";
const PAIRED_BACKEND_PROFILE_NAME = "PRISM H3 配套后端";
const PAIRED_BACKEND_RUNTIME_PROFILE = "prism-h3-backend-profile.json";
const KNOWN_RUNTIME_PROFILES = new Set(["8gb_lite", "12gb_stable", "12gb_standard", "16gb_balanced", "24gb_quality"]);
const PERSISTENT_HISTORY_LIMIT = 500;
const studioBackground = process.argv.includes("--studio-background");

let mainWindow = null;
let frontendProcess = null;
let frontendServer = null;
let frontendOrigin = "";
let logHandles = [];
let allowWindowClose = false;
let closePromptActive = false;
let integrationToken = "";
let integrationServer = null;
let integrationOrigin = "";

function mainLog(message) {
  try {
    const line = `${new Date().toISOString()} ${message}\n`;
    fs.mkdirSync(app.getPath("logs"), { recursive: true });
    fs.appendFileSync(logFile("main.log"), line, "utf8");
  } catch {
    // Logging must never prevent the client from starting.
  }
}

function settingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function historyPath() {
  return path.join(app.getPath("userData"), "generation-history.json");
}

function longVideoProjectsPath() {
  return path.join(app.getPath("userData"), "long-video-projects.json");
}

function deletedLongVideoProjectsPath() {
  return path.join(app.getPath("userData"), "deleted-long-video-projects.json");
}

function draftPath() {
  return path.join(app.getPath("userData"), "generation-draft.json");
}

function digitalHumanTasksPath() {
  return path.join(app.getPath("userData"), "digital-human-tasks.json");
}

function assetLibraryPath() {
  return path.join(app.getPath("userData"), "reference-assets");
}

function integrationDiscoveryPath() {
  const root = process.env.PRISM_H3_INTEGRATION_DIR || path.join(path.dirname(process.execPath), "integration");
  return path.join(root, "integration-bridge.json");
}

function writeIntegrationDiscovery() {
  const target = integrationDiscoveryPath();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${JSON.stringify({
    schemaVersion: 1,
    apiVersion: 1,
    baseUrl: integrationOrigin,
    token: integrationToken,
    pid: process.pid,
    prismVersion: app.getVersion(),
    updatedAt: new Date().toISOString(),
  }, null, 2)}\n`, "utf8");
  mainLog(`integration bridge discovery ready: ${target}`);
}

function integrationAuthorized(request) {
  const actual = Buffer.from(String(request.headers.authorization || ""), "utf8");
  const expected = Buffer.from(`Bearer ${integrationToken}`, "utf8");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function integrationPresets() {
  return {
    presets: [
      { id: "standard", label: "标准", inferenceSteps: 20, accelerationModel: "none", spectrum: true },
      { id: "balanced", label: "均衡", inferenceSteps: 10, accelerationModel: "none", spectrum: true },
      { id: "fast", label: "极速", inferenceSteps: 6, accelerationModel: "turbo4", spectrum: false },
    ],
    modes: ["text", "first", "first-last", "reference"],
    resolutions: ["480p", "720p", "1080p", "custom"],
    aspectRatios: ["16:9", "9:16", "1:1", "4:3", "3:4"],
    limits: { minimumSeconds: 1, maximumSeconds: 15, minimumSteps: 4, maximumSteps: 30 },
  };
}

const workbenchDesktopHandlers = new Map();
const workbenchDesktopAllowed = new Set([
  'get-info', 'set-comfy-url', 'detect-comfyui', 'choose-backend-launcher',
  'select-backend-profile', 'remove-backend-profile', 'set-auto-start-backend', 'start-backend', 'stop-backend',
  'choose-output-directory', 'reset-output-directory', 'open-output-directory', 'load-history',
  'list-long-video-projects', 'list-deleted-long-video-projects', 'save-long-video-project', 'delete-long-video-project',
  'prepare-long-video-segment-version', 'prepare-long-video-assembly-version', 'find-long-video-output',
  'list-custom-loras', 'import-custom-lora', 'update-custom-lora', 'delete-custom-lora', 'scan-output-videos',
  'trash-output', 'open-media-file', 'show-media-in-folder', 'open-comfyui', 'open-logs', 'open-manual',
  'open-tutorial', 'open-long-video-prompt-guide',
]);
function registerDesktopHandler(channel, handler) {
  ipcMain.handle(channel, handler);
  const name = channel.replace(/^desktop:/, '');
  if (workbenchDesktopAllowed.has(name)) workbenchDesktopHandlers.set(name, handler);
}
async function handleWorkbenchDesktop(request, response) {
  const reply = (status, body) => { response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); response.end(JSON.stringify(body)); };
  if (request.method !== 'POST') return reply(405, { error: '请求方式无效' });
  try {
    const chunks = []; let size = 0;
    for await (const chunk of request) { size += chunk.length; if (size > 8 * 1024 * 1024) throw new Error('请求过大'); chunks.push(chunk); }
    const { action, args = [] } = JSON.parse(Buffer.concat(chunks).toString());
    const handler = workbenchDesktopHandlers.get(action);
    if (!handler || !Array.isArray(args) || args.length > 3) return reply(400, { error: '工作台操作无效' });
    const result = await handler(null, ...args);
    reply(200, { ok: true, result: result ?? null });
  } catch (error) { reply(400, { error: error.message }); }
}
async function startIntegrationProxy() {
  const routes = new Map([
    ["/api/integration/v1/status", "/api/status"],
    ["/api/integration/v1/generate", "/api/generate"],
    ["/api/integration/v1/upload", "/api/upload"],
    ["/api/integration/v1/history", "/api/history"],
    ["/api/integration/v1/media", "/api/media"],
    ["/api/integration/v1/actions", "/api/actions"],
    ["/api/integration/v1/upscale", "/api/upscale"],
    ["/api/integration/v1/upscale-history", "/api/upscale-history"],
    ["/api/integration/v1/face-refine", "/api/face-refine"],
    ["/api/integration/v1/face-refine/scan", "/api/face-refine/scan"],
    ["/api/integration/v1/long-video/status", "/api/long-video/status"],
    ["/api/integration/v1/long-video/assemble", "/api/long-video/assemble"],
  ]);
  const port = await getFreePort();
  integrationOrigin = `http://127.0.0.1:${port}`;
  integrationServer = http.createServer((request, response) => {
    const requestedUrl = new URL(request.url || "/", integrationOrigin);
    if (!integrationAuthorized(request)) {
      response.writeHead(401, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: false, error: "integration_unauthorized" }));
      return;
    }
    if (requestedUrl.pathname === "/api/integration/v1/presets") {
      response.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      response.end(JSON.stringify(integrationPresets()));
      return;
    }
    if (requestedUrl.pathname === '/api/integration/v1/desktop') {
      void handleWorkbenchDesktop(request, response); return;
    }
    const targetPath = routes.get(requestedUrl.pathname);
    if (!targetPath) {
      response.writeHead(404, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: false, error: "integration_route_not_found" }));
      return;
    }
    const target = new URL(`${targetPath}${requestedUrl.search}`, frontendOrigin);
    const headers = { ...request.headers, host: target.host };
    delete headers.authorization;
    delete headers.connection;
    const upstream = http.request(target, { method: request.method, headers }, (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
      upstreamResponse.pipe(response);
    });
    upstream.on("error", (error) => {
      if (response.headersSent) response.destroy(error);
      else {
        response.writeHead(502, { "content-type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ ok: false, error: "integration_upstream_unavailable" }));
      }
    });
    request.pipe(upstream);
  });
  await new Promise((resolve, reject) => {
    integrationServer.once("error", reject);
    integrationServer.listen(port, "127.0.0.1", () => {
      integrationServer.off("error", reject);
      resolve();
    });
  });
  mainLog(`integration bridge proxy started: ${integrationOrigin}`);
}

function removeIntegrationDiscovery() {
  const target = integrationDiscoveryPath();
  try {
    const current = JSON.parse(fs.readFileSync(target, "utf8"));
    if (current?.pid === process.pid && current?.token === integrationToken) fs.rmSync(target, { force: true });
  } catch {
    // Missing, stale, or damaged discovery must not block shutdown.
  }
}

function digitalHumanAudioTaskRoot() {
  return path.join(app.getPath("userData"), "digital-human-audio", "tasks");
}

function findExecutableOnPath(filename) {
  const directories = String(process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const directory of directories) {
    const candidate = path.join(directory.replace(/^"|"$/g, ""), filename);
    try {
      if (fs.statSync(candidate).isFile()) return path.resolve(candidate);
    } catch { /* keep searching */ }
  }
  return "";
}

function resolveBundledMediaExecutable(filename, environmentName) {
  return [
    process.env[environmentName],
    path.join(process.resourcesPath, "ffmpeg", "bin", filename),
    path.resolve(__dirname, "..", "tools", "ffmpeg", "bin", filename),
    findExecutableOnPath(filename),
  ].find((candidate) => typeof candidate === "string" && candidate && fs.existsSync(candidate)) || "";
}

function digitalHumanAudioComponent(settings = ensurePairedBackendProfile(loadSettings())) {
  const profile = selectedBackendProfile(settings);
  const backendRoot = profile?.launcher ? path.dirname(path.resolve(profile.launcher)) : "";
  const devRoot = path.resolve(__dirname, "..", "test-assets", "h3-herrgotts-chinese-pop-vocalstem-preroll4-turbo6-3x8s-20260820");
  const roots = [
    process.env.PRISM_H3_AUDIO_COMPONENT,
    backendRoot ? path.join(backendRoot, "digital-human-audio") : "",
    path.join(process.resourcesPath, "digital-human-audio"),
    devRoot,
  ].filter((value) => typeof value === "string" && path.isAbsolute(value));
  for (const rootValue of roots) {
    const root = path.resolve(rootValue);
    const python = [
      path.join(root, ".venv", "Scripts", "python.exe"),
      path.join(root, "python", "Scripts", "python.exe"),
      path.join(root, "python.exe"),
    ].find((candidate) => fs.existsSync(candidate));
    const modelDir = path.join(root, "model");
    const model = path.join(modelDir, "955717e8.safetensors");
    const config = path.join(modelDir, "htdemucs.yaml");
    const script = [
      path.join(root, "separate.py"),
      path.join(process.resourcesPath, "digital-human-audio", "separate.py"),
      path.resolve(__dirname, "..", "tools", "digital-human-audio", "separate.py"),
    ].find((candidate) => fs.existsSync(candidate));
    if (python && script && fs.existsSync(model) && fs.existsSync(config)) {
      const ffmpeg = [
        resolveBundledMediaExecutable("ffmpeg.exe", "PRISM_H3_FFMPEG"),
        path.join(root, "ffmpeg", "bin", "ffmpeg.exe"),
      ].find((candidate) => typeof candidate === "string" && candidate && fs.existsSync(candidate));
      const ffprobe = [
        resolveBundledMediaExecutable("ffprobe.exe", "PRISM_H3_FFPROBE"),
        path.join(root, "ffmpeg", "bin", "ffprobe.exe"),
        ffmpeg ? path.join(path.dirname(ffmpeg), "ffprobe.exe") : "",
      ].find((candidate) => typeof candidate === "string" && candidate && fs.existsSync(candidate));
      const mediaReady = Boolean(ffmpeg && ffprobe);
      return { ready: mediaReady, mediaReady, root, python, script, modelDir, model, config, ffmpeg: ffmpeg || "", ffprobe: ffprobe || "", reason: mediaReady ? "" : "缺少FFmpeg或FFprobe", mediaReason: mediaReady ? "" : "缺少FFmpeg或FFprobe" };
    }
  }
  const ffmpeg = resolveBundledMediaExecutable("ffmpeg.exe", "PRISM_H3_FFMPEG");
  const ffprobe = resolveBundledMediaExecutable("ffprobe.exe", "PRISM_H3_FFPROBE");
  return { ready: false, mediaReady: Boolean(ffmpeg && ffprobe), root: "", python: "", script: "", modelDir: "", model: "", config: "", ffmpeg, ffprobe, reason: "未找到完整的人声分离组件", mediaReason: ffmpeg && ffprobe ? "" : "缺少FFmpeg或FFprobe" };
}

function resolveDraftAsset(stored) {
  const name = String(stored || "").trim();
  if (!/^draft-[a-f0-9-]+\.(wav|mp3|m4a|flac|ogg)$/i.test(name) || path.basename(name) !== name) throw new Error("数字人原曲素材编号无效");
  const target = path.join(assetLibraryPath(), name);
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new Error("数字人原曲素材已不存在");
  return target;
}

async function probeMediaDuration(ffprobe, target) {
  const result = await execFileAsync(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", target], { timeout: 60_000, windowsHide: true, maxBuffer: 1024 * 1024 });
  const duration = Number(String(result.stdout || "").trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("无法读取原曲精确时长");
  return duration;
}

async function detectDigitalHumanVocalSilences(ffmpeg, target, sourceSeconds) {
  const result = await execFileAsync(ffmpeg, ["-hide_banner", "-nostats", "-i", target, "-af", "silencedetect=n=-32dB:d=0.25", "-f", "null", "-"], { timeout: 10 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  const silences = []; let startSeconds = null;
  for (const line of String(result.stderr || "").split(/\r?\n/)) {
    const start = line.match(/silence_start:\s*([0-9.]+)/);
    if (start) { startSeconds = Number(start[1]); continue; }
    const end = line.match(/silence_end:\s*([0-9.]+)/);
    if (end && startSeconds !== null) {
      const endSeconds = Number(end[1]);
      if (Number.isFinite(startSeconds) && Number.isFinite(endSeconds) && endSeconds > startSeconds) silences.push({ startSeconds, endSeconds: Math.min(sourceSeconds, endSeconds) });
      startSeconds = null;
    }
  }
  if (startSeconds !== null && sourceSeconds > startSeconds) silences.push({ startSeconds, endSeconds: sourceSeconds });
  return silences;
}

function findNamedFile(root, filename, depth = 0) {
  if (depth > 4 || !fs.existsSync(root)) return "";
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const candidate = path.join(root, entry.name);
    if (entry.isFile() && entry.name.toLowerCase() === filename.toLowerCase()) return candidate;
    if (entry.isDirectory()) {
      const nested = findNamedFile(candidate, filename, depth + 1);
      if (nested) return nested;
    }
  }
  return "";
}

async function uploadAudioToComfy(filePath, taskId, uploadName = path.basename(filePath)) {
  const settings = ensurePairedBackendProfile(loadSettings());
  const url = `${normalizeComfyUrl(settings.comfyUrl)}/upload/image`;
  const form = new FormData();
  form.append("image", new Blob([fs.readFileSync(filePath)], { type: "audio/wav" }), uploadName);
  form.append("type", "input");
  form.append("subfolder", `h3-digital-human/${taskId}`);
  form.append("overwrite", "true");
  const response = await fetch(url, { method: "POST", body: form });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.name) throw new Error(result?.error || "人声干声上传到ComfyUI失败");
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

function validIndependentSingingShots(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 32) throw new Error("独立演唱镜头人声计划无效");
  const seen = new Set();
  return value.map((shot) => {
    const shotIndex = Number(shot?.shotIndex); const sourceStartFrame = Number(shot?.sourceStartFrame); const sourceEndFrame = Number(shot?.sourceEndFrame);
    if (!Number.isInteger(shotIndex) || !Number.isInteger(sourceStartFrame) || !Number.isInteger(sourceEndFrame) || shotIndex < 1 || sourceStartFrame < 0 || sourceEndFrame <= sourceStartFrame || seen.has(shotIndex)) throw new Error("独立演唱镜头人声计划无效");
    seen.add(shotIndex); return { shotIndex, sourceStartFrame, sourceEndFrame };
  });
}

async function prepareDigitalHumanIndependentSingingAudio(payload) {
  const taskId = normalizeTaskId(payload?.taskId);
  const singingShots = validIndependentSingingShots(payload?.singingShots);
  const component = digitalHumanAudioComponent();
  if (!component.mediaReady) throw new Error(component.mediaReason || "FFmpeg组件未就绪");
  const taskRoot = path.join(digitalHumanAudioTaskRoot(), taskId);
  const preparedStem = path.join(taskRoot, "vocals-preroll.wav");
  if (!fs.existsSync(preparedStem) || fs.statSync(preparedStem).size <= 44) throw new Error("独立演唱人声尚未准备完成，请重新创建任务");
  const prerollSeconds = 85 / 24;
  const result = [];
  for (const shot of singingShots) {
    const startSeconds = prerollSeconds + shot.sourceStartFrame / 24;
    const endSeconds = prerollSeconds + shot.sourceEndFrame / 24;
    const localName = `vocals-independent-S${String(shot.shotIndex).padStart(2, "0")}-${shot.sourceStartFrame}-${shot.sourceEndFrame}.wav`;
    const localPath = path.join(taskRoot, localName);
    if (fs.existsSync(localPath)) throw new Error("独立演唱人声音轨已存在，请新建任务避免覆盖");
    await execFileAsync(component.ffmpeg, [
      "-v", "error", "-i", preparedStem,
      "-af", `atrim=start=${startSeconds.toFixed(6)}:end=${endSeconds.toFixed(6)},asetpts=PTS-STARTPTS`,
      "-ar", "44100", "-ac", "2", "-c:a", "pcm_f32le", localPath,
    ], { timeout: 10 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    if (!fs.existsSync(localPath) || fs.statSync(localPath).size <= 44) throw new Error("独立演唱分段人声生成失败");
    const conditioningAudio = await uploadAudioToComfy(localPath, taskId, localName);
    result.push({ ...shot, conditioningAudio });
  }
  mainLog(`digital human independent singing audio prepared: task=${taskId} shots=${result.length}`);
  return result;
}

async function separateDigitalHumanAudio(payload) {
  const taskId = normalizeTaskId(payload?.taskId);
  const kind = payload?.kind === "speech" ? "speech" : "music";
  const source = resolveDraftAsset(payload?.originalMusicAsset);
  const component = digitalHumanAudioComponent();
  if (kind === "music" && !component.ready) throw new Error(component.reason || "人声分离组件未就绪");
  if (kind === "speech" && !component.mediaReady) throw new Error(component.mediaReason || "FFmpeg组件未就绪");
  const taskRoot = path.join(digitalHumanAudioTaskRoot(), taskId);
  if (fs.existsSync(taskRoot)) throw new Error("该数字人任务已存在音频处理记录，请新建任务避免覆盖");
  fs.mkdirSync(taskRoot, { recursive: true });
  let conditioningSource = source;
  const preparedConditioningSource = payload?.preparedConditioningAsset ? resolveDraftAsset(payload.preparedConditioningAsset) : "";
  if (kind === "music" && preparedConditioningSource) {
    conditioningSource = preparedConditioningSource;
    mainLog(`digital human prepared vocal stem reused: task=${taskId}`);
  } else if (kind === "music") {
    const demucsOutput = path.join(taskRoot, "separated");
    fs.mkdirSync(demucsOutput, { recursive: true });
    mainLog(`digital human audio separation started: task=${taskId}`);
    await execFileAsync(component.python, [component.script, "--model-dir", component.modelDir, "--output-dir", demucsOutput, source], {
      timeout: 30 * 60_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1" },
    });
    const vocals = findNamedFile(demucsOutput, "vocals.wav");
    const accompaniment = findNamedFile(demucsOutput, "no_vocals.wav");
    if (!vocals || !accompaniment) throw new Error("人声分离完成但缺少vocals.wav或no_vocals.wav");
    conditioningSource = vocals;
  } else {
    mainLog(`digital human speech normalization started: task=${taskId}`);
  }
  const sourceSeconds = await probeMediaDuration(component.ffprobe, source);
  const vocalSilences = kind === "music" ? await detectDigitalHumanVocalSilences(component.ffmpeg, conditioningSource, sourceSeconds) : [];
  const prerollSamples = Math.round((85 / 24) * 44100);
  const modelAudio = path.join(taskRoot, `${kind === "speech" ? "speech" : "vocals"}-preroll.wav`);
  await execFileAsync(component.ffmpeg, ["-v", "error", "-i", conditioningSource, "-af", `adelay=${prerollSamples}S:all=1`, "-ar", "44100", "-ac", "2", "-c:a", "pcm_f32le", modelAudio], { timeout: 10 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  if (!fs.existsSync(modelAudio) || fs.statSync(modelAudio).size <= 44) throw new Error("预热补偿条件音轨生成失败");
  const stored = await uploadAudioToComfy(modelAudio, taskId);
  mainLog(`digital human ${kind} audio preparation completed: task=${taskId} duration=${sourceSeconds.toFixed(6)} stored=${stored}`);
  return {
    ok: true,
    conditioningAudio: stored,
    sourceSeconds,
    vocalSilences,
    prerollFrames: 107,
    prerollSilenceFrames: 85,
    component: { model: kind === "music" ? path.basename(component.model) : "direct-speech", modelSha256: kind === "music" ? "D9FA14133CFCC034A6758923BB3A8CA9F8DFD0B582134643BBF83F72C17576DD" : "", processor: "CPU Float32" },
  };
}

async function importDigitalHumanAudioToolResult(payload) {
  const source = managedOutputPath(payload?.sourceMedia);
  const conditioning = payload?.conditioningMedia ? managedOutputPath(payload.conditioningMedia) : "";
  const component = digitalHumanAudioComponent();
  if (!component.mediaReady) throw new Error(component.mediaReason || "FFmpeg组件未就绪");
  fs.mkdirSync(assetLibraryPath(), { recursive: true });
  function copyToDraft(target) {
    const extension = path.extname(target).toLowerCase();
    if (![".wav", ".mp3", ".m4a", ".flac", ".ogg"].includes(extension)) throw new Error("音频工具结果格式不受支持");
    const stored = `draft-${randomUUID()}${extension}`;
    fs.copyFileSync(target, path.join(assetLibraryPath(), stored));
    return stored;
  }
  const sourceAsset = copyToDraft(source);
  const conditioningAsset = conditioning ? copyToDraft(conditioning) : "";
  const sourceSeconds = await probeMediaDuration(component.ffprobe, source);
  mainLog(`digital human audio tool result imported: source=${path.basename(source)} preparedStem=${Boolean(conditioning)}`);
  return { ok: true, sourceAsset, conditioningAsset: conditioningAsset || undefined, sourceSeconds, filename: path.basename(source) };
}

function digitalHumanAudioToolMedia(target, outputRoot, role) {
  const stat = fs.statSync(target);
  return {
    role,
    filename: path.basename(target),
    subfolder: path.relative(outputRoot, path.dirname(target)).split(path.sep).join("/"),
    type: "output",
    outputDirectory: outputRoot,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
  };
}

async function processDigitalHumanAudioTool(payload) {
  const taskId = normalizeTaskId(payload?.taskId);
  const source = resolveDraftAsset(payload?.sourceAudioAsset);
  const separate = payload?.separate === true;
  const component = digitalHumanAudioComponent();
  if (!component.mediaReady) throw new Error(component.mediaReason || "FFmpeg组件未就绪");
  if (separate && !component.ready) throw new Error(component.reason || "人声分离组件未就绪");
  const sourceSeconds = await probeMediaDuration(component.ffprobe, source);
  const startSeconds = Number(payload?.startSeconds ?? 0);
  const endSeconds = Number(payload?.endSeconds ?? sourceSeconds);
  if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || startSeconds < 0 || endSeconds > sourceSeconds + 0.05 || endSeconds - startSeconds < 0.25) {
    throw new Error("裁切范围无效：结束时间必须大于开始时间至少0.25秒，且不能超过源音频时长");
  }
  const settings = ensurePairedBackendProfile(loadSettings());
  const outputRoot = path.resolve(configuredOutputDirectory(settings));
  if (!outputRoot || path.parse(outputRoot).root.toLowerCase() === outputRoot.toLowerCase()) throw new Error("请先设置有效的PRISM H3输出目录");
  const subfolder = path.join("audio", "digital-human-tools", taskId);
  const taskRoot = path.join(outputRoot, subfolder);
  if (!pathIsInside(taskRoot, outputRoot)) throw new Error("音频工具输出目录无效");
  if (fs.existsSync(taskRoot)) throw new Error("该音频处理任务已存在，请重新发起以保留旧结果");
  fs.mkdirSync(taskRoot, { recursive: true });
  const title = safeDigitalHumanTitle(payload?.title || "数字人音频");
  const mixPath = path.join(taskRoot, `MIX_${title}_${startSeconds.toFixed(3)}-${endSeconds.toFixed(3)}.wav`);
  await execFileAsync(component.ffmpeg, [
    "-v", "error", "-i", source,
    "-af", `atrim=start=${startSeconds.toFixed(6)}:end=${endSeconds.toFixed(6)},asetpts=PTS-STARTPTS`,
    "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", mixPath,
  ], { timeout: 10 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  const outputs = [digitalHumanAudioToolMedia(mixPath, outputRoot, "mix")];
  if (separate) {
    const demucsOutput = path.join(taskRoot, "stems");
    await execFileAsync(component.python, [component.script, "--model-dir", component.modelDir, "--output-dir", demucsOutput, mixPath], {
      timeout: 30 * 60_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1" },
    });
    const vocals = findNamedFile(demucsOutput, "vocals.wav");
    const accompaniment = findNamedFile(demucsOutput, "no_vocals.wav");
    if (!vocals || !accompaniment) throw new Error("人声分离完成但缺少vocals.wav或no_vocals.wav");
    outputs.push(digitalHumanAudioToolMedia(vocals, outputRoot, "vocals"));
    outputs.push(digitalHumanAudioToolMedia(accompaniment, outputRoot, "accompaniment"));
  }
  for (const media of outputs) {
    const target = managedOutputPath(media);
    await execFileAsync(component.ffmpeg, ["-v", "error", "-i", target, "-f", "null", "NUL"], { timeout: 10 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  }
  mainLog(`digital human standalone audio tool completed: task=${taskId} range=${startSeconds.toFixed(3)}..${endSeconds.toFixed(3)} separate=${separate}`);
  return { ok: true, sourceSeconds, startSeconds, endSeconds, outputs };
}

async function loadLatestDigitalHumanAudioToolResult() {
  const settings = ensurePairedBackendProfile(loadSettings());
  const outputRoot = path.resolve(configuredOutputDirectory(settings));
  const toolsRoot = path.join(outputRoot, "audio", "digital-human-tools");
  if (!pathIsInside(toolsRoot, outputRoot) || !fs.existsSync(toolsRoot)) return [];
  const directories = fs.readdirSync(toolsRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => {
    const target = path.join(toolsRoot, entry.name); return { target, mtimeMs: fs.statSync(target).mtimeMs };
  }).sort((left, right) => right.mtimeMs - left.mtimeMs);
  for (const directory of directories) {
    const mix = fs.readdirSync(directory.target, { withFileTypes: true }).find((entry) => entry.isFile() && /^MIX_.*\.wav$/i.test(entry.name));
    if (!mix) continue;
    const outputs = [digitalHumanAudioToolMedia(path.join(directory.target, mix.name), outputRoot, "mix")];
    const stemsRoot = path.join(directory.target, "stems");
    const vocals = findNamedFile(stemsRoot, "vocals.wav"); const accompaniment = findNamedFile(stemsRoot, "no_vocals.wav");
    if (vocals) outputs.push(digitalHumanAudioToolMedia(vocals, outputRoot, "vocals"));
    if (accompaniment) outputs.push(digitalHumanAudioToolMedia(accompaniment, outputRoot, "accompaniment"));
    return outputs;
  }
  return [];
}

function recoverDigitalHumanModelOutput(settings, taskId) {
  const profile = selectedBackendProfile(settings);
  const roots = [
    configuredOutputDirectory(settings, profile),
    defaultOutputDirectory(profile),
    ...(settings.knownOutputDirectories || []),
  ].filter(Boolean);
  return findDigitalHumanModelOutput(roots, taskId);
}

function recoverDigitalHumanSegmentReviewOutput(settings, taskId, segmentIndex) {
  const profile = selectedBackendProfile(settings);
  const roots = [configuredOutputDirectory(settings, profile), defaultOutputDirectory(profile), ...(settings.knownOutputDirectories || [])].filter(Boolean);
  return findDigitalHumanSegmentReviewOutput(roots, taskId, segmentIndex);
}

function safeDigitalHumanTitle(value) {
  return String(value || "数字人成片").trim().replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_").slice(0, 48) || "数字人成片";
}

async function finalizeDigitalHumanVideo(payload) {
  const taskId = normalizeTaskId(payload?.taskId);
  const source = resolveDraftAsset(payload?.originalMusicAsset);
  const modelVideo = managedOutputPath(payload?.modelMedia);
  const component = digitalHumanAudioComponent();
  if (!component.ffmpeg || !component.ffprobe) throw new Error("FFmpeg或FFprobe未就绪，无法完成精确换轨");
  const sourceSeconds = await probeMediaDuration(component.ffprobe, source);
  const folder = path.dirname(modelVideo);
  const outputRoot = path.resolve(payload?.modelMedia?.outputDirectory || configuredOutputDirectory(ensurePairedBackendProfile(loadSettings())));
  const timestamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const filename = `FINAL_${safeDigitalHumanTitle(payload?.title)}_${timestamp}.mp4`;
  const finalPath = path.join(folder, filename);
  const temporary = path.join(folder, `.${filename}.partial.mp4`);
  if (!pathIsInside(finalPath, outputRoot) || !pathIsInside(temporary, outputRoot)) throw new Error("数字人成片目标路径不在受控输出目录内");
  if (fs.existsSync(finalPath) || fs.existsSync(temporary)) throw new Error("目标成片文件已存在，请稍后重试以保留旧版本");
  const duration = sourceSeconds.toFixed(6);
  const independentShots = Array.isArray(payload?.independentShots) ? payload.independentShots : [];
  let videoFilter = `[0:v]trim=duration=${duration},setpts=PTS-STARTPTS[v]`;
  if (independentShots.length) {
    let rawStartFrame = 0;
    const filters = [];
    for (let index = 0; index < independentShots.length; index += 1) {
      const shot = independentShots[index] || {};
      const sampleFrames = Number(shot.sampleFrames); const deliveryFrames = Number(shot.deliveryFrames);
      if (!Number.isInteger(sampleFrames) || !Number.isInteger(deliveryFrames) || sampleFrames < deliveryFrames || deliveryFrames < 1) throw new Error("独立镜头帧计划无效，拒绝合并");
      filters.push(`[0:v]trim=start_frame=${rawStartFrame}:end_frame=${rawStartFrame + deliveryFrames},setpts=PTS-STARTPTS[v${index}]`);
      rawStartFrame += sampleFrames;
    }
    filters.push(`${independentShots.map((_, index) => `[v${index}]`).join("")}concat=n=${independentShots.length}:v=1:a=0[v]`);
    videoFilter = filters.join(";");
  }
  mainLog(`digital human final mix started: task=${taskId} duration=${duration}`);
  try {
    await execFileAsync(component.ffmpeg, [
      "-v", "error",
      "-i", modelVideo,
      "-i", source,
       "-filter_complex", `${videoFilter};[1:a]atrim=duration=${duration},asetpts=PTS-STARTPTS[a]`,
      "-map", "[v]",
      "-map", "[a]",
      "-r", "24",
      "-c:v", "libx264",
      "-preset", "medium",
      "-crf", "18",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-b:a", "192k",
      "-movflags", "+faststart",
      "-t", duration,
      "-shortest",
      temporary,
    ], { timeout: 30 * 60_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
    if (!fs.existsSync(temporary) || fs.statSync(temporary).size <= 0) throw new Error("FFmpeg未写出最终成片");
    const actualSeconds = await probeMediaDuration(component.ffprobe, temporary);
    if (Math.abs(actualSeconds - sourceSeconds) > (1 / 24 + 0.025)) {
      throw new Error(`最终成片时长${actualSeconds.toFixed(6)}秒，与原曲${sourceSeconds.toFixed(6)}秒不一致`);
    }
    await execFileAsync(component.ffmpeg, ["-v", "error", "-i", temporary, "-map", "0", "-f", "null", process.platform === "win32" ? "NUL" : "/dev/null"], { timeout: 20 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    fs.renameSync(temporary, finalPath);
    const relativeFolder = path.relative(outputRoot, folder).split(path.sep).join("/");
    const stat = fs.statSync(finalPath);
    mainLog(`digital human final mix completed: task=${taskId} file=${filename} duration=${actualSeconds.toFixed(6)}`);
    return { ok: true, sourceSeconds, actualSeconds, media: { filename, subfolder: relativeFolder, type: "output", outputDirectory: outputRoot, size: stat.size, mtimeMs: stat.mtimeMs } };
  } catch (error) {
    try { if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true }); } catch { /* temporary cleanup only */ }
    throw error;
  }
}

async function finalizeDigitalHumanGeneratedVideo(payload) {
  const taskId = normalizeTaskId(payload?.taskId);
  const modelVideo = managedOutputPath(payload?.modelMedia);
  const targetSeconds = Number(payload?.targetSeconds);
  if (!Number.isFinite(targetSeconds) || targetSeconds < 0.25 || targetSeconds > 180) throw new Error("文字口播目标时长无效");
  const component = digitalHumanAudioComponent();
  if (!component.ffmpeg || !component.ffprobe) throw new Error("FFmpeg或FFprobe未就绪，无法完成精确裁时");
  const folder = path.dirname(modelVideo);
  const outputRoot = path.resolve(payload?.modelMedia?.outputDirectory || configuredOutputDirectory(ensurePairedBackendProfile(loadSettings())));
  const timestamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const filename = `FINAL_${safeDigitalHumanTitle(payload?.title)}_${timestamp}.mp4`;
  const finalPath = path.join(folder, filename);
  const temporary = path.join(folder, `.${filename}.partial.mp4`);
  if (!pathIsInside(finalPath, outputRoot) || !pathIsInside(temporary, outputRoot)) throw new Error("文字口播成片目标路径不在受控输出目录内");
  if (fs.existsSync(finalPath) || fs.existsSync(temporary)) throw new Error("目标成片文件已存在，请稍后重试以保留旧版本");
  const duration = targetSeconds.toFixed(6);
  try {
    await execFileAsync(component.ffmpeg, [
      "-v", "error", "-i", modelVideo,
      "-filter_complex", `[0:v]trim=duration=${duration},setpts=PTS-STARTPTS[v];[0:a]atrim=duration=${duration},asetpts=PTS-STARTPTS[a]`,
      "-map", "[v]", "-map", "[a]", "-r", "24", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", duration, "-shortest", temporary,
    ], { timeout: 30 * 60_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
    if (!fs.existsSync(temporary) || fs.statSync(temporary).size <= 0) throw new Error("FFmpeg未写出文字口播最终成片");
    const actualSeconds = await probeMediaDuration(component.ffprobe, temporary);
    if (Math.abs(actualSeconds - targetSeconds) > (1 / 24 + 0.025)) throw new Error(`文字口播成片时长${actualSeconds.toFixed(6)}秒，与目标${targetSeconds.toFixed(6)}秒不一致`);
    await execFileAsync(component.ffmpeg, ["-v", "error", "-i", temporary, "-map", "0", "-f", "null", process.platform === "win32" ? "NUL" : "/dev/null"], { timeout: 20 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    fs.renameSync(temporary, finalPath);
    const stat = fs.statSync(finalPath);
    return { ok: true, targetSeconds, actualSeconds, media: { filename, subfolder: path.relative(outputRoot, folder).split(path.sep).join("/"), type: "output", outputDirectory: outputRoot, size: stat.size, mtimeMs: stat.mtimeMs } };
  } catch (error) {
    try { if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true }); } catch { /* temporary cleanup only */ }
    throw error;
  }
}

async function buildDigitalHumanSegmentReviews(payload) {
  const taskId = normalizeTaskId(payload?.taskId);
  const finalVideo = managedOutputPath(payload?.finalMedia);
  const component = digitalHumanAudioComponent();
  if (!component.ffmpeg || !component.ffprobe) throw new Error("FFmpeg或FFprobe未就绪，无法生成分段审片");
  const outputRoot = path.resolve(payload?.finalMedia?.outputDirectory || configuredOutputDirectory(ensurePairedBackendProfile(loadSettings())));
  const folder = path.dirname(finalVideo);
  const sourceDuration = await probeMediaDuration(component.ffprobe, finalVideo);
  const segments = Array.isArray(payload?.segments) ? payload.segments : [];
  if (!segments.length || segments.length > 64) throw new Error("数字人分段审片范围无效");
  const finalStem = path.basename(finalVideo, path.extname(finalVideo)).replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 80);
  const reviews = [];
  for (const item of segments) {
    const index = Number(item?.index); const startSeconds = Number(item?.startSeconds); const requestedSeconds = Number(item?.durationSeconds);
    if (!Number.isInteger(index) || index < 1 || index > 64 || !Number.isFinite(startSeconds) || startSeconds < 0 || !Number.isFinite(requestedSeconds) || requestedSeconds <= 0) throw new Error("数字人分段审片时间无效");
    const durationSeconds = Math.min(requestedSeconds, Math.max(0, sourceDuration - startSeconds));
    if (durationSeconds < 0.05) continue;
    const filename = `REVIEW_S${String(index).padStart(2, "0")}_${finalStem}.mp4`;
    const target = path.join(folder, filename); const temporary = path.join(folder, `.${filename}.partial.mp4`);
    if (!pathIsInside(target, outputRoot) || !pathIsInside(temporary, outputRoot)) throw new Error("分段审片目标不在受控输出目录内");
    if (!fs.existsSync(target) || fs.statSync(target).size <= 0) {
      try {
        if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
        await execFileAsync(component.ffmpeg, ["-v", "error", "-ss", startSeconds.toFixed(6), "-i", finalVideo, "-t", durationSeconds.toFixed(6), "-map", "0:v:0", "-map", "0:a:0?", "-r", "24", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", temporary], { timeout: 20 * 60_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
        if (!fs.existsSync(temporary) || fs.statSync(temporary).size <= 0) throw new Error(`S${String(index).padStart(2, "0")}审片文件未生成`);
        await execFileAsync(component.ffmpeg, ["-v", "error", "-i", temporary, "-map", "0", "-f", "null", process.platform === "win32" ? "NUL" : "/dev/null"], { timeout: 10 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
        fs.renameSync(temporary, target);
      } catch (error) {
        try { if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true }); } catch { /* temporary cleanup only */ }
        throw error;
      }
    }
    const stat = fs.statSync(target);
    reviews.push({ index, startSeconds, durationSeconds, media: { filename, subfolder: path.relative(outputRoot, folder).split(path.sep).join("/"), type: "output", outputDirectory: outputRoot, size: stat.size, mtimeMs: stat.mtimeMs } });
  }
  mainLog(`digital human segment reviews ready: task=${taskId} segments=${reviews.length}`);
  return { ok: true, reviews };
}

async function finalizeDigitalHumanSegmentReview(payload) {
  const taskId = normalizeTaskId(payload?.taskId); const segmentIndex = Number(payload?.segmentIndex);
  if (!Number.isInteger(segmentIndex) || segmentIndex < 1 || segmentIndex > 64) throw new Error("数字人分段编号无效");
  const modelVideo = managedOutputPath(payload?.modelMedia); const component = digitalHumanAudioComponent();
  if (!component.ffmpeg || !component.ffprobe) throw new Error("FFmpeg或FFprobe未就绪，无法生成分段审片");
  const startSeconds = Number(payload?.startSeconds); const durationSeconds = Number(payload?.durationSeconds);
  if (!Number.isFinite(startSeconds) || startSeconds < 0 || !Number.isFinite(durationSeconds) || durationSeconds < 0.05 || durationSeconds > 30) throw new Error("数字人分段审片时间无效");
  const outputRoot = path.resolve(payload?.modelMedia?.outputDirectory || configuredOutputDirectory(ensurePairedBackendProfile(loadSettings()))); const folder = path.dirname(modelVideo);
  const timestamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14); const filename = `REVIEW_S${String(segmentIndex).padStart(2, "0")}_${timestamp}.mp4`;
  const target = path.join(folder, filename); const temporary = path.join(folder, `.${filename}.partial.mp4`);
  if (!pathIsInside(target, outputRoot) || !pathIsInside(temporary, outputRoot)) throw new Error("分段审片目标不在受控输出目录内");
  const sourceAsset = typeof payload?.sourceAudioAsset === "string" && payload.sourceAudioAsset ? resolveDraftAsset(payload.sourceAudioAsset) : "";
  try {
    if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
    const endSeconds = startSeconds + durationSeconds;
    const args = sourceAsset
      ? ["-v", "error", "-i", modelVideo, "-i", sourceAsset, "-filter_complex", `[0:v]trim=duration=${durationSeconds.toFixed(6)},setpts=PTS-STARTPTS[v];[1:a]atrim=start=${startSeconds.toFixed(6)}:end=${endSeconds.toFixed(6)},asetpts=PTS-STARTPTS[a]`, "-map", "[v]", "-map", "[a]"]
      : ["-v", "error", "-i", modelVideo, "-filter_complex", `[0:v]trim=duration=${durationSeconds.toFixed(6)},setpts=PTS-STARTPTS[v];[0:a]atrim=duration=${durationSeconds.toFixed(6)},asetpts=PTS-STARTPTS[a]`, "-map", "[v]", "-map", "[a]"];
    args.push("-r", "24", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", durationSeconds.toFixed(6), "-shortest", temporary);
    await execFileAsync(component.ffmpeg, args, { timeout: 20 * 60_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
    if (!fs.existsSync(temporary) || fs.statSync(temporary).size <= 0) throw new Error("分段审片文件未生成");
    await execFileAsync(component.ffmpeg, ["-v", "error", "-i", temporary, "-map", "0", "-f", "null", process.platform === "win32" ? "NUL" : "/dev/null"], { timeout: 10 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    fs.renameSync(temporary, target); const stat = fs.statSync(target); const actualSeconds = await probeMediaDuration(component.ffprobe, target);
    mainLog(`digital human segment review completed: task=${taskId} segment=${segmentIndex} duration=${actualSeconds.toFixed(6)}`);
    return { ok: true, startSeconds, actualSeconds, media: { filename, subfolder: path.relative(outputRoot, folder).split(path.sep).join("/"), type: "output", outputDirectory: outputRoot, size: stat.size, mtimeMs: stat.mtimeMs } };
  } catch (error) { try { if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true }); } catch { /* temporary cleanup only */ } throw error; }
}

function customLoraRegistryPath() {
  return path.join(app.getPath("userData"), "custom-loras.json");
}

function loadCustomLoras() {
  try {
    const parsed = JSON.parse(fs.readFileSync(customLoraRegistryPath(), "utf8"));
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.id === "string" && typeof item.loraName === "string").slice(0, 200) : [];
  } catch {
    return [];
  }
}

function saveCustomLoras(items) {
  const safeItems = Array.isArray(items) ? items.slice(0, 200) : [];
  const target = customLoraRegistryPath();
  const temporary = `${target}.tmp`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(temporary, `${JSON.stringify(safeItems, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, target);
  return safeItems;
}

function customLoraDirectory(settings = ensurePairedBackendProfile(loadSettings())) {
  const profile = selectedBackendProfile(settings);
  if (!profile?.launcher) throw new Error("请先选择 PRISM H3 配套后端");
  const backendRoot = path.dirname(path.resolve(profile.launcher));
  const loraRoot = path.join(backendRoot, "ComfyUI", "models", "loras");
  if (!fs.existsSync(loraRoot) || !fs.statSync(loraRoot).isDirectory()) {
    throw new Error("所选后端没有可识别的 ComfyUI\\models\\loras 目录");
  }
  return path.join(loraRoot, "PRISM_USER");
}

function readSafetensorsHeader(filePath) {
  const handle = fs.openSync(filePath, "r");
  try {
    const lengthBytes = Buffer.alloc(8);
    if (fs.readSync(handle, lengthBytes, 0, 8, 0) !== 8) throw new Error("文件头不完整");
    const headerLength = Number(lengthBytes.readBigUInt64LE());
    if (!Number.isSafeInteger(headerLength) || headerLength < 2 || headerLength > 64 * 1024 * 1024) {
      throw new Error("Safetensors 文件头大小异常");
    }
    const headerBytes = Buffer.alloc(headerLength);
    if (fs.readSync(handle, headerBytes, 0, headerLength, 8) !== headerLength) throw new Error("Safetensors 文件头不完整");
    return JSON.parse(headerBytes.toString("utf8"));
  } finally {
    fs.closeSync(handle);
  }
}

function inspectH3LoraHeader(header) {
  const metadata = header?.__metadata__ && typeof header.__metadata__ === "object" ? header.__metadata__ : {};
  const tensorKeys = Object.keys(header || {}).filter((key) => key !== "__metadata__");
  const searchable = `${JSON.stringify(metadata)} ${tensorKeys.slice(0, 200).join(" ")}`.toLowerCase();
  const explicitH3 = searchable.includes("minimax-h3") || (searchable.includes("minimax") && searchable.includes("h3"));
  const h3TensorPairs = tensorKeys.filter((key) => /^diffusion_model\.blocks\.\d+\..*\.lora_[ab]\.weight$/i.test(key)).length;
  const obviousOtherFamily = ["flux", "sdxl", "stable-diffusion", "stable diffusion", "wan2", "wan_", "hunyuan", "ltx-video", "cogvideo"].find((token) => searchable.includes(token));
  if (obviousOtherFamily && !explicitH3) {
    return { status: "rejected", reason: `检测到其他模型族标记：${obviousOtherFamily}`, targetBranch: "unknown", metadata };
  }
  if (explicitH3 && h3TensorPairs >= 4) {
    const baseModel = String(metadata.base_model || "").toLowerCase();
    const targetBranch = baseModel.includes("ref2va") ? "ref2va" : baseModel.includes("fl2va") ? "fl2va" : "h3";
    return { status: "ready", reason: "已识别 MiniMax H3 LoRA 结构", targetBranch, metadata };
  }
  return { status: "pending", reason: "未发现足够的 H3 结构标记，暂不允许用于生成", targetBranch: "unknown", metadata };
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex").toUpperCase()));
  });
}

function cleanLoraText(value, fallback, maxLength = 120) {
  const text = typeof value === "string"
    ? [...value.trim()].filter((character) => character.charCodeAt(0) >= 32).join("")
    : "";
  return (text || fallback).slice(0, maxLength);
}

async function importCustomLora(payload) {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "导入本地 H3 LoRA",
    properties: ["openFile"],
    filters: [{ name: "Safetensors LoRA", extensions: ["safetensors"] }],
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true, items: loadCustomLoras() };
  const source = path.resolve(result.filePaths[0]);
  const stat = fs.statSync(source);
  if (!stat.isFile() || path.extname(source).toLowerCase() !== ".safetensors") throw new Error("请选择 .safetensors LoRA 文件");
  if (stat.size < 1024 * 1024 || stat.size > 4 * 1024 ** 3) throw new Error("LoRA 文件大小异常");
  let inspection;
  try {
    inspection = inspectH3LoraHeader(readSafetensorsHeader(source));
  } catch (error) {
    throw new Error(`无法读取 Safetensors 结构：${error instanceof Error ? error.message : String(error)}`);
  }
  if (inspection.status === "rejected") throw new Error(`该文件不是可用的 H3 LoRA：${inspection.reason}`);
  const sha256 = await sha256File(source);
  const existingItems = loadCustomLoras();
  const duplicate = existingItems.find((item) => item.sha256 === sha256);
  if (duplicate) return { canceled: false, duplicate: true, item: duplicate, items: existingItems };
  const targetDir = customLoraDirectory();
  fs.mkdirSync(targetDir, { recursive: true });
  const stem = path.basename(source, path.extname(source)).replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 72) || "h3-lora";
  const filename = `${stem}-${sha256.slice(0, 8).toLowerCase()}.safetensors`;
  const target = path.join(targetDir, filename);
  await fs.promises.copyFile(source, target, fs.constants.COPYFILE_EXCL);
  const category = payload?.category === "character" ? "character" : "style";
  const strength = Number(payload?.strength);
  const item = {
    id: randomUUID(),
    displayName: cleanLoraText(payload?.displayName, path.basename(source, path.extname(source)), 80),
    category,
    loraName: path.join("PRISM_USER", filename),
    sha256,
    size: stat.size,
    strength: Number.isFinite(strength) && strength >= 0.05 && strength <= 2 ? strength : 1,
    triggerWords: cleanLoraText(payload?.triggerWords, "", 300),
    sourceNote: cleanLoraText(payload?.sourceNote, "", 300),
    licenseNote: cleanLoraText(payload?.licenseNote, "", 300),
    status: inspection.status,
    validationMessage: inspection.reason,
    targetBranch: inspection.targetBranch,
    importedAt: new Date().toISOString(),
    enabled: true,
  };
  const items = saveCustomLoras([item, ...existingItems]);
  mainLog(`custom lora imported: id=${item.id} sha256=${sha256} status=${item.status} branch=${item.targetBranch}`);
  return { canceled: false, duplicate: false, item, items };
}

function updateCustomLora(payload) {
  const items = loadCustomLoras();
  const index = items.findIndex((item) => item.id === payload?.id);
  if (index < 0) throw new Error("找不到该自定义 LoRA");
  const current = items[index];
  const strength = Number(payload?.strength);
  items[index] = {
    ...current,
    displayName: cleanLoraText(payload?.displayName, current.displayName, 80),
    category: payload?.category === "character" ? "character" : payload?.category === "style" ? "style" : current.category,
    strength: Number.isFinite(strength) && strength >= 0.05 && strength <= 2 ? strength : current.strength,
    triggerWords: cleanLoraText(payload?.triggerWords, current.triggerWords || "", 300),
    sourceNote: cleanLoraText(payload?.sourceNote, current.sourceNote || "", 300),
    licenseNote: cleanLoraText(payload?.licenseNote, current.licenseNote || "", 300),
    enabled: typeof payload?.enabled === "boolean" ? payload.enabled : current.enabled,
  };
  return saveCustomLoras(items);
}

async function deleteCustomLora(payload) {
  const items = loadCustomLoras();
  const index = items.findIndex((item) => item.id === payload?.id);
  if (index < 0) throw new Error("找不到该自定义 LoRA");
  const item = items[index];
  const root = path.resolve(customLoraDirectory());
  const target = path.resolve(path.join(path.dirname(root), item.loraName));
  if (path.dirname(target).toLowerCase() !== root.toLowerCase() || path.extname(target).toLowerCase() !== ".safetensors") {
    throw new Error("LoRA 文件路径不在 PRISM_USER 受控目录内");
  }
  if (fs.existsSync(target)) await shell.trashItem(target);
  const next = saveCustomLoras(items.filter((entry) => entry.id !== item.id));
  mainLog(`custom lora moved to recycle bin: id=${item.id} sha256=${item.sha256 || "unknown"}`);
  return next;
}

function loadPersistentDraft() {
  try {
    const parsed = JSON.parse(fs.readFileSync(draftPath(), "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function savePersistentDraft(draft) {
  if (!draft || typeof draft !== "object") throw new Error("生成草稿格式无效");
  const serialized = JSON.stringify(draft, null, 2);
  if (Buffer.byteLength(serialized, "utf8") > 512 * 1024) throw new Error("生成草稿数据过大");
  fs.mkdirSync(path.dirname(draftPath()), { recursive: true });
  fs.writeFileSync(draftPath(), `${serialized}\n`, "utf8");
  return true;
}

function loadDigitalHumanTasks() {
  try {
    const parsed = JSON.parse(fs.readFileSync(digitalHumanTasksPath(), "utf8"));
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.id === "string").slice(0, 100) : [];
  } catch {
    return [];
  }
}

function saveDigitalHumanTasks(tasks) {
  if (!Array.isArray(tasks)) throw new Error("数字人任务清单格式无效");
  const safe = tasks.filter((item) => item && typeof item.id === "string" && item.id.length <= 80).slice(0, 100);
  const serialized = JSON.stringify(safe, null, 2);
  if (Buffer.byteLength(serialized, "utf8") > 2 * 1024 * 1024) throw new Error("数字人任务清单过大");
  const target = digitalHumanTasksPath();
  const temporary = `${target}.tmp`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(temporary, `${serialized}\n`, "utf8");
  fs.renameSync(temporary, target);
  return safe.length;
}

function saveDraftAsset(payload) {
  const name = typeof payload?.name === "string" ? payload.name : "asset.bin";
  const extension = path.extname(name).toLowerCase();
  const allowed = new Set([".png", ".jpg", ".jpeg", ".webp", ".mp4", ".mov", ".webm", ".mkv", ".wav", ".mp3", ".m4a", ".flac", ".ogg"]);
  if (!allowed.has(extension)) throw new Error("草稿素材格式不受支持");
  const bytes = Buffer.from(payload?.bytes || []);
  if (!bytes.length || bytes.length > 250 * 1024 * 1024) throw new Error("草稿素材大小无效");
  fs.mkdirSync(assetLibraryPath(), { recursive: true });
  const stored = `draft-${randomUUID()}${extension}`;
  fs.writeFileSync(path.join(assetLibraryPath(), stored), bytes);
  return { stored, originalName: path.basename(name), size: bytes.length };
}

function loadSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath(), "utf8"));
    const comfyUrl = normalizeComfyUrl(parsed.comfyUrl || DEFAULT_COMFY_URL);
    const backendProfiles = Array.isArray(parsed.backendProfiles)
      ? parsed.backendProfiles.flatMap((profile) => {
          if (!profile || typeof profile.launcher !== "string" || !profile.launcher) return [];
          let url = comfyUrl;
          try {
            url = normalizeComfyUrl(profile.url || comfyUrl);
          } catch {
            url = comfyUrl;
          }
          return [{
            id: typeof profile.id === "string" && profile.id ? profile.id : randomUUID(),
            name: typeof profile.name === "string" && profile.name ? profile.name : path.basename(profile.launcher, path.extname(profile.launcher)),
            launcher: profile.launcher,
            url,
          }];
        })
      : [];
    if (backendProfiles.length === 0 && typeof parsed.backendLauncher === "string" && parsed.backendLauncher) {
      backendProfiles.push({
        id: randomUUID(),
        name: path.basename(parsed.backendLauncher, path.extname(parsed.backendLauncher)),
        launcher: parsed.backendLauncher,
        url: comfyUrl,
      });
    }
    const selectedBackendId = backendProfiles.some((profile) => profile.id === parsed.selectedBackendId)
      ? parsed.selectedBackendId
      : backendProfiles[0]?.id || "";
    return {
      comfyUrl,
      backendProfiles,
      selectedBackendId,
      autoStartBackend: Boolean(parsed.autoStartBackend),
      outputDirectory: typeof parsed.outputDirectory === "string" ? parsed.outputDirectory : "",
      knownOutputDirectories: Array.isArray(parsed.knownOutputDirectories)
        ? parsed.knownOutputDirectories.filter((item) => typeof item === "string" && path.isAbsolute(item)).map((item) => path.resolve(item))
        : [],
    };
  } catch {
    return { comfyUrl: DEFAULT_COMFY_URL, backendProfiles: [], selectedBackendId: "", autoStartBackend: false, outputDirectory: "", knownOutputDirectories: [] };
  }
}

function selectedBackendProfile(settings) {
  return settings.backendProfiles.find((profile) => profile.id === settings.selectedBackendId) || null;
}

function defaultPairedRuntimeProfile() {
  return os.totalmem() < 48 * 1024 ** 3 ? "12gb_stable" : "12gb_standard";
}

function readPairedRuntimeProfile(launcherPath) {
  const runtimeProfilePath = path.join(path.dirname(path.resolve(launcherPath)), PAIRED_BACKEND_RUNTIME_PROFILE);
  try {
    const parsed = JSON.parse(fs.readFileSync(runtimeProfilePath, "utf8"));
    return {
      name: KNOWN_RUNTIME_PROFILES.has(parsed.runtime_profile) ? parsed.runtime_profile : defaultPairedRuntimeProfile(),
      path: runtimeProfilePath,
      fallback: !KNOWN_RUNTIME_PROFILES.has(parsed.runtime_profile),
    };
  } catch {
    return { name: defaultPairedRuntimeProfile(), path: runtimeProfilePath, fallback: true };
  }
}

function selectedBackendRuntimeProfile(settings) {
  const profile = selectedBackendProfile(settings);
  if (!profile?.launcher) return "";
  if (path.basename(profile.launcher).toLowerCase() !== PAIRED_BACKEND_LAUNCHER.toLowerCase()) return "";
  return readPairedRuntimeProfile(profile.launcher).name;
}

function pairedBackendLauncherCandidates() {
  const executableDir = path.dirname(process.execPath);
  const projectRoot = path.resolve(__dirname, "..");
  const candidates = [
    process.env.PRISM_H3_BACKEND_LAUNCHER,
    process.env.FRAMECABIN_BACKEND_LAUNCHER,
    path.join(executableDir, "ComfyUI-H3", PAIRED_BACKEND_LAUNCHER),
    path.join(executableDir, "backend", "ComfyUI-H3", PAIRED_BACKEND_LAUNCHER),
    path.join(executableDir, "..", "ComfyUI-H3", PAIRED_BACKEND_LAUNCHER),
    path.join(executableDir, "..", "backend", "ComfyUI-H3", PAIRED_BACKEND_LAUNCHER),
    path.join(process.resourcesPath, "ComfyUI-H3", PAIRED_BACKEND_LAUNCHER),
    path.join(process.resourcesPath, "backend", "ComfyUI-H3", PAIRED_BACKEND_LAUNCHER),
    "E:\\AI\\ComfyUI-H3\\run_h3_conservative.bat",
  ];
  if (!app.isPackaged) {
    candidates.push(path.join(projectRoot, "ComfyUI-H3", PAIRED_BACKEND_LAUNCHER));
  }
  return [...new Set(candidates.filter(Boolean).map((candidate) => path.resolve(candidate)))];
}

function ensurePairedBackendProfile(settings) {
  const launcher = pairedBackendLauncherCandidates().find((candidate) => fs.existsSync(candidate));
  if (!launcher) return settings;

  const existing = settings.backendProfiles.find(
    (profile) => path.resolve(profile.launcher).toLowerCase() === launcher.toLowerCase(),
  );
  if (existing) {
    if (settings.selectedBackendId) return settings;
    const next = { ...settings, selectedBackendId: existing.id };
    saveSettings(next);
    return next;
  }

  const profile = {
    id: randomUUID(),
    name: PAIRED_BACKEND_PROFILE_NAME,
    launcher,
    url: DEFAULT_COMFY_URL,
  };
  const next = {
    ...settings,
    comfyUrl: settings.comfyUrl || DEFAULT_COMFY_URL,
    backendProfiles: [profile, ...settings.backendProfiles],
    selectedBackendId: settings.selectedBackendId || profile.id,
  };
  saveSettings(next);
  mainLog(`paired backend discovered: ${launcher}`);
  return next;
}

function updateSelectedProfileUrl(settings, comfyUrl) {
  return {
    ...settings,
    comfyUrl,
    backendProfiles: settings.backendProfiles.map((profile) => profile.id === settings.selectedBackendId
      ? { ...profile, url: comfyUrl }
      : profile),
  };
}

function saveSettings(next) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), `${JSON.stringify(next, null, 2)}\n`, "utf8");
}

function defaultOutputDirectory(profile) {
  if (!profile?.launcher) return "";
  return path.join(path.dirname(path.resolve(profile.launcher)), "ComfyUI", "output");
}

function configuredOutputDirectory(settings, profile = selectedBackendProfile(settings)) {
  return settings.outputDirectory
    ? path.resolve(settings.outputDirectory)
    : defaultOutputDirectory(profile);
}

function pairedBackendSupportsOutputDirectory(profile) {
  if (!profile?.launcher) return false;
  const cwd = path.dirname(path.resolve(profile.launcher));
  return path.basename(profile.launcher).toLowerCase() === PAIRED_BACKEND_LAUNCHER.toLowerCase()
    && fs.existsSync(path.join(cwd, "python_embeded", "python.exe"))
    && fs.existsSync(path.join(cwd, "ComfyUI", "main.py"));
}

function validateOutputDirectory(candidate, profile) {
  if (!candidate || !path.isAbsolute(candidate)) throw new Error("请选择一个完整的本地文件夹路径");
  const resolved = path.resolve(candidate);
  if (path.parse(resolved).root.toLowerCase() === resolved.toLowerCase()) {
    throw new Error("不能直接使用磁盘根目录，请选择或新建一个专用文件夹");
  }
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) throw new Error("选择的保存位置不是文件夹");
  fs.accessSync(resolved, fs.constants.W_OK);

  const backendRoot = profile?.launcher ? path.dirname(path.resolve(profile.launcher)) : "";
  const protectedRoots = backendRoot ? [
    path.join(backendRoot, "python_embeded"),
    path.join(backendRoot, "ComfyUI", "models"),
    path.join(backendRoot, "ComfyUI", "custom_nodes"),
  ] : [];
  if (protectedRoots.some((root) => pathIsInside(resolved, root) || pathIsInside(root, resolved))) {
    throw new Error("保存目录不能使用或包含 Python、模型、节点等后端运行目录");
  }
  return resolved;
}

function outputDirectoryDetails(settings) {
  const profile = selectedBackendProfile(settings);
  const outputDirectory = configuredOutputDirectory(settings, profile);
  let freeBytes = 0;
  let available = false;
  try {
    const stat = fs.statSync(outputDirectory);
    available = stat.isDirectory();
    if (available) {
      const volume = fs.statfsSync(outputDirectory);
      freeBytes = Number(volume.bavail) * Number(volume.bsize);
    }
  } catch {
    available = false;
  }
  return {
    outputDirectory,
    defaultOutputDirectory: defaultOutputDirectory(profile),
    custom: Boolean(settings.outputDirectory),
    available,
    freeBytes,
    managed: pairedBackendSupportsOutputDirectory(profile),
  };
}

function loadPersistentHistory() {
  try {
    const parsed = JSON.parse(fs.readFileSync(historyPath(), "utf8"));
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.promptId === "string").slice(0, PERSISTENT_HISTORY_LIMIT) : [];
  } catch {
    return [];
  }
}

function savePersistentHistory(items) {
  const safeItems = Array.isArray(items)
    ? items.filter((item) => item && typeof item.promptId === "string").slice(0, PERSISTENT_HISTORY_LIMIT)
    : [];
  const target = historyPath();
  const temporary = `${target}.tmp`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(temporary, `${JSON.stringify(safeItems, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, target);
  return safeItems.length;
}

function longVideoOutputRoots(settings) {
  const profile = selectedBackendProfile(settings);
  return [
    configuredOutputDirectory(settings, profile),
    defaultOutputDirectory(profile),
    ...(settings.knownOutputDirectories || []),
  ].filter(Boolean);
}

function readLongVideoProjectLedger() {
  try {
    const parsed = JSON.parse(fs.readFileSync(longVideoProjectsPath(), "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLongVideoProjectLedger(projects) {
  const safeProjects = mergeLongVideoProjects(projects, []);
  const target = longVideoProjectsPath();
  const temporary = `${target}.tmp`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(temporary, `${JSON.stringify(safeProjects, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, target);
  return safeProjects;
}

function readDeletedLongVideoProjects() {
  try {
    const parsed = JSON.parse(fs.readFileSync(deletedLongVideoProjectsPath(), "utf8"));
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      try {
        const chainId = normalizeChainId(item?.chainId);
        return [{ chainId, deletedAt: Number(item?.deletedAt) || Date.now() }];
      } catch {
        return [];
      }
    }).slice(0, 500);
  } catch {
    return [];
  }
}

function writeDeletedLongVideoProjects(items) {
  const byChainId = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    try {
      const chainId = normalizeChainId(item?.chainId);
      byChainId.set(chainId, { chainId, deletedAt: Number(item?.deletedAt) || Date.now() });
    } catch {
      // Invalid tombstones are ignored instead of blocking project history.
    }
  }
  const safeItems = [...byChainId.values()].sort((left, right) => right.deletedAt - left.deletedAt).slice(0, 500);
  const target = deletedLongVideoProjectsPath();
  const temporary = `${target}.tmp`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(temporary, `${JSON.stringify(safeItems, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, target);
  return safeItems;
}

function loadLongVideoProjects(settings) {
  const deleted = new Set(readDeletedLongVideoProjects().map((item) => item.chainId));
  const persisted = readLongVideoProjectLedger();
  const scanned = scanLongVideoProjects(longVideoOutputRoots(settings));
  const merged = mergeLongVideoProjects(persisted, scanned).filter((project) => !deleted.has(project.chainId));
  const activePersisted = persisted.filter((project) => !deleted.has(project?.chainId || project?.id));
  if (JSON.stringify(merged) !== JSON.stringify(activePersisted) || activePersisted.length !== persisted.length) writeLongVideoProjectLedger(merged);
  return merged;
}

function saveLongVideoProject(settings, value) {
  const project = normalizeLongVideoProject(value);
  if (!project) throw new Error("无缝长视频项目记录无效");
  const current = loadLongVideoProjects(settings);
  const next = mergeLongVideoProjects([project, ...current.filter((item) => item.chainId !== project.chainId)], []);
  writeLongVideoProjectLedger(next);
  return next.find((item) => item.chainId === project.chainId);
}

function deleteLongVideoProject(value) {
  const chainId = normalizeChainId(value);
  const deletedAt = Date.now();
  writeDeletedLongVideoProjects([{ chainId, deletedAt }, ...readDeletedLongVideoProjects()]);
  const current = readLongVideoProjectLedger();
  writeLongVideoProjectLedger(current.filter((item) => (item?.chainId || item?.id) !== chainId));
  mainLog(`long-video project deleted: ${chainId}`);
  return { ok: true, chainId, deletedAt };
}

function scanOutputVideos(settings) {
  const profile = selectedBackendProfile(settings);
  const roots = [...new Set([
    configuredOutputDirectory(settings, profile),
    defaultOutputDirectory(profile),
    ...(settings.knownOutputDirectories || []),
  ].filter((root) => root && fs.existsSync(root)).map((root) => path.resolve(root)))];
  if (!roots.length) throw new Error("没有可用的输出目录，无法扫描历史视频");
  const allowed = new Set([".mp4", ".webm", ".mov", ".mkv"]);
  const files = [];
  for (const root of roots) {
    const pending = [root];
    while (pending.length && files.length < 200) {
      const current = pending.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const fullPath = path.join(current, entry.name);
        if (entry.isDirectory()) pending.push(fullPath);
        else if (entry.isFile() && allowed.has(path.extname(entry.name).toLowerCase())) files.push({ fullPath, root });
        if (files.length >= 200) break;
      }
    }
    if (files.length >= 200) break;
  }
  return files.map(({ fullPath, root }) => {
    const stat = fs.statSync(fullPath);
    const relative = path.relative(root, fullPath);
    const subfolder = path.dirname(relative) === "." ? "" : path.dirname(relative).replaceAll("\\", "/");
    const filename = path.basename(fullPath);
    return {
      promptId: `file-${createHash("sha1").update(fullPath.toLowerCase()).digest("hex")}`,
      status: "success",
      completed: true,
      startedAt: stat.mtimeMs,
      completedAt: stat.mtimeMs,
      error: "",
      mode: "text",
      prompt: "",
      references: [],
      resolution: "720p",
      steps: 0,
      seed: 0,
      sage: false,
      teSpeed: false,
      spectrum: false,
      turbo: false,
      turboLowVram: false,
      cropDelivery: false,
      rtxUpscale: false,
      rtxUpscaleScale: 1,
      rtxUpscaleQuality: "",
      width: 0,
      height: 0,
      frames: 0,
      seconds: 0,
      prefix: path.parse(filename).name,
      filename,
      subfolder,
      type: "output",
      recovered: true,
      outputDirectory: root,
    };
  }).sort((left, right) => right.startedAt - left.startedAt);
}

function recoverLongVideoOutput(settings, chainId) {
  return findLongVideoOutput(longVideoOutputRoots(settings), chainId);
}

function longVideoBackendInputDirectory(profile) {
  if (!profile?.launcher) throw new Error("当前后端没有可用的本地输入目录");
  const inputDirectory = path.join(path.dirname(path.resolve(profile.launcher)), "ComfyUI", "input");
  if (!fs.existsSync(inputDirectory) || !fs.statSync(inputDirectory).isDirectory()) throw new Error("当前后端输入目录不存在");
  return inputDirectory;
}

async function prepareLongVideoSegmentVersion(settings, payload) {
  const profile = selectedBackendProfile(settings);
  const outputRoot = configuredOutputDirectory(settings, profile);
  const roots = longVideoOutputRoots(settings);
  const targetChainId = normalizeChainId(payload?.targetChainId);
  const segmentIndex = Number(payload?.segmentIndex);
  if (!Number.isInteger(segmentIndex) || segmentIndex < 1 || segmentIndex > 8) throw new Error("长视频片段编号无效");
  const previousVersions = Array.isArray(payload?.previousVersions) ? payload.previousVersions : [];
  if (previousVersions.length !== segmentIndex - 1) throw new Error("前段版本链不完整");
  materializeLongVideoLatentChain({ roots, outputRoot, targetChainId, clips: previousVersions, secondPass: Boolean(payload?.secondPass), kind: "version", parentChainId: payload?.projectChainId });
  if (payload?.mode !== "double") return { chainId: targetChainId };
  if (!payload?.nextMedia) throw new Error("双向模式需要下一段已选版本");
  const source = managedOutputPath(payload.nextMedia);
  const ffmpeg = resolveBundledMediaExecutable("ffmpeg.exe", "PRISM_H3_FFMPEG");
  if (!ffmpeg || !fs.existsSync(ffmpeg)) throw new Error("FFmpeg未就绪，无法提取下一段参考画面");
  const inputRoot = longVideoBackendInputDirectory(profile);
  const relativeFolder = "prism-long-version-anchors";
  const anchorFolder = path.join(inputRoot, relativeFolder);
  fs.mkdirSync(anchorFolder, { recursive: true });
  const anchorName = `${targetChainId}-next.png`;
  const anchorPath = path.join(anchorFolder, anchorName);
  await execFileAsync(ffmpeg, ["-v", "error", "-i", source, "-vf", "select=eq(n\\,32)", "-vsync", "0", "-frames:v", "1", anchorPath], { timeout: 5 * 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  if (!fs.existsSync(anchorPath) || fs.statSync(anchorPath).size <= 0) throw new Error("下一段参考画面提取失败");
  return { chainId: targetChainId, lastFrameStored: `${relativeFolder}/${anchorName}` };
}

function prepareLongVideoAssemblyVersion(settings, payload) {
  const profile = selectedBackendProfile(settings);
  const outputRoot = configuredOutputDirectory(settings, profile);
  const roots = longVideoOutputRoots(settings);
  const targetChainId = normalizeChainId(payload?.targetChainId);
  const versions = Array.isArray(payload?.versions) ? payload.versions : [];
  if (versions.length < 2 || versions.length > 8) throw new Error("请选择2～8个分段版本再合并");
  const prepared = materializeLongVideoLatentChain({ roots, outputRoot, targetChainId, clips: versions, kind: "assembly", parentChainId: payload?.projectChainId });
  return { chainId: prepared.chainId, segmentCount: versions.length };
}

function normalizeComfyUrl(value) {
  const url = new URL(String(value).trim());
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error("ComfyUI 地址只支持 http 或 https");
  }
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("请输入不含账号、路径或参数的 ComfyUI 根地址");
  }
  return url.origin;
}

function logFile(name) {
  const logDir = app.getPath("logs");
  fs.mkdirSync(logDir, { recursive: true });
  return path.join(logDir, name);
}

function openLogHandle(name) {
  const handle = fs.openSync(logFile(name), "a");
  logHandles.push(handle);
  return handle;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function requestOk(url, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const transport = url.startsWith("https:") ? https : http;
    const request = transport.get(url, { timeout: timeoutMs }, (response) => {
      response.resume();
      resolve(Boolean(response.statusCode && response.statusCode < 500));
    });
    request.once("timeout", () => request.destroy());
    request.once("error", () => resolve(false));
  });
}

async function requestJson(url, timeoutMs = 2500) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function probeComfyUi(value) {
  let url;
  try {
    url = normalizeComfyUrl(value);
  } catch {
    return null;
  }
  const stats = await requestJson(`${url}/system_stats`, 1800);
  if (!stats || (!stats.system && !Array.isArray(stats.devices))) return null;
  const objectInfo = await requestJson(`${url}/object_info`, 6000);
  const nodeNames = objectInfo && typeof objectInfo === "object" ? Object.keys(objectInfo) : [];
  const device = stats.devices?.[0] || {};
  return {
    url,
    version: stats.system?.comfyui_version || "未知",
    device: device.name || "未知设备",
    h3Ready: nodeNames.some((name) => name.startsWith("MiniMaxH3")),
    turbo: nodeNames.includes("MiniMaxH3TurboLoRA") && nodeNames.includes("MiniMaxH3TurboSampler"),
    spectrum: nodeNames.includes("SpectrumApplyMiniMaxH3"),
    rtx: nodeNames.includes("RTXVideoSuperResolution"),
  };
}

function discoveryUrls(preferredUrl) {
  const urls = [preferredUrl, ...COMMON_COMFY_PORTS.map((port) => `http://127.0.0.1:${port}`)];
  return [...new Set(urls.map((url) => {
    try {
      return normalizeComfyUrl(url);
    } catch {
      return "";
    }
  }).filter(Boolean))];
}

async function discoverComfyUi(preferredUrl) {
  const candidates = await Promise.all(discoveryUrls(preferredUrl).map((url) => probeComfyUi(url)));
  return candidates.filter(Boolean);
}

function localComfyTarget(value) {
  const normalized = normalizeComfyUrl(value);
  const url = new URL(normalized);
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "::1", "[::1]"].includes(host)) {
    throw new Error("只能从 PRISM H3 控制台安全关闭本机 HTTP ComfyUI 后端");
  }
  return {
    url: normalized,
    port: Number(url.port || 80),
  };
}

async function backendQueueState(value) {
  const target = localComfyTarget(value);
  const queue = await requestJson(`${target.url}/queue`, 4000);
  if (!queue) return { ...target, online: false, running: 0, pending: 0 };
  return {
    ...target,
    online: true,
    running: Array.isArray(queue.queue_running) ? queue.queue_running.length : 0,
    pending: Array.isArray(queue.queue_pending) ? queue.queue_pending.length : 0,
  };
}

async function inspectPortOwner(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("ComfyUI 端口无效");
  }
  const script = [
    "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)",
    `$connection = Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction Stop | Select-Object -First 1`,
    "$processInfo = Get-CimInstance Win32_Process -Filter \"ProcessId=$($connection.OwningProcess)\" -ErrorAction Stop",
    "$parentInfo = Get-CimInstance Win32_Process -Filter \"ProcessId=$($processInfo.ParentProcessId)\" -ErrorAction SilentlyContinue",
    "[pscustomobject]@{ ProcessId = [int]$processInfo.ProcessId; Name = $processInfo.Name; ExecutablePath = $processInfo.ExecutablePath; CommandLine = $processInfo.CommandLine; ParentProcessId = [int]$processInfo.ParentProcessId; ParentName = $parentInfo.Name; ParentCommandLine = $parentInfo.CommandLine } | ConvertTo-Json -Compress",
  ].join("; ");
  const { stdout } = await execFileAsync("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    script,
  ], { windowsHide: true, timeout: 10000, encoding: "utf8" });
  return JSON.parse(stdout.trim());
}

function pathIsInside(candidate, root) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function managedOutputPath(media) {
  if (!media || media.type !== "output") throw new Error("只允许打开 PRISM H3 管理的输出视频");
  const filename = typeof media.filename === "string" ? media.filename.trim() : "";
  const subfolder = typeof media.subfolder === "string" ? media.subfolder.trim() : "";
  if (!filename || path.basename(filename) !== filename || subfolder.includes("..")) {
    throw new Error("输出文件路径无效");
  }
  const settings = ensurePairedBackendProfile(loadSettings());
  const profile = selectedBackendProfile(settings);
  const roots = [...new Set([
    configuredOutputDirectory(settings, profile),
    defaultOutputDirectory(profile),
    ...(settings.knownOutputDirectories || []),
  ].filter(Boolean).map((item) => path.resolve(item)))];
  const requestedRoot = typeof media.outputDirectory === "string" && media.outputDirectory
    ? path.resolve(media.outputDirectory)
    : roots[0];
  if (!requestedRoot || !roots.some((root) => requestedRoot.toLowerCase() === root.toLowerCase())) {
    throw new Error("输出文件不属于当前已知的PRISM H3输出目录");
  }
  const candidate = path.join(requestedRoot, subfolder.replaceAll("/", path.sep), filename);
  if (!pathIsInside(candidate, requestedRoot) || !fs.existsSync(candidate)) throw new Error("输出文件不存在");
  return candidate;
}

async function trashManagedOutput(media) {
  if (!media || media.type !== "output") {
    throw new Error("只允许删除 PRISM H3 管理的输出视频");
  }
  const filename = typeof media.filename === "string" ? media.filename.trim() : "";
  const subfolder = typeof media.subfolder === "string" ? media.subfolder.trim() : "";
  if (!filename || filename !== path.basename(filename) || /[\\/\0]/.test(filename)) {
    throw new Error("输出文件名无效，已拒绝删除");
  }
  if (path.isAbsolute(subfolder) || subfolder.split(/[\\/]+/).some((part) => part === "." || part === "..")) {
    throw new Error("输出子目录无效，已拒绝删除");
  }

  const settings = ensurePairedBackendProfile(loadSettings());
  const profile = selectedBackendProfile(settings);
  const roots = [...new Set([
    configuredOutputDirectory(settings, profile),
    defaultOutputDirectory(profile),
    ...(settings.knownOutputDirectories || []),
  ].filter(Boolean).map((item) => path.resolve(item)))];
  const requestedRoot = typeof media.outputDirectory === "string" && media.outputDirectory
    ? path.resolve(media.outputDirectory)
    : roots[0];
  if (!requestedRoot || !roots.some((root) => requestedRoot.toLowerCase() === root.toLowerCase())) {
    throw new Error("输出文件不属于当前已知的PRISM H3输出目录");
  }
  const outputRoot = requestedRoot;
  const candidate = path.join(outputRoot, subfolder.replaceAll("/", path.sep), filename);
  if (!pathIsInside(candidate, outputRoot)) {
    throw new Error("输出文件不在当前后端的 output 目录内，已拒绝删除");
  }
  if (!fs.existsSync(candidate)) return { ok: true, missing: true };

  const [realRoot, realCandidate] = await Promise.all([
    fs.promises.realpath(outputRoot),
    fs.promises.realpath(candidate),
  ]);
  if (!pathIsInside(realCandidate, realRoot)) {
    throw new Error("输出文件经过链接指向了其他目录，已拒绝删除");
  }
  const stat = await fs.promises.stat(realCandidate);
  if (!stat.isFile()) throw new Error("目标不是普通视频文件，已拒绝删除");
  await shell.trashItem(realCandidate);
  mainLog(`output moved to recycle bin: ${realCandidate}`);
  return { ok: true, missing: false };
}

function verifyManagedBackendProcess(owner, profile) {
  if (!owner?.ProcessId || !owner.ExecutablePath || !profile?.launcher) {
    throw new Error("无法确认当前后端进程归属，已拒绝关闭");
  }
  const backendRoot = path.dirname(path.resolve(profile.launcher));
  const executableInsideBackend = pathIsInside(owner.ExecutablePath, backendRoot);
  const commandLine = String(owner.CommandLine || "");
  const isComfyPython = /python(?:\.exe)?$/i.test(String(owner.Name || ""))
    && /ComfyUI[\\/]main\.py/i.test(commandLine);
  if (!executableInsideBackend || !isComfyPython) {
    throw new Error("8188 端口不是由当前配套 ComfyUI 启动，已拒绝关闭");
  }
}

function backendTerminationPid(owner, profile) {
  const parentName = String(owner.ParentName || "");
  const parentCommandLine = String(owner.ParentCommandLine || "").toLowerCase();
  const launcher = path.resolve(profile.launcher).toLowerCase();
  if (
    owner.ParentProcessId
    && /^cmd(?:\.exe)?$/i.test(parentName)
    && parentCommandLine.includes(launcher)
  ) {
    return owner.ParentProcessId;
  }
  return owner.ProcessId;
}

async function waitForPortToClose(value, timeoutMs = 15000) {
  const target = localComfyTarget(value);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await requestOk(`${target.url}/system_stats`, 800))) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

async function stopBackendSafely(profileId) {
  const settings = ensurePairedBackendProfile(loadSettings());
  const profile = settings.backendProfiles.find((item) => item.id === profileId)
    || selectedBackendProfile(settings);
  if (!profile) throw new Error("找不到当前配套后端配置，已拒绝关闭");

  const queue = await backendQueueState(profile.url);
  if (!queue.online) return { ok: true, alreadyOffline: true, url: queue.url, pid: 0 };
  if (queue.running > 0 || queue.pending > 0) {
    throw new Error(`后端仍有任务：运行 ${queue.running}、等待 ${queue.pending}；为避免中断生成，已拒绝关闭`);
  }

  const owner = await inspectPortOwner(queue.port);
  verifyManagedBackendProcess(owner, profile);
  const terminationPid = backendTerminationPid(owner, profile);
  await execFileAsync("taskkill.exe", ["/PID", String(terminationPid), "/T", "/F"], {
    windowsHide: true,
    timeout: 10000,
  });
  const stopped = await waitForPortToClose(queue.url);
  if (!stopped) throw new Error("已发送关闭指令，但 ComfyUI 端口仍在线，请查看日志");
  mainLog(`backend stopped safely: pid=${owner.ProcessId} tree=${terminationPid} launcher=${profile.launcher}`);
  return { ok: true, alreadyOffline: false, url: queue.url, pid: owner.ProcessId };
}

function launchBackend(launcherPath, outputDirectory = "") {
  if (!launcherPath || !fs.existsSync(launcherPath)) {
    throw new Error("后端启动程序不存在，请重新选择 .exe、.bat 或 .cmd 文件");
  }
  const extension = path.extname(launcherPath).toLowerCase();
  const cwd = path.dirname(launcherPath);
  const stdout = openLogHandle("backend.stdout.log");
  const stderr = openLogHandle("backend.stderr.log");
  let child;
  const pairedPython = path.join(cwd, "python_embeded", "python.exe");
  const pairedMain = path.join(cwd, "ComfyUI", "main.py");
  if (
    path.basename(launcherPath).toLowerCase() === PAIRED_BACKEND_LAUNCHER.toLowerCase()
    && fs.existsSync(pairedPython)
    && fs.existsSync(pairedMain)
  ) {
    const tritonCache = path.join(cwd, "cache", "triton");
    fs.mkdirSync(tritonCache, { recursive: true });
    const launchArgs = [
      "-s",
      pairedMain,
      "--windows-standalone-build",
      "--fast-disk",
      "--listen", "127.0.0.1",
      "--port", "8188",
    ];
    const runtimeProfile = readPairedRuntimeProfile(launcherPath);
    if (runtimeProfile.fallback) {
      mainLog(`paired backend runtime profile fallback: ${runtimeProfile.name} (${runtimeProfile.path})`);
    }
    try {
      if (runtimeProfile.name === "8gb_lite") {
        launchArgs.push(
          "--lowvram",
          "--disable-dynamic-vram",
          "--disable-pinned-memory",
          "--cache-none",
          "--reserve-vram", "1.5",
        );
        mainLog(`paired backend runtime profile: 8gb_lite (${runtimeProfile.path})`);
      } else if (runtimeProfile.name === "12gb_stable") {
        launchArgs.push(
          "--disable-async-offload",
          "--disable-pinned-memory",
        );
        mainLog(`paired backend runtime profile: 12gb_stable (${runtimeProfile.path})`);
      }
    } catch (error) {
      if (fs.existsSync(runtimeProfile.path)) {
        mainLog(`ignored invalid backend runtime profile: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    // The frontend is a separate loopback origin, so ComfyUI must accept its WebSocket connection.
    launchArgs.push("--enable-cors-header");
    if (outputDirectory) launchArgs.push("--output-directory", path.resolve(outputDirectory));
    child = spawn(pairedPython, launchArgs, {
      cwd,
      detached: true,
      windowsHide: true,
      env: { ...process.env, TRITON_CACHE_DIR: tritonCache },
      stdio: ["ignore", stdout, stderr],
    });
  } else if (extension === ".exe") {
    child = spawn(launcherPath, [], { cwd, detached: true, windowsHide: true, stdio: ["ignore", stdout, stderr] });
  } else if (extension === ".bat" || extension === ".cmd") {
    const comspec = process.env.ComSpec || "C:\\Windows\\System32\\cmd.exe";
    child = spawn(comspec, batchLauncherArgs(launcherPath), {
      cwd,
      detached: true,
      windowsHide: true,
      stdio: ["ignore", stdout, stderr],
    });
  } else {
    throw new Error("仅支持 .exe、.bat 或 .cmd 后端启动程序");
  }
  child.once("error", (error) => mainLog(`backend spawn error: ${error.stack || error.message}`));
  child.unref();
  mainLog(`backend launched: ${launcherPath}`);
}

async function waitForComfyUi(preferredUrl, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const candidates = await discoverComfyUi(preferredUrl);
    const preferred = candidates.find((item) => item.url === preferredUrl && item.h3Ready);
    if (preferred) return preferred;
    const h3Candidates = candidates.filter((item) => item.h3Ready);
    if (h3Candidates.length === 1) return h3Candidates[0];
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error("等待 ComfyUI H3 后端启动超时，请打开日志检查后端启动过程");
}

async function resolveBackendOnStartup(settings) {
  const current = await probeComfyUi(settings.comfyUrl);
  if (current) return settings;

  const detected = await discoverComfyUi(settings.comfyUrl);
  const h3Candidates = detected.filter((item) => item.h3Ready);
  if (h3Candidates.length === 1) {
    const next = updateSelectedProfileUrl(settings, h3Candidates[0].url);
    saveSettings(next);
    mainLog(`auto-detected backend: ${next.comfyUrl}`);
    return next;
  }

  const selectedProfile = selectedBackendProfile(settings);
  if (settings.autoStartBackend && selectedProfile) {
    launchBackend(selectedProfile.launcher, configuredOutputDirectory(settings, selectedProfile));
    const candidate = await waitForComfyUi(selectedProfile.url);
    const next = updateSelectedProfileUrl(settings, candidate.url);
    saveSettings(next);
    mainLog(`auto-started backend: ${next.comfyUrl}`);
    return next;
  }
  return settings;
}

async function waitForUrl(url, timeoutMs, processRef) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (processRef && processRef.exitCode !== null) {
      throw new Error(`服务提前退出，退出码 ${processRef.exitCode}`);
    }
    if (await requestOk(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`等待服务启动超时：${url}`);
}

async function inspectHardware() {
  let gpu = null;
  try {
    const { stdout } = await execFileAsync("nvidia-smi", [
      "--query-gpu=name,driver_version,memory.total",
      "--format=csv,noheader,nounits",
    ], { windowsHide: true, timeout: 10000 });
    const line = stdout.trim().split(/\r?\n/)[0] || "";
    const [name, driver, memory] = line.split(",").map((item) => item.trim());
    gpu = { name, driver, memoryMiB: Number(memory) || 0 };
  } catch {
    gpu = null;
  }

  return { gpu, ramGiB: Number((os.totalmem() / 1024 ** 3).toFixed(1)) };
}

async function startFrontend(settings) {
  const port = await getFreePort();
  integrationToken = randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
  const appDist = app.isPackaged
    ? path.join(process.resourcesPath, "app-dist")
    : path.resolve(__dirname, "..", "dist");
  const serverScript = path.join(appDist, "standalone", "server.js");
  if (!fs.existsSync(serverScript)) {
    throw new Error(`前端构建文件缺失：${serverScript}`);
  }

  mainLog(`starting frontend: ${serverScript} on 127.0.0.1:${port}`);

  fs.mkdirSync(assetLibraryPath(), { recursive: true });
  const previousEmbeddedMode = process.env.PRISM_H3_EMBEDDED_SERVER;
  Object.assign(process.env, {
    HOST: "127.0.0.1",
    PORT: String(port),
    COMFY_URL: settings.comfyUrl,
    PRISM_H3_RUNTIME_PROFILE: selectedBackendRuntimeProfile(settings),
    PRISM_H3_SETTINGS_PATH: settingsPath(),
    PRISM_H3_ASSET_LIBRARY_PATH: assetLibraryPath(),
    PRISM_H3_INTEGRATION_TOKEN: integrationToken,
    PRISM_H3_EMBEDDED_SERVER: "1",
  });
  try {
    const runtime = await import(`${pathToFileURL(serverScript).href}?embedded=${Date.now()}`);
    if (typeof runtime.startPrismStandaloneServer !== "function") {
      throw new Error("前端运行时不支持嵌入式启动，请更新前端文件");
    }
    frontendServer = await runtime.startPrismStandaloneServer({ port, host: "127.0.0.1" });
    mainLog(`frontend embedded server started: 127.0.0.1:${frontendServer.port}`);
  } finally {
    if (previousEmbeddedMode === undefined) delete process.env.PRISM_H3_EMBEDDED_SERVER;
    else process.env.PRISM_H3_EMBEDDED_SERVER = previousEmbeddedMode;
  }
  frontendOrigin = `http://127.0.0.1:${port}`;
  try {
    await waitForUrl(frontendOrigin, 30000);
    await startIntegrationProxy();
    writeIntegrationDiscovery();
  } catch (error) {
    removeIntegrationDiscovery();
    if (integrationServer) integrationServer.close();
    integrationServer = null;
    integrationOrigin = "";
    const server = frontendServer?.server;
    frontendServer = null;
    if (server) server.close();
    throw error;
  }
  return frontendOrigin;
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 980,
    minWidth: 1060,
    minHeight: 720,
    backgroundColor: "#080b11",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  Menu.setApplicationMenu(null);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (frontendOrigin && !url.startsWith(frontendOrigin)) event.preventDefault();
  });
  mainWindow.on("close", (event) => {
    if (allowWindowClose) return;
    event.preventDefault();
    if (closePromptActive) return;
    void confirmWindowClose();
  });
  const splashAssetDir = app.isPackaged
    ? path.join(process.resourcesPath, "splash-assets")
    : path.join(__dirname, "assets");
  await mainWindow.loadFile(path.join(__dirname, "splash.html"), {
    query: {
      video: pathToFileURL(path.join(splashAssetDir, "PRISM-H3-splash.webm")).href,
      poster: pathToFileURL(path.join(splashAssetDir, "PRISM-H3-icon.png")).href,
      message: "正在启动 PRISM H3 控制台…",
    },
  });
  if (!mainWindow.isDestroyed() && !studioBackground) mainWindow.show();
}

async function bootstrap() {
  mainLog(`bootstrap: packaged=${app.isPackaged} resources=${process.resourcesPath}`);
  await createWindow();
  const splashStartedAt = Date.now();
  const settings = await resolveBackendOnStartup(ensurePairedBackendProfile(loadSettings()));
  mainLog(`backend: ${settings.comfyUrl}`);
  const origin = await startFrontend(settings);
  mainLog(`frontend ready: ${origin}`);
  const remainingSplashMs = MIN_SPLASH_DURATION_MS - (Date.now() - splashStartedAt);
  if (remainingSplashMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, remainingSplashMs));
  }
  await mainWindow.loadURL(origin);
}

function registerIpc() {
  registerDesktopHandler("desktop:get-info", async () => {
    const settings = ensurePairedBackendProfile(loadSettings());
    const hardware = await inspectHardware();
    return {
      version: app.getVersion(),
      comfyUrl: settings.comfyUrl,
      backendProfiles: settings.backendProfiles,
      selectedBackendId: settings.selectedBackendId,
      autoStartBackend: settings.autoStartBackend,
      output: outputDirectoryDetails(settings),
      digitalHumanAudio: (() => {
        const component = digitalHumanAudioComponent(settings);
        return { ready: component.ready, mediaReady: component.mediaReady, reason: component.reason, mediaReason: component.mediaReason, model: component.model ? path.basename(component.model) : "", processor: "CPU Float32" };
      })(),
      historyPath: historyPath(),
      logsPath: app.getPath("logs"),
      hardware,
    };
  });
  registerDesktopHandler("desktop:set-comfy-url", (_event, value) => {
    const current = loadSettings();
    saveSettings(updateSelectedProfileUrl(current, normalizeComfyUrl(value)));
    app.relaunch();
    app.exit(0);
    return true;
  });
  registerDesktopHandler("desktop:detect-comfyui", async () => discoverComfyUi(loadSettings().comfyUrl));
  registerDesktopHandler("desktop:choose-backend-launcher", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "选择 ComfyUI 后端启动程序",
      properties: ["openFile"],
      filters: [
        { name: "后端启动程序", extensions: ["exe", "bat", "cmd"] },
        { name: "全部文件", extensions: ["*"] },
      ],
    });
    if (result.canceled || !result.filePaths[0]) {
      const current = loadSettings();
      return { backendProfiles: current.backendProfiles, selectedBackendId: current.selectedBackendId };
    }
    const selected = result.filePaths[0];
    const extension = path.extname(selected).toLowerCase();
    if (![".exe", ".bat", ".cmd"].includes(extension)) {
      throw new Error("请选择 .exe、.bat 或 .cmd 启动程序");
    }
    const current = loadSettings();
    const existing = current.backendProfiles.find((profile) => profile.launcher.toLowerCase() === selected.toLowerCase());
    const profile = existing || {
      id: randomUUID(),
      name: path.basename(selected, extension),
      launcher: selected,
      url: current.comfyUrl,
    };
    const backendProfiles = existing
      ? current.backendProfiles
      : [...current.backendProfiles, profile];
    saveSettings({ ...current, backendProfiles, selectedBackendId: profile.id });
    return { backendProfiles, selectedBackendId: profile.id };
  });
  registerDesktopHandler("desktop:select-backend-profile", (_event, profileId) => {
    const current = loadSettings();
    const profile = current.backendProfiles.find((item) => item.id === profileId);
    if (!profile) throw new Error("找不到该后端配置");
    saveSettings({ ...current, selectedBackendId: profile.id });
    return profile.id;
  });
  registerDesktopHandler("desktop:remove-backend-profile", (_event, profileId) => {
    const current = loadSettings();
    const backendProfiles = current.backendProfiles.filter((profile) => profile.id !== profileId);
    const selectedBackendId = current.selectedBackendId === profileId
      ? backendProfiles[0]?.id || ""
      : current.selectedBackendId;
    saveSettings({ ...current, backendProfiles, selectedBackendId, autoStartBackend: selectedBackendId ? current.autoStartBackend : false });
    return { backendProfiles, selectedBackendId };
  });
  registerDesktopHandler("desktop:set-auto-start-backend", (_event, enabled) => {
    const current = loadSettings();
    saveSettings({ ...current, autoStartBackend: Boolean(enabled) });
    return Boolean(enabled);
  });
  registerDesktopHandler("desktop:start-backend", async (_event, profileId) => {
    const settings = ensurePairedBackendProfile(loadSettings());
    const profile = settings.backendProfiles.find((item) => item.id === profileId) || selectedBackendProfile(settings);
    if (!profile) throw new Error("请先添加一套 ComfyUI 后端启动程序");
    saveSettings({ ...settings, selectedBackendId: profile.id });
    launchBackend(profile.launcher, configuredOutputDirectory(settings, profile));
    const candidate = await waitForComfyUi(profile.url);
    const refreshed = loadSettings();
    saveSettings(updateSelectedProfileUrl({ ...refreshed, selectedBackendId: profile.id }, candidate.url));
    return candidate;
  });
  registerDesktopHandler("desktop:stop-backend", async (_event, profileId) => stopBackendSafely(profileId));
  registerDesktopHandler("desktop:choose-output-directory", async () => {
    const current = ensurePairedBackendProfile(loadSettings());
    const profile = selectedBackendProfile(current);
    if (!pairedBackendSupportsOutputDirectory(profile)) {
      throw new Error("当前后端不是 PRISM H3 配套后端，无法安全修改它的全局输出目录");
    }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "选择 H3 视频输出目录",
      defaultPath: configuredOutputDirectory(current, profile),
      properties: ["openDirectory", "createDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return outputDirectoryDetails(current);
    const selected = validateOutputDirectory(result.filePaths[0], profile);
    const queue = await backendQueueState(profile.url);
    const wasOnline = queue.online;
    if (wasOnline) await stopBackendSafely(profile.id);
    const next = {
      ...current,
      outputDirectory: selected,
      knownOutputDirectories: [...new Set([
        ...(current.knownOutputDirectories || []),
        configuredOutputDirectory(current, profile),
        selected,
      ].filter(Boolean).map((item) => path.resolve(item)))],
    };
    saveSettings(next);
    try {
      if (wasOnline) {
        launchBackend(profile.launcher, selected);
        await waitForComfyUi(profile.url);
      }
      mainLog(`output directory changed: ${selected}`);
      return outputDirectoryDetails(next);
    } catch (error) {
      saveSettings(current);
      if (wasOnline) {
        try {
          launchBackend(profile.launcher, configuredOutputDirectory(current, profile));
          await waitForComfyUi(profile.url);
        } catch (rollbackError) {
          mainLog(`output directory rollback restart failed: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`);
        }
      }
      throw new Error(`新目录未能启用，已恢复原设置：${error instanceof Error ? error.message : String(error)}`);
    }
  });
  registerDesktopHandler("desktop:reset-output-directory", async () => {
    const current = ensurePairedBackendProfile(loadSettings());
    const profile = selectedBackendProfile(current);
    if (!pairedBackendSupportsOutputDirectory(profile)) throw new Error("当前后端不支持由客户端管理输出目录");
    const target = validateOutputDirectory(defaultOutputDirectory(profile), profile);
    const queue = await backendQueueState(profile.url);
    if (queue.online) await stopBackendSafely(profile.id);
    const next = {
      ...current,
      outputDirectory: "",
      knownOutputDirectories: [...new Set([
        ...(current.knownOutputDirectories || []),
        configuredOutputDirectory(current, profile),
        target,
      ].filter(Boolean).map((item) => path.resolve(item)))],
    };
    saveSettings(next);
    if (queue.online) {
      launchBackend(profile.launcher, target);
      await waitForComfyUi(profile.url);
    }
    mainLog(`output directory reset: ${target}`);
    return outputDirectoryDetails(next);
  });
  registerDesktopHandler("desktop:open-output-directory", () => {
    const outputDirectory = configuredOutputDirectory(ensurePairedBackendProfile(loadSettings()));
    if (!outputDirectory || !fs.existsSync(outputDirectory)) throw new Error("当前输出目录不存在");
    return shell.openPath(outputDirectory);
  });
  registerDesktopHandler("desktop:load-history", () => loadPersistentHistory());
  registerDesktopHandler("desktop:save-history", (_event, items) => savePersistentHistory(items));
  registerDesktopHandler("desktop:list-long-video-projects", () => loadLongVideoProjects(ensurePairedBackendProfile(loadSettings())));
  registerDesktopHandler("desktop:list-deleted-long-video-projects", () => readDeletedLongVideoProjects().map((item) => item.chainId));
  registerDesktopHandler("desktop:save-long-video-project", (_event, project) => saveLongVideoProject(ensurePairedBackendProfile(loadSettings()), project));
  registerDesktopHandler("desktop:delete-long-video-project", (_event, chainId) => deleteLongVideoProject(chainId));
  registerDesktopHandler("desktop:prepare-long-video-segment-version", (_event, payload) => prepareLongVideoSegmentVersion(ensurePairedBackendProfile(loadSettings()), payload));
  registerDesktopHandler("desktop:prepare-long-video-assembly-version", (_event, payload) => prepareLongVideoAssemblyVersion(ensurePairedBackendProfile(loadSettings()), payload));
  registerDesktopHandler("desktop:load-draft", () => loadPersistentDraft());
  registerDesktopHandler("desktop:save-draft", (_event, draft) => savePersistentDraft(draft));
  registerDesktopHandler("desktop:save-draft-asset", (_event, payload) => saveDraftAsset(payload));
  registerDesktopHandler("desktop:load-digital-human-tasks", () => loadDigitalHumanTasks());
  registerDesktopHandler("desktop:save-digital-human-tasks", (_event, tasks) => saveDigitalHumanTasks(tasks));
  registerDesktopHandler("desktop:separate-digital-human-audio", (_event, payload) => separateDigitalHumanAudio(payload));
  registerDesktopHandler("desktop:prepare-digital-human-independent-singing-audio", (_event, payload) => prepareDigitalHumanIndependentSingingAudio(payload));
  registerDesktopHandler("desktop:process-digital-human-audio-tool", (_event, payload) => processDigitalHumanAudioTool(payload));
  registerDesktopHandler("desktop:load-latest-digital-human-audio-tool-result", () => loadLatestDigitalHumanAudioToolResult());
  registerDesktopHandler("desktop:import-digital-human-audio-tool-result", (_event, payload) => importDigitalHumanAudioToolResult(payload));
  registerDesktopHandler("desktop:find-digital-human-output", (_event, taskId) => recoverDigitalHumanModelOutput(ensurePairedBackendProfile(loadSettings()), taskId));
  registerDesktopHandler("desktop:find-digital-human-segment-review-output", (_event, taskId, segmentIndex) => recoverDigitalHumanSegmentReviewOutput(ensurePairedBackendProfile(loadSettings()), taskId, segmentIndex));
  registerDesktopHandler("desktop:finalize-digital-human-video", (_event, payload) => finalizeDigitalHumanVideo(payload));
  registerDesktopHandler("desktop:finalize-digital-human-generated-video", (_event, payload) => finalizeDigitalHumanGeneratedVideo(payload));
  registerDesktopHandler("desktop:build-digital-human-segment-reviews", (_event, payload) => buildDigitalHumanSegmentReviews(payload));
  registerDesktopHandler("desktop:finalize-digital-human-segment-review", (_event, payload) => finalizeDigitalHumanSegmentReview(payload));
  registerDesktopHandler("desktop:list-custom-loras", () => loadCustomLoras());
  registerDesktopHandler("desktop:import-custom-lora", (_event, payload) => importCustomLora(payload));
  registerDesktopHandler("desktop:update-custom-lora", (_event, payload) => updateCustomLora(payload));
  registerDesktopHandler("desktop:delete-custom-lora", (_event, payload) => deleteCustomLora(payload));
  registerDesktopHandler("desktop:scan-output-videos", () => scanOutputVideos(ensurePairedBackendProfile(loadSettings())));
  registerDesktopHandler("desktop:find-long-video-output", (_event, chainId) => recoverLongVideoOutput(ensurePairedBackendProfile(loadSettings()), chainId));
  registerDesktopHandler("desktop:trash-output", async (_event, media) => trashManagedOutput(media));
  registerDesktopHandler("desktop:open-media-file", async (_event, media) => {
    const target = managedOutputPath(media);
    const result = await shell.openPath(target);
    if (result) throw new Error(result);
    return target;
  });
  registerDesktopHandler("desktop:show-media-in-folder", (_event, media) => {
    shell.showItemInFolder(managedOutputPath(media));
    return true;
  });
  registerDesktopHandler("desktop:open-comfyui", () => shell.openExternal(loadSettings().comfyUrl));
  registerDesktopHandler("desktop:open-logs", () => shell.openPath(app.getPath("logs")));
  registerDesktopHandler("desktop:open-manual", () => {
    const manualPath = app.isPackaged
      ? path.join(process.resourcesPath, "docs", "PRISM-H3-控制台操作手册.pdf")
      : path.resolve(__dirname, "..", "docs", "manual", "PRISM-H3-控制台操作手册-v0.4.47.pdf");
    if (!fs.existsSync(manualPath)) throw new Error(`操作手册缺失：${manualPath}`);
    return shell.openPath(manualPath);
  });
  registerDesktopHandler("desktop:open-tutorial", () => {
    const tutorialPath = app.isPackaged
      ? path.join(process.resourcesPath, "docs", "PRISM-H3-图文实操教程.pdf")
      : path.resolve(__dirname, "..", "docs", "manual", "PRISM-H3-图文实操教程-v0.4.18.pdf");
    if (!fs.existsSync(tutorialPath)) throw new Error(`图文实操教程缺失：${tutorialPath}`);
    return shell.openPath(tutorialPath);
  });
  registerDesktopHandler("desktop:open-long-video-prompt-guide", () => {
    const guidePath = app.isPackaged
      ? path.join(process.resourcesPath, "docs", "PRISM-H3-无缝长视频四段中文提示词示例-月面温室.txt")
      : path.resolve(__dirname, "..", "docs", "PRISM-H3-无缝长视频四段中文提示词示例-月面温室.txt");
    if (!fs.existsSync(guidePath)) throw new Error(`无缝长视频提示词示例缺失：${guidePath}`);
    return shell.openPath(guidePath);
  });
}

async function confirmWindowClose() {
  if (!mainWindow || mainWindow.isDestroyed() || closePromptActive) return;
  closePromptActive = true;
  try {
    const settings = ensurePairedBackendProfile(loadSettings());
    const profile = selectedBackendProfile(settings);
    if (!profile) {
      allowWindowClose = true;
      mainWindow.close();
      return;
    }

    let queue;
    try {
      queue = await backendQueueState(profile.url);
    } catch {
      queue = { online: false, running: 0, pending: 0 };
    }
    if (!queue.online) {
      allowWindowClose = true;
      mainWindow.close();
      return;
    }

    if (queue.running > 0 || queue.pending > 0) {
      const result = await dialog.showMessageBox(mainWindow, {
        type: "warning",
        title: "H3 后台仍在工作",
        message: `当前仍有任务：运行 ${queue.running}、等待 ${queue.pending}`,
        detail: "为避免中断生成，PRISM H3 控制台不会关闭 ComfyUI。你可以仅关闭前端，让任务继续运行。",
        buttons: ["继续使用", "仅关闭前端"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (result.response === 1) {
        allowWindowClose = true;
        mainWindow.close();
      }
      return;
    }

    const result = await dialog.showMessageBox(mainWindow, {
      type: "question",
      title: "退出 PRISM H3 控制台",
      message: "ComfyUI 后台当前空闲",
      detail: "是否同时关闭 H3 后台并释放内存和显存？",
      buttons: ["同时关闭后台并退出", "仅关闭前端", "取消"],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (result.response === 0) {
      try {
        await stopBackendSafely(profile.id);
      } catch (error) {
        await dialog.showMessageBox(mainWindow, {
          type: "error",
          title: "后台未关闭",
          message: error instanceof Error ? error.message : String(error),
          detail: "前端仍保持打开，请检查后再退出。",
        });
        return;
      }
      allowWindowClose = true;
      mainWindow.close();
    } else if (result.response === 1) {
      allowWindowClose = true;
      mainWindow.close();
    }
  } finally {
    closePromptActive = false;
  }
}

function stopChildren() {
  removeIntegrationDiscovery();
  if (integrationServer) {
    try {
      integrationServer.close();
    } catch {
      // Best-effort integration bridge shutdown.
    }
  }
  integrationServer = null;
  integrationOrigin = "";
  if (frontendProcess?.exitCode === null) frontendProcess.kill();
  if (frontendServer?.server) {
    try {
      frontendServer.server.close();
    } catch {
      // The embedded server may already have been closed after a startup failure.
    }
  }
  frontendServer = null;
  integrationToken = "";
  delete process.env.PRISM_H3_INTEGRATION_TOKEN;
  for (const handle of logHandles) {
    try {
      fs.closeSync(handle);
    } catch {
      // A child process may already have closed an inherited handle.
    }
  }
  logHandles = [];
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    if (argv.includes("--studio-background")) return;
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    }
  });
  app.whenReady().then(async () => {
    mainLog(`app ready: version=${app.getVersion()}`);
    registerIpc();
    try {
      await bootstrap();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      mainLog(`bootstrap failed: ${error instanceof Error ? error.stack || error.message : String(error)}`);
      await dialog.showMessageBox(mainWindow, {
        type: "error",
        title: "PRISM H3 控制台启动失败",
        message,
        detail: `请查看日志：${app.getPath("logs")}`,
      });
      app.quit();
    }
  });
  app.on("before-quit", () => {
    allowWindowClose = true;
    stopChildren();
  });
  app.on("window-all-closed", () => app.quit());
}
