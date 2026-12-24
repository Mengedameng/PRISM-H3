import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const appDir = process.env.PRISM_WEB_APP_DIR;
if (!appDir) throw new Error("PRISM_WEB_APP_DIR is required");

const testParent = process.env.PRISM_TEST_ROOT || os.tmpdir();
await mkdir(testParent, { recursive: true });
const testRoot = await mkdtemp(path.join(testParent, "prism-four-lane-"));
const webBase = Number.parseInt(process.env.PRISM_TEST_WEB_BASE || "62101", 10);
const comfyBase = Number.parseInt(process.env.PRISM_TEST_COMFY_BASE || "63101", 10);
const children = [];
const fakeServers = [];
const logs = new Map();
let success = false;

function objectInfo(lane) {
  const combo = (items) => [items, {}];
  return {
    UNETLoader: { input: { required: { unet_name: combo([`minimax_h3_fl2va_lane${lane}_bf16.safetensors`]) } } },
    CLIPLoader: { input: { required: { clip_name: combo(["minimax_h3_qwen3_vl_32b_bf16.safetensors"]) } } },
    VAELoader: { input: { required: { vae_name: combo(["minimax_h3_video_vae_fp16.safetensors", "minimax_h3_audio_vae_fp32.safetensors"]) } } },
    MiniMaxH3ImageToVideo: {},
    CreateVideo: {},
    SaveVideo: {},
  };
}

function json(response, value, statusCode = 200) {
  const body = JSON.stringify(value);
  response.writeHead(statusCode, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(body),
  });
  response.end(body);
}

function startFakeComfy(lane, port) {
  const server = http.createServer((request, response) => {
    if (request.url === "/system_stats") {
      json(response, {
        devices: [{
          name: `Fixture GPU Lane ${lane}`,
          vram_total: lane * 1000,
          vram_free: lane * 900,
        }],
        system: { comfyui_version: `fixture-${lane}` },
      });
      return;
    }
    if (request.url === "/queue") {
      json(response, { queue_running: [], queue_pending: [] });
      return;
    }
    if (request.url === "/object_info") {
      json(response, objectInfo(lane));
      return;
    }
    json(response, { error: "fixture route not found" }, 404);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

async function waitForStatus(port, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/status`);
      if (response.ok) return await response.json();
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw lastError || new Error(`lane on port ${port} did not become ready`);
}

try {
  for (let lane = 1; lane <= 4; lane += 1) {
    const server = await startFakeComfy(lane, comfyBase + lane - 1);
    fakeServers.push(server);
  }

  for (let lane = 1; lane <= 4; lane += 1) {
    const laneRoot = path.join(testRoot, `lane-${lane}`);
    await mkdir(path.join(laneRoot, "assets"), { recursive: true });
    await mkdir(path.join(laneRoot, "output"), { recursive: true });
    const log = [];
    logs.set(lane, log);
    const child = spawn(process.execPath, ["server.js"], {
      cwd: appDir,
      env: {
        ...process.env,
        HOST: "127.0.0.1",
        PORT: String(webBase + lane - 1),
        COMFY_URL: `http://127.0.0.1:${comfyBase + lane - 1}`,
        PRISM_H3_BROWSER_COMFY_URL: "",
        PRISM_H3_RUNTIME_PROFILE: "12gb_stable",
        PRISM_H3_DISABLE_RTX_VFX: "1",
        PRISM_H3_ASSET_LIBRARY_PATH: path.join(laneRoot, "assets"),
        PRISM_H3_SETTINGS_PATH: path.join(laneRoot, "settings.json"),
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    child.stdout.on("data", (chunk) => log.push(chunk.toString()));
    child.stderr.on("data", (chunk) => log.push(chunk.toString()));
    children.push(child);
  }

  const firstStatuses = await Promise.all(
    Array.from({ length: 4 }, (_, index) => waitForStatus(webBase + index)),
  );
  const secondStatuses = await Promise.all(
    Array.from({ length: 4 }, (_, index) => waitForStatus(webBase + index)),
  );

  for (let index = 0; index < 4; index += 1) {
    const lane = index + 1;
    for (const status of [firstStatuses[index], secondStatuses[index]]) {
      assert.equal(status.ok, true);
      assert.equal(status.online, true);
      assert.equal(status.comfyUrl, `http://127.0.0.1:${comfyBase + index}`);
      assert.equal(status.comfyProgressUrl, "/api/progress");
      assert.equal(status.comfyWebsocketUrl, "");
      assert.equal(status.device, `Fixture GPU Lane ${lane}`);
      assert.equal(status.vramTotal, lane * 1000);
      assert.equal(status.vramFree, lane * 900);
      assert.equal(status.comfyVersion, `fixture-${lane}`);
      assert.equal(status.runtimeProfile, "12gb_stable");
      assert.equal(status.running, 0);
      assert.equal(status.pending, 0);
      assert.equal(status.capabilities.baseReady, true);
      assert.equal(status.capabilities.selected.baseModel, `minimax_h3_fl2va_lane${lane}_bf16.safetensors`);
    }
    const pageResponse = await fetch(`http://127.0.0.1:${webBase + index}/`);
    assert.equal(pageResponse.status, 200);
    assert.ok((await pageResponse.text()).length > 10000);
  }

  const result = {
    ok: true,
    lanes: firstStatuses.map((status, index) => ({
      lane: index + 1,
      webPort: webBase + index,
      comfyPort: comfyBase + index,
      device: status.device,
      baseModel: status.capabilities.selected.baseModel,
    })),
  };
  await writeFile(path.join(testRoot, "result.json"), JSON.stringify(result, null, 2) + "\n", "utf8");
  console.log(JSON.stringify(result));
  success = true;
} finally {
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
  await Promise.all(fakeServers.map((server) => new Promise((resolve) => server.close(resolve))));
  if (success) {
    await rm(testRoot, { recursive: true, force: true });
  } else {
    for (const [lane, laneLogs] of logs) {
      await writeFile(path.join(testRoot, `lane-${lane}.log`), laneLogs.join(""), "utf8").catch(() => {});
    }
    console.error(`four-lane evidence retained at ${testRoot}`);
  }
}
