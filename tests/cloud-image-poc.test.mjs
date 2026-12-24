import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

test("cloud status separates the private ComfyUI URL from the browser websocket URL", () => {
  const route = read("app/api/status/route.ts");
  const page = read("app/page.tsx");
  assert.match(route, /comfyWebsocketUrl:\s*process\.env\.PRISM_H3_BROWSER_COMFY_URL\s*\?\?\s*COMFY_URL/);
  assert.match(route, /comfyProgressUrl:\s*process\.env\.PRISM_H3_BROWSER_COMFY_URL\s*===\s*""\s*\?\s*"\/api\/progress"/);
  assert.match(page, /status\.comfyWebsocketUrl/);
  assert.match(page, /status\.comfyProgressUrl/);
  assert.match(page, /new EventSource\(status\.comfyProgressUrl\)/);
  assert.doesNotMatch(page, /new WebSocket\(websocketUrl\(status\.comfyUrl\)\)/);
});

test("cloud progress proxy forwards private ComfyUI websocket events over same-origin SSE", () => {
  const route = read("app/api/progress/route.ts");
  assert.match(route, /new NodeWebSocket\(comfyProgressUrl\(\)\)/);
  assert.match(route, /createRequire\(`\$\{process\.cwd\(\)\}\/package\.json`\)/);
  assert.match(route, /text\/event-stream/);
  assert.match(route, /clientId:\s*"h3-local-console"/);
  assert.match(route, /socket\.addEventListener\("message"/);
});

test("Compshare overlay exposes PRISM but keeps raw ComfyUI private", () => {
  const dockerfile = read("deploy/compshare-poc/Dockerfile");
  const startup = read("deploy/compshare-poc/start-prism-cloud.sh");
  assert.match(dockerfile, /ARG COMFYUI_BASE_IMAGE=/);
  assert.match(dockerfile, /EXPOSE 3000/);
  assert.doesNotMatch(dockerfile, /EXPOSE\s+8188/);
  assert.match(dockerfile, /\/start\.d\/20-prism-h3-cloud\.sh/);
  assert.match(startup, /--listen 127\.0\.0\.1/);
  assert.match(startup, /PRISM_H3_BROWSER_COMFY_URL/);
  assert.match(startup, /PRISM_H3_DISABLE_RTX_VFX/);
  assert.match(startup, /PRISM_H3_ASSET_LIBRARY_PATH/);
  assert.match(startup, /PRISM_H3_SETTINGS_PATH/);
});

test("Linux cloud disables the Windows-only RTX Video SDK path", () => {
  const capabilities = read("lib/h3-capabilities.ts");
  const page = read("app/page.tsx");
  assert.match(capabilities, /PRISM_H3_DISABLE_RTX_VFX/);
  assert.match(capabilities, /rtxSuperResolutionUnavailableReason/);
  assert.match(page, /rtxSuperResolutionUnavailableReason/);
  assert.match(capabilities, /videoSuperResolutionBackend/);
  assert.match(capabilities, /UpscaleModelLoader/);
  assert.match(page, /upscaleModel2x/);
});

test("Docker context is restricted to the cloud overlay build inputs", () => {
  const dockerignore = read(".dockerignore");
  assert.match(dockerignore, /^\*\*/m);
  assert.match(dockerignore, /!deploy\/compshare-poc\/\*\*/);
  assert.match(dockerignore, /!app\/\*\*/);
  assert.doesNotMatch(dockerignore, /!output\/\*\*/);
  assert.doesNotMatch(dockerignore, /!packaging\/\*\*/);
});

test("POC does not download models or bake credential-like values", () => {
  const combined = [
    read("deploy/compshare-poc/Dockerfile"),
    read("deploy/compshare-poc/start-prism-cloud.sh"),
    read("deploy/compshare-poc/env.example"),
  ].join("\n");
  assert.doesNotMatch(combined, /huggingface-cli|snapshot_download|git\s+clone|wget\s+https?:\/\//i);
  assert.doesNotMatch(combined, /(api[_-]?key|access[_-]?token|secret)\s*=\s*[^\s#]+/i);
});
